import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { firstFreeSlug, isValidSlug, slugCandidate, slugify, validateSlug } from './slug';
import { SLUG_MAX_LENGTH } from './types';

describe('slugify', () => {
  it('lower-cases, strips accents and joins with dashes', () => {
    expect(slugify('Masala Chai (250 g)')).toBe('masala-chai-250-g');
    expect(slugify('  Café   Latte ')).toBe('cafe-latte');
    expect(slugify('---')).toBe('item');
    expect(slugify('')).toBe('item');
  });

  it('never exceeds the maximum length and never ends with a dash', () => {
    const long = slugify(`${'a'.repeat(SLUG_MAX_LENGTH - 1)} b`);
    expect(long.length).toBeLessThanOrEqual(SLUG_MAX_LENGTH);
    expect(long.endsWith('-')).toBe(false);
  });

  it('always produces a valid slug (property)', () => {
    fc.assert(fc.property(fc.string({ maxLength: 300 }), (text) => isValidSlug(slugify(text))));
  });
});

describe('validateSlug', () => {
  it('accepts trimmed valid slugs and rejects the rest', () => {
    expect(validateSlug(' chai-2 ')).toEqual({ ok: true, value: 'chai-2' });
    const bad = validateSlug('Chai Latte');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe('CATALOG_INVALID_SLUG');
    expect(validateSlug('a'.repeat(SLUG_MAX_LENGTH + 1)).ok).toBe(false);
    expect(validateSlug('-chai').ok).toBe(false);
  });
});

describe('slug candidates', () => {
  it('numbers candidates from the second attempt and keeps them within the length limit', () => {
    expect(slugCandidate('chai', 1)).toBe('chai');
    expect(slugCandidate('chai', 2)).toBe('chai-2');
    const base = 'b'.repeat(SLUG_MAX_LENGTH);
    const candidate = slugCandidate(base, 12);
    expect(candidate.length).toBeLessThanOrEqual(SLUG_MAX_LENGTH);
    expect(candidate.endsWith('-12')).toBe(true);
  });

  it('picks the first free candidate and falls through past the attempt cap', () => {
    expect(firstFreeSlug('chai', new Set())).toBe('chai');
    expect(firstFreeSlug('chai', new Set(['chai', 'chai-2']))).toBe('chai-3');
    expect(firstFreeSlug('chai', new Set(['chai', 'chai-2', 'chai-3']), 3)).toBe('chai-4');
  });
});
