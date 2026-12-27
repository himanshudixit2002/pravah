import { salesEnvSchema } from '../../contracts/env';
import { utf8Bytes, toHex } from '../../domain/sha256';
import { type QrSigner } from '../../domain/ports';

interface CryptoKeyLike {
  readonly type: string;
}

interface SubtleLike {
  importKey(
    format: 'raw',
    keyData: Uint8Array,
    algorithm: { name: 'HMAC'; hash: 'SHA-256' },
    extractable: boolean,
    usages: readonly ('sign' | 'verify')[],
  ): Promise<CryptoKeyLike>;
  sign(algorithm: 'HMAC', key: CryptoKeyLike, data: Uint8Array): Promise<ArrayBuffer>;
}

function subtle(): SubtleLike | undefined {
  return (globalThis as { crypto?: { subtle?: SubtleLike } }).crypto?.subtle;
}

/** Constant-time comparison so a forger learns nothing from response timing. */
function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * HMAC-SHA256 through Web Crypto (Node 20+, Deno Edge Functions, browsers; React Native needs a
 * polyfill). The secret comes from `SALES_QR_SECRET` and never leaves the server. Missing Web Crypto
 * or a short secret fails at construction: a weak fallback would make invoice codes forgeable.
 */
export class WebCryptoQrSigner implements QrSigner {
  private key: Promise<CryptoKeyLike> | null = null;

  constructor(private readonly secret: string) {
    if (secret.length < 32) throw new Error('SALES_QR_SECRET must be at least 32 characters');
    if (subtle() === undefined) throw new Error('WebCryptoQrSigner requires globalThis.crypto.subtle');
  }

  static fromEnv(env: Readonly<Record<string, string | undefined>>): WebCryptoQrSigner {
    return new WebCryptoQrSigner(salesEnvSchema.parse(env).SALES_QR_SECRET);
  }

  private keyOf(): Promise<CryptoKeyLike> {
    const api = subtle();
    if (api === undefined) return Promise.reject(new Error('Web Crypto unavailable'));
    this.key ??= api.importKey('raw', utf8Bytes(this.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
    return this.key;
  }

  async sign(message: string): Promise<string> {
    const api = subtle();
    if (api === undefined) throw new Error('Web Crypto unavailable');
    const mac = await api.sign('HMAC', await this.keyOf(), utf8Bytes(message));
    return toHex(new Uint8Array(mac));
  }

  async verify(message: string, signature: string): Promise<boolean> {
    if (!/^[0-9a-f]{64}$/.test(signature)) return false;
    return sameHex(await this.sign(message), signature);
  }
}
