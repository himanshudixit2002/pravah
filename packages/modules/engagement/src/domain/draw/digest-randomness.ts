import { unbiasedInt, type RandomnessSource } from '@pravah/kernel';
import { HmacSha256 } from '../crypto/sha256';

/**
 * Deterministic random stream derived from a draw digest (counter-mode HMAC-SHA256):
 * `block(i) = HMAC-SHA256(key = digest, message = uint32_be(i))`, `i = 0, 1, 2, ...`, concatenated.
 * Integers use the kernel's `unbiasedInt` (4 bytes big-endian, rejection sampling), so any verifier can
 * reproduce the exact sequence from the published proof. Never used to create secrets: the server
 * seed comes from the injected `RandomnessSource` (Web Crypto in production).
 */
export class DigestRandomness implements RandomnessSource {
  private readonly hmac: HmacSha256;
  private counter = 0;
  private buffer: Uint8Array = new Uint8Array(0);
  private offset = 0;

  constructor(digest: Uint8Array) {
    if (digest.length !== 32) throw new RangeError('digest must be 32 bytes');
    this.hmac = new HmacSha256(digest);
  }

  bytes(length: number): Uint8Array {
    const out = new Uint8Array(length);
    let written = 0;
    while (written < length) {
      if (this.offset >= this.buffer.length) this.refill();
      const take = Math.min(length - written, this.buffer.length - this.offset);
      out.set(this.buffer.subarray(this.offset, this.offset + take), written);
      this.offset += take;
      written += take;
    }
    return out;
  }

  int(maxExclusive: number): number {
    return unbiasedInt((n) => this.bytes(n), maxExclusive);
  }

  private refill(): void {
    const c = this.counter;
    this.buffer = this.hmac.digest(
      Uint8Array.from([(c >>> 24) & 0xff, (c >>> 16) & 0xff, (c >>> 8) & 0xff, c & 0xff]),
    );
    this.offset = 0;
    this.counter += 1;
  }
}
