import { type Id } from './ids';

/** Port: produces unique identifiers. Injected so tests can be deterministic. */
export interface IdGenerator {
  next<B extends string = string>(): Id<B>;
}

interface WebCryptoLike {
  randomUUID?: () => string;
  getRandomValues?: <T extends Uint8Array>(array: T) => T;
}

function webCrypto(): WebCryptoLike | undefined {
  return (globalThis as { crypto?: WebCryptoLike }).crypto;
}

function uuidFromBytes(bytes: Uint8Array): string {
  const b = Array.from(bytes, (x) => x.toString(16).padStart(2, '0'));
  // RFC 9562 version 4 / variant 10xx
  b[6] = (((bytes[6] ?? 0) & 0x0f) | 0x40).toString(16).padStart(2, '0');
  b[8] = (((bytes[8] ?? 0) & 0x3f) | 0x80).toString(16).padStart(2, '0');
  return `${b.slice(0, 4).join('')}-${b.slice(4, 6).join('')}-${b.slice(6, 8).join('')}-${b.slice(8, 10).join('')}-${b.slice(10, 16).join('')}`;
}

/**
 * Uses the platform Web Crypto API (Node, browsers, Supabase Edge, React Native via expo-crypto polyfill).
 * Throws at construction when no secure randomness is available: silently falling back would be a security bug.
 */
export class CryptoIdGenerator implements IdGenerator {
  constructor() {
    const c = webCrypto();
    if (!c?.randomUUID && !c?.getRandomValues) {
      throw new Error(
        'CryptoIdGenerator requires globalThis.crypto (install a Web Crypto polyfill)',
      );
    }
  }

  next<B extends string = string>(): Id<B> {
    const c = webCrypto();
    if (c?.randomUUID) return c.randomUUID() as Id<B>;
    const bytes = new Uint8Array(16);
    // getRandomValues is guaranteed by the constructor check when randomUUID is absent.
    (c as Required<Pick<WebCryptoLike, 'getRandomValues'>>).getRandomValues(bytes);
    return uuidFromBytes(bytes) as Id<B>;
  }
}

/** Deterministic generator for tests: 00000000-0000-4000-8000-000000000001, ...000002, ... */
export class SequentialIdGenerator implements IdGenerator {
  private counter = 0;

  constructor(private readonly prefix = '00000000-0000-4000-8000-') {}

  next<B extends string = string>(): Id<B> {
    this.counter += 1;
    return `${this.prefix}${this.counter.toString(16).padStart(12, '0')}` as Id<B>;
  }

  reset(): void {
    this.counter = 0;
  }
}
