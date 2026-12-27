import { Percentage, type Money } from '@pravah/kernel';
import { daysBetween, type IsoDate } from './dates';

export interface LateFeeInput {
  readonly outstanding: Money;
  /** Organization setting: basis points of the outstanding amount per month; null disables. */
  readonly basisPointsPerMonth: number | null;
  readonly dueOn: IsoDate;
  readonly asOn: IsoDate;
}

export interface LateFee {
  /** `YYYY-MM`: one late fee per invoice per month. */
  readonly period: string;
  readonly daysOverdue: number;
  readonly amount: Money;
}

/**
 * The late fee an overdue invoice attracts for the month of `asOn`: the configured percentage of
 * the outstanding amount, half-up to the paisa. Null when fees are off, the invoice is not overdue
 * or the fee would be zero.
 */
export function lateFeeFor(input: LateFeeInput): LateFee | null {
  if (input.basisPointsPerMonth === null || input.basisPointsPerMonth <= 0) return null;
  const daysOverdue = daysBetween(input.dueOn, input.asOn);
  if (daysOverdue < 1 || !input.outstanding.isPositive()) return null;
  const amount = input.outstanding.percentage(Percentage.fromBasisPoints(input.basisPointsPerMonth));
  return amount.isPositive() ? { period: input.asOn.slice(0, 7), daysOverdue, amount } : null;
}
