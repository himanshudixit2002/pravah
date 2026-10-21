import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { WHOLE_VALUE_KEY, changedFields, computeShallowDiff } from './diff';
import { type JsonValue } from './json';

describe('computeShallowDiff', () => {
  it('is null when there is nothing on either side', () => {
    expect(computeShallowDiff(null, null)).toBeNull();
    expect(computeShallowDiff(undefined, undefined)).toBeNull();
  });

  it('reports a create as every field going from null', () => {
    expect(computeShallowDiff(null, { a: 1, b: 'x' })).toEqual({
      a: { before: null, after: 1 },
      b: { before: null, after: 'x' },
    });
  });

  it('reports a delete as every field going to null', () => {
    expect(computeShallowDiff({ a: 1 }, null)).toEqual({ a: { before: 1, after: null } });
  });

  it('reports only changed top-level fields, nested values whole', () => {
    const before: JsonValue = { name: 'A', address: { city: 'Pune', pin: '1' }, tags: ['x'], n: 1 };
    const after: JsonValue = {
      name: 'A',
      address: { pin: '1', city: 'Mumbai' },
      tags: ['x'],
      m: 2,
    };
    expect(computeShallowDiff(before, after)).toEqual({
      address: { before: { city: 'Pune', pin: '1' }, after: { pin: '1', city: 'Mumbai' } },
      m: { before: null, after: 2 },
      n: { before: 1, after: null },
    });
    expect(changedFields(computeShallowDiff(before, after))).toEqual(['address', 'm', 'n']);
    expect(changedFields(null)).toEqual([]);
  });

  it('treats key order as irrelevant', () => {
    expect(computeShallowDiff({ a: { x: 1, y: 2 } }, { a: { y: 2, x: 1 } })).toEqual({});
  });

  it('compares scalars and arrays whole', () => {
    expect(computeShallowDiff('a', 'b')).toEqual({
      [WHOLE_VALUE_KEY]: { before: 'a', after: 'b' },
    });
    expect(computeShallowDiff([1], [1])).toEqual({});
    expect(computeShallowDiff({ a: 1 }, [1])).toEqual({
      [WHOLE_VALUE_KEY]: { before: { a: 1 }, after: [1] },
    });
  });

  const objectArb = fc.dictionary(
    fc.string({ maxLength: 6 }),
    fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.constant(null)),
    { maxKeys: 6 },
  );

  it('property: a value diffed with itself is empty, keys are a subset of the union', () => {
    fc.assert(
      fc.property(objectArb, objectArb, (a, b) => {
        expect(computeShallowDiff(a, a)).toEqual({});
        const diff = computeShallowDiff(a, b) ?? {};
        const union = new Set([...Object.keys(a), ...Object.keys(b)]);
        for (const key of Object.keys(diff)) {
          expect(union.has(key)).toBe(true);
          expect(diff[key]?.before).toEqual(a[key] ?? null);
          expect(diff[key]?.after).toEqual(b[key] ?? null);
        }
        // Symmetry: swapping sides swaps before/after.
        const reverse = computeShallowDiff(b, a) ?? {};
        expect(Object.keys(reverse).sort()).toEqual(Object.keys(diff).sort());
      }),
    );
  });
});
