import { SeededRandomnessSource, type RandomnessSource } from '@pravah/kernel';

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** 32-bit FNV-1a of a string: stable labels for random sub-streams and deterministic keys. */
export function fnv1a32(text: string, seed: number = FNV_OFFSET): number {
  let hash = seed >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash >>> 0;
}

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DIGITS = '0123456789';

/**
 * Deterministic randomness for the demo world, built on the kernel's seeded xoshiro source (never
 * `Math.random`). `fork(label)` derives an independent stream per business and per data set, so
 * adding a product to one catalog never reshuffles another business's invoices.
 */
export class DemoRandom {
  private constructor(
    private readonly source: RandomnessSource,
    readonly seed: number,
  ) {}

  static create(seed: number): DemoRandom {
    return new DemoRandom(new SeededRandomnessSource(seed), seed >>> 0);
  }

  /** An independent stream whose values depend only on this stream's seed and the label. */
  fork(label: string): DemoRandom {
    return DemoRandom.create(fnv1a32(`${this.seed}/${label}`));
  }

  /** Uniform integer in `[min, max]` (both inclusive). */
  int(min: number, max: number): number {
    if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
      throw new RangeError(`invalid integer range ${min}..${max}`);
    }
    return min + this.source.int(max - min + 1);
  }

  /** True with the given probability (0 to 1), at a resolution of one in a million. */
  chance(probability: number): boolean {
    if (probability <= 0) return false;
    if (probability >= 1) return true;
    return this.source.int(1_000_000) < Math.round(probability * 1_000_000);
  }

  pick<T>(items: readonly T[]): T {
    const item = items[this.source.int(items.length)];
    if (item === undefined) throw new RangeError('cannot pick from an empty list');
    return item;
  }

  /** One value, each with probability proportional to its positive integer weight. */
  pickWeighted<T>(items: readonly { readonly value: T; readonly weight: number }[]): T {
    const total = items.reduce((sum, item) => sum + item.weight, 0);
    if (total <= 0) throw new RangeError('weights must add up to more than zero');
    let roll = this.source.int(total);
    for (const item of items) {
      if (roll < item.weight) return item.value;
      roll -= item.weight;
    }
    throw new RangeError('unreachable: weighted roll out of range');
  }

  /** A Fisher-Yates shuffled copy. */
  shuffle<T>(items: readonly T[]): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = this.source.int(i + 1);
      const a = out[i];
      const b = out[j];
      if (a === undefined || b === undefined) throw new RangeError('unreachable: shuffle index');
      out[i] = b;
      out[j] = a;
    }
    return out;
  }

  /** `count` distinct items in random order (all of them when `count` exceeds the list). */
  sample<T>(items: readonly T[], count: number): T[] {
    return this.shuffle(items).slice(0, Math.max(0, count));
  }

  digits(length: number): string {
    return this.fromAlphabet(DIGITS, length);
  }

  letters(length: number): string {
    return this.fromAlphabet(UPPER, length);
  }

  /** Lower-case hexadecimal, e.g. a provably-fair server seed. */
  hex(byteLength: number): string {
    return Array.from(this.source.bytes(byteLength), (b) => b.toString(16).padStart(2, '0')).join(
      '',
    );
  }

  private fromAlphabet(alphabet: string, length: number): string {
    let out = '';
    for (let i = 0; i < length; i += 1) out += alphabet.charAt(this.source.int(alphabet.length));
    return out;
  }
}
