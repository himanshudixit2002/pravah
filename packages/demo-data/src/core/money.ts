/**
 * Money in the demo world is always bigint paise (CONVENTIONS: never floating point). Generators
 * state prices in whole rupees or paise and convert once, here.
 */
export const CURRENCY = 'INR' as const;
export const PAISE_PER_RUPEE = 100n;

/** The contracts' money shape: minor units as a decimal string. */
export interface MoneyDto {
  readonly amount: string;
  readonly currency: typeof CURRENCY;
}

/** Whole rupees to paise. */
export function rupees(amount: number): bigint {
  if (!Number.isSafeInteger(amount)) throw new RangeError(`rupees must be whole, got ${amount}`);
  return BigInt(amount) * PAISE_PER_RUPEE;
}

/** Paise as the contracts' `{ amount, currency }`. */
export function moneyDto(paise: bigint): MoneyDto {
  return { amount: paise.toString(), currency: CURRENCY };
}

/** `numerator / denominator` rounded half away from zero, the kernel's default rounding. */
export function divideHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new RangeError('denominator must be positive');
  const negative = numerator < 0n;
  const magnitude = negative ? -numerator : numerator;
  const quotient = (magnitude * 2n + denominator) / (denominator * 2n);
  return negative ? -quotient : quotient;
}

/** `amount * basisPoints / 10_000`, rounded half up. */
export function applyBasisPoints(amount: bigint, basisPoints: number): bigint {
  if (!Number.isInteger(basisPoints) || basisPoints < 0) {
    throw new RangeError(`basis points must be a non-negative integer, got ${basisPoints}`);
  }
  return divideHalfUp(amount * BigInt(basisPoints), 10_000n);
}

/** GST on one taxable amount: CGST + SGST within the state, IGST across states (paise). */
export interface GstSplit {
  readonly cgst: bigint;
  readonly sgst: bigint;
  readonly igst: bigint;
  readonly total: bigint;
}

/**
 * Splits GST the way an Indian invoice shows it. Intra-state halves the rate into CGST and SGST,
 * each rounded on its own (so an odd paisa can make the halves differ from the IGST figure).
 */
export function gstFor(taxable: bigint, rateBasisPoints: number, interState: boolean): GstSplit {
  if (interState) {
    const igst = applyBasisPoints(taxable, rateBasisPoints);
    return { cgst: 0n, sgst: 0n, igst, total: igst };
  }
  if (!Number.isInteger(rateBasisPoints) || rateBasisPoints < 0) {
    throw new RangeError(`basis points must be a non-negative integer, got ${rateBasisPoints}`);
  }
  const half = divideHalfUp(taxable * BigInt(rateBasisPoints), 20_000n);
  return { cgst: half, sgst: half, igst: 0n, total: half * 2n };
}

/** `12345n` paise as `"123.45"`, the major-unit text bank statement exports carry. */
export function formatMajor(paise: bigint): string {
  const negative = paise < 0n;
  const magnitude = negative ? -paise : paise;
  const whole = magnitude / PAISE_PER_RUPEE;
  const fraction = (magnitude % PAISE_PER_RUPEE).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${whole.toString()}.${fraction}`;
}
