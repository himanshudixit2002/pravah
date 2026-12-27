import { SeededRandomnessSource, CryptoRandomnessSource } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CODE_ALPHABET,
  DEFAULT_CODE_LENGTH,
  MAX_CODE_LENGTH,
  MIN_CODE_LENGTH,
  SecureCodeGenerator,
  formatCode,
  matchesSpec,
  normalizeCode,
  validateCodeSpec,
} from './codes';
import { encodeVoucherQr, parseVoucherQr, voucherQrMessage } from './qr';

const prefixArb = fc.option(fc.stringMatching(/^[A-Z0-9]{1,12}$/), { nil: null });
const lengthArb = fc.integer({ min: MIN_CODE_LENGTH, max: MAX_CODE_LENGTH });

describe('code alphabet', () => {
  it('has 32 distinct symbols and none of 0, O, 1 or I', () => {
    expect(CODE_ALPHABET).toHaveLength(32);
    expect(new Set(CODE_ALPHABET).size).toBe(32);
    for (const banned of ['0', 'O', '1', 'I']) expect(CODE_ALPHABET).not.toContain(banned);
  });
});

describe('SecureCodeGenerator (properties)', () => {
  it('uses only the alphabet in the random part, with the exact length and prefix', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 2 ** 31 }), prefixArb, lengthArb, (seed, prefix, length) => {
        const code = new SecureCodeGenerator(new SeededRandomnessSource(seed)).generate({ prefix, length });
        expect(matchesSpec(code, { prefix, length })).toBe(true);
        const body = prefix === null ? code : code.slice(prefix.length + 1);
        expect(body).toHaveLength(length);
        expect([...body].every((ch) => CODE_ALPHABET.includes(ch))).toBe(true);
        if (prefix !== null) expect(code.startsWith(`${prefix}-`)).toBe(true);
        expect(normalizeCode(` ${code.toLowerCase()} `)).toBe(code);
      }),
      { numRuns: 300 },
    );
  });

  it('generates 100,000 distinct default-length codes', { timeout: 60_000 }, () => {
    const generator = new SecureCodeGenerator(new SeededRandomnessSource(20261026));
    const seen = new Set<string>();
    for (let i = 0; i < 100_000; i += 1) seen.add(generator.generate({ prefix: 'DIWALI', length: DEFAULT_CODE_LENGTH }));
    expect(seen.size).toBe(100_000);
  });

  it('spreads symbols evenly (no modulo bias)', () => {
    const generator = new SecureCodeGenerator(new SeededRandomnessSource(7));
    const counts = new Map<string, number>();
    for (let i = 0; i < 4000; i += 1) {
      for (const ch of generator.generate({ prefix: null, length: 16 })) counts.set(ch, (counts.get(ch) ?? 0) + 1);
    }
    const expected = (4000 * 16) / 32;
    for (const ch of CODE_ALPHABET) {
      const n = counts.get(ch) ?? 0;
      expect(Math.abs(n - expected) / expected).toBeLessThan(0.1);
    }
  });

  it('works with the Web Crypto source and refuses invalid specs', () => {
    const code = new SecureCodeGenerator(new CryptoRandomnessSource()).generate({ prefix: null, length: 12 });
    expect(matchesSpec(code, { prefix: null, length: 12 })).toBe(true);
    expect(() => new SecureCodeGenerator(new SeededRandomnessSource(1)).generate({ prefix: null, length: 4 })).toThrow(RangeError);
  });
});

describe('code specs and formatting', () => {
  it('validates prefix and length', () => {
    expect(validateCodeSpec({ prefix: 'GOLD', length: 10 }).ok).toBe(true);
    const bad = validateCodeSpec({ prefix: 'gold!', length: 30 });
    expect(!bad.ok && bad.error.code).toBe('CODE_SPEC_INVALID');
    expect(!bad.ok && bad.error.details.issues).toHaveLength(2);
  });

  it('formats and recognises codes', () => {
    expect(formatCode('GOLD', 'ABCDEFGH')).toBe('GOLD-ABCDEFGH');
    expect(formatCode(null, 'ABCDEFGH')).toBe('ABCDEFGH');
    expect(matchesSpec('GOLD-ABCDEFGH', { prefix: 'GOLD', length: 8 })).toBe(true);
    expect(matchesSpec('GOLD-ABCDEFG0', { prefix: 'GOLD', length: 8 })).toBe(false);
    expect(matchesSpec('ABCDEFGH', { prefix: 'GOLD', length: 8 })).toBe(false);
    expect(normalizeCode(' gold - abcd efgh ')).toBe('GOLD-ABCDEFGH');
  });
});

describe('voucher QR payloads', () => {
  const org = '11111111-1111-4111-8111-111111111111';
  const voucher = '22222222-2222-4222-8222-222222222222';
  const signature = 'Zm9vYmFyYmF6cXV4cXV1eA';

  it('round-trips and signs a message that excludes the code', () => {
    expect(voucherQrMessage(org, voucher)).toBe(`PRV1|${org}|${voucher}`);
    expect(parseVoucherQr(encodeVoucherQr(org, voucher, signature))).toEqual({ organizationId: org, voucherId: voucher, signature });
  });

  it('rejects malformed payloads', () => {
    expect(parseVoucherQr('PRV2.a.b.c')).toBeNull();
    expect(parseVoucherQr(`PRV1.${org}.not-a-uuid.${signature}`)).toBeNull();
    expect(parseVoucherQr(`PRV1.${org}.${voucher}.short`)).toBeNull();
    expect(parseVoucherQr(`PRV1.${org}.${voucher}`)).toBeNull();
    expect(parseVoucherQr(`PRV1.${org}.${voucher}.${signature}.extra`)).toBeNull();
  });
});
