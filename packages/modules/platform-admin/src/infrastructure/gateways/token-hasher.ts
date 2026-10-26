import { type TokenHasher } from '../../domain/ports';

interface SubtleLike {
  digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer>;
}

function subtle(): SubtleLike | undefined {
  return (globalThis as { crypto?: { subtle?: SubtleLike } }).crypto?.subtle;
}

/** UTF-8 bytes without relying on `TextEncoder` being typed in every runtime. */
export function utf8Bytes(text: string): Uint8Array {
  const out: number[] = [];
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return Uint8Array.from(out);
}

/**
 * SHA-256 through the platform Web Crypto API (Node 20+, browsers, Deno, React Native with a
 * polyfill), hex encoded exactly like `encode(sha256(convert_to(token, 'UTF8')), 'hex')` in SQL.
 * Throws at construction when Web Crypto is missing: a weak fallback would be a security bug.
 */
export class WebCryptoTokenHasher implements TokenHasher {
  constructor() {
    if (!subtle()) {
      throw new Error(
        'WebCryptoTokenHasher requires globalThis.crypto.subtle (install a Web Crypto polyfill)',
      );
    }
  }

  async sha256Hex(input: string): Promise<string> {
    const api = subtle();
    if (!api) throw new Error('Web Crypto unavailable');
    const digest = new Uint8Array(await api.digest('SHA-256', utf8Bytes(input)));
    return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
  }
}
