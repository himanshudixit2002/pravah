import { describe, expect, it } from 'vitest';
import {
  changedDetailFields,
  validateAttributes,
  validateDescription,
  validateDetails,
  validateName,
  validateTags,
  validateUnit,
} from './product-details';
import { aDetails } from './testing/fixtures';

describe('product detail validation', () => {
  it('normalises names and descriptions', () => {
    expect(validateName('  Masala   Chai ')).toEqual({ ok: true, value: 'Masala Chai' });
    expect(validateName(' ').ok).toBe(false);
    expect(validateName('x'.repeat(201)).ok).toBe(false);
    expect(validateDescription(null)).toEqual({ ok: true, value: null });
    expect(validateDescription('  ')).toEqual({ ok: true, value: null });
    expect(validateDescription(' rich ')).toEqual({ ok: true, value: 'rich' });
    expect(validateDescription('x'.repeat(20_001)).ok).toBe(false);
  });

  it('lower-cases, de-duplicates and validates tags', () => {
    expect(validateTags([' Tea ', 'tea', 'Gift Pack', '', 'festive-2026'])).toEqual({
      ok: true,
      value: ['tea', 'gift pack', 'festive-2026'],
    });
    expect(validateTags(['bad!tag']).ok).toBe(false);
    expect(validateTags(['-leading']).ok).toBe(false);
    expect(validateTags(['x'.repeat(41)]).ok).toBe(false);
    expect(validateTags(Array.from({ length: 31 }, (_, i) => `t${i}`)).ok).toBe(false);
  });

  it('validates attributes and units', () => {
    expect(validateAttributes({ ' Material ': ' Cotton ' })).toEqual({
      ok: true,
      value: { Material: 'Cotton' },
    });
    expect(validateAttributes({ '': 'x' }).ok).toBe(false);
    expect(validateAttributes({ k: 'v'.repeat(501) }).ok).toBe(false);
    expect(validateAttributes({ ['k'.repeat(61)]: 'v' }).ok).toBe(false);
    const many = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`k${i}`, 'v']));
    expect(validateAttributes(many).ok).toBe(false);
    expect(validateUnit('kg')).toEqual({ ok: true, value: 'kg' });
    expect(validateUnit('tonne').ok).toBe(false);
  });

  it('validates every field together and reports the first failure', () => {
    const valid = validateDetails(aDetails({ name: ' Chai ', tags: ['Tea'] }));
    expect(valid.ok).toBe(true);
    if (valid.ok) expect(valid.value).toMatchObject({ name: 'Chai', tags: ['tea'] });
    expect(validateDetails(aDetails({ slug: 'Bad Slug' })).ok).toBe(false);
    expect(validateDetails(aDetails({ unit: 'tonne' as 'kg' })).ok).toBe(false);
    expect(validateDetails(aDetails({ tax: { ...aDetails().tax, hsnSac: '12' } })).ok).toBe(false);
  });

  it('lists the fields that changed between two detail sets', () => {
    const before = aDetails();
    expect(changedDetailFields(before, { ...before })).toEqual([]);
    expect(
      changedDetailFields(before, {
        ...before,
        type: 'service',
        name: 'X',
        slug: 'x',
        description: null,
        categoryId: null,
        tags: [],
        tax: { ...before.tax, isTaxInclusive: true },
        unit: 'kg',
        attributes: { a: 'b' },
      }),
    ).toEqual(['type', 'name', 'slug', 'description', 'tags', 'tax', 'unit', 'attributes']);
  });
});
