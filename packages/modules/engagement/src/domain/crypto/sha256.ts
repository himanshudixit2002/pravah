/**
 * SHA-256 and HMAC-SHA256 in plain TypeScript (FIPS 180-4, RFC 2104).
 *
 * Why not Web Crypto: `crypto.subtle` is asynchronous and missing on Hermes (React Native), while a draw
 * proof must be verifiable by a pure, synchronous `verifyDraw(proof)` on every runtime, including the
 * public verification page and the mobile app. Postgres re-checks the same hashes with pgcrypto
 * (`digest(..., 'sha256')`, `hmac(..., 'sha256')`), so both sides agree byte for byte.
 */

const K: readonly number[] = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

const INITIAL_STATE: readonly number[] = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

const BLOCK_BYTES = 64;

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

function word(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] ?? 0) << 24) |
      ((bytes[offset + 1] ?? 0) << 16) |
      ((bytes[offset + 2] ?? 0) << 8) |
      (bytes[offset + 3] ?? 0)) >>>
    0
  );
}

/** One compression round over the 64-byte block at `offset`; mutates `state`. */
function compress(state: number[], block: Uint8Array, offset: number, w: number[]): void {
  for (let i = 0; i < 16; i++) w[i] = word(block, offset + i * 4);
  for (let i = 16; i < 64; i++) {
    const w15 = w[i - 15] ?? 0;
    const w2 = w[i - 2] ?? 0;
    const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
    const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
    w[i] = ((w[i - 16] ?? 0) + s0 + (w[i - 7] ?? 0) + s1) | 0;
  }
  let a = state[0] ?? 0;
  let b = state[1] ?? 0;
  let c = state[2] ?? 0;
  let d = state[3] ?? 0;
  let e = state[4] ?? 0;
  let f = state[5] ?? 0;
  let g = state[6] ?? 0;
  let h = state[7] ?? 0;
  for (let i = 0; i < 64; i++) {
    const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
    const ch = (e & f) ^ (~e & g);
    const t1 = (h + s1 + ch + (K[i] ?? 0) + (w[i] ?? 0)) | 0;
    const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
    const maj = (a & b) ^ (a & c) ^ (b & c);
    const t2 = (s0 + maj) | 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) | 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) | 0;
  }
  state[0] = ((state[0] ?? 0) + a) | 0;
  state[1] = ((state[1] ?? 0) + b) | 0;
  state[2] = ((state[2] ?? 0) + c) | 0;
  state[3] = ((state[3] ?? 0) + d) | 0;
  state[4] = ((state[4] ?? 0) + e) | 0;
  state[5] = ((state[5] ?? 0) + f) | 0;
  state[6] = ((state[6] ?? 0) + g) | 0;
  state[7] = ((state[7] ?? 0) + h) | 0;
}

/**
 * Finishes a hash whose first `prefixBytes` bytes are already folded into `state` (a multiple of 64).
 * Lets HMAC precompute the keyed inner and outer states once per key.
 */
function finish(state: readonly number[], prefixBytes: number, data: Uint8Array): Uint8Array {
  const h = [...state];
  const w = new Array<number>(64).fill(0);
  const total = prefixBytes + data.length;
  const fullBlocks = Math.floor(data.length / BLOCK_BYTES);
  for (let i = 0; i < fullBlocks; i++) compress(h, data, i * BLOCK_BYTES, w);
  const rest = data.length - fullBlocks * BLOCK_BYTES;
  const tailLength = rest + 9 <= BLOCK_BYTES ? BLOCK_BYTES : BLOCK_BYTES * 2;
  const tail = new Uint8Array(tailLength);
  tail.set(data.subarray(fullBlocks * BLOCK_BYTES));
  tail[rest] = 0x80;
  // Message length in bits as a 64-bit big-endian integer.
  const high = Math.floor(total / 0x20000000);
  const low = (total * 8) >>> 0;
  tail[tailLength - 8] = high >>> 24;
  tail[tailLength - 7] = (high >>> 16) & 0xff;
  tail[tailLength - 6] = (high >>> 8) & 0xff;
  tail[tailLength - 5] = high & 0xff;
  tail[tailLength - 4] = low >>> 24;
  tail[tailLength - 3] = (low >>> 16) & 0xff;
  tail[tailLength - 2] = (low >>> 8) & 0xff;
  tail[tailLength - 1] = low & 0xff;
  for (let offset = 0; offset < tailLength; offset += BLOCK_BYTES) compress(h, tail, offset, w);
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) {
    const v = h[i] ?? 0;
    out[i * 4] = v >>> 24;
    out[i * 4 + 1] = (v >>> 16) & 0xff;
    out[i * 4 + 2] = (v >>> 8) & 0xff;
    out[i * 4 + 3] = v & 0xff;
  }
  return out;
}

/** SHA-256 digest (32 bytes). */
export function sha256(data: Uint8Array): Uint8Array {
  return finish(INITIAL_STATE, 0, data);
}

/** UTF-8 bytes of a string, without relying on `TextEncoder` being typed on every runtime. */
export function utf8(text: string): Uint8Array {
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

/** Lower-case hex of a byte array. */
export function toHex(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

const HEX_PATTERN = /^(?:[0-9a-f]{2})*$/;

/** Bytes of an even-length lower-case hex string; `null` for anything else. */
export function fromHex(hex: string): Uint8Array | null {
  if (!HEX_PATTERN.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** SHA-256 of the UTF-8 bytes of `text`, as lower-case hex. */
export function sha256Hex(text: string): string {
  return toHex(sha256(utf8(text)));
}

/**
 * HMAC-SHA256 with the keyed inner and outer states computed once, so a DRBG that calls `digest`
 * thousands of times with the same key pays two compressions per call instead of four.
 */
export class HmacSha256 {
  private readonly inner: number[];
  private readonly outer: number[];

  constructor(key: Uint8Array) {
    const block = new Uint8Array(BLOCK_BYTES);
    block.set(key.length > BLOCK_BYTES ? sha256(key) : key);
    const ipad = block.map((b) => b ^ 0x36);
    const opad = block.map((b) => b ^ 0x5c);
    const w = new Array<number>(64).fill(0);
    this.inner = [...INITIAL_STATE];
    compress(this.inner, ipad, 0, w);
    this.outer = [...INITIAL_STATE];
    compress(this.outer, opad, 0, w);
  }

  digest(message: Uint8Array): Uint8Array {
    return finish(this.outer, BLOCK_BYTES, finish(this.inner, BLOCK_BYTES, message));
  }
}

/** HMAC-SHA256(key, message), 32 bytes. */
export function hmacSha256(key: Uint8Array, message: Uint8Array): Uint8Array {
  return new HmacSha256(key).digest(message);
}

/** Constant-shape comparison of two hex strings (lengths are public, contents are compared fully). */
export function hexEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
