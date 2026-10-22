import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { isJsonArray, type JsonValue } from './json';
import {
  FULL_MASK,
  isSensitiveKey,
  maskEmail,
  maskKeepLast4,
  maskPhone,
  redactSensitive,
  sensitiveRuleFor,
} from './redaction';

describe('sensitiveRuleFor', () => {
  it('matches the brief vocabulary across naming styles', () => {
    expect(sensitiveRuleFor('password')).toBe('full');
    expect(sensitiveRuleFor('passwordHash')).toBe('full');
    expect(sensitiveRuleFor('access_token')).toBe('full');
    expect(sensitiveRuleFor('refresh-tokens')).toBe('full');
    expect(sensitiveRuleFor('clientSecret')).toBe('full');
    expect(sensitiveRuleFor('otpCode')).toBe('full');
    expect(sensitiveRuleFor('pan')).toBe('keep_last_4');
    expect(sensitiveRuleFor('panNumber')).toBe('keep_last_4');
    expect(sensitiveRuleFor('gstin')).toBe('keep_last_4');
    expect(sensitiveRuleFor('GSTIN')).toBe('keep_last_4');
    expect(sensitiveRuleFor('phone')).toBe('phone');
    expect(sensitiveRuleFor('customer_phone')).toBe('phone');
    expect(sensitiveRuleFor('mobileNumber')).toBe('phone');
    expect(sensitiveRuleFor('email')).toBe('email');
    expect(sensitiveRuleFor('emails')).toBe('email');
  });

  it('masks qualified keys and GST registration numbers', () => {
    for (const key of [
      'apiKey',
      'api_key',
      'API_KEY',
      'x-api-key',
      'apikey',
      'X-APIKEY',
      'apiKeys',
      'privateKey',
      'private_key',
      'accessKey',
      'access_key_id',
      'secretKey',
      'signingKey',
      'encryption_key',
    ]) {
      expect(sensitiveRuleFor(key), key).toBe('full');
    }
    for (const key of ['gstNumber', 'gst_number', 'gstNo', 'gst_no', 'GST_NUM', 'gstId']) {
      expect(sensitiveRuleFor(key), key).toBe('keep_last_4');
    }
    expect(redactSensitive({ apiKey: 'sk_live_abc', gstNo: '27AAPFU0939F1ZV' })).toEqual({
      apiKey: FULL_MASK,
      gstNo: '***********F1ZV',
    });
  });

  it('leaves postal PIN codes, plain keys and GST amounts alone, but still masks a PIN', () => {
    for (const key of [
      'pinCode',
      'pin_code',
      'PIN_CODE',
      'pincode',
      'serviceablePinCodes',
      'key',
      'primaryKey',
      'cacheKey',
      'publicKey',
      'keyId',
      'gst',
      'gstAmount',
      'gst_rate',
      'cgst',
    ]) {
      expect(isSensitiveKey(key), key).toBe(false);
    }
    for (const key of ['pin', 'pins', 'upiPin', 'pin_hash']) {
      expect(sensitiveRuleFor(key), key).toBe('full');
    }
    expect(redactSensitive({ address: { pinCode: '560001' }, upiPin: '1234' })).toEqual({
      address: { pinCode: '560001' },
      upiPin: FULL_MASK,
    });
  });

  it('ignores words that merely contain a sensitive token', () => {
    for (const key of [
      'company',
      'expand',
      'panel',
      'span',
      'pinned',
      'tokenizer',
      'emailed',
      'id',
    ]) {
      expect(isSensitiveKey(key), key).toBe(false);
    }
  });
});

describe('mask helpers', () => {
  it('keeps the last four characters', () => {
    expect(maskKeepLast4('ABCDE1234F')).toBe('******234F');
    expect(maskKeepLast4('27AAPFU0939F1ZV')).toBe('***********F1ZV');
    expect(maskKeepLast4('1234')).toBe('****');
    expect(maskKeepLast4('')).toBe('');
  });

  it('masks phones to the last two digits', () => {
    expect(maskPhone('+919876543210')).toBe('***********10');
    expect(maskPhone('12')).toBe('**');
  });

  it('masks emails to the first letter and the domain', () => {
    expect(maskEmail('tester@example.com')).toBe('t***@example.com');
    expect(maskEmail('not-an-email')).toBe(FULL_MASK);
    expect(maskEmail('@example.com')).toBe(FULL_MASK);
  });
});

describe('redactSensitive', () => {
  it('masks nested fields and leaves everything else untouched', () => {
    const input: JsonValue = {
      name: 'Chai Point',
      gstin: '27AAPFU0939F1ZV',
      owner: { email: 'tester@example.com', phone: '+919876543210', password: 'hunter2' },
      tokens: ['abc', 'def'],
      phones: ['+919876543210', 42, null],
      secret: { nested: true },
      otp: 123456,
      pan: null,
      list: [{ apiToken: 'x', ok: 1 }],
    };
    const out = redactSensitive(input);
    expect(out).toEqual({
      name: 'Chai Point',
      gstin: '***********F1ZV',
      owner: { email: 't***@example.com', phone: '***********10', password: FULL_MASK },
      tokens: [FULL_MASK, FULL_MASK],
      phones: ['***********10', FULL_MASK, null],
      secret: FULL_MASK,
      otp: FULL_MASK,
      pan: null,
      list: [{ apiToken: FULL_MASK, ok: 1 }],
    });
    // The original is never mutated.
    expect((input as { owner: { password: string } }).owner.password).toBe('hunter2');
  });

  it('passes primitives, null and undefined through', () => {
    expect(redactSensitive(null)).toBeNull();
    expect(redactSensitive(undefined)).toBeUndefined();
    expect(redactSensitive('password')).toBe('password');
    expect(redactSensitive(7)).toBe(7);
  });

  const jsonArb: fc.Arbitrary<JsonValue> = fc.letrec<{ json: JsonValue }>((tie) => ({
    json: fc.oneof(
      { depthSize: 'small' },
      fc.string(),
      fc.integer(),
      fc.boolean(),
      fc.constant(null),
      fc.array(tie('json'), { maxLength: 4 }),
      fc.dictionary(fc.string({ maxLength: 12 }), tie('json'), { maxKeys: 4 }),
    ),
  })).json;

  function sensitiveStrings(value: JsonValue, underSensitive: boolean): string[] {
    if (value === null || typeof value !== 'object') {
      return underSensitive && typeof value === 'string' ? [value] : [];
    }
    if (isJsonArray(value)) {
      return value.flatMap((item) => sensitiveStrings(item, underSensitive));
    }
    return Object.entries(value).flatMap(([key, child]) =>
      sensitiveStrings(child, underSensitive || isSensitiveKey(key)),
    );
  }

  it('property: no raw string under a sensitive key survives, and redaction is idempotent', () => {
    fc.assert(
      fc.property(jsonArb, (value) => {
        const once = redactSensitive(value);
        const twice = redactSensitive(once);
        expect(twice).toEqual(once);
        for (const raw of sensitiveStrings(value, false)) {
          if (raw.length === 0) continue;
          // A surviving string must differ from the raw value unless the raw value was already a mask.
          for (const kept of sensitiveStrings(once, false)) {
            if (kept === raw) expect(raw === FULL_MASK || /^\*+$/.test(raw)).toBe(true);
          }
        }
      }),
    );
  });
});
