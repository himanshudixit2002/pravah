import { Money } from '@pravah/kernel';
import { TENDER_METHODS, type TenderMethod } from '../cart/tenders';
import { type MethodAmountDto } from '../data/gateways/sales';

export interface CashCloseRow {
  readonly method: TenderMethod;
  readonly expected: Money;
  /** What the cashier counted (cash) or read off the terminal and UPI app; null until entered. */
  readonly counted: Money | null;
  /** Counted minus expected: positive is extra, negative is short. */
  readonly variance: Money | null;
}

/**
 * One row per payment method for the end-of-day close: what the session's sales say the drawer
 * and terminals should hold, what was counted, and the difference. Methods the server did not
 * list expect zero.
 */
export function cashCloseRows(
  expected: readonly MethodAmountDto[],
  counted: Readonly<Partial<Record<TenderMethod, Money | null>>>,
  currency: string,
): CashCloseRow[] {
  return TENDER_METHODS.map((method) => {
    const listed = expected.find((entry) => entry.method === method);
    const expectedAmount =
      listed === undefined ? Money.zero(currency) : Money.fromJSON(listed.amount);
    const countedAmount = counted[method] ?? null;
    return {
      method,
      expected: expectedAmount,
      counted: countedAmount,
      variance: countedAmount === null ? null : countedAmount.subtract(expectedAmount),
    };
  });
}

/** The day's difference over every method; null while any method is still uncounted. */
export function totalVariance(rows: readonly CashCloseRow[], currency: string): Money | null {
  let total = Money.zero(currency);
  for (const row of rows) {
    if (row.variance === null) return null;
    total = total.add(row.variance);
  }
  return total;
}

/** What `CloseCashSession` receives: every method, counted. */
export function countedAmounts(rows: readonly CashCloseRow[]): MethodAmountDto[] | null {
  const counted: MethodAmountDto[] = [];
  for (const row of rows) {
    if (row.counted === null) return null;
    counted.push({ method: row.method, amount: row.counted.toJSON() });
  }
  return counted;
}
