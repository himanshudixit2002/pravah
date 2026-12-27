import { describe, expect, it } from 'vitest';
import { HmacSha256WebhookVerifier } from './hmac-webhook-verifier';
import { base64, hmacSha256Hex, sha256Hex, timingSafeEqual, utf8Bytes } from './web-crypto';

describe('HMAC-SHA256 known vectors', () => {
  it('matches RFC 4231 test case 2 and the classic "quick brown fox" vector', async () => {
    expect(await hmacSha256Hex('Jefe', 'what do ya want for nothing?')).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    );
    expect(await hmacSha256Hex('key', 'The quick brown fox jumps over the lazy dog')).toBe(
      'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8',
    );
  });

  it('hashes SHA-256 and encodes UTF-8 and base64 like the platform', async () => {
    expect(await sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(Array.from(utf8Bytes('₹1'))).toEqual([0xe2, 0x82, 0xb9, 0x31]);
    expect(Array.from(utf8Bytes('😀'))).toEqual([0xf0, 0x9f, 0x98, 0x80]);
    expect(base64('rzp_test_key:secret')).toBe('cnpwX3Rlc3Rfa2V5OnNlY3JldA==');
    expect(base64('ab')).toBe('YWI=');
    expect(base64('é')).toBe('w6k=');
  });

  it('compares strings without short-circuiting on the first difference', () => {
    expect(timingSafeEqual('abc', 'abc')).toBe(true);
    expect(timingSafeEqual('abc', 'abd')).toBe(false);
    expect(timingSafeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('HmacSha256WebhookVerifier', () => {
  const verifier = new HmacSha256WebhookVerifier();
  const body = '{"entity":"event","event":"payment.captured"}';

  it('accepts its own signature (any case) and rejects tampering', async () => {
    const signature = await verifier.sign(body, 'whsec_test');
    expect(await verifier.verify(body, signature, 'whsec_test')).toBe(true);
    expect(await verifier.verify(body, signature.toUpperCase(), 'whsec_test')).toBe(true);
    expect(await verifier.verify(`${body} `, signature, 'whsec_test')).toBe(false);
    expect(await verifier.verify(body, signature, 'other_secret')).toBe(false);
  });

  it('rejects malformed signatures and an empty secret without computing anything', async () => {
    expect(await verifier.verify(body, 'not-hex', 'whsec_test')).toBe(false);
    expect(await verifier.verify(body, 'a'.repeat(63), 'whsec_test')).toBe(false);
    expect(await verifier.verify(body, 'a'.repeat(64), '')).toBe(false);
  });
});
