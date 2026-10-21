import { describe, expect, it } from 'vitest';
import { deepEqualJson, isJsonObject, toJsonValue } from './json';

describe('toJsonValue', () => {
  it('normalises dates, drops undefined and keeps toJSON output', () => {
    expect(toJsonValue(undefined)).toEqual({ ok: true, value: null });
    expect(toJsonValue(null)).toEqual({ ok: true, value: null });
    expect(toJsonValue({ at: new Date('2026-01-01T00:00:00Z'), skip: undefined, n: 1 })).toEqual({
      ok: true,
      value: { at: '2026-01-01T00:00:00.000Z', n: 1 },
    });
    expect(toJsonValue({ toJSON: () => ({ x: 1 }) })).toEqual({ ok: true, value: { x: 1 } });
  });

  it('fails on values JSON cannot carry', () => {
    const fn = toJsonValue(() => 1);
    expect(!fn.ok && fn.error.code).toBe('AUDIT_VALUE_NOT_JSON');
    const big = toJsonValue(10n);
    expect(!big.ok && big.error.code).toBe('AUDIT_VALUE_NOT_JSON');
    expect(toJsonValue(Symbol('s')).ok).toBe(false);
  });
});

describe('isJsonObject / deepEqualJson', () => {
  it('distinguishes objects from arrays and null', () => {
    expect(isJsonObject({})).toBe(true);
    expect(isJsonObject([])).toBe(false);
    expect(isJsonObject(null)).toBe(false);
    expect(isJsonObject('x')).toBe(false);
  });

  it('compares structurally', () => {
    expect(deepEqualJson({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(deepEqualJson({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
    expect(deepEqualJson([1, 2], [2, 1])).toBe(false);
    expect(deepEqualJson([1], { 0: 1 })).toBe(false);
    expect(deepEqualJson({ a: 1 }, { a: 1, b: null })).toBe(false);
    expect(deepEqualJson(null, 0)).toBe(false);
    expect(deepEqualJson('1', 1)).toBe(false);
  });
});
