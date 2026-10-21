import { Money } from '@pravah/kernel';

/**
 * Shares `total` across `weights` (non-negative bigints) without losing a unit: the largest-remainder
 * method on bigint, so weights may be paise amounts beyond the safe integer range of `Money.allocate`.
 * All-zero weights share equally; an empty list returns an empty list.
 */
export function allocateByWeights(total: Money, weights: readonly bigint[]): Money[] {
  if (weights.length === 0) return [];
  if (weights.some((w) => w < 0n)) throw new RangeError('weights must be non-negative');
  const sum = weights.reduce((a, b) => a + b, 0n);
  const effective = sum === 0n ? weights.map(() => 1n) : weights;
  const effectiveSum = sum === 0n ? BigInt(weights.length) : sum;
  const negative = total.amount < 0n;
  const magnitude = negative ? -total.amount : total.amount;
  const shares = effective.map((w) => (magnitude * w) / effectiveSum);
  const remainders = effective.map((w, i) => ({
    i,
    remainder: magnitude * w - (shares[i] ?? 0n) * effectiveSum,
  }));
  let leftover = magnitude - shares.reduce((a, b) => a + b, 0n);
  // Hand the leftover units to the lines with the largest remainders (stable on ties).
  remainders.sort((a, b) =>
    a.remainder === b.remainder ? a.i - b.i : a.remainder > b.remainder ? -1 : 1,
  );
  for (const { i } of remainders) {
    if (leftover === 0n) break;
    shares[i] = (shares[i] ?? 0n) + 1n;
    leftover -= 1n;
  }
  return shares.map((s) => Money.of(negative ? -s : s, total.currency));
}
