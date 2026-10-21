/**
 * Port: every random decision (voucher codes, draw winners, instant-win outcomes) goes through here.
 * `Math.random` is banned by lint; the production adapter uses Web Crypto, tests use a seeded source.
 */
export interface RandomnessSource {
  /** Cryptographically strong bytes in production. */
  bytes(length: number): Uint8Array;
  /** Uniform integer in [0, maxExclusive). Must be unbiased (rejection sampling). */
  int(maxExclusive: number): number;
}

interface WebCryptoLike {
  getRandomValues?: <T extends Uint8Array>(array: T) => T;
}

/** Unbiased integer from a byte source using rejection sampling. */
export function unbiasedInt(bytes: (n: number) => Uint8Array, maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0 || maxExclusive > 2 ** 32) {
    throw new RangeError(`maxExclusive must be an integer in 1..2^32, got ${maxExclusive}`);
  }
  if (maxExclusive === 1) return 0;
  const range = 2 ** 32;
  const limit = range - (range % maxExclusive);
  for (;;) {
    const b = bytes(4);
    const value =
      (((b[0] ?? 0) << 24) >>> 0) + ((b[1] ?? 0) << 16) + ((b[2] ?? 0) << 8) + (b[3] ?? 0);
    if (value < limit) return value % maxExclusive;
  }
}

export class CryptoRandomnessSource implements RandomnessSource {
  constructor() {
    const c = (globalThis as { crypto?: WebCryptoLike }).crypto;
    if (!c?.getRandomValues)
      throw new Error('CryptoRandomnessSource requires globalThis.crypto.getRandomValues');
  }

  bytes(length: number): Uint8Array {
    const c = (globalThis as { crypto: Required<WebCryptoLike> }).crypto;
    const out = new Uint8Array(length);
    // Web Crypto caps a single call at 65536 bytes.
    for (let offset = 0; offset < length; offset += 65_536) {
      c.getRandomValues(out.subarray(offset, Math.min(offset + 65_536, length)));
    }
    return out;
  }

  int(maxExclusive: number): number {
    return unbiasedInt((n) => this.bytes(n), maxExclusive);
  }
}

/**
 * Deterministic xoshiro128** generator for tests and simulations. Never use in production.
 */
export class SeededRandomnessSource implements RandomnessSource {
  private s: [number, number, number, number];

  constructor(seed = 1) {
    let x = seed >>> 0 || 0x9e3779b9;
    const next = () => {
      // splitmix32 to expand the seed
      x = (x + 0x9e3779b9) >>> 0;
      let z = x;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
      return (z ^ (z >>> 16)) >>> 0;
    };
    this.s = [next(), next(), next(), next()];
  }

  private next32(): number {
    const [s0, s1, s2, s3] = this.s;
    const result = Math.imul(rotl(Math.imul(s1, 5), 7), 9) >>> 0;
    const t = s1 << 9;
    let n2 = s2 ^ s0;
    let n3 = s3 ^ s1;
    const n1 = s1 ^ n2;
    const n0 = s0 ^ n3;
    n2 ^= t;
    n3 = rotl(n3, 11);
    this.s = [n0 >>> 0, n1 >>> 0, n2 >>> 0, n3 >>> 0];
    return result;
  }

  bytes(length: number): Uint8Array {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i += 4) {
      const v = this.next32();
      out[i] = v >>> 24;
      if (i + 1 < length) out[i + 1] = (v >>> 16) & 0xff;
      if (i + 2 < length) out[i + 2] = (v >>> 8) & 0xff;
      if (i + 3 < length) out[i + 3] = v & 0xff;
    }
    return out;
  }

  int(maxExclusive: number): number {
    return unbiasedInt((n) => this.bytes(n), maxExclusive);
  }
}

function rotl(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}
