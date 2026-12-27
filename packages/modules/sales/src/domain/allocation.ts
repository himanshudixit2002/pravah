import { Money } from '@pravah/kernel';

/**
 * Splits `pool` across `weights` (non-negative bigints) with the largest-remainder method, so the
 * shares always add up to the pool exactly. Ties go to the earlier index, which keeps the result
 * deterministic (the SQL side never re-allocates: it stores what TypeScript computed).
 * All-zero weights share the pool equally.
 */
export function allocateByWeights(pool: Money, weights: readonly bigint[]): Money[] {
  if (weights.length === 0) return [];
  if (weights.some((w) => w < 0n)) throw new RangeError('weights must be non-negative');
  const total = weights.reduce((a, b) => a + b, 0n);
  const effective = total === 0n ? weights.map(() => 1n) : weights;
  const sum = total === 0n ? BigInt(weights.length) : total;
  const negative = pool.amount < 0n;
  const magnitude = negative ? -pool.amount : pool.amount;
  const shares = effective.map((w) => (magnitude * w) / sum);
  const remainders = effective.map((w, i) => ({ i, r: (magnitude * w) % sum }));
  let left = magnitude - shares.reduce((a, b) => a + b, 0n);
  remainders.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (const { i } of remainders) {
    if (left === 0n) break;
    if ((effective[i] ?? 0n) === 0n) continue;
    shares[i] = (shares[i] ?? 0n) + 1n;
    left -= 1n;
  }
  return shares.map((s) => Money.of(negative ? -s : s, pool.currency));
}
