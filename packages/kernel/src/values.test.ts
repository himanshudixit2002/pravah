import { describe, expect, it } from 'vitest';
import { FixedClock, systemClock } from './clock';
import { DateRange } from './date-range';
import { Email } from './email';
import { CryptoIdGenerator, SequentialIdGenerator } from './id-generator';
import { asId, isUuid, parseId } from './ids';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  decodeCursor,
  emptyPage,
  encodeCursor,
  normalizePageRequest,
  pageFromRows,
  pageOf,
} from './pagination';
import { Phone } from './phone';
import { assertNever } from './brand';

describe('ids', () => {
  it('validates and brands', () => {
    const id = new CryptoIdGenerator().next<'X'>();
    expect(isUuid(id)).toBe(true);
    expect(isUuid('nope')).toBe(false);
    expect(parseId('nope')).toBeNull();
    expect(parseId(id)).toBe(id);
    expect(asId('raw')).toBe('raw');
    const seq = new SequentialIdGenerator();
    expect(seq.next()).toBe('00000000-0000-4000-8000-000000000001');
    expect(seq.next()).toBe('00000000-0000-4000-8000-000000000002');
    seq.reset();
    expect(seq.next()).toBe('00000000-0000-4000-8000-000000000001');
    expect(isUuid(seq.next())).toBe(true);
  });

  it('generates distinct ids', () => {
    const gen = new CryptoIdGenerator();
    const ids = new Set(Array.from({ length: 1000 }, () => gen.next()));
    expect(ids.size).toBe(1000);
  });

  it('assertNever throws', () => {
    expect(() => assertNever('x' as never)).toThrow('Unexpected value');
  });
});

describe('clock', () => {
  it('fixed clock is controllable', () => {
    const clock = new FixedClock('2026-01-01T00:00:00Z');
    expect(clock.now().toISOString()).toBe('2026-01-01T00:00:00.000Z');
    clock.advance(1000);
    expect(clock.now().toISOString()).toBe('2026-01-01T00:00:01.000Z');
    clock.advanceDays(1);
    expect(clock.now().toISOString()).toBe('2026-01-02T00:00:01.000Z');
    clock.set('2027-01-01T00:00:00Z');
    expect(clock.now().getUTCFullYear()).toBe(2027);
    expect(Math.abs(systemClock.now().getTime() - Date.now())).toBeLessThan(1000);
  });
});

describe('DateRange', () => {
  it('validates and queries', () => {
    const r = DateRange.unsafe('2026-01-01', '2026-02-01');
    expect(r.contains(new Date('2026-01-15'))).toBe(true);
    expect(r.contains(new Date('2026-02-01'))).toBe(false);
    expect(r.overlaps(DateRange.unsafe('2026-01-31', '2026-03-01'))).toBe(true);
    expect(r.overlaps(DateRange.unsafe('2026-02-01', '2026-03-01'))).toBe(false);
    expect(r.durationMs).toBe(31 * 86_400_000);
    expect(r.equals(DateRange.unsafe('2026-01-01', '2026-02-01'))).toBe(true);
    expect(r.toJSON()).toEqual({
      start: '2026-01-01T00:00:00.000Z',
      end: '2026-02-01T00:00:00.000Z',
    });
    expect(DateRange.create('2026-02-01', '2026-01-01').ok).toBe(false);
    expect(DateRange.create('x', '2026-01-01').ok).toBe(false);
    expect(() => DateRange.unsafe('2026-02-01', '2026-01-01')).toThrow(RangeError);
    const last = DateRange.lastDays(7, new FixedClock('2026-01-08T00:00:00Z'));
    expect(last.start.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });
});

describe('pagination', () => {
  it('normalises requests', () => {
    expect(normalizePageRequest()).toEqual({ limit: DEFAULT_PAGE_SIZE });
    expect(normalizePageRequest({ limit: 1000 })).toEqual({ limit: MAX_PAGE_SIZE });
    expect(normalizePageRequest({ limit: -5 })).toEqual({ limit: 1 });
    expect(normalizePageRequest({ limit: Number.NaN })).toEqual({ limit: DEFAULT_PAGE_SIZE });
    expect(normalizePageRequest({ limit: 10.7, cursor: 'abc' })).toEqual({
      limit: 10,
      cursor: 'abc',
    });
    expect(normalizePageRequest({ cursor: null })).toEqual({ limit: DEFAULT_PAGE_SIZE });
  });

  it('builds pages', () => {
    expect(emptyPage()).toEqual({ items: [], nextCursor: null, total: 0 });
    expect(pageOf([1], null)).toEqual({ items: [1], nextCursor: null });
    expect(pageOf([1], 'c', 5)).toEqual({ items: [1], nextCursor: 'c', total: 5 });
    expect(pageFromRows([1, 2, 3], 2, (r) => `c${r}`)).toEqual({ items: [1, 2], nextCursor: 'c2' });
    expect(pageFromRows([1, 2], 2, (r) => `c${r}`)).toEqual({ items: [1, 2], nextCursor: null });
    expect(pageFromRows([], 2, (r) => `c${r}`)).toEqual({ items: [], nextCursor: null });
  });

  it('round-trips cursors', () => {
    const value = { id: 'abc-123', at: '2026-01-01T00:00:00Z', n: 42, text: 'नमस्ते & co' };
    const cursor = encodeCursor(value);
    expect(cursor).toMatch(/^[A-Za-z0-9\-_]+$/);
    expect(decodeCursor(cursor)).toEqual(value);
    expect(decodeCursor('***')).toBeNull();
    expect(decodeCursor('bm90anNvbg')).toBeNull();
    for (const sample of ['a', 'ab', 'abc', 'abcd', '', '{"k":[1,2,3]}']) {
      expect(decodeCursor(encodeCursor(sample))).toBe(sample);
    }
  });
});

describe('Email', () => {
  it('normalises and validates', () => {
    const e = Email.unsafe('  Rahul.S@Example.COM ');
    expect(e.value).toBe('rahul.s@example.com');
    expect(e.localPart).toBe('rahul.s');
    expect(e.domain).toBe('example.com');
    expect(e.masked()).toBe('ra•••@example.com');
    expect(Email.unsafe('a@b.co').masked()).toBe('a•••@b.co');
    expect(e.equals(Email.unsafe('rahul.s@example.com'))).toBe(true);
    expect(JSON.stringify(e)).toBe('"rahul.s@example.com"');
    expect(String(e)).toBe('rahul.s@example.com');
    expect(Email.isValid('nope')).toBe(false);
    expect(Email.isValid('a@b')).toBe(false);
    expect(Email.isValid('')).toBe(false);
    expect(Email.isValid(`${'a'.repeat(250)}@b.com`)).toBe(false);
    expect(() => Email.unsafe('bad')).toThrow(RangeError);
  });
});

describe('Phone', () => {
  it('parses Indian numbers in every common shape', () => {
    for (const raw of [
      '9876543210',
      '09876543210',
      '+91 98765 43210',
      '+91-9876543210',
      '919876543210',
      '0091 9876543210',
      '(987) 654-3210',
    ]) {
      expect(Phone.unsafe(raw).e164, raw).toBe('+919876543210');
    }
    const p = Phone.unsafe('9876543210');
    expect(p.countryCode).toBe('IN');
    expect(p.dialCode).toBe('91');
    expect(p.nationalNumber).toBe('9876543210');
    expect(p.formatNational()).toBe('98765 43210');
    expect(p.masked()).toBe('+91 98XXX XX210');
    expect(p.equals(Phone.unsafe('+919876543210'))).toBe(true);
    expect(JSON.stringify(p)).toBe('"+919876543210"');
    expect(String(p)).toBe('+919876543210');
  });

  it('rejects invalid Indian numbers', () => {
    for (const raw of ['12345', '5876543210', '98765432101', 'abc', '', '+91 5876543210']) {
      expect(Phone.isValid(raw), raw).toBe(false);
    }
    expect(() => Phone.unsafe('123')).toThrow(RangeError);
    expect(Phone.isValid('9876543210', 'ZZ')).toBe(false);
  });

  it('accepts generic E.164 for other countries', () => {
    const p = Phone.unsafe('+14155552671');
    expect(p.countryCode).toBe('XX');
    expect(p.formatNational()).toBe('+14155552671');
    expect(p.masked()).toBe('+14XXXXXX671');
    expect(Phone.isValid('+1')).toBe(false);
    expect(Phone.unsafe('+1234567').masked()).toBe('+12XX567');
  });
});
