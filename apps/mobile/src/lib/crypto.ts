import { unbiasedInt, type Id, type IdGenerator, type RandomnessSource } from '@pravah/kernel';
import * as Crypto from 'expo-crypto';

/**
 * Kernel randomness ports backed by expo-crypto. Hermes has no Web Crypto global, so the kernel's
 * `CryptoIdGenerator` / `CryptoRandomnessSource` would refuse to start; these use the platform's
 * secure random generator through the Expo module instead.
 */
export class ExpoCryptoIdGenerator implements IdGenerator {
  next<B extends string = string>(): Id<B> {
    return Crypto.randomUUID() as Id<B>;
  }
}

/** expo-crypto caps one `getRandomBytes` call at 1024 bytes. */
const MAX_BYTES_PER_CALL = 1024;

export class ExpoCryptoRandomnessSource implements RandomnessSource {
  bytes(length: number): Uint8Array {
    const out = new Uint8Array(length);
    for (let offset = 0; offset < length; offset += MAX_BYTES_PER_CALL) {
      const size = Math.min(MAX_BYTES_PER_CALL, length - offset);
      out.set(Crypto.getRandomBytes(size), offset);
    }
    return out;
  }

  int(maxExclusive: number): number {
    return unbiasedInt((n) => this.bytes(n), maxExclusive);
  }
}
