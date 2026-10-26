import { unwrapOrThrow, type IdGenerator, type OrganizationId } from '@pravah/kernel';
import { WELL_KNOWN, type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type BarcodeLookup, type ProductRepository, type ProductSearch } from '../../domain/ports';
import { Product } from '../../domain/product';
import { aDetails, aPricing, aVariantDraft } from '../../domain/testing/fixtures';

export interface ProductSearchFixture {
  readonly search: ProductSearch;
  readonly barcodes: BarcodeLookup;
  readonly products: ProductRepository;
  readonly ids: IdGenerator;
  readonly organizationId: OrganizationId;
  readonly otherOrganizationId: OrganizationId;
}

const NOW = new Date('2026-04-01T09:00:00.000Z');

async function seed(f: ProductSearchFixture): Promise<void> {
  const make = (
    name: string,
    slug: string,
    variants: Parameters<typeof aVariantDraft>[0][],
    status: 'draft' | 'active' = 'active',
    organizationId = f.organizationId,
  ) =>
    unwrapOrThrow(
      Product.create({
        id: f.ids.next<'ProductId'>(),
        organizationId,
        details: aDetails({ name, slug }),
        status,
        hasVariants: variants.length > 1,
        optionAxes: variants.length > 1 ? [{ name: 'Size', values: ['S', 'M'] }] : [],
        variants: variants.map((v) => aVariantDraft(v)),
        media: [],
        newVariantId: () => f.ids.next<'VariantId'>(),
        newMediaId: () => f.ids.next(),
        actorId: WELL_KNOWN.ownerA,
        now: NOW,
      }),
    );
  await f.products.insert(
    make('Masala Chai', 'masala-chai', [{ sku: 'CHAI-250', barcode: '8901234567890' }]),
  );
  await f.products.insert(make('Green Tea', 'green-tea', [{ sku: 'TEA-GRN', barcode: '111' }]));
  await f.products.insert(
    make('Cotton Tee', 'cotton-tee', [
      { sku: 'TEE-S', options: { Size: 'S' }, pricing: aPricing() },
      { sku: 'TEE-M', options: { Size: 'M' }, pricing: aPricing() },
    ]),
  );
  await f.products.insert(make('Draft Chai Latte', 'draft-chai', [{ sku: 'DRAFT-1' }], 'draft'));
  await f.products.insert(
    make(
      'Other Chai',
      'other-chai',
      [{ sku: 'OTHER-CHAI', barcode: '999' }],
      'active',
      f.otherOrganizationId,
    ),
  );
}

export const productSearchContract: ContractSuite<ProductSearchFixture> = (factory) => {
  it('matches name, sku and barcode, ranks exact hits first and respects the limit', async () => {
    const f = await factory();
    await seed(f);
    const byName = unwrapOrThrow(await f.search.search(f.organizationId, 'chai', { limit: 10 }));
    expect(byName.map((h) => h.name)).toEqual(['Masala Chai']);
    expect(byName[0]).toMatchObject({ sku: 'CHAI-250', barcode: '8901234567890', unit: 'pcs' });
    expect(byName[0]?.score).toBeGreaterThan(0);
    const bySku = unwrapOrThrow(await f.search.search(f.organizationId, 'tee-m', { limit: 10 }));
    expect(bySku[0]).toMatchObject({ sku: 'TEE-M', variantName: 'M', score: 1 });
    const byBarcode = unwrapOrThrow(
      await f.search.search(f.organizationId, '8901234567890', { limit: 10 }),
    );
    expect(byBarcode.map((h) => h.sku)).toEqual(['CHAI-250']);
    const typo = unwrapOrThrow(
      await f.search.search(f.organizationId, 'masla chai', { limit: 10 }),
    );
    expect(typo.map((h) => h.name)).toContain('Masala Chai');
    const limited = unwrapOrThrow(await f.search.search(f.organizationId, 'tee', { limit: 1 }));
    expect(limited).toHaveLength(1);
    expect(unwrapOrThrow(await f.search.search(f.organizationId, '   ', { limit: 10 }))).toEqual(
      [],
    );
    expect(unwrapOrThrow(await f.search.search(f.organizationId, 'zzzzzz', { limit: 10 }))).toEqual(
      [],
    );
  });

  it('hides drafts unless asked and never crosses organizations', async () => {
    const f = await factory();
    await seed(f);
    const hidden = unwrapOrThrow(await f.search.search(f.organizationId, 'latte', { limit: 10 }));
    expect(hidden).toEqual([]);
    const shown = unwrapOrThrow(
      await f.search.search(f.organizationId, 'latte', { limit: 10, includeDraft: true }),
    );
    expect(shown.map((h) => h.name)).toEqual(['Draft Chai Latte']);
    const other = unwrapOrThrow(
      await f.search.search(f.otherOrganizationId, 'chai', { limit: 10 }),
    );
    expect(other.map((h) => h.name)).toEqual(['Other Chai']);
  });

  it('looks up active variants by barcode or SKU and returns a snapshot', async () => {
    const f = await factory();
    await seed(f);
    const byBarcode = unwrapOrThrow(await f.barcodes.lookup(f.organizationId, '8901234567890'));
    expect(byBarcode?.props).toMatchObject({
      name: 'Masala Chai',
      sku: 'CHAI-250',
      barcode: '8901234567890',
    });
    const bySku = unwrapOrThrow(await f.barcodes.lookup(f.organizationId, 'tee-s '));
    expect(bySku?.displayName).toBe('Cotton Tee (S)');
    expect(unwrapOrThrow(await f.barcodes.lookup(f.organizationId, 'DRAFT-1'))).toBeNull();
    expect(unwrapOrThrow(await f.barcodes.lookup(f.organizationId, '999'))).toBeNull();
    expect(unwrapOrThrow(await f.barcodes.lookup(f.otherOrganizationId, '999'))?.props.sku).toBe(
      'OTHER-CHAI',
    );
    expect(unwrapOrThrow(await f.barcodes.lookup(f.organizationId, ''))).toBeNull();
    expect(unwrapOrThrow(await f.barcodes.lookup(f.organizationId, 'nope'))).toBeNull();
  });

  it('prefers a barcode match over another variant whose SKU is the same code', async () => {
    const f = await factory();
    const code = '4006381333931';
    const make = (name: string, slug: string, sku: string, barcode: string | null) =>
      unwrapOrThrow(
        Product.create({
          id: f.ids.next<'ProductId'>(),
          organizationId: f.organizationId,
          details: aDetails({ name, slug }),
          status: 'active',
          hasVariants: false,
          optionAxes: [],
          variants: [aVariantDraft({ sku, barcode })],
          media: [],
          newVariantId: () => f.ids.next<'VariantId'>(),
          newMediaId: () => f.ids.next(),
          actorId: WELL_KNOWN.ownerA,
          now: NOW,
        }),
      );
    // the SKU look-alike is stored first, so a "first match wins" scan would return it
    await f.products.insert(make('Numbered Notebook', 'notebook', code, null));
    await f.products.insert(make('Ball Pen', 'ball-pen', 'PEN-1', code));
    const scanned = unwrapOrThrow(await f.barcodes.lookup(f.organizationId, code));
    expect(scanned?.props).toMatchObject({ name: 'Ball Pen', barcode: code });
    const bySku = unwrapOrThrow(await f.barcodes.lookup(f.organizationId, 'pen-1'));
    expect(bySku?.props.name).toBe('Ball Pen');
  });
};
