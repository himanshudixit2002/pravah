import { type VoucherQrSigner } from '../domain/ports';

interface SubtleLike {
  importKey(
    format: 'raw',
    keyData: Uint8Array,
    algorithm: { name: 'HMAC'; hash: 'SHA-256' },
    extractable: boolean,
    usages: readonly ('sign' | 'verify')[],
  ): Promise<unknown>;
  sign(algorithm: 'HMAC', key: unknown, data: Uint8Array): Promise<ArrayBuffer>;
}

function subtle(): SubtleLike {
  const api = (globalThis as { crypto?: { subtle?: SubtleLike } }).crypto?.subtle;
  if (!api) throw new Error('Web Crypto (crypto.subtle) is required: install a polyfill on this runtime');
  return api;
}

/** UTF-8 bytes without relying on `TextEncoder` being typed on every runtime. */
export function utf8(text: string): Uint8Array {
  const out: number[] = [];
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return Uint8Array.from(out);
}

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function base64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    out += B64URL.charAt(b0 >> 2);
    out += B64URL.charAt(((b0 & 3) << 4) | ((b1 ?? 0) >> 4));
    if (b1 !== undefined) out += B64URL.charAt(((b1 & 15) << 2) | ((b2 ?? 0) >> 6));
    if (b2 !== undefined) out += B64URL.charAt(b2 & 63);
  }
  return out;
}

/** Compares two strings in time independent of where they differ. */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Shortest secret accepted: 32 bytes of entropy written as text. */
export const MIN_SECRET_LENGTH = 32;

/**
 * HMAC-SHA256 voucher QR signatures (base64url) with a server-held secret (`REWARDS_QR_SECRET`). Works
 * on Node, Deno, browsers and React Native with a Web Crypto polyfill; refuses a short secret.
 */
export class HmacVoucherQrSigner implements VoucherQrSigner {
  private key: Promise<unknown> | null = null;

  constructor(private readonly secret: string) {
    if (secret.length < MIN_SECRET_LENGTH) throw new Error(`The voucher QR secret needs at least ${MIN_SECRET_LENGTH} characters`);
  }

  private hmacKey(): Promise<unknown> {
    this.key ??= subtle().importKey('raw', utf8(this.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return this.key;
  }

  async sign(message: string): Promise<string> {
    const signature = await subtle().sign('HMAC', await this.hmacKey(), utf8(message));
    return base64Url(new Uint8Array(signature));
  }

  async verify(message: string, signature: string): Promise<boolean> {
    return constantTimeEqual(await this.sign(message), signature);
  }
}
