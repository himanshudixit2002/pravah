import { describe, expect, it } from 'vitest';
import { basisPointsToPercent, toExportRows } from './export-spec';
import { groupImportRows, parseImportRecord } from './import-spec';
import { aMeta, aProduct, aVariantDraft, fixtureIds } from './testing/fixtures';

describe('export rows', () => {
  it('formats basis points as percent strings', () => {
    expect(basisPointsToPercent(0)).toBe('0');
    expect(basisPointsToPercent(500)).toBe('5');
    expect(basisPointsToPercent(1250)).toBe('12.5');
    expect(basisPointsToPercent(25)).toBe('0.25');
  });

  it('writes one row per active variant that re-imports to the same product', () => {
    const product = aProduct({
      hasVariants: true,
      optionAxes: [{ name: 'Size', values: ['S', 'M'] }],
      variants: [
        aVariantDraft({ sku: 'TEE-S', options: { Size: 'S' }, barcode: '111' }),
        aVariantDraft({ sku: 'TEE-M', options: { Size: 'M' }, trackInventory: false }),
      ],
      details: { name: 'Tee', slug: 'tee', tags: ['cotton', 'summer'] },
    });
    const ids = fixtureIds('b0000000-0000-4000-8000-');
    product.setVariants(
      {
        hasVariants: true,
        optionAxes: [{ name: 'Size', values: ['S'] }],
        variants: [
          aVariantDraft({
            id: product.activeVariants[0]?.id,
            sku: 'TEE-S',
            options: { Size: 'S' },
            barcode: '111',
          }),
        ],
        newVariantId: () => ids.next(),
      },
      aMeta(),
    );
    const rows = toExportRows(product.snapshot(), ['Clothing', 'Tops']);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({
      sku: 'TEE-S',
      name: 'Tee',
      product_ref: 'tee',
      type: 'product',
      unit: 'pcs',
      category: 'Clothing > Tops',
      hsn_sac: '0902',
      tax_rate: '5',
      cess: '0',
      tax_inclusive: 'no',
      mrp: '120.00',
      selling_price: '100.00',
      cost_price: '60.00',
      currency: 'INR',
      barcode: '111',
      tags: 'cotton|summer',
      description: 'Strong, spiced tea',
      track_inventory: 'yes',
      reorder_level: '',
      options: 'Size=S',
      variant_name: 'S',
      status: 'active',
    });
    const parsed = parseImportRecord(rows[0] ?? {}, 2);
    expect(parsed.issues).toEqual([]);
    const grouped = groupImportRows(parsed.row === null ? [] : [parsed.row]);
    expect(grouped.groups[0]).toMatchObject({
      ref: 'tee',
      hasVariants: true,
      categoryTrail: ['Clothing', 'Tops'],
    });
  });

  it('leaves optional columns blank for a plain product', () => {
    const rows = toExportRows(aProduct({ status: 'draft' }).snapshot(), null);
    expect(rows[0]).toMatchObject({
      category: '',
      options: '',
      variant_name: '',
      status: 'draft',
      mrp: '120.00',
    });
  });
});
