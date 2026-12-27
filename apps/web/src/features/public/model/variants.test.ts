import { describe, expect, it } from 'vitest';
import { type ProductVariantView } from './types';
import { findVariant, initialSelection, isAvailable, optionGroups, variantLabel } from './variants';

const inr = (amount: string) => ({ amount, currency: 'INR' });
const variant = (id: string, options: Record<string, string>, isDefault = false): ProductVariantView => ({
  id,
  name: null,
  options,
  price: inr('99900'),
  mrp: null,
  isDefault,
});

const kurta = [
  variant('s-red', { Size: 'S', Colour: 'Red' }),
  variant('m-red', { Size: 'M', Colour: 'Red' }, true),
  variant('m-blue', { Size: 'M', Colour: 'Blue' }),
];

describe('variant selection', () => {
  it('derives option groups in first-seen order', () => {
    expect(optionGroups(kurta)).toEqual([
      { name: 'Size', values: ['S', 'M'] },
      { name: 'Colour', values: ['Red', 'Blue'] },
    ]);
    expect(optionGroups([variant('only', {})])).toEqual([]);
  });

  it('starts from the default variant', () => {
    expect(initialSelection(kurta)).toEqual({ Size: 'M', Colour: 'Red' });
    expect(initialSelection([])).toEqual({});
  });

  it('finds the variant for a complete selection only', () => {
    expect(findVariant(kurta, { Size: 'M', Colour: 'Blue' })?.id).toBe('m-blue');
    expect(findVariant(kurta, { Size: 'S', Colour: 'Blue' })).toBeNull();
    expect(findVariant(kurta, { Size: 'S' })).toBeNull();
    expect(findVariant([variant('only', {})], {})?.id).toBe('only');
  });

  it('marks values that cannot combine with the other choices', () => {
    const selection = { Size: 'S', Colour: 'Red' };
    expect(isAvailable(kurta, selection, 'Colour', 'Blue')).toBe(false);
    expect(isAvailable(kurta, selection, 'Size', 'M')).toBe(true);
  });

  it('labels a variant by its name or its option values', () => {
    expect(variantLabel(kurta[2] ?? null)).toBe('M · Blue');
    expect(variantLabel({ ...variant('x', { Size: 'L' }), name: 'Large' })).toBe('Large');
    expect(variantLabel(variant('plain', {}))).toBeNull();
    expect(variantLabel(null)).toBeNull();
  });
});
