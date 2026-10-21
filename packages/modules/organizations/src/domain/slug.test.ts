import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { RESERVED_SLUGS, SLUG_PATTERN, Slug } from './slug';

describe('Slug', () => {
  it('accepts lowercase letters, digits and hyphens between 3 and 60 characters', () => {
    expect(Slug.create('chai-point').ok).toBe(true);
    const trimmed = Slug.create(' Chai-Point ');
    expect(trimmed.ok && trimmed.value.value).toBe('chai-point');
    expect(Slug.create('a1').ok).toBe(false);
    expect(Slug.create('-abc').ok).toBe(false);
    expect(Slug.create('abc-').ok).toBe(false);
    expect(Slug.create('ab c').ok).toBe(false);
    expect(Slug.create('x'.repeat(61)).ok).toBe(false);
    expect(Slug.create('x'.repeat(60)).ok).toBe(true);
    const invalid = Slug.create('Ab$');
    expect(!invalid.ok && invalid.error.code).toBe('ORG_SLUG_INVALID');
  });

  it('rejects reserved words', () => {
    for (const word of RESERVED_SLUGS) {
      const r = Slug.create(word);
      expect(!r.ok && r.error.code).toBe('ORG_SLUG_RESERVED');
    }
    expect(Slug.isValid('admin')).toBe(false);
    expect(Slug.isValid('admin-shop')).toBe(true);
  });

  it('normalizes free text and compares by value', () => {
    expect(Slug.normalize('Chai Point & Co.')).toBe('chai-point-co');
    expect(Slug.normalize('  --Hello__World--  ')).toBe('hello-world');
    expect(Slug.normalize('Déjà Vu Café')).toBe('deja-vu-cafe');
    expect(Slug.unsafe('abc').equals(Slug.unsafe('ABC'))).toBe(true);
    expect(String(Slug.unsafe('abc'))).toBe('abc');
    expect(() => Slug.unsafe('!!')).toThrow(RangeError);
  });

  it('property: every string matching the pattern and not reserved is accepted unchanged', () => {
    fc.assert(
      fc.property(fc.stringMatching(SLUG_PATTERN), (candidate) => {
        const r = Slug.create(candidate);
        if (RESERVED_SLUGS.includes(candidate))
          return !r.ok && r.error.code === 'ORG_SLUG_RESERVED';
        return r.ok && r.value.value === candidate;
      }),
    );
  });

  it('property: normalize only yields [a-z0-9-], never leading or trailing hyphens', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), (text) => {
        const n = Slug.normalize(text);
        return /^[a-z0-9-]*$/.test(n) && !n.startsWith('-') && !n.endsWith('-') && n.length <= 60;
      }),
    );
  });
});
