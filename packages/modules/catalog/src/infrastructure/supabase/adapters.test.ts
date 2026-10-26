import { createClient } from '@supabase/supabase-js';
import {
  Money,
  SequentialIdGenerator,
  unlimitedEntitlements,
  unwrapOrThrow,
  type OrganizationId,
} from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { SupabaseCategoryRepository } from './category-repository';
import {
  asCatalogClientLike,
  mapSupabaseError,
  type CatalogClientLike,
  type CatalogFilterBuilder,
} from './client';
import { SupabaseCollectionRepository } from './collection-repository';
import { PRODUCTS_TABLE, SupabaseProductRepository } from './product-repository';
import {
  CategoryRowSchema,
  CollectionRowSchema,
  ProductRowSchema,
  bulkPatchToJson,
  filterToJson,
  importGroupsToJson,
  productToJson,
  rowToCategory,
  rowToCollection,
  rowToProduct,
  toProductProps,
  type ProductRow,
} from './rows';
import { SupabaseProductSearch } from './search';
import { createSupabaseCatalog } from '../factories';
import { Category } from '../../domain/category';
import { Collection } from '../../domain/collection';
import { type Product } from '../../domain/product';
import { aDetails, aMeta, aProduct, aVariantDraft } from '../../domain/testing/fixtures';

const ORG = WELL_KNOWN.organizationA;
const OTHER: OrganizationId = WELL_KNOWN.organizationB;

interface Call {
  readonly kind: 'from' | 'rpc';
  readonly target: string;
  readonly args?: unknown;
  readonly ops: { op: string; args: unknown[] }[];
}

interface Response {
  data?: unknown;
  error?: { message: string; code?: string; details?: string } | null;
}

/**
 * Minimal stand-in for the PostgREST builders: records the chain, answers from a script. It is a
 * plain `CatalogClientLike`, so no cast is needed to hand it to the adapters.
 */
function fakeClient(respond: (call: Call) => Response): {
  client: CatalogClientLike;
  calls: Call[];
} {
  const calls: Call[] = [];
  const builder = (call: Call): CatalogFilterBuilder => {
    const step =
      (op: string) =>
      (...args: unknown[]): CatalogFilterBuilder => {
        call.ops.push({ op, args });
        return chain;
      };
    const chain: CatalogFilterBuilder = {
      select: step('select'),
      eq: step('eq'),
      neq: step('neq'),
      in: step('in'),
      is: step('is'),
      or: step('or'),
      order: step('order'),
      limit: step('limit'),
      maybeSingle: step('maybeSingle'),
      then: (onFulfilled, onRejected) =>
        Promise.resolve(respond(call)).then(onFulfilled, onRejected),
    };
    return chain;
  };
  const client: CatalogClientLike = {
    from: (table) => {
      const call: Call = { kind: 'from', target: table, ops: [] };
      calls.push(call);
      const start =
        (op: string) =>
        (...args: unknown[]): CatalogFilterBuilder => {
          call.ops.push({ op, args });
          return builder(call);
        };
      return { select: start('select'), insert: start('insert'), update: start('update') };
    },
    rpc: (fn, args) => {
      const call: Call = { kind: 'rpc', target: fn, args, ops: [] };
      calls.push(call);
      return builder(call);
    },
  };
  return { client, calls };
}

/** A product row as PostgREST would return it, built from a domain fixture. */
function productRow(product: Product = aProduct(), version = 1): ProductRow {
  const json = productToJson(product) as Record<string, unknown> & {
    variants: Record<string, unknown>[];
    media: Record<string, unknown>[];
  };
  const p = product.snapshot();
  return ProductRowSchema.parse({
    id: p.id,
    organization_id: p.organizationId,
    type: p.type,
    name: p.name,
    slug: p.slug,
    description: p.description,
    status: p.status,
    category_id: p.categoryId,
    tags: p.tags,
    hsn_sac: p.tax.hsnSac,
    tax_rate_bp: p.tax.taxRateBasisPoints,
    cess_bp: p.tax.cessBasisPoints,
    is_tax_inclusive: p.tax.isTaxInclusive,
    unit: p.unit,
    has_variants: p.hasVariants,
    option_axes: json.optionAxes,
    attributes: p.attributes,
    is_published: p.isPublished,
    is_featured: p.isFeatured,
    published_at: null,
    primary_image_file_id: p.primaryImageFileId,
    version,
    created_at: p.createdAt.toISOString(),
    updated_at: p.updatedAt.toISOString(),
    created_by: p.createdBy,
    updated_by: p.updatedBy,
    deleted_at: null,
    product_variants: json.variants.map((v) => ({
      id: v.id,
      product_id: p.id,
      organization_id: p.organizationId,
      name: v.name,
      options: v.options,
      sku: v.sku,
      barcode: v.barcode,
      mrp_minor: v.mrpMinor,
      selling_minor: v.sellingMinor,
      cost_minor: v.costMinor,
      wholesale_tiers: v.wholesaleTiers,
      currency: v.currency,
      is_default: v.isDefault,
      is_active: v.isActive,
      track_inventory: v.trackInventory,
      reorder_level_scaled: v.reorderLevelScaled,
      version: 1,
      created_at: p.createdAt.toISOString(),
      updated_at: p.updatedAt.toISOString(),
    })),
    product_media: json.media.map((m) => ({
      id: m.id,
      product_id: p.id,
      organization_id: p.organizationId,
      file_id: m.fileId,
      kind: m.kind,
      sort_order: m.sortOrder,
      alt_text: m.altText,
      is_primary: m.isPrimary,
    })),
  });
}

describe('row mapping', () => {
  it('round-trips a product through the save payload and the row schema', () => {
    const product = aProduct({
      hasVariants: true,
      optionAxes: [{ name: 'Size', values: ['S', 'M'] }],
      variants: [
        aVariantDraft({ sku: 'T-S', options: { Size: 'S' } }),
        aVariantDraft({
          sku: 'T-M',
          options: { Size: 'M' },
          pricing: {
            currency: 'INR',
            mrp: null,
            selling: Money.of(500, 'INR'),
            cost: null,
            wholesaleTiers: [{ minQuantity: 5, price: Money.of(450, 'INR') }],
          },
        }),
      ],
    });
    const mapped = toProductProps(productRow(product));
    const original = product.snapshot();
    expect(mapped.variants.map((v) => v.sku)).toEqual(['T-S', 'T-M']);
    expect(mapped.variants[1]?.pricing.wholesaleTiers[0]?.price.equals(Money.of(450, 'INR'))).toBe(
      true,
    );
    expect(mapped.variants[1]?.pricing.mrp).toBeNull();
    expect(mapped.optionAxes).toEqual(original.optionAxes);
    expect(mapped.media[0]?.fileId).toBe(original.media[0]?.fileId);
    expect(mapped.tax).toEqual(original.tax);
    expect(rowToProduct(productRow(product)).defaultVariant?.sku).toBe('T-S');
    const json = productToJson(product) as {
      variants: { sellingMinor: number; reorderLevelScaled: number | null }[];
    };
    expect(json.variants[0]).toMatchObject({ sellingMinor: 10000, reorderLevelScaled: null });
  });

  it('returns variants in the canonical axis order although one transaction gave them one timestamp', () => {
    // drafts M then S: M gets the smaller id, both rows share created_at as catalog_write_variants
    // writes them in one transaction; ordering by (created_at, id) alone would put M first
    const product = aProduct({
      hasVariants: true,
      optionAxes: [{ name: 'Size', values: ['S', 'M'] }],
      variants: [
        aVariantDraft({ sku: 'T-M', options: { Size: 'M' } }),
        aVariantDraft({ sku: 'T-S', options: { Size: 'S' } }),
      ],
    });
    const row = productRow(product);
    const reversed = { ...row, product_variants: [...row.product_variants].reverse() };
    expect(product.snapshot().variants.map((v) => v.sku)).toEqual(['T-S', 'T-M']);
    expect(toProductProps(row).variants.map((v) => v.sku)).toEqual(['T-S', 'T-M']);
    expect(toProductProps(reversed).variants.map((v) => v.sku)).toEqual(['T-S', 'T-M']);
  });

  it('maps categories and collections and serialises import groups, patches and filters', () => {
    const now = '2026-04-01T09:00:00.000Z';
    const category = rowToCategory(
      CategoryRowSchema.parse({
        id: '90000000-0000-4000-8000-000000000001',
        organization_id: ORG,
        parent_id: null,
        name: 'Food',
        slug: 'food',
        path: '90000000-0000-4000-8000-000000000001',
        depth: 1,
        sort_order: 0,
        image_file_id: null,
        platform_category_key: 'grocery',
        version: 2,
        created_at: now,
        updated_at: now,
        created_by: null,
        updated_by: null,
        deleted_at: null,
      }),
    );
    expect(category.snapshot()).toMatchObject({
      name: 'Food',
      depth: 1,
      version: 2,
      platformCategoryKey: 'grocery',
    });
    const collection = rowToCollection(
      CollectionRowSchema.parse({
        id: 'a0000000-0000-4000-8000-000000000001',
        organization_id: ORG,
        name: 'New',
        slug: 'new',
        description: null,
        visible_from: now,
        visible_until: null,
        sort_order: 0,
        is_featured: false,
        cover_file_id: null,
        version: 1,
        created_at: now,
        updated_at: now,
        created_by: null,
        updated_by: null,
        deleted_at: null,
        product_collection_items: [
          { product_id: '30000000-0000-4000-8000-000000000002', sort_order: 1 },
          { product_id: '30000000-0000-4000-8000-000000000001', sort_order: 0 },
        ],
      }),
    );
    expect(collection.snapshot().productIds).toEqual([
      '30000000-0000-4000-8000-000000000001',
      '30000000-0000-4000-8000-000000000002',
    ]);
    expect(collection.isVisibleAt(new Date('2026-05-01T00:00:00.000Z'))).toBe(true);
    const groups = importGroupsToJson([
      {
        ref: 'TEE',
        rowNumbers: [2],
        name: 'Tee',
        type: 'product',
        unit: 'pcs',
        description: null,
        tags: [],
        tax: { hsnSac: null, taxRateBasisPoints: 0, cessBasisPoints: 0, isTaxInclusive: false },
        status: 'active',
        categoryTrail: null,
        categoryId: null,
        hasVariants: false,
        optionAxes: [],
        variants: [
          {
            rowNumber: 2,
            sku: 'TEE',
            barcode: null,
            name: null,
            options: {},
            pricing: {
              currency: 'INR',
              mrp: null,
              selling: Money.of(100, 'INR'),
              cost: null,
              wholesaleTiers: [],
            },
            trackInventory: true,
            reorderLevel: null,
          },
        ],
      },
    ]);
    expect(groups[0]).toMatchObject({
      ref: 'TEE',
      variants: [{ rowNumber: 2, sellingMinor: 100, mrpMinor: null }],
    });
    expect(
      bulkPatchToJson({
        price: { field: 'selling', percent: 10 },
        categoryId: null,
        addTags: ['x'],
      }),
    ).toEqual({
      price: { field: 'selling', percent: '10', rounding: 'none' },
      tax: null,
      categoryId: null,
      setCategory: true,
      addTags: ['x'],
      removeTags: [],
      status: null,
    });
    expect(bulkPatchToJson({ status: 'draft' })).toMatchObject({
      price: null,
      setCategory: false,
      status: 'draft',
    });
    expect(filterToJson({ status: 'all', tag: 'tea' })).toMatchObject({
      status: 'all',
      tag: 'tea',
      type: null,
      categoryId: null,
    });
  });
});

describe('mapSupabaseError', () => {
  it('parses CODE: message, unique index names and SQLSTATEs', () => {
    expect(mapSupabaseError({ message: 'CATALOG_SKU_TAKEN: sku X' }).code).toBe(
      'CATALOG_SKU_TAKEN',
    );
    expect(mapSupabaseError({ message: 'FORBIDDEN: product.manage required' }).code).toBe(
      'FORBIDDEN',
    );
    expect(mapSupabaseError({ message: 'CONFLICT' }).code).toBe('CONFLICT');
    expect(
      mapSupabaseError({
        message: 'duplicate key',
        code: '23505',
        details: 'Key (organization_id, slug)=(a, b) violates products_organization_id_slug_key',
      }).code,
    ).toBe('CATALOG_SLUG_TAKEN');
    expect(
      mapSupabaseError({
        message:
          'duplicate key value violates unique constraint "product_variants_organization_id_barcode_idx"',
        code: '23505',
      }).code,
    ).toBe('CATALOG_BARCODE_TAKEN');
    expect(
      mapSupabaseError({
        message: 'duplicate key value violates unique constraint "other_idx"',
        code: '23505',
      }).code,
    ).toBe('CONFLICT');
    expect(mapSupabaseError({ message: 'permission denied', code: '42501' }).code).toBe(
      'FORBIDDEN',
    );
    expect(mapSupabaseError({ message: 'no jwt', code: '28000' }).code).toBe('UNAUTHENTICATED');
    expect(mapSupabaseError({ message: 'check violated', code: '23514' }).code).toBe(
      'VALIDATION_FAILED',
    );
    expect(mapSupabaseError({ message: 'boom', code: 'XX000' })).toMatchObject({
      code: 'UNEXPECTED',
      details: { message: 'boom', code: 'XX000' },
    });
  });
});

describe('SupabaseProductRepository', () => {
  it('persists through catalog_save_product with version and changed fields, dropping in-process events', async () => {
    const product = aProduct();
    const { client, calls } = fakeClient(() => ({ data: productRow(product, 2) }));
    const repo = new SupabaseProductRepository(client);
    const inserted = unwrapOrThrow(
      await repo.insert(product, { idempotencyKey: 'k', correlationId: 'c' }),
    );
    expect(inserted.version).toBe(2);
    expect(calls[0]).toMatchObject({ kind: 'rpc', target: 'catalog_save_product' });
    expect(calls[0]?.args).toMatchObject({
      p_expected_version: null,
      p_changed_fields: [],
      p_correlation_id: 'c',
      p_idempotency_key: 'k',
    });
    unwrapOrThrow(
      product.updateDetails(
        aDetails({ name: 'Ginger Chai', tags: ['ginger'] }),
        undefined,
        aMeta(),
      ),
    );
    unwrapOrThrow(await repo.save(product));
    expect(calls[1]?.args).toMatchObject({
      p_expected_version: 2,
      p_changed_fields: ['name', 'tags'],
      p_idempotency_key: null,
    });
    expect(product.pullEvents()).toEqual([]);
    expect(product.version).toBe(2);
    expect((calls[1]?.args as { p_product: { slug: string } }).p_product.slug).toBe('masala-chai');
  });

  it('maps RPC failures, missing rows and malformed rows to domain errors', async () => {
    const product = aProduct();
    const failing = fakeClient(() => ({
      data: null,
      error: { message: 'CATALOG_SLUG_TAKEN: masala-chai' },
    }));
    const slug = await new SupabaseProductRepository(failing.client).insert(product);
    expect(!slug.ok && slug.error.code).toBe('CATALOG_SLUG_TAKEN');
    const empty = fakeClient(() => ({ data: null }));
    const missing = await new SupabaseProductRepository(empty.client).save(product);
    expect(!missing.ok && missing.error.code).toBe('CATALOG_PRODUCT_NOT_FOUND');
    const garbage = fakeClient(() => ({ data: { id: 'nope' } }));
    const shape = await new SupabaseProductRepository(garbage.client).findById(ORG, product.id);
    expect(!shape.ok && shape.error.code).toBe('ROW_SHAPE_INVALID');
    const conflict = fakeClient(() => ({
      data: null,
      error: { message: 'CONFLICT: version 1 expected 3' },
    }));
    const stale = await new SupabaseProductRepository(conflict.client).save(product);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
  });

  it('reads by id and ids with the embedded select, scoped to the organization', async () => {
    const product = aProduct();
    const { client, calls } = fakeClient((call) => ({
      data: call.ops.some((o) => o.op === 'maybeSingle')
        ? productRow(product)
        : [productRow(product)],
    }));
    const repo = new SupabaseProductRepository(client);
    const found = unwrapOrThrow(await repo.findById(ORG, product.id));
    expect(found?.id).toBe(product.id);
    expect(calls[0]).toMatchObject({ kind: 'from', target: 'products' });
    expect(calls[0]?.ops).toEqual([
      { op: 'select', args: ['*, product_variants(*), product_media(*)'] },
      { op: 'eq', args: ['organization_id', ORG] },
      { op: 'eq', args: ['id', product.id] },
      { op: 'maybeSingle', args: [] },
    ]);
    const many = unwrapOrThrow(await repo.findByIds(ORG, [product.id]));
    expect(many).toHaveLength(1);
    expect(calls[1]?.ops).toEqual(
      expect.arrayContaining([
        { op: 'in', args: ['id', [product.id]] },
        { op: 'is', args: ['deleted_at', null] },
      ]),
    );
    expect(unwrapOrThrow(await repo.findByIds(ORG, []))).toEqual([]);
    const none = fakeClient(() => ({ data: null }));
    expect(
      unwrapOrThrow(await new SupabaseProductRepository(none.client).findById(OTHER, product.id)),
    ).toBeNull();
  });

  it('answers slug availability, counts, lists with keyset cursors and freezes snapshots', async () => {
    const product = aProduct();
    const { client, calls } = fakeClient((call) => {
      if (call.target === 'catalog_count_products') return { data: 7 };
      if (call.target === 'catalog_list_products')
        return {
          data: [
            productRow(product),
            productRow(
              aProduct({
                id: '30000000-0000-4000-8000-000000000002' as never,
                details: { slug: 'second' },
                variants: [aVariantDraft({ sku: 'B' })],
              }),
            ),
          ],
        };
      if (call.target === 'catalog_snapshots') {
        return {
          data: [
            {
              productId: product.id,
              variantId: product.defaultVariant?.id,
              type: 'product',
              name: 'Masala Chai',
              variantName: null,
              sku: 'CHAI-250',
              barcode: null,
              hsnSac: '0902',
              unit: 'pcs',
              taxRateBasisPoints: 500,
              cessBasisPoints: 0,
              isTaxInclusive: false,
              currency: 'INR',
              sellingMinor: 10000,
              mrpMinor: 12000,
              costMinor: null,
              wholesaleTiers: [{ minQty: 5, priceMinor: 9000 }],
              categoryId: null,
              categoryPath: 'Food > Tea',
            },
          ],
        };
      }
      return { data: [{ id: product.id }] };
    });
    const repo = new SupabaseProductRepository(client);
    expect(unwrapOrThrow(await repo.slugExists(ORG, 'masala-chai', product.id))).toBe(true);
    expect(calls[0]?.ops).toEqual(
      expect.arrayContaining([
        { op: 'eq', args: ['slug', 'masala-chai'] },
        { op: 'neq', args: ['id', product.id] },
        { op: 'limit', args: [1] },
      ]),
    );
    expect(unwrapOrThrow(await repo.count(ORG))).toBe(7);
    const page = unwrapOrThrow(
      await repo.list({
        organizationId: ORG,
        filter: { status: 'all', text: 'chai' },
        sort: 'name',
        page: { limit: 1 },
      }),
    );
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).not.toBeNull();
    expect(calls[2]?.args).toMatchObject({
      p_org: ORG,
      p_sort: 'name',
      p_limit: 2,
      p_cursor: null,
      p_filter: { status: 'all', text: 'chai' },
    });
    unwrapOrThrow(
      await repo.list({
        organizationId: ORG,
        filter: {},
        sort: 'newest',
        page: { limit: 1, cursor: page.nextCursor ?? '' },
      }),
    );
    // the raw name: the SQL function lowers it with the same lower() it sorts by
    expect(calls[3]?.args).toMatchObject({ p_cursor: { key: 'Masala Chai', id: product.id } });
    const bad = await repo.list({
      organizationId: ORG,
      filter: {},
      sort: 'newest',
      page: { limit: 1, cursor: '!!' },
    });
    expect(!bad.ok && bad.error.code).toBe('VALIDATION_FAILED');
    const snapshots = unwrapOrThrow(
      await repo.snapshots(ORG, [product.defaultVariant?.id ?? ('' as never)]),
    );
    expect(snapshots[0]?.props).toMatchObject({ categoryPath: 'Food > Tea', sku: 'CHAI-250' });
    expect(snapshots[0]?.props.wholesaleTiers[0]?.price.equals(Money.of(9000, 'INR'))).toBe(true);
    expect(unwrapOrThrow(await repo.snapshots(ORG, []))).toEqual([]);
  });

  it('delegates publish flags, imports and bulk edits to their SQL functions', async () => {
    const product = aProduct();
    unwrapOrThrow(product.publish(true, aMeta()));
    const { client, calls } = fakeClient((call) => {
      if (call.target === 'catalog_set_published') return { data: productRow(product, 2) };
      if (call.target === 'catalog_import')
        return {
          data: [
            {
              rowNumber: 2,
              sku: 'A',
              action: 'create',
              productId: product.id,
              variantId: null,
              issues: [],
            },
          ],
        };
      return { data: [{ productId: product.id, status: 'skipped', reason: 'NO_CHANGE' }] };
    });
    const repo = new SupabaseProductRepository(client);
    const published = unwrapOrThrow(await repo.setPublished(product, { correlationId: 'c' }));
    expect(published.version).toBe(2);
    expect(calls[0]?.args).toEqual({
      p_product_id: product.id,
      p_published: true,
      p_featured: true,
      p_correlation_id: 'c',
    });
    expect(product.pullEvents()).toEqual([]);
    const imported = unwrapOrThrow(
      await repo.importProducts(ORG, [], 'preview', {
        actorId: null,
        now: new Date(),
        correlationId: 'x',
      }),
    );
    expect(imported[0]).toMatchObject({ action: 'create', productId: product.id });
    expect(calls[1]?.args).toMatchObject({
      p_org: ORG,
      p_rows: [],
      p_mode: 'preview',
      p_correlation_id: 'x',
    });
    const outcomes = unwrapOrThrow(
      await repo.bulkEdit(ORG, [product.id], { status: 'draft' }, aMeta()),
    );
    expect(outcomes).toEqual([{ productId: product.id, status: 'skipped', reason: 'NO_CHANGE' }]);
    expect(calls[2]?.args).toMatchObject({
      p_ids: [product.id],
      p_patch: { status: 'draft' },
      p_correlation_id: 'corr-fixture',
    });
  });
});

describe('SupabaseCategoryRepository and SupabaseCollectionRepository', () => {
  const now = '2026-04-01T09:00:00.000Z';
  const categoryRow = {
    id: '90000000-0000-4000-8000-000000000001',
    organization_id: ORG,
    parent_id: null,
    name: 'Food',
    slug: 'food',
    path: '90000000-0000-4000-8000-000000000001',
    depth: 1,
    sort_order: 0,
    image_file_id: null,
    platform_category_key: null,
    version: 1,
    created_at: now,
    updated_at: now,
    created_by: null,
    updated_by: null,
    deleted_at: null,
  };

  it('writes single rows under RLS and routes subtree operations to SQL functions', async () => {
    const { client, calls } = fakeClient((call) => {
      if (call.target === 'catalog_delete_category')
        return { data: { deletedCategories: 2, reassignedProducts: 3 } };
      if (call.ops.some((o) => o.op === 'limit')) return { data: [] };
      if (call.ops.some((o) => o.op === 'order')) return { data: [categoryRow] };
      return { data: categoryRow };
    });
    const repo = new SupabaseCategoryRepository(client);
    const category = Category.rehydrate(
      rowToCategory(CategoryRowSchema.parse(categoryRow)).snapshot(),
    );
    expect(unwrapOrThrow(await repo.insert(category)).snapshot().name).toBe('Food');
    expect(calls[0]).toMatchObject({ kind: 'from', target: 'product_categories' });
    expect(calls[0]?.ops[0]).toMatchObject({
      op: 'insert',
      args: [expect.objectContaining({ slug: 'food', depth: 1 })],
    });
    unwrapOrThrow(await repo.save(category));
    expect(calls[1]?.ops).toEqual(
      expect.arrayContaining([
        { op: 'eq', args: ['version', 1] },
        { op: 'eq', args: ['organization_id', ORG] },
      ]),
    );
    expect(unwrapOrThrow(await repo.findById(ORG, category.id))?.id).toBe(category.id);
    expect(unwrapOrThrow(await repo.listAll(ORG))).toHaveLength(1);
    expect(calls[3]?.ops).toEqual(
      expect.arrayContaining([
        { op: 'is', args: ['deleted_at', null] },
        { op: 'order', args: ['path'] },
      ]),
    );
    expect(unwrapOrThrow(await repo.slugExists(ORG, null, 'food'))).toBe(false);
    expect(calls[4]?.ops).toEqual(
      expect.arrayContaining([{ op: 'is', args: ['parent_id', null] }]),
    );
    expect(unwrapOrThrow(await repo.slugExists(ORG, category.id, 'x', category.id))).toBe(false);
    expect(calls[5]?.ops).toEqual(
      expect.arrayContaining([
        { op: 'eq', args: ['parent_id', category.id] },
        { op: 'neq', args: ['id', category.id] },
      ]),
    );
    expect(unwrapOrThrow(await repo.move(ORG, category.id, null)).id).toBe(category.id);
    expect(calls[6]).toMatchObject({
      kind: 'rpc',
      target: 'catalog_move_category',
      args: { p_org: ORG, p_id: category.id, p_new_parent: null },
    });
    expect(unwrapOrThrow(await repo.remove(ORG, category.id, null))).toEqual({
      deletedCategories: 2,
      reassignedProducts: 3,
    });
    const conflict = fakeClient(() => ({ data: null }));
    const stale = await new SupabaseCategoryRepository(conflict.client).save(category);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
  });

  it('saves collections through catalog_save_collection and lists by visibility', async () => {
    const collection = unwrapOrThrow(
      Collection.create({
        id: 'a0000000-0000-4000-8000-000000000001' as never,
        organizationId: ORG,
        name: 'New',
        slug: null,
        description: null,
        visibleFrom: null,
        visibleUntil: null,
        sortOrder: 0,
        isFeatured: false,
        coverFileId: null,
        productIds: ['30000000-0000-4000-8000-000000000001' as never],
        actorId: null,
        now: new Date(now),
      }),
    );
    const row = {
      id: collection.id,
      organization_id: ORG,
      name: 'New',
      slug: 'new',
      description: null,
      visible_from: null,
      visible_until: null,
      sort_order: 0,
      is_featured: false,
      cover_file_id: null,
      version: 1,
      created_at: now,
      updated_at: now,
      created_by: null,
      updated_by: null,
      deleted_at: null,
      product_collection_items: [
        { product_id: '30000000-0000-4000-8000-000000000001', sort_order: 0 },
      ],
    };
    const { client, calls } = fakeClient((call) => {
      if (call.ops.some((o) => o.op === 'limit')) return { data: [{ id: collection.id }] };
      if (call.ops.some((o) => o.op === 'order')) return { data: [row] };
      return { data: row };
    });
    const repo = new SupabaseCollectionRepository(client);
    expect(unwrapOrThrow(await repo.insert(collection)).snapshot().slug).toBe('new');
    expect(calls[0]).toMatchObject({
      kind: 'rpc',
      target: 'catalog_save_collection',
      args: { p_expected_version: null },
    });
    expect(
      (calls[0]?.args as { p_collection: { productIds: string[] } }).p_collection.productIds,
    ).toEqual(['30000000-0000-4000-8000-000000000001']);
    unwrapOrThrow(await repo.save(collection));
    expect(calls[1]?.args).toMatchObject({ p_expected_version: 1 });
    expect(unwrapOrThrow(await repo.findById(ORG, collection.id))?.id).toBe(collection.id);
    expect(calls[2]?.ops[0]).toEqual({
      op: 'select',
      args: ['*, product_collection_items(product_id, sort_order)'],
    });
    const visible = unwrapOrThrow(await repo.list(ORG, { visibleAt: new Date(now) }));
    expect(visible).toHaveLength(1);
    expect(calls[3]?.ops).toEqual(
      expect.arrayContaining([
        { op: 'or', args: [`visible_from.is.null,visible_from.lte.${now}`] },
        { op: 'or', args: [`visible_until.is.null,visible_until.gt.${now}`] },
        { op: 'order', args: ['sort_order'] },
      ]),
    );
    unwrapOrThrow(await repo.list(ORG));
    expect(calls[4]?.ops.some((o) => o.op === 'or')).toBe(false);
    expect(unwrapOrThrow(await repo.slugExists(ORG, 'new'))).toBe(true);
    const missing = fakeClient(() => ({ data: null }));
    const gone = await new SupabaseCollectionRepository(missing.client).save(collection);
    expect(!gone.ok && gone.error.code).toBe('CATALOG_COLLECTION_NOT_FOUND');
  });
});

describe('SupabaseProductSearch', () => {
  it('searches and looks up through RPC, short-circuiting blank input', async () => {
    const hit = {
      productId: '30000000-0000-4000-8000-000000000001',
      variantId: '60000000-0000-4000-8000-000000000001',
      name: 'Masala Chai',
      variantName: null,
      sku: 'CHAI-250',
      barcode: null,
      unit: 'pcs',
      currency: 'INR',
      sellingMinor: 10000,
      primaryImageFileId: null,
      score: 1.4,
    };
    const { client, calls } = fakeClient((call) =>
      call.target === 'catalog_search' ? { data: [hit] } : { data: null },
    );
    const search = new SupabaseProductSearch(client);
    const hits = unwrapOrThrow(
      await search.search(ORG, ' chai ', { limit: 5, includeDraft: true }),
    );
    expect(hits[0]).toMatchObject({ sku: 'CHAI-250', score: 1 });
    expect(hits[0]?.sellingPrice.equals(Money.of(10000, 'INR'))).toBe(true);
    expect(calls[0]?.args).toEqual({
      p_org: ORG,
      p_query: 'chai',
      p_limit: 5,
      p_include_draft: true,
    });
    expect(unwrapOrThrow(await search.search(ORG, '  ', { limit: 5 }))).toEqual([]);
    expect(unwrapOrThrow(await search.lookup(ORG, '890'))).toBeNull();
    expect(calls[1]?.args).toEqual({ p_org: ORG, p_code: '890' });
    expect(unwrapOrThrow(await search.lookup(ORG, ' '))).toBeNull();
    expect(calls).toHaveLength(2);
  });
});

describe('real supabase-js client', () => {
  it('wires every adapter to a real client without touching the network', () => {
    const real = createClient('http://127.0.0.1:54321', 'anon-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    // every step the adapters chain exists on the real builders (nothing is sent until awaited)
    const like = asCatalogClientLike(real);
    const table = like.from(PRODUCTS_TABLE);
    for (const start of [table.select('*'), table.insert({}), table.update({})]) {
      expect(typeof start.then).toBe('function');
    }
    const chain = table
      .select('*')
      .eq('organization_id', ORG)
      .neq('id', ORG)
      .in('id', [ORG])
      .is('deleted_at', null)
      .or('visible_from.is.null')
      .order('name')
      .limit(1);
    expect(typeof chain.then).toBe('function');
    expect(typeof chain.maybeSingle().then).toBe('function');
    expect(typeof like.rpc('catalog_search', {}).then).toBe('function');
    const module = createSupabaseCatalog({
      client: real,
      ids: new SequentialIdGenerator(),
      entitlements: unlimitedEntitlements,
    });
    expect(module.deps.products).toBeInstanceOf(SupabaseProductRepository);
    expect(module.deps.categories).toBeInstanceOf(SupabaseCategoryRepository);
    expect(module.deps.collections).toBeInstanceOf(SupabaseCollectionRepository);
    expect(module.deps.search).toBeInstanceOf(SupabaseProductSearch);
  });
});
