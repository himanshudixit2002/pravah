import { describe, expect, it } from 'vitest';
import { MemoryLogger, noopLogger } from './logger';
import { CryptoRandomnessSource, SeededRandomnessSource, unbiasedInt } from './randomness';

describe('MemoryLogger', () => {
  it('records with inherited fields', () => {
    const log = new MemoryLogger({ app: 'test' });
    log.debug('a');
    log.info('b', { x: 1 });
    log.warn('c');
    log.error('d');
    log.child({ correlationId: 'cid' }).info('e');
    expect(log.records.map((r) => r.level)).toEqual(['debug', 'info', 'warn', 'error', 'info']);
    expect(log.records[1]?.fields).toEqual({ app: 'test', x: 1 });
    expect(log.records[4]?.fields).toEqual({ app: 'test', correlationId: 'cid' });
    expect(() => noopLogger.child({}).info('x')).not.toThrow();
  });
});

describe('Randomness', () => {
  it('seeded source is deterministic and the crypto source is not', () => {
    const a = new SeededRandomnessSource(42);
    const b = new SeededRandomnessSource(42);
    expect(Array.from(a.bytes(10))).toEqual(Array.from(b.bytes(10)));
    expect(a.int(100)).toBe(b.int(100));
    expect(new SeededRandomnessSource(0).bytes(3)).toHaveLength(3);
    const c = new CryptoRandomnessSource();
    expect(c.bytes(70_000)).toHaveLength(70_000);
    expect(Array.from(c.bytes(16))).not.toEqual(Array.from(c.bytes(16)));
    expect(c.int(1)).toBe(0);
  });

  it('int is in range and roughly uniform', () => {
    const src = new SeededRandomnessSource(7);
    const counts = new Array<number>(6).fill(0);
    for (let i = 0; i < 6000; i += 1) {
      const v = src.int(6);
      expect(v >= 0 && v < 6).toBe(true);
      counts[v] = (counts[v] ?? 0) + 1;
    }
    for (const c of counts) expect(Math.abs(c - 1000)).toBeLessThan(150);
    expect(() => unbiasedInt(() => new Uint8Array(4), 0)).toThrow(RangeError);
    expect(() => unbiasedInt(() => new Uint8Array(4), 1.5)).toThrow(RangeError);
    // Rejection sampling: first draw at the top of the range is rejected, second accepted.
    let calls = 0;
    const result = unbiasedInt(() => {
      calls += 1;
      return calls === 1 ? new Uint8Array([255, 255, 255, 255]) : new Uint8Array([0, 0, 0, 5]);
    }, 10);
    expect(result).toBe(5);
    expect(calls).toBe(2);
  });
});
