import { describe, expect, it } from 'vitest';
import {
  IMPORT_COLUMNS,
  IMPORT_COLUMN_KEYS,
  formatOptions,
  groupImportRows,
  parseCategoryTrail,
  parseImportRecord,
  parseOptions,
  type ImportRow,
} from './import-spec';

const VALID: Record<string, string> = {
  sku: ' chai-250 ',
  name: 'Masala  Chai',
  type: 'product',
  unit: 'kg',
  category: 'Food > Tea',
  hsn_sac: '0902',
  tax_rate: '5',
  cess: '0.5',
  tax_inclusive: 'yes',
  mrp: '120',
  selling_price: '100.50',
  cost_price: '60',
  currency: 'inr',
  barcode: '890123',
  tags: 'Tea|gift',
  description: 'Strong tea',
  track_inventory: 'no',
  reorder_level: '2.5',
  options: '',
  variant_name: '',
  status: 'draft',
};

function parse(overrides: Record<string, string>, rowNumber = 2) {
  return parseImportRecord({ ...VALID, ...overrides }, rowNumber);
}

function codesOf(overrides: Record<string, string>): string[] {
  return parse(overrides).issues.map((i) => `${i.column ?? '-'}:${i.code}`);
}

describe('import columns', () => {
  it('documents every column with required flags', () => {
    expect(IMPORT_COLUMN_KEYS[0]).toBe('sku');
    expect(IMPORT_COLUMNS.filter((c) => c.required).map((c) => c.key)).toEqual([
      'sku',
      'name',
      'selling_price',
    ]);
  });

  it('parses options and category trails', () => {
    expect(parseOptions('Size=M|Color=Red')).toEqual({ Size: 'M', Color: 'Red' });
    expect(parseOptions('')).toEqual({});
    expect(parseOptions('Size')).toBeNull();
    expect(parseOptions('=M')).toBeNull();
    expect(parseOptions('Size=|Color=Red')).toBeNull();
    expect(parseOptions('Size=M|Size=L')).toBeNull();
    expect(
      formatOptions({ Size: 'M' }, [
        { name: 'Size', values: ['M'] },
        { name: 'Color', values: ['Red'] },
      ]),
    ).toBe('Size=M|Color=');
    expect(parseCategoryTrail(' Food > Tea ')).toEqual(['Food', 'Tea']);
    expect(parseCategoryTrail('')).toBeNull();
    expect(parseCategoryTrail(' > ')).toBeNull();
  });
});

describe('parseImportRecord', () => {
  it('parses a complete row into a variant with product facts', () => {
    const { row, issues } = parse({});
    expect(issues).toEqual([]);
    expect(row).toMatchObject({
      rowNumber: 2,
      sku: 'CHAI-250',
      barcode: '890123',
      name: null,
      options: {},
      productRef: 'CHAI-250',
      productName: 'Masala Chai',
      type: 'product',
      unit: 'kg',
      categoryTrail: ['Food', 'Tea'],
      description: 'Strong tea',
      tags: ['tea', 'gift'],
      tax: { hsnSac: '0902', taxRateBasisPoints: 500, cessBasisPoints: 50, isTaxInclusive: true },
      status: 'draft',
      trackInventory: false,
    });
    expect(row?.pricing.selling.toMajorString()).toBe('100.50');
    expect(row?.pricing.mrp?.toMajorString()).toBe('120.00');
    expect(row?.pricing.currency).toBe('INR');
    expect(row?.reorderLevel?.toString()).toBe('2.5 kg');
  });

  it('applies defaults for optional columns', () => {
    const { row } = parse({
      type: '',
      unit: '',
      tax_rate: '',
      cess: '',
      tax_inclusive: '',
      mrp: '',
      cost_price: '',
      currency: '',
      barcode: '',
      tags: '',
      description: '',
      track_inventory: '',
      reorder_level: '',
      status: '',
      category: '',
      product_ref: 'GROUP-1',
    });
    expect(row).toMatchObject({
      type: 'product',
      unit: 'pcs',
      tax: { hsnSac: '0902', taxRateBasisPoints: 0, cessBasisPoints: 0, isTaxInclusive: false },
      status: 'active',
      trackInventory: true,
      reorderLevel: null,
      barcode: null,
      tags: [],
      description: null,
      categoryTrail: null,
      productRef: 'GROUP-1',
    });
    expect(row?.pricing.mrp).toBeNull();
    expect(row?.pricing.cost).toBeNull();
  });

  it.each([
    [{ sku: '' }, ['sku:MISSING_REQUIRED']],
    [{ sku: 'x'.repeat(65) }, ['sku:INVALID_SKU']],
    [{ name: '' }, ['name:MISSING_REQUIRED']],
    [{ name: 'x'.repeat(201) }, ['name:INVALID_NAME']],
    [{ type: 'bundle' }, ['type:INVALID_TYPE']],
    [{ unit: 'tonne' }, ['unit:INVALID_UNIT']],
    [{ hsn_sac: '12' }, ['hsn_sac:INVALID_TAX']],
    [{ type: 'service', hsn_sac: '0902' }, ['hsn_sac:INVALID_TAX']],
    [{ tax_rate: 'abc' }, ['tax_rate:INVALID_PERCENT']],
    [{ tax_rate: '101' }, ['tax_rate:INVALID_PERCENT']],
    [{ cess: '-1' }, ['cess:INVALID_PERCENT']],
    [{ tax_inclusive: 'maybe' }, ['tax_inclusive:INVALID_BOOLEAN']],
    [{ mrp: 'free' }, ['mrp:INVALID_NUMBER']],
    [{ selling_price: '' }, ['selling_price:MISSING_REQUIRED']],
    [{ selling_price: 'ten' }, ['selling_price:INVALID_NUMBER']],
    [{ cost_price: 'x' }, ['cost_price:INVALID_NUMBER']],
    [{ selling_price: '130' }, ['selling_price:CATALOG_SELLING_ABOVE_MRP']],
    [{ selling_price: '-1', mrp: '' }, ['selling_price:INVALID_PRICING']],
    // 2^53 paise: no longer exact as a JSON number, refused at commit by validatePricing and SQL
    [
      { mrp: '', selling_price: '90071992547409.92', cost_price: '90071992547409.92' },
      ['selling_price:INVALID_PRICING', 'cost_price:INVALID_PRICING'],
    ],
    [{ mrp: '90071992547409.92', selling_price: '90071992547409.91' }, ['mrp:INVALID_PRICING']],
    [{ tags: 'ok|bad!' }, ['tags:INVALID_TAGS']],
    [{ track_inventory: 'sometimes' }, ['track_inventory:INVALID_BOOLEAN']],
    [{ reorder_level: 'few' }, ['reorder_level:INVALID_NUMBER']],
    [{ reorder_level: '-2' }, ['reorder_level:INVALID_NUMBER']],
    [{ options: 'Size' }, ['options:INVALID_OPTIONS']],
    [{ status: 'live' }, ['status:INVALID_STATUS']],
    [{ description: 'x'.repeat(20_001) }, ['description:INVALID_DESCRIPTION']],
    [
      { currency: 'XYZ' },
      ['mrp:INVALID_NUMBER', 'selling_price:INVALID_NUMBER', 'cost_price:INVALID_NUMBER'],
    ],
  ])('reports %j as %j', (overrides, expected) => {
    expect(codesOf(overrides)).toEqual(expected);
    expect(parse(overrides).row).toBeNull();
  });

  it('reports several problems on one row and keeps the row number', () => {
    const { row, issues } = parse({ sku: '', name: '', selling_price: '' }, 7);
    expect(row).toBeNull();
    expect(issues.map((i) => i.rowNumber)).toEqual([7, 7, 7]);
  });
});

describe('groupImportRows', () => {
  function rowOf(overrides: Record<string, string>, rowNumber: number): ImportRow {
    const { row } = parse(overrides, rowNumber);
    if (row === null) throw new Error(`row ${rowNumber} invalid`);
    return row;
  }

  it('groups variant rows by product_ref and derives the option axes', () => {
    const rows = [
      rowOf({ product_ref: 'TEE', sku: 'TEE-S', options: 'Size=S', variant_name: 'Small' }, 2),
      rowOf({ product_ref: 'TEE', sku: 'TEE-M', options: 'size=m' }, 3),
      rowOf({ sku: 'MUG', options: '' }, 4),
    ];
    const { groups, issues } = groupImportRows(rows);
    expect(issues).toEqual([]);
    expect(groups.map((g) => [g.ref, g.hasVariants, g.rowNumbers])).toEqual([
      ['TEE', true, [2, 3]],
      ['MUG', false, [4]],
    ]);
    expect(groups[0]?.optionAxes).toEqual([{ name: 'Size', values: ['S', 'm'] }]);
    expect(groups[0]?.variants.map((v) => [v.sku, v.name, v.options])).toEqual([
      ['TEE-S', 'Small', { Size: 'S' }],
      ['TEE-M', null, { Size: 'm' }],
    ]);
    expect(groups[0]?.categoryId).toBeNull();
    expect(groups[0]?.categoryTrail).toEqual(['Food', 'Tea']);
    const single = groupImportRows([rowOf({ sku: 'ONE', options: 'Size=M' }, 2)]);
    expect(single.groups[0]?.hasVariants).toBe(true);
  });

  it('drops duplicate SKUs (first wins) and inconsistent group members', () => {
    const rows = [
      rowOf({ sku: 'DUP' }, 2),
      rowOf({ sku: 'dup', name: 'Other' }, 3),
      rowOf({ product_ref: 'G', sku: 'G-1', options: 'Size=S' }, 4),
      rowOf({ product_ref: 'G', sku: 'G-2', options: 'Size=M', unit: 'pcs' }, 5),
    ];
    const { groups, issues } = groupImportRows(rows);
    expect(issues.map((i) => [i.rowNumber, i.code])).toEqual([
      [3, 'DUPLICATE_SKU'],
      [5, 'INCONSISTENT_GROUP'],
    ]);
    expect(groups.map((g) => g.variants.map((v) => v.sku))).toEqual([['DUP'], ['G-1']]);
  });

  it('rejects groups whose rows lack options or whose axes are invalid', () => {
    const missing = groupImportRows([
      rowOf({ product_ref: 'G', sku: 'G-1', options: 'Size=S' }, 2),
      rowOf({ product_ref: 'G', sku: 'G-2', options: '' }, 3),
    ]);
    expect(missing.groups).toEqual([]);
    expect(missing.issues.map((i) => i.code)).toEqual(['OPTIONS_REQUIRED']);
    const tooManyAxes = groupImportRows([rowOf({ sku: 'X', options: 'A=1|B=2|C=3|D=4' }, 2)]);
    expect(tooManyAxes.groups).toEqual([]);
    expect(tooManyAxes.issues.map((i) => i.code)).toEqual(['INVALID_OPTIONS']);
  });

  it('reports rows missing an axis or repeating a combination, so the preview shows them', () => {
    const { groups, issues } = groupImportRows([
      rowOf({ product_ref: 'TEE', sku: 'TEE-S-R', options: 'Size=S|Color=Red' }, 2),
      rowOf({ product_ref: 'TEE', sku: 'TEE-M', options: 'Size=M' }, 3),
      rowOf({ product_ref: 'TEE', sku: 'TEE-S-R2', options: 'size=s|color=RED' }, 4),
      rowOf({ product_ref: 'TEE', sku: 'TEE-M-R', options: 'Size=M|Color=Red' }, 5),
    ]);
    expect(issues.map((i) => [i.rowNumber, i.code])).toEqual([
      [3, 'INVALID_OPTIONS'],
      [4, 'DUPLICATE_OPTIONS'],
    ]);
    expect(groups[0]?.variants.map((v) => v.sku)).toEqual(['TEE-S-R', 'TEE-M-R']);
    const lone = groupImportRows([
      rowOf({ product_ref: 'X', sku: 'X-1', options: 'Size=S' }, 2),
      rowOf({ product_ref: 'X', sku: 'X-2', options: 'SIZE=s' }, 3),
    ]);
    expect(lone.groups[0]?.variants.map((v) => v.sku)).toEqual(['X-1']);
    expect(lone.issues.map((i) => i.code)).toEqual(['DUPLICATE_OPTIONS']);
  });
});
