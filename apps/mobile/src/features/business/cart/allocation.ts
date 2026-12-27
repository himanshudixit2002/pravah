import { Money } from '@pravah/kernel';

/**
 * Splits `pool` across non-negative `weights` with the largest-remainder method, so the shares add
 * up to the pool to the paisa. Ties go to the earlier index and all-zero weights share equally:
 * the same rule the sales and tax modules use, so a bill discount lands on the same lines here as
 * on the issued invoice.
 */
export function allocateByWeights(pool: Money, weights: readonly bigint[]): Money[] {
  if (weights.length === 0) return [];
  if (weights.some((weight) => weight < 0n)) throw new RangeError('weights must be non-negative');
  const total = weights.reduce((sum, weight) => sum + weight, 0n);
  const effective = total === 0n ? weights.map(() => 1n) : weights;
  const divisor = total === 0n ? BigInt(weights.length) : total;
  const negative = pool.amount < 0n;
  const magnitude = negative ? -pool.amount : pool.amount;
  const shares = effective.map((weight) => (magnitude * weight) / divisor);
  const remainders = effective.map((weight, index) => ({
    index,
    remainder: (magnitude * weight) % divisor,
  }));
  let left = magnitude - shares.reduce((sum, share) => sum + share, 0n);
  remainders.sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  );
  for (const { index } of remainders) {
    if (left === 0n) break;
    if ((effective[index] ?? 0n) === 0n) continue;
    shares[index] = (shares[index] ?? 0n) + 1n;
    left -= 1n;
  }
  return shares.map((share) => Money.of(negative ? -share : share, pool.currency));
}
