import { Money } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { allocateByWeights } from './allocation';
import { addDays, daysBetween, fiscalYearLabel, isIsoDate, localDate } from './dates';
import { discountAmount, discountFromJson, discountToJson, flatDiscount, percentDiscount } from './discount';
import { InvoiceFingerprint, fingerprintInput, normaliseInvoiceNumber } from './fingerprint';
import { sha256Hex } from './sha256';

const inr = (minor: bigint | number) => Money.of(minor, 'INR');

describe('sha256', () => {
  it('matches the FIPS 180-4 test vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
    expect(sha256Hex('a'.repeat(1000))).toBe('41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3');
  });

  it('hashes UTF-8 (the rupee sign is three bytes) and long inputs spanning many blocks', () => {
    expect(sha256Hex('₹')).toBe('d8c3e87cd7f5b7d388f9dc1e35ccee09640ef3dca63d449d9ef59fc323a87a20');
    expect(sha256Hex('a'.repeat(1_000_000))).toBe(
      'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0',
    );
  });
});

describe('allocateByWeights', () => {
  it('never loses or invents a paisa and stays within one paisa of the exact share', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: -1_000_000_000n, max: 1_000_000_000n }),
        fc.array(fc.bigInt({ min: 0n, max: 10_000_000n }), { minLength: 1, maxLength: 12 }),
        (pool, weights) => {
          const shares = allocateByWeights(inr(pool), weights);
          expect(Money.sum(shares, 'INR').amount).toBe(pool);
          const total = weights.reduce((a, b) => a + b, 0n);
          if (total === 0n) return;
          shares.forEach((s, i) => {
            const exact = (pool * (weights[i] ?? 0n)) / total;
            const diff = s.amount - exact;
            expect(diff >= -1n && diff <= 1n).toBe(true);
            if ((weights[i] ?? 0n) === 0n) expect(s.amount).toBe(0n);
          });
        },
      ),
    );
  });

  it('shares equally when every weight is zero and breaks ties by position', () => {
    expect(allocateByWeights(inr(100), [0n, 0n, 0n]).map((m) => m.amount)).toEqual([34n, 33n, 33n]);
    expect(allocateByWeights(inr(10), [1n, 1n, 1n]).map((m) => m.amount)).toEqual([4n, 3n, 3n]);
    expect(allocateByWeights(inr(5), [])).toEqual([]);
    expect(() => allocateByWeights(inr(5), [-1n])).toThrow(RangeError);
  });
});

describe('discount', () => {
  it('takes a percentage half-up or a flat amount, and refuses nonsense', () => {
    expect(discountAmount(percentDiscount(1000), inr(12_345))).toEqual({ ok: true, value: inr(1235) });
    expect(discountAmount(flatDiscount(inr(500)), inr(12_345))).toEqual({ ok: true, value: inr(500) });
    expect(discountAmount(null, inr(10))).toEqual({ ok: true, value: inr(0) });
    const tooMuch = discountAmount(flatDiscount(inr(20_000)), inr(10_000));
    expect(!tooMuch.ok && tooMuch.error.code).toBe('SALES_DISCOUNT_INVALID');
    const over100 = discountAmount(percentDiscount(10_001), inr(10_000));
    expect(!over100.ok && over100.error.code).toBe('SALES_DISCOUNT_INVALID');
    const negative = discountAmount(flatDiscount(inr(-1)), inr(10_000));
    expect(!negative.ok && negative.error.code).toBe('SALES_DISCOUNT_INVALID');
    const usd = discountAmount(flatDiscount(Money.of(1, 'USD')), inr(10_000));
    expect(!usd.ok && usd.error.code).toBe('SALES_CURRENCY_MISMATCH');
  });

  it('round-trips through JSON', () => {
    for (const d of [percentDiscount(250), flatDiscount(inr(999)), null]) {
      expect(discountFromJson(discountToJson(d), 'INR')).toEqual(d);
    }
  });
});

describe('dates', () => {
  it('labels Indian fiscal years like app.fiscal_year', () => {
    expect(fiscalYearLabel('2026-04-01')).toBe('2026-27');
    expect(fiscalYearLabel('2026-03-31')).toBe('2025-26');
    expect(fiscalYearLabel('2099-12-31')).toBe('2099-00');
    expect(fiscalYearLabel('2026-01-15', 1)).toBe('2026-27');
  });

  it('reads the calendar date in the business time zone', () => {
    const lateEvening = new Date('2026-03-31T19:00:00.000Z');
    expect(localDate(lateEvening)).toBe('2026-04-01');
    expect(localDate(lateEvening, 'UTC')).toBe('2026-03-31');
    expect(addDays('2026-02-27', 2)).toBe('2026-03-01');
    expect(daysBetween('2026-04-10', '2026-04-01')).toBe(-9);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-02-28')).toBe(true);
    expect(isIsoDate(20260228)).toBe(false);
  });
});

describe('InvoiceFingerprint', () => {
  const base = {
    organizationId: 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA',
    invoiceNumber: 'INV/2026-27/0042',
    grandTotal: inr(118_000),
    issueDate: '2026-04-10',
  };

  it('normalises the number: separators, spaces and case do not matter', () => {
    expect(normaliseInvoiceNumber(' inv-2026-27/0042 ')).toBe('INV2026270042');
    expect(normaliseInvoiceNumber('ïnv 42')).toBe('NV42');
    expect(fingerprintInput(base)).toBe('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa|INV2026270042|118000|2026-04-10');
    expect(InvoiceFingerprint.compute(base)).toBe(sha256Hex(fingerprintInput(base)));
    expect(() => fingerprintInput({ ...base, issueDate: '10/04/2026' })).toThrow(RangeError);
  });

  it('is stable for equal facts and changes with any fact (property)', () => {
    const numberArb = fc.stringMatching(/^[A-Z]{2,4}\/20\d\d-\d\d\/\d{4}$/);
    fc.assert(
      fc.property(numberArb, fc.bigInt({ min: 0n, max: 10n ** 12n }), (number, total) => {
        const parts = { ...base, invoiceNumber: number, grandTotal: total };
        const a = InvoiceFingerprint.compute(parts);
        expect(a).toMatch(/^[0-9a-f]{64}$/);
        expect(InvoiceFingerprint.compute({ ...parts, invoiceNumber: number.toLowerCase().replace(/\//g, ' - ') })).toBe(a);
        expect(InvoiceFingerprint.matches(a, parts)).toBe(true);
        expect(InvoiceFingerprint.compute({ ...parts, grandTotal: total + 1n })).not.toBe(a);
        expect(InvoiceFingerprint.compute({ ...parts, issueDate: '2026-04-11' })).not.toBe(a);
      }),
    );
  });
});
