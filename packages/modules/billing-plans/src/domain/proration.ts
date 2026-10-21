import { Money } from '@pravah/kernel';
import { daysBetweenCeil } from './billing-cycle';

/**
 * Proration for a mid-period plan change. The formula is defined here once and mirrored exactly by
 * `public.billing_proration` in the migration (pgTAP proves both agree on fixed inputs):
 *
 *   totalDays     = max(1, ceil((periodEnd - periodStart) / 1 day))
 *   remainingDays = min(totalDays, max(0, ceil((periodEnd - now) / 1 day)))
 *   credit        = roundHalfUp(currentPrice x remainingDays / totalDays)   unused days of the old plan
 *   charge        = roundHalfUp(newPrice x remainingDays / totalDays)       remaining days of the new plan
 *   net           = max(charge - credit, 0)                                 what is invoiced now
 *
 * Rounding is HALF_UP on integer minor units, so `net` never exceeds `newPrice` and is never negative.
 */
export interface ProrationInput {
  readonly currentPrice: Money;
  readonly newPrice: Money;
  readonly periodStart: Date;
  readonly periodEnd: Date;
  readonly now: Date;
}

export interface Proration {
  readonly totalDays: number;
  readonly remainingDays: number;
  readonly credit: Money;
  readonly charge: Money;
  readonly net: Money;
}

export function prorate(input: ProrationInput): Proration {
  const totalDays = Math.max(1, daysBetweenCeil(input.periodStart, input.periodEnd));
  const remainingDays = Math.min(totalDays, daysBetweenCeil(input.now, input.periodEnd));
  const credit = share(input.currentPrice, remainingDays, totalDays);
  const charge = share(input.newPrice, remainingDays, totalDays);
  const net = Money.max(charge.subtract(credit), Money.zero(charge.currency));
  return { totalDays, remainingDays, credit, charge, net };
}

function share(price: Money, remainingDays: number, totalDays: number): Money {
  return price.multiplyRational(BigInt(remainingDays), BigInt(totalDays), 'HALF_UP');
}
