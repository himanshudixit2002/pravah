import { unwrapOrThrow } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import { createCatalogTestKit, type CatalogTestKit } from '../infrastructure/test-kit';

let kit: CatalogTestKit;

beforeEach(() => {
  kit = createCatalogTestKit();
});

const HEADER =
  'sku,name,product_ref,type,unit,category,hsn_sac,tax_rate,mrp,selling_price,barcode,tags,options,status';

describe('ImportProducts', () => {
  it('previews creates, updates and errors without writing', async () => {
    await kit.seedCategory('Tea');
    const existing = await kit.seedProduct();
    const csv = [
      HEADER,
      'CHAI-250,Masala Chai,,product,pcs,Tea,0902,5,130,110,,tea,,active',
      'TEE-S,Cotton Tee,TEE,product,pcs,,,12,,499,,,Size=S,active',
      'TEE-M,Cotton Tee,TEE,product,pcs,,,12,,499,,,Size=M,active',
      ',Missing sku,,,,,,,,10,,,,',
      'LOST,Lost,,product,pcs,Nope,,,,10,,,,',
    ].join('\n');
    const preview = unwrapOrThrow(
      await kit.importProducts.execute({ content: csv, mode: 'preview' }, kit.ownerA),
    );
    expect(preview).toMatchObject({
      mode: 'preview',
      committed: false,
      totalRows: 5,
      creates: 2,
      updates: 1,
      errors: 2,
    });
    expect(preview.rows.map((r) => [r.rowNumber, r.action, r.sku])).toEqual([
      [2, 'update', 'CHAI-250'],
      [3, 'create', 'TEE-S'],
      [4, 'create', 'TEE-M'],
      [5, 'error', null],
      [6, 'error', 'LOST'],
    ]);
    expect(preview.rows[0]?.productId).toBe(existing.id);
    expect(preview.rows[4]?.issues.map((i) => i.code)).toEqual(['UNKNOWN_CATEGORY']);
    expect(preview.columns.map((c) => c.key)).toContain('selling_price');
    expect(unwrapOrThrow(await kit.deps.products.count(existing.organizationId as never))).toBe(1);
    expect(kit.harness.bus.published).toEqual([]);
  });

  it('refuses to commit with errors, enforces the product limit, then writes and emits events', async () => {
    const category = await kit.seedCategory('Tea');
    const existing = await kit.seedProduct();
    const broken = [HEADER, ',Missing,,,,,,,,10,,,,'].join('\n');
    const refused = await kit.importProducts.execute(
      { content: broken, mode: 'commit' },
      kit.ownerA,
    );
    expect(!refused.ok && refused.error).toMatchObject({
      code: 'CATALOG_IMPORT_INVALID',
      details: { errors: 1 },
    });
    const csv = [
      HEADER,
      'CHAI-250,Masala Chai,,product,pcs,Tea,0902,5,130,110,890,tea|hot,,active',
      'TEE-S,Cotton Tee,TEE,product,pcs,,,12,,499,,,Size=S,active',
      'TEE-M,Cotton Tee,TEE,product,pcs,,,12,,499,,,Size=M,draft',
      'MUG,Mug,,product,pcs,,,18,,199,,,,active',
    ].join('\n');
    kit.entitlements.setLimit('products', 2, 1);
    const limited = await kit.importProducts.execute({ content: csv, mode: 'commit' }, kit.ownerA);
    expect(!limited.ok && limited.error.code).toBe('LIMIT_EXCEEDED');
    kit.entitlements.setLimit('products', 3, 1);
    const committed = unwrapOrThrow(
      await kit.importProducts.execute({ content: csv, mode: 'commit' }, kit.ownerA),
    );
    expect(committed).toMatchObject({ committed: true, creates: 3, updates: 1, errors: 0 });
    const chai = unwrapOrThrow(
      await kit.getProduct.execute({ productId: existing.id }, kit.ownerA),
    );
    expect(chai).toMatchObject({ categoryId: category.id, tags: ['tea', 'hot'], version: 2 });
    expect(chai.variants[0]?.pricing).toMatchObject({
      selling: { amount: '11000' },
      mrp: { amount: '13000' },
    });
    expect(chai.variants[0]?.barcode).toBe('890');
    const tee = committed.rows.find((r) => r.sku === 'TEE-S');
    const teeDto = unwrapOrThrow(
      await kit.getProduct.execute({ productId: tee?.productId ?? '' }, kit.ownerA),
    );
    expect(teeDto).toMatchObject({
      name: 'Cotton Tee',
      hasVariants: true,
      optionAxes: [{ name: 'Size', values: ['S', 'M'] }],
      status: 'active',
    });
    expect(teeDto.variants.map((v) => v.sku)).toEqual(['TEE-S', 'TEE-M']);
    expect(kit.harness.bus.published.map((e) => e.name)).toEqual([
      'ProductUpdated',
      'ProductUpdated',
    ]);
    const again = unwrapOrThrow(
      await kit.importProducts.execute({ content: csv, mode: 'preview' }, kit.ownerA),
    );
    expect(again).toMatchObject({ creates: 0, updates: 4 });
  });

  it('adds variants to an existing product and reports SKU conflicts across products', async () => {
    const tee = await kit.seedProduct({
      name: 'Cotton Tee',
      hasVariants: true,
      optionAxes: [{ name: 'Size', values: ['S'] }],
      variants: [
        {
          sku: 'TEE-S',
          options: { Size: 'S' },
          pricing: { selling: { amount: '49900', currency: 'INR' } },
        },
      ],
    });
    await kit.seedProduct({
      name: 'Mug',
      variants: [{ sku: 'MUG', pricing: { selling: { amount: '100', currency: 'INR' } } }],
    });
    const csv = [
      HEADER,
      'TEE-S,Cotton Tee,TEE,product,pcs,,,12,,450,,,Size=S,active',
      'TEE-L,Cotton Tee,TEE,product,pcs,,,12,,450,,,Size=L,active',
      'MUG,Cotton Tee,TEE,product,pcs,,,12,,450,,,Size=XL,active',
    ].join('\n');
    const preview = unwrapOrThrow(
      await kit.importProducts.execute({ content: csv, mode: 'preview' }, kit.ownerA),
    );
    expect(preview.rows.map((r) => [r.sku, r.action, r.issues[0]?.code ?? null])).toEqual([
      ['TEE-S', 'error', 'SKU_IN_OTHER_PRODUCT'],
      ['TEE-L', 'error', 'SKU_IN_OTHER_PRODUCT'],
      ['MUG', 'error', 'SKU_IN_OTHER_PRODUCT'],
    ]);
    const good = [
      HEADER,
      'TEE-S,Cotton Tee,TEE,product,pcs,,,12,,450,,,Size=S,active',
      'TEE-L,Cotton Tee,TEE,product,pcs,,,12,,450,,,Size=L,active',
    ].join('\n');
    const committed = unwrapOrThrow(
      await kit.importProducts.execute({ content: good, mode: 'commit' }, kit.ownerA),
    );
    expect(committed.rows.map((r) => [r.sku, r.action])).toEqual([
      ['TEE-S', 'update'],
      ['TEE-L', 'create'],
    ]);
    const dto = unwrapOrThrow(await kit.getProduct.execute({ productId: tee.id }, kit.ownerA));
    expect(dto.optionAxes).toEqual([{ name: 'Size', values: ['S', 'L'] }]);
    expect(dto.variants.filter((v) => v.isActive).map((v) => v.sku)).toEqual(['TEE-S', 'TEE-L']);
    expect(dto.variants[0]?.id).toBe(tee.variants[0]?.id);
    const plainRow = [HEADER, 'TEE-S,Cotton Tee,,product,pcs,,,12,,450,,,,active'].join('\n');
    const needsOptions = unwrapOrThrow(
      await kit.importProducts.execute({ content: plainRow, mode: 'preview' }, kit.ownerA),
    );
    expect(needsOptions.rows[0]?.issues[0]?.code).toBe('OPTIONS_REQUIRED');
  });

  it('keeps the wholesale tiers of updated variants (the CSV has no tier column)', async () => {
    const tiered = await kit.seedProduct({
      name: 'Tiered Tea',
      variants: [
        {
          sku: 'TIER-1',
          pricing: {
            selling: { amount: '30000', currency: 'INR' },
            mrp: { amount: '50000', currency: 'INR' },
            wholesaleTiers: [{ minQuantity: 10, price: { amount: '45000', currency: 'INR' } }],
          },
        },
      ],
    });
    const repriced = [HEADER, 'TIER-1,Tiered Tea,,product,pcs,,0902,5,600,320,,,,active'].join(
      '\n',
    );
    const committed = unwrapOrThrow(
      await kit.importProducts.execute({ content: repriced, mode: 'commit' }, kit.ownerA),
    );
    expect(committed).toMatchObject({ updates: 1, errors: 0 });
    const after = unwrapOrThrow(await kit.getProduct.execute({ productId: tiered.id }, kit.ownerA));
    expect(after.variants[0]?.pricing).toMatchObject({
      selling: { amount: '32000' },
      mrp: { amount: '60000' },
      wholesaleTiers: [{ minQuantity: 10, price: { amount: '45000', currency: 'INR' } }],
    });
    const belowTier = [HEADER, 'TIER-1,Tiered Tea,,product,pcs,,0902,5,400,320,,,,active'].join(
      '\n',
    );
    const refused = unwrapOrThrow(
      await kit.importProducts.execute({ content: belowTier, mode: 'commit' }, kit.ownerA),
    );
    expect(refused.rows[0]).toMatchObject({
      action: 'error',
      issues: [{ code: 'CATALOG_SELLING_ABOVE_MRP' }],
    });
    const unchanged = unwrapOrThrow(
      await kit.getProduct.execute({ productId: tiered.id }, kit.ownerA),
    );
    expect(unchanged.variants[0]?.pricing.mrp?.amount).toBe('60000');
    // kept tiers are priced in the stored currency: a row switching currency cannot reuse them
    const usd = [
      `${HEADER},currency`,
      'TIER-1,Tiered Tea,,product,pcs,,0902,5,,320,,,,active,USD',
    ].join('\n');
    const switched = unwrapOrThrow(
      await kit.importProducts.execute({ content: usd, mode: 'commit' }, kit.ownerA),
    );
    expect(switched.rows[0]).toMatchObject({
      action: 'error',
      issues: [{ code: 'CATALOG_INVALID_PRICING' }],
    });
  });

  it('keeps the default variant when the file lists another variant first', async () => {
    const tee = await kit.seedProduct({
      name: 'Cotton Tee',
      hasVariants: true,
      optionAxes: [{ name: 'Size', values: ['S', 'M'] }],
      variants: [
        {
          sku: 'TEE-S',
          options: { Size: 'S' },
          isDefault: true,
          pricing: { selling: { amount: '49900', currency: 'INR' } },
        },
        {
          sku: 'TEE-M',
          options: { Size: 'M' },
          pricing: { selling: { amount: '49900', currency: 'INR' } },
        },
      ],
    });
    const csv = [
      HEADER,
      'TEE-M,Cotton Tee,TEE,product,pcs,,,12,,450,,,Size=M,active',
      'TEE-S,Cotton Tee,TEE,product,pcs,,,12,,450,,,Size=S,active',
    ].join('\n');
    const committed = unwrapOrThrow(
      await kit.importProducts.execute({ content: csv, mode: 'commit' }, kit.ownerA),
    );
    expect(committed).toMatchObject({ updates: 2, errors: 0 });
    const dto = unwrapOrThrow(await kit.getProduct.execute({ productId: tee.id }, kit.ownerA));
    expect(dto.variants.map((v) => [v.sku, v.isDefault, v.pricing.selling.amount])).toEqual([
      ['TEE-S', true, '45000'],
      ['TEE-M', false, '45000'],
    ]);
  });

  it('rejects unsupported formats, oversized files and callers without permission', async () => {
    const xlsx = await kit.importProducts.execute(
      { content: 'x', format: 'xlsx', mode: 'preview' },
      kit.ownerA,
    );
    expect(!xlsx.ok && xlsx.error.code).toBe('CATALOG_UNSUPPORTED_FORMAT');
    const rows = Array.from({ length: 2001 }, (_, i) => `S${i},Name ${i},,,,,,,,10,,,,`);
    const big = await kit.importProducts.execute(
      { content: [HEADER, ...rows].join('\n'), mode: 'preview' },
      kit.ownerA,
    );
    expect(!big.ok && big.error.code).toBe('CATALOG_IMPORT_TOO_LARGE');
    const viewer = await kit.importProducts.execute(
      { content: HEADER, mode: 'preview' },
      kit.context({ permissions: ['product.view'] }),
    );
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
    const malformed = await kit.importProducts.execute(
      { content: 'sku,name\n"oops', mode: 'preview' },
      kit.ownerA,
    );
    expect(!malformed.ok && malformed.error.code).toBe('CATALOG_MALFORMED_SPREADSHEET');
    const empty = unwrapOrThrow(
      await kit.importProducts.execute({ content: '', mode: 'commit' }, kit.ownerA),
    );
    expect(empty).toMatchObject({ totalRows: 0, creates: 0, committed: true });
  });
});

describe('ExportProducts', () => {
  it('writes one row per active variant that re-imports cleanly', async () => {
    const tea = await kit.seedCategory('Tea');
    await kit.seedProduct({
      categoryId: tea.id,
      tags: ['tea'],
      variants: [
        {
          sku: 'CHAI-250',
          barcode: '890',
          pricing: {
            selling: { amount: '10000', currency: 'INR' },
            mrp: { amount: '12000', currency: 'INR' },
          },
        },
      ],
    });
    await kit.seedProduct({
      name: 'Cotton Tee',
      hasVariants: true,
      optionAxes: [{ name: 'Size', values: ['S', 'M'] }],
      variants: [
        {
          sku: 'TEE-S',
          options: { Size: 'S' },
          pricing: { selling: { amount: '49900', currency: 'INR' } },
        },
        {
          sku: 'TEE-M',
          options: { Size: 'M' },
          pricing: { selling: { amount: '49900', currency: 'INR' } },
        },
      ],
    });
    const draft = await kit.seedProduct({
      name: 'Draft',
      status: 'draft',
      variants: [{ sku: 'DRAFT', pricing: { selling: { amount: '1', currency: 'INR' } } }],
    });
    const out = unwrapOrThrow(
      await kit.exportProducts.execute({}, kit.context({ permissions: ['product.view'] })),
    );
    expect(out).toMatchObject({
      format: 'csv',
      contentType: 'text/csv',
      filename: 'products-2026-04-01.csv',
      rowCount: 4,
    });
    const lines = out.content.trim().split('\r\n');
    expect(lines[0]).toBe(
      'sku,name,product_ref,type,unit,category,hsn_sac,tax_rate,cess,tax_inclusive,mrp,selling_price,cost_price,currency,barcode,tags,description,track_inventory,reorder_level,options,variant_name,status',
    );
    expect(lines).toContain(
      'CHAI-250,Masala Chai,masala-chai,product,pcs,Tea,0902,5,0,no,120.00,100.00,,INR,890,tea,,yes,,,,active',
    );
    expect(lines.find((l) => l.startsWith('TEE-M'))).toContain(',Size=M,M,active');
    const active = unwrapOrThrow(
      await kit.exportProducts.execute({ filter: { status: 'active' } }, kit.ownerA),
    );
    expect(active.rowCount).toBe(3);
    expect(active.content).not.toContain(draft.slug);
    const reimport = unwrapOrThrow(
      await kit.importProducts.execute({ content: out.content, mode: 'preview' }, kit.ownerA),
    );
    expect(reimport).toMatchObject({ creates: 0, updates: 4, errors: 0 });
    const xlsx = await kit.exportProducts.execute({ format: 'xlsx' }, kit.ownerA);
    expect(!xlsx.ok && xlsx.error.code).toBe('CATALOG_UNSUPPORTED_FORMAT');
    const forbidden = await kit.exportProducts.execute({}, kit.context({ permissions: [] }));
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
  });
});

describe('BulkEdit', () => {
  it('applies a patch to a selection and reports per-product outcomes', async () => {
    const tea = await kit.seedCategory('Tea');
    const chai = await kit.seedProduct({ tags: ['tea'] });
    const tight = await kit.seedProduct({
      name: 'Tight',
      variants: [
        {
          sku: 'TIGHT',
          pricing: {
            selling: { amount: '100', currency: 'INR' },
            mrp: { amount: '100', currency: 'INR' },
          },
        },
      ],
    });
    const result = unwrapOrThrow(
      await kit.bulkEdit.execute(
        {
          productIds: [chai.id, tight.id, tight.id, '30000000-0000-4000-8000-00000000dead'],
          patch: {
            price: { field: 'selling', percent: 10 },
            categoryId: tea.id,
            addTags: ['Sale'],
            tax: { taxRateBasisPoints: 1800 },
          },
        },
        kit.ownerA,
      ),
    );
    expect(result).toMatchObject({ updated: 1, skipped: 2 });
    expect(result.outcomes.map((o) => [o.status, o.reason])).toEqual([
      ['updated', null],
      ['skipped', 'CATALOG_SELLING_ABOVE_MRP'],
      ['skipped', 'CATALOG_PRODUCT_NOT_FOUND'],
    ]);
    const updated = unwrapOrThrow(await kit.getProduct.execute({ productId: chai.id }, kit.ownerA));
    expect(updated).toMatchObject({
      categoryId: tea.id,
      tags: ['tea', 'sale'],
      tax: { taxRateBasisPoints: 1800 },
      version: 2,
    });
    expect(updated.variants[0]?.pricing.selling.amount).toBe('11000');
    expect(kit.harness.bus.ofName('ProductUpdated').map((e) => e.payload.changedFields)).toEqual([
      ['pricing', 'tax', 'category', 'tags'],
    ]);
    const noChange = unwrapOrThrow(
      await kit.bulkEdit.execute(
        { productIds: [chai.id], patch: { addTags: ['sale'] } },
        kit.ownerA,
      ),
    );
    expect(noChange.outcomes[0]).toMatchObject({ status: 'skipped', reason: 'NO_CHANGE' });
    const empty = await kit.bulkEdit.execute({ productIds: [chai.id], patch: {} }, kit.ownerA);
    expect(!empty.ok && empty.error.code).toBe('CATALOG_EMPTY_PATCH');
    // an invalid tag refuses the whole request (catalog_bulk_edit does the same) and changes nothing
    const badTag = await kit.bulkEdit.execute(
      { productIds: [chai.id], patch: { addTags: ['ok', 'bad!'], status: 'draft' } },
      kit.ownerA,
    );
    expect(!badTag.ok && badTag.error.code).toBe('VALIDATION_FAILED');
    expect(
      unwrapOrThrow(await kit.getProduct.execute({ productId: chai.id }, kit.ownerA)),
    ).toMatchObject({ status: 'active', version: 2 });
    const badCategory = await kit.bulkEdit.execute(
      { productIds: [chai.id], patch: { categoryId: '90000000-0000-4000-8000-000000000009' } },
      kit.ownerA,
    );
    expect(!badCategory.ok && badCategory.error.code).toBe('CATALOG_CATEGORY_NOT_FOUND');
    const forbidden = await kit.bulkEdit.execute(
      { productIds: [chai.id], patch: { status: 'draft' } },
      kit.context({ permissions: ['product.view'] }),
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const tooMany = await kit.bulkEdit.execute(
      { productIds: Array.from({ length: 501 }, () => chai.id), patch: { status: 'draft' } },
      kit.ownerA,
    );
    expect(!tooMany.ok && tooMany.error.code).toBe('VALIDATION_FAILED');
    const statusChange = unwrapOrThrow(
      await kit.bulkEdit.execute(
        {
          productIds: [chai.id],
          patch: { status: 'draft', removeTags: ['sale'], categoryId: null },
        },
        kit.ownerA,
      ),
    );
    expect(statusChange.updated).toBe(1);
    expect(
      unwrapOrThrow(await kit.getProduct.execute({ productId: chai.id }, kit.ownerA)),
    ).toMatchObject({ status: 'draft', tags: ['tea'], categoryId: null });
  });
});
