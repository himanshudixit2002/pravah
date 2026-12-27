import { Money, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { SalesErrors } from './errors';
import { type PaymentMethod } from './payment-record';

/** One tender at the counter: cash, UPI, card... `tendered` is the cash handed over. */
export interface TenderInput {
  readonly method: PaymentMethod;
  readonly amount: Money;
  readonly tendered: Money | null;
  readonly reference: string | null;
}

export interface TenderPlan {
  readonly tenders: readonly TenderInput[];
  /** Cash handed back: Σ (tendered − amount) over cash tenders. */
  readonly change: Money;
  /** Paid at the counter, vouchers included. */
  readonly settled: Money;
  /** Left on the customer's account (a credit sale). */
  readonly outstanding: Money;
}

export const MAX_TENDERS = 10;

/**
 * Checks split payments against the bill: every tender positive, cash tendered at least the
 * amount it pays, nothing paid beyond the grand total, and an unpaid remainder only when a
 * customer is named (the shop must know who owes it). `credit` is not a tender: it is the
 * remainder. Voucher tenders (promotional-expense redemptions) count towards the bill.
 */
export function planTenders(input: {
  grandTotal: Money;
  tenders: readonly TenderInput[];
  voucherTotal: Money;
  hasCustomer: boolean;
}): Result<TenderPlan, DomainError> {
  const currency = input.grandTotal.currency.code;
  const bad = (reason: string) => err(SalesErrors.TenderInvalid({ reason }));
  if (input.tenders.length > MAX_TENDERS) return bad('too many tenders');
  let change = Money.zero(currency);
  for (const t of input.tenders) {
    if (t.method === 'credit') return bad('credit is the unpaid remainder, not a tender');
    if (t.amount.currency.code !== currency || !t.amount.isPositive()) return bad('amounts must be positive');
    if (t.tendered !== null) {
      if (t.method !== 'cash') return bad('only cash has a tendered amount');
      if (t.tendered.currency.code !== currency || t.tendered.lessThan(t.amount)) {
        return bad('cash tendered is less than the amount');
      }
      change = change.add(t.tendered.subtract(t.amount));
    }
  }
  const settled = Money.sum(
    input.tenders.map((t) => t.amount),
    currency,
  ).add(input.voucherTotal);
  if (settled.greaterThan(input.grandTotal)) return bad('payments exceed the bill');
  const outstanding = input.grandTotal.subtract(settled);
  if (outstanding.isPositive() && !input.hasCustomer) return err(SalesErrors.CreditRequiresCustomer());
  return ok({ tenders: input.tenders, change, settled, outstanding });
}
