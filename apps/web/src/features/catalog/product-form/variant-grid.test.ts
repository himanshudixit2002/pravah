import { describe, expect, it } from 'vitest';
import {
  combinationCount,
  combinations,
  syncVariantRows,
  usableAxes,
  variantLabel,
  withSingleDefault,
  type AxisDraft,
  type GridRow,
} from './variant-grid';

interface Row extends GridRow {
  readonly id: string | null;
  readonly price: string | null;
}

const builders = {
  reuse: (row: Row, options: Record<string, string>): Row => ({ ...row, options }),
  create: (options: Record<string, string>, template: Row | undefined): Row => ({
    id: null,
    options,
    price: template?.price ?? null,
    isDefault: false,
  }),
};

const size: AxisDraft = { name: 'Size', values: ['S', 'M'] };
const colour: AxisDraft = { name: 'Colour', values: ['Red', 'Blue'] };

describe('combinations', () => {
  it('builds every combination, first axis outermost', () => {
    expect(combinations([size, colour])).toEqual([
      { Size: 'S', Colour: 'Red' },
      { Size: 'S', Colour: 'Blue' },
      { Size: 'M', Colour: 'Red' },
      { Size: 'M', Colour: 'Blue' },
    ]);
    expect(combinationCount([size, colour, { name: 'Fit', values: ['Slim', 'Regular', 'Loose'] }])).toBe(12);
  });

  it('has nothing to combine without usable axes', () => {
    expect(combinations([])).toEqual([]);
    expect(combinationCount([{ name: ' ', values: ['S'] }, { name: 'Size', values: [] }])).toBe(0);
  });
});

describe('usableAxes', () => {
  it('trims, drops blank and repeated values and skips unnamed or repeated axes', () => {
    expect(
      usableAxes([
        { name: ' Size ', values: [' S', 'M', 's', ''] },
        { name: '', values: ['Red'] },
        { name: 'size', values: ['L'] },
      ]),
    ).toEqual([{ name: 'Size', values: ['S', 'M'] }]);
  });
});

describe('variantLabel', () => {
  it('joins the values in axis order', () => {
    expect(variantLabel({ Colour: 'Red', Size: 'M' }, [size, colour])).toBe('M / Red');
  });
});

describe('syncVariantRows', () => {
  const single: Row = { id: 'v1', options: {}, price: '9900', isDefault: true };

  it('turns the single variant into the first combination and prices new rows like the default', () => {
    const rows = syncVariantRows([], [size], [single], builders);
    expect(rows).toEqual([
      { id: 'v1', options: { Size: 'S' }, price: '9900', isDefault: true },
      { id: null, options: { Size: 'M' }, price: '9900', isDefault: false },
    ]);
  });

  it('keeps rows when an axis is renamed', () => {
    const before = syncVariantRows([], [size], [single], builders);
    const renamed = { name: 'Sizes', values: ['S', 'M'] };
    const rows = syncVariantRows([size], [renamed], before, builders);
    expect(rows.map((row) => [row.id, row.options])).toEqual([
      ['v1', { Sizes: 'S' }],
      [null, { Sizes: 'M' }],
    ]);
  });

  it('drops the row of a removed value and moves the default to the first row', () => {
    const rows: Row[] = [
      { id: 'v1', options: { Size: 'S' }, price: '100', isDefault: true },
      { id: 'v2', options: { Size: 'M' }, price: '200', isDefault: false },
    ];
    const next = syncVariantRows([size], [{ name: 'Size', values: ['M', 'L'] }], rows, builders);
    expect(next).toEqual([
      { id: 'v2', options: { Size: 'M' }, price: '200', isDefault: true },
      { id: null, options: { Size: 'L' }, price: '100', isDefault: false },
    ]);
  });

  it('maps rows onto a new last axis and back when it is removed', () => {
    const rows: Row[] = [
      { id: 'v1', options: { Size: 'S' }, price: '100', isDefault: true },
      { id: 'v2', options: { Size: 'M' }, price: '200', isDefault: false },
    ];
    const grown = syncVariantRows([size], [size, colour], rows, builders);
    expect(grown.map((row) => [row.id, variantLabel(row.options, [size, colour])])).toEqual([
      ['v1', 'S / Red'],
      [null, 'S / Blue'],
      ['v2', 'M / Red'],
      [null, 'M / Blue'],
    ]);
    const shrunk = syncVariantRows([size, colour], [size], grown, builders);
    expect(shrunk.map((row) => [row.id, row.options])).toEqual([
      ['v1', { Size: 'S' }],
      ['v2', { Size: 'M' }],
    ]);
  });

  it('matches values case-insensitively', () => {
    const rows: Row[] = [{ id: 'v1', options: { Size: 'small' }, price: '1', isDefault: true }];
    const next = syncVariantRows(
      [{ name: 'Size', values: ['small'] }],
      [{ name: 'Size', values: ['Small'] }],
      rows,
      builders,
    );
    expect(next).toEqual([{ id: 'v1', options: { Size: 'Small' }, price: '1', isDefault: true }]);
  });
});

describe('withSingleDefault', () => {
  it('keeps exactly one default', () => {
    const rows: Row[] = [
      { id: 'a', options: {}, price: null, isDefault: false },
      { id: 'b', options: {}, price: null, isDefault: true },
      { id: 'c', options: {}, price: null, isDefault: true },
    ];
    expect(withSingleDefault(rows).map((row) => row.isDefault)).toEqual([false, true, false]);
    expect(withSingleDefault(rows.map((row) => ({ ...row, isDefault: false }))).map((row) => row.isDefault)).toEqual([true, false, false]);
  });
});
