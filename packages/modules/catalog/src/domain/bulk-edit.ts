import { CommonErrors, err, ok, type Result } from '@pravah/kernel';
import { CatalogErrors } from './errors';
import {
  applyPercent,
  validatePricing,
  type PriceField,
  type PriceRounding,
  type Pricing,
} from './pricing';
import { type MutationMeta, type Product } from './product';
import { normalizeTag, validateTags } from './product-details';
import { eventForStatus } from './state-machine';
import { validateTax, type TaxProfile } from './tax';
import { type CategoryId, type ProductId } from './types';
import { type VariantProps } from './variant';

export interface BulkPricePatch {
  readonly field: PriceField;
  /** Signed percentage: +10 raises, -5 lowers. */
  readonly percent: number | string;
  readonly rounding?: PriceRounding | undefined;
}

/** What `BulkEdit` applies to every selected product; at least one member must be present. */
export interface BulkEditPatch {
  readonly price?: BulkPricePatch | undefined;
  readonly tax?: Partial<TaxProfile> | undefined;
  readonly categoryId?: CategoryId | null | undefined;
  readonly addTags?: readonly string[] | undefined;
  readonly removeTags?: readonly string[] | undefined;
  readonly status?: 'draft' | 'active' | undefined;
}

export interface BulkEditOutcome {
  readonly productId: ProductId;
  readonly status: 'updated' | 'skipped';
  /** Error code explaining a skip, for example CATALOG_SELLING_ABOVE_MRP. */
  readonly reason: string | null;
}

export function isEmptyPatch(patch: BulkEditPatch): boolean {
  return (
    patch.price === undefined &&
    patch.tax === undefined &&
    patch.categoryId === undefined &&
    (patch.addTags === undefined || patch.addTags.length === 0) &&
    (patch.removeTags === undefined || patch.removeTags.length === 0) &&
    patch.status === undefined
  );
}

function repricedVariant(variant: VariantProps, price: BulkPricePatch): Result<VariantProps> {
  const current = variant.pricing[price.field];
  if (current === null) return ok(variant);
  const changed = applyPercent(current, price.percent, price.rounding ?? 'none');
  if (!changed.ok) return changed;
  const pricing: Pricing = { ...variant.pricing, [price.field]: changed.value };
  const validated = validatePricing(pricing);
  if (!validated.ok) return validated;
  return ok({ ...variant, pricing: validated.value });
}

/**
 * Applies the patch to one product and records a single `ProductUpdated`. Fails without touching the
 * product when a change would break an invariant (for example selling above MRP after a raise), so
 * the caller can report the product as skipped and carry on with the rest of the selection.
 */
export function applyBulkEdit(
  product: Product,
  patch: BulkEditPatch,
  meta: MutationMeta,
): Result<string[]> {
  if (isEmptyPatch(patch)) return err(CatalogErrors.EmptyPatch());
  if (product.status === 'archived') {
    return err(CommonErrors.InvalidStateTransition({ from: 'archived', event: 'edit' }));
  }
  const current = product.snapshot();
  const changed: string[] = [];
  let variants = current.variants;
  if (patch.price !== undefined) {
    const next: VariantProps[] = [];
    for (const variant of current.variants) {
      if (!variant.isActive) {
        next.push(variant);
        continue;
      }
      const repriced = repricedVariant(variant, patch.price);
      if (!repriced.ok) return repriced;
      next.push({ ...repriced.value, updatedAt: meta.now });
    }
    variants = next;
    changed.push('pricing');
  }
  let tax = current.tax;
  if (patch.tax !== undefined) {
    const validated = validateTax({ ...current.tax, ...patch.tax }, current.type);
    if (!validated.ok) return validated;
    tax = validated.value;
    changed.push('tax');
  }
  let categoryId = current.categoryId;
  if (patch.categoryId !== undefined && patch.categoryId !== current.categoryId) {
    categoryId = patch.categoryId;
    changed.push('category');
  }
  let tags = current.tags;
  if ((patch.addTags?.length ?? 0) > 0 || (patch.removeTags?.length ?? 0) > 0) {
    // removals match the stored form, so " Gift  Pack " removes "gift pack"
    const removed = new Set((patch.removeTags ?? []).map(normalizeTag));
    const merged = validateTags([
      ...current.tags.filter((t) => !removed.has(t)),
      ...(patch.addTags ?? []),
    ]);
    if (!merged.ok) return merged;
    if (merged.value.join('\u0000') !== current.tags.join('\u0000')) {
      tags = merged.value;
      changed.push('tags');
    }
  }
  let status = current.status;
  if (patch.status !== undefined) {
    const event = eventForStatus(current.status, patch.status);
    if (event !== null) {
      const moved = product.applyTransition(event);
      if (!moved.ok) return moved;
      status = moved.value;
      changed.push('status');
    }
  }
  if (changed.length === 0) return ok([]);
  product.applyProps({ variants, tax, categoryId, tags, status }, changed, meta);
  return ok(changed);
}
