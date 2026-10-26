import { type EventPublisher } from '@pravah/events';
import {
  ok,
  type AsyncResult,
  type DomainError,
  type IdGenerator,
  type OrganizationId,
} from '@pravah/kernel';
import { type InMemoryCatalogDatabase } from './database';
import { checkProductUnique } from './uniqueness';
import {
  type ImportIssue,
  type ImportProductGroup,
  type ImportRowResult,
  type ImportVariant,
} from '../../domain/import-spec';
import { type ImportOptions } from '../../domain/ports';
import { Product, type MutationMeta, type ProductProps } from '../../domain/product';
import { type ProductDetails } from '../../domain/product-details';
import { firstFreeSlug, slugify } from '../../domain/slug';
import { type ImportMode, type VariantId } from '../../domain/types';
import { type OptionAxis, type VariantDraft, type VariantProps } from '../../domain/variant';

interface SkuHit {
  readonly product: ProductProps;
  readonly variant: VariantProps;
}

/**
 * The in-memory twin of `catalog_import`: matches rows to products by SKU, previews the outcome or
 * writes it, reporting per row. A group whose SKUs belong to several products is refused, rows
 * whose SKU already exists update that variant, the others become new variants or new products.
 */
export class InMemoryImporter {
  constructor(
    private readonly db: InMemoryCatalogDatabase,
    private readonly ids: IdGenerator,
    private readonly publisher: EventPublisher,
  ) {}

  async run(
    organizationId: OrganizationId,
    groups: readonly ImportProductGroup[],
    mode: ImportMode,
    options: ImportOptions,
  ): AsyncResult<ImportRowResult[]> {
    const results: ImportRowResult[] = [];
    const meta: MutationMeta = {
      now: options.now,
      actorId: options.actorId,
      correlationId: options.correlationId ?? 'import',
      nextEventId: () => this.ids.next(),
    };
    for (const group of groups) {
      const hits = this.skuIndex(organizationId);
      const target = group.variants.map((v) => hits.get(v.sku)).find((hit) => hit !== undefined);
      if (target === undefined) {
        results.push(
          ...(mode === 'preview'
            ? previewCreate(group)
            : await this.create(organizationId, group, meta)),
        );
        continue;
      }
      const foreign = group.variants.filter((v) => {
        const hit = hits.get(v.sku);
        return hit !== undefined && hit.product.id !== target.product.id;
      });
      if (foreign.length > 0) {
        results.push(
          ...group.variants.map((v) =>
            errorRow(
              v,
              'SKU_IN_OTHER_PRODUCT',
              `sku ${foreign[0]?.sku ?? ''} belongs to another product`,
            ),
          ),
        );
        continue;
      }
      if (target.product.hasVariants && !group.hasVariants) {
        results.push(
          ...group.variants.map((v) =>
            errorRow(v, 'OPTIONS_REQUIRED', 'the existing product has options'),
          ),
        );
        continue;
      }
      results.push(
        ...(mode === 'preview'
          ? previewUpdate(group, target.product, hits)
          : await this.update(group, target.product, hits, meta)),
      );
    }
    return ok(results);
  }

  private skuIndex(organizationId: OrganizationId): Map<string, SkuHit> {
    const index = new Map<string, SkuHit>();
    for (const product of this.db.productsOf(organizationId)) {
      if (product.deletedAt !== null) continue;
      for (const variant of product.variants) {
        if (variant.isActive && variant.sku !== null) index.set(variant.sku, { product, variant });
      }
    }
    return index;
  }

  private async create(
    organizationId: OrganizationId,
    group: ImportProductGroup,
    meta: MutationMeta,
  ): Promise<ImportRowResult[]> {
    const taken = new Set(this.db.productsOf(organizationId).map((p) => p.slug));
    const created = Product.create({
      id: this.ids.next<'ProductId'>(),
      organizationId,
      details: detailsOf(group, firstFreeSlug(slugify(group.name), taken), null),
      status: group.status,
      hasVariants: group.hasVariants,
      optionAxes: group.optionAxes,
      variants: group.variants.map((v) => draftOf(v, undefined)),
      media: [],
      newVariantId: () => this.ids.next<'VariantId'>(),
      newMediaId: () => this.ids.next(),
      actorId: meta.actorId,
      now: meta.now,
    });
    if (!created.ok)
      return group.variants.map((v) => errorRow(v, created.error.code, created.error.message));
    const props = created.value.snapshot();
    const unique = checkProductUnique(this.db, props);
    if (!unique.ok)
      return group.variants.map((v) => errorRow(v, unique.error.code, unique.error.message));
    this.db.products.set(props.id, props);
    await this.publisher.publish(created.value.pullEvents());
    return group.variants.map((v) => ({
      rowNumber: v.rowNumber,
      sku: v.sku,
      action: 'create',
      productId: props.id,
      variantId: props.variants.find((x) => x.sku === v.sku)?.id ?? null,
      issues: [],
    }));
  }

  private async update(
    group: ImportProductGroup,
    existing: ProductProps,
    hits: Map<string, SkuHit>,
    meta: MutationMeta,
  ): Promise<ImportRowResult[]> {
    const product = Product.rehydrate(existing);
    const fileSkus = new Set(group.variants.map((v) => v.sku));
    const kept: VariantDraft[] = existing.variants
      .filter(
        (v) =>
          v.isActive &&
          v.sku !== null &&
          !fileSkus.has(v.sku) &&
          (existing.hasVariants || !group.hasVariants),
      )
      .map((v) => ({
        id: v.id,
        name: v.name,
        options: v.options,
        sku: v.sku,
        barcode: v.barcode,
        pricing: v.pricing,
        isDefault: v.isDefault,
        trackInventory: v.trackInventory,
        reorderLevel: v.reorderLevel,
      }));
    const incoming = group.variants.map((v): VariantDraft => {
      const hit = hits.get(v.sku);
      if (hit === undefined) return draftOf(v, undefined);
      // The CSV contract has no tier or default column, so an updated variant keeps both, as
      // catalog_import_group does: validatePricing then refuses a new MRP below a kept tier (the
      // SQL check does too), and the default variant stays the default whatever the row order.
      const pricing = { ...v.pricing, wholesaleTiers: hit.variant.pricing.wholesaleTiers };
      return { ...draftOf({ ...v, pricing }, hit.variant.id), isDefault: hit.variant.isDefault };
    });
    const failed = (error: DomainError) =>
      group.variants.map((v) => errorRow(v, error.code, error.message));
    const details = product.updateDetails(
      detailsOf(group, existing.slug, existing),
      group.status,
      meta,
    );
    if (!details.ok) return failed(details.error);
    const variants = product.setVariants(
      {
        hasVariants: group.hasVariants,
        optionAxes: group.hasVariants ? mergeAxes(existing.optionAxes, group.optionAxes) : [],
        variants: [...kept, ...incoming],
        newVariantId: () => this.ids.next<'VariantId'>(),
      },
      meta,
    );
    if (!variants.ok) return failed(variants.error);
    const props = product.snapshot();
    const unique = checkProductUnique(this.db, props);
    if (!unique.ok) return failed(unique.error);
    const stored: ProductProps = { ...props, version: existing.version + 1 };
    this.db.products.set(stored.id, stored);
    await this.publisher.publish(product.pullEvents());
    return group.variants.map((v) => ({
      rowNumber: v.rowNumber,
      sku: v.sku,
      action: hits.has(v.sku) ? 'update' : 'create',
      productId: stored.id,
      variantId: stored.variants.find((x) => x.sku === v.sku)?.id ?? null,
      issues: [],
    }));
  }
}

function previewCreate(group: ImportProductGroup): ImportRowResult[] {
  return group.variants.map((v) => ({
    rowNumber: v.rowNumber,
    sku: v.sku,
    action: 'create',
    productId: null,
    variantId: null,
    issues: [],
  }));
}

function previewUpdate(
  group: ImportProductGroup,
  existing: ProductProps,
  hits: Map<string, SkuHit>,
): ImportRowResult[] {
  return group.variants.map((v) => {
    const hit = hits.get(v.sku);
    return {
      rowNumber: v.rowNumber,
      sku: v.sku,
      action: hit === undefined ? 'create' : 'update',
      productId: existing.id,
      variantId: hit === undefined ? null : hit.variant.id,
      issues: [],
    };
  });
}

function errorRow(variant: ImportVariant, code: string, message: string): ImportRowResult {
  const issue: ImportIssue = { rowNumber: variant.rowNumber, column: null, code, message };
  return {
    rowNumber: variant.rowNumber,
    sku: variant.sku,
    action: 'error',
    productId: null,
    variantId: null,
    issues: [issue],
  };
}

/** File facts win; blank optional columns keep what the product already has. */
function detailsOf(
  group: ImportProductGroup,
  slug: string,
  existing: ProductProps | null,
): ProductDetails {
  return {
    type: group.type,
    name: group.name,
    slug,
    description: group.description ?? existing?.description ?? null,
    categoryId: group.categoryId ?? existing?.categoryId ?? null,
    tags: group.tags.length > 0 ? group.tags : (existing?.tags ?? []),
    tax: group.tax,
    unit: group.unit,
    attributes: existing?.attributes ?? {},
  };
}

function draftOf(variant: ImportVariant, id: VariantId | undefined): VariantDraft {
  return {
    ...(id === undefined ? {} : { id }),
    name: variant.name,
    options: variant.options,
    sku: variant.sku,
    barcode: variant.barcode,
    pricing: variant.pricing,
    trackInventory: variant.trackInventory,
    reorderLevel: variant.reorderLevel,
  };
}

/** Existing axes keep their order and spelling; new values and axes from the file are appended. */
function mergeAxes(existing: readonly OptionAxis[], incoming: readonly OptionAxis[]): OptionAxis[] {
  const merged = existing.map((axis) => ({ name: axis.name, values: [...axis.values] }));
  for (const axis of incoming) {
    const found = merged.find((m) => m.name.toLowerCase() === axis.name.toLowerCase());
    if (found === undefined) {
      merged.push({ name: axis.name, values: [...axis.values] });
      continue;
    }
    for (const value of axis.values) {
      if (!found.values.some((v) => v.toLowerCase() === value.toLowerCase()))
        found.values.push(value);
    }
  }
  return merged;
}
