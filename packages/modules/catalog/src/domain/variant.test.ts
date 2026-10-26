import { Money, Quantity, asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { aPricing, aVariantDraft } from './testing/fixtures';
import { type VariantId } from './types';
import {
  activeVariants,
  buildVariants,
  defaultVariant,
  normalizeBarcode,
  normalizeOptions,
  normalizeSku,
  optionsKey,
  orderVariants,
  validateOptionAxes,
  variantNameFromOptions,
  type OptionAxis,
} from './variant';

const SIZE: OptionAxis = { name: 'Size', values: ['S', 'M'] };
const COLOR: OptionAxis = { name: 'Color', values: ['Red', 'Blue'] };
const NOW = new Date('2026-04-01T09:00:00.000Z');
let counter = 0;
const newId = (): VariantId => {
  counter += 1;
  return asId<'VariantId'>(`60000000-0000-4000-8000-${counter.toString(16).padStart(12, '0')}`);
};

describe('option axes', () => {
  it('trims and validates axes, names and values', () => {
    const ok = validateOptionAxes([{ name: ' Size ', values: [' S', 'M '] }]);
    expect(ok).toEqual({ ok: true, value: [{ name: 'Size', values: ['S', 'M'] }] });
    expect(validateOptionAxes([]).ok).toBe(false);
    expect(validateOptionAxes([SIZE, COLOR, { name: 'Fit', values: ['Slim'] }, SIZE]).ok).toBe(
      false,
    );
    expect(validateOptionAxes([{ name: '', values: ['S'] }]).ok).toBe(false);
    expect(validateOptionAxes([SIZE, { name: 'size', values: ['L'] }]).ok).toBe(false);
    expect(validateOptionAxes([{ name: 'Size', values: [] }]).ok).toBe(false);
    expect(validateOptionAxes([{ name: 'Size', values: ['S', 's'] }]).ok).toBe(false);
    expect(validateOptionAxes([{ name: 'Size', values: ['x'.repeat(61)] }]).ok).toBe(false);
  });

  it('normalises supplied options case-insensitively onto the axes', () => {
    expect(normalizeOptions({ size: 'm', COLOR: 'red' }, [SIZE, COLOR])).toEqual({
      ok: true,
      value: { Size: 'M', Color: 'Red' },
    });
    expect(normalizeOptions({ Size: 'M' }, [SIZE, COLOR]).ok).toBe(false);
    expect(normalizeOptions({ Size: 'XL', Color: 'Red' }, [SIZE, COLOR]).ok).toBe(false);
    expect(optionsKey({ Size: 'M', Color: 'Red' }, [SIZE, COLOR])).toBe('m\u0000red');
    expect(variantNameFromOptions({ Size: 'M', Color: 'Red' }, [SIZE, COLOR])).toBe('M / Red');
  });

  it('normalises SKUs to upper case and blanks to null', () => {
    expect(normalizeSku(' chai-250 ')).toBe('CHAI-250');
    expect(normalizeSku('  ')).toBeNull();
    expect(normalizeSku(undefined)).toBeNull();
    expect(normalizeBarcode(' 890 ')).toBe('890');
    expect(normalizeBarcode(null)).toBeNull();
  });
});

describe('buildVariants', () => {
  it('builds a single default variant for a product without options', () => {
    const built = buildVariants({
      hasVariants: false,
      optionAxes: [],
      drafts: [aVariantDraft({ reorderLevel: Quantity.of(5) })],
      existing: [],
      newId,
      now: NOW,
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.value.axes).toEqual([]);
    expect(built.value.variants).toHaveLength(1);
    expect(built.value.variants[0]).toMatchObject({
      name: null,
      options: {},
      sku: 'CHAI-250',
      isDefault: true,
      isActive: true,
      trackInventory: true,
      version: 1,
    });
    expect(built.value.variants[0]?.reorderLevel?.toDecimalString()).toBe('5');
  });

  it('refuses empty, oversized and mis-shaped drafts', () => {
    const base = { hasVariants: false, optionAxes: [], existing: [], newId, now: NOW };
    expect(buildVariants({ ...base, drafts: [] })).toMatchObject({
      ok: false,
      error: { code: 'CATALOG_NO_VARIANTS' },
    });
    expect(
      buildVariants({ ...base, drafts: [aVariantDraft(), aVariantDraft({ sku: 'B' })] }),
    ).toMatchObject({ ok: false, error: { code: 'CATALOG_INVALID_OPTIONS' } });
    const many = Array.from({ length: 101 }, (_, i) => aVariantDraft({ sku: `S${i}` }));
    expect(buildVariants({ ...base, drafts: many })).toMatchObject({
      ok: false,
      error: { code: 'CATALOG_TOO_MANY_VARIANTS' },
    });
    expect(
      buildVariants({
        ...base,
        drafts: [aVariantDraft({ id: newId() })],
      }),
    ).toMatchObject({ ok: false, error: { code: 'CATALOG_VARIANT_NOT_FOUND' } });
    expect(
      buildVariants({
        ...base,
        drafts: [aVariantDraft({ pricing: aPricing({ selling: Money.fromMajor('999', 'INR') }) })],
      }),
    ).toMatchObject({ ok: false, error: { code: 'CATALOG_SELLING_ABOVE_MRP' } });
  });

  it('builds option variants with unique combinations, SKUs, barcodes and one default', () => {
    const base = { hasVariants: true, optionAxes: [SIZE, COLOR], existing: [], newId, now: NOW };
    const built = buildVariants({
      ...base,
      drafts: [
        aVariantDraft({ sku: 'T-S-R', options: { Size: 'S', Color: 'Red' } }),
        aVariantDraft({ sku: 'T-M-R', options: { size: 'm', color: 'red' }, isDefault: true }),
      ],
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.value.variants.map((v) => [v.name, v.isDefault])).toEqual([
      ['S / Red', false],
      ['M / Red', true],
    ]);
    expect(
      buildVariants({
        ...base,
        drafts: [
          aVariantDraft({ sku: 'A', options: { Size: 'S', Color: 'Red' } }),
          aVariantDraft({ sku: 'B', options: { Size: 's', Color: 'RED' } }),
        ],
      }),
    ).toMatchObject({ ok: false, error: { code: 'CATALOG_DUPLICATE_VARIANT' } });
    expect(
      buildVariants({
        ...base,
        drafts: [
          aVariantDraft({ sku: 'A', options: { Size: 'S', Color: 'Red' } }),
          aVariantDraft({ sku: 'a', options: { Size: 'M', Color: 'Red' } }),
        ],
      }),
    ).toMatchObject({ ok: false, error: { code: 'CATALOG_SKU_TAKEN' } });
    expect(
      buildVariants({
        ...base,
        drafts: [
          aVariantDraft({ sku: 'A', barcode: '1', options: { Size: 'S', Color: 'Red' } }),
          aVariantDraft({ sku: 'B', barcode: '1', options: { Size: 'M', Color: 'Red' } }),
        ],
      }),
    ).toMatchObject({ ok: false, error: { code: 'CATALOG_BARCODE_TAKEN' } });
    expect(
      buildVariants({
        ...base,
        drafts: [
          aVariantDraft({ sku: 'A', isDefault: true, options: { Size: 'S', Color: 'Red' } }),
          aVariantDraft({ sku: 'B', isDefault: true, options: { Size: 'M', Color: 'Red' } }),
        ],
      }),
    ).toMatchObject({ ok: false, error: { code: 'CATALOG_DEFAULT_VARIANT' } });
    expect(
      buildVariants({
        ...base,
        drafts: [aVariantDraft({ sku: 'x'.repeat(65), options: { Size: 'S', Color: 'Red' } })],
      }),
    ).toMatchObject({ ok: false, error: { code: 'CATALOG_SKU_TAKEN' } });
  });

  it('keeps ids of existing variants and retires the ones left out', () => {
    const first = buildVariants({
      hasVariants: true,
      optionAxes: [SIZE],
      drafts: [
        aVariantDraft({ sku: 'T-S', options: { Size: 'S' } }),
        aVariantDraft({ sku: 'T-M', options: { Size: 'M' }, trackInventory: false }),
      ],
      existing: [],
      newId,
      now: NOW,
    });
    if (!first.ok) throw new Error('setup');
    const [small, medium] = first.value.variants;
    if (small === undefined || medium === undefined) throw new Error('setup');
    const later = new Date('2026-04-02T09:00:00.000Z');
    const second = buildVariants({
      hasVariants: true,
      optionAxes: [SIZE],
      drafts: [aVariantDraft({ id: medium.id, sku: 'T-M2', options: { Size: 'M' } })],
      existing: first.value.variants,
      newId,
      now: later,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    const kept = second.value.variants.find((v) => v.id === medium.id);
    const retired = second.value.variants.find((v) => v.id === small.id);
    expect(kept).toMatchObject({
      sku: 'T-M2',
      isDefault: true,
      trackInventory: false,
      createdAt: NOW,
      updatedAt: later,
    });
    expect(retired).toMatchObject({ isActive: false, isDefault: false, updatedAt: later });
    expect(activeVariants(second.value.variants)).toHaveLength(1);
    expect(defaultVariant(second.value.variants)?.id).toBe(medium.id);
    expect(defaultVariant([])).toBeNull();
  });
});

describe('variant identity and order', () => {
  it('refuses two drafts that claim the same stored variant', () => {
    const first = buildVariants({
      hasVariants: true,
      optionAxes: [SIZE],
      drafts: [aVariantDraft({ sku: 'T-S', options: { Size: 'S' } })],
      existing: [],
      newId,
      now: NOW,
    });
    if (!first.ok) throw new Error('setup');
    const id = first.value.variants[0]?.id;
    expect(
      buildVariants({
        hasVariants: true,
        optionAxes: [SIZE],
        drafts: [
          aVariantDraft({ id, sku: 'T-S', options: { Size: 'S' } }),
          aVariantDraft({ id, sku: 'T-M', options: { Size: 'M' } }),
        ],
        existing: first.value.variants,
        newId,
        now: NOW,
      }),
    ).toMatchObject({ ok: false, error: { code: 'CATALOG_DUPLICATE_VARIANT' } });
  });

  it('orders active variants by axis values, then retired ones, independent of input order', () => {
    const built = buildVariants({
      hasVariants: true,
      optionAxes: [SIZE, COLOR],
      drafts: [
        aVariantDraft({ sku: 'M-B', options: { Size: 'M', Color: 'Blue' } }),
        aVariantDraft({ sku: 'S-B', options: { Size: 'S', Color: 'Blue' } }),
        aVariantDraft({ sku: 'M-R', options: { Size: 'M', Color: 'Red' } }),
        aVariantDraft({ sku: 'S-R', options: { Size: 'S', Color: 'Red' } }),
      ],
      existing: [],
      newId,
      now: NOW,
    });
    if (!built.ok) throw new Error('setup');
    expect(built.value.variants.map((v) => v.sku)).toEqual(['S-R', 'S-B', 'M-R', 'M-B']);
    expect(built.value.variants.find((v) => v.isDefault)?.sku).toBe('M-B');
    const kept = built.value.variants.find((v) => v.sku === 'M-R');
    if (kept === undefined) throw new Error('setup');
    const later = new Date('2026-04-02T09:00:00.000Z');
    // the draft re-identifies M-R by its id (ids are the only identity: see the next test)
    const shrunk = buildVariants({
      hasVariants: true,
      optionAxes: [SIZE, COLOR],
      drafts: [aVariantDraft({ id: kept.id, sku: 'M-R', options: { Size: 'M', Color: 'Red' } })],
      existing: built.value.variants,
      newId,
      now: later,
    });
    if (!shrunk.ok) throw new Error('setup');
    expect(shrunk.value.variants[0]).toMatchObject({ id: kept.id, isDefault: true });
    // retired variants follow by creation time, then id (here: the order they were drafted in)
    expect(shrunk.value.variants.map((v) => [v.sku, v.isActive])).toEqual([
      ['M-R', true],
      ['M-B', false],
      ['S-B', false],
      ['S-R', false],
    ]);
    const reversed = [...built.value.variants].reverse();
    expect(orderVariants(reversed, [SIZE, COLOR]).map((v) => v.sku)).toEqual(
      built.value.variants.map((v) => v.sku),
    );
  });

  it('treats a draft without an id as a new variant even when it repeats a stored SKU', () => {
    const first = buildVariants({
      hasVariants: false,
      optionAxes: [],
      drafts: [aVariantDraft({ sku: 'CHAI-250' })],
      existing: [],
      newId,
      now: NOW,
    });
    if (!first.ok) throw new Error('setup');
    const stored = first.value.variants[0];
    if (stored === undefined) throw new Error('setup');
    const again = buildVariants({
      hasVariants: false,
      optionAxes: [],
      drafts: [aVariantDraft({ sku: 'CHAI-250' })],
      existing: first.value.variants,
      newId,
      now: NOW,
    });
    if (!again.ok) throw new Error('setup');
    // the stored row retires with its SKU (documents keep pointing at it); the new one is active
    expect(again.value.variants.map((v) => [v.sku, v.isActive, v.id === stored.id])).toEqual([
      ['CHAI-250', true, false],
      ['CHAI-250', false, true],
    ]);
  });
});
