import { Money, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { CartErrors } from './cart-errors';

/** Ways a counter takes money (SPEC: split payments by cash, UPI and card). */
export const TENDER_METHODS = ['cash', 'upi', 'card'] as const;
export type TenderMethod = (typeof TENDER_METHODS)[number];

export interface Tender {
  /** Local id for editing the split. */
  readonly id: string;
  readonly method: TenderMethod;
  /** What this payment settles. */
  readonly amount: Money;
  /** Cash handed over (may exceed `amount`; the difference is change). Null for UPI and card. */
  readonly tendered: Money | null;
  /** UPI transaction id or card slip number, when the cashier notes one. */
  readonly reference: string | null;
}

export interface TenderPlan {
  readonly tenders: readonly Tender[];
  /** Cash to hand back: tendered minus amount over the cash payments. */
  readonly change: Money;
  /** Paid at the counter, vouchers taken as payment included. */
  readonly settled: Money;
  /** Left on the customer's account (a credit sale). */
  readonly outstanding: Money;
}

export const MAX_TENDERS = 10;

export interface PlanTendersInput {
  readonly grandTotal: Money;
  readonly tenders: readonly Tender[];
  /** Vouchers accepted as payment for this bill. */
  readonly voucherTotal: Money;
  /** A named customer may owe the remainder; a walk-in pays in full. */
  readonly hasCustomer: boolean;
}

/**
 * Checks a split payment the way the sales module's `planTenders` does before checkout: every
 * payment above zero, only cash has a tendered amount and it covers the cash share, nothing paid
 * beyond the bill, and an unpaid remainder only for a named customer.
 */
export function planTenders(input: PlanTendersInput): Result<TenderPlan, DomainError> {
  const { grandTotal, tenders } = input;
  const currency = grandTotal.currency;
  if (tenders.length > MAX_TENDERS) return err(CartErrors.TooManyTenders());
  let change = Money.zero(currency);
  for (const tender of tenders) {
    if (!tender.amount.currency.equals(currency) || !tender.amount.isPositive()) {
      return err(CartErrors.TenderInvalid({ tenderId: tender.id }));
    }
    if (tender.tendered !== null) {
      if (tender.method !== 'cash') return err(CartErrors.TenderInvalid({ tenderId: tender.id }));
      if (!tender.tendered.currency.equals(currency) || tender.tendered.lessThan(tender.amount)) {
        return err(CartErrors.CashShort({ tenderId: tender.id }));
      }
      change = change.add(tender.tendered.subtract(tender.amount));
    }
  }
  const settled = Money.sum(
    tenders.map((tender) => tender.amount),
    currency,
  ).add(input.voucherTotal);
  if (settled.greaterThan(grandTotal)) return err(CartErrors.PaymentsExceedBill());
  const outstanding = grandTotal.subtract(settled);
  if (outstanding.isPositive() && !input.hasCustomer) return err(CartErrors.CreditNeedsCustomer());
  return ok({ tenders, change, settled, outstanding });
}

/** What is still to collect after the payments entered so far (never below zero). */
export function remainingDue(
  grandTotal: Money,
  tenders: readonly Tender[],
  voucherTotal: Money,
): Money {
  const paid = Money.sum(
    tenders.map((tender) => tender.amount),
    grandTotal.currency,
  ).add(voucherTotal);
  const left = grandTotal.subtract(paid);
  return left.isNegative() ? Money.zero(grandTotal.currency) : left;
}

/**
 * Change for a cash payment as the cashier types the note received: tendered minus the cash share,
 * or null while the note does not cover it yet.
 */
export function changeFor(amount: Money, tendered: Money | null): Money | null {
  if (tendered === null || tendered.lessThan(amount)) return null;
  return tendered.subtract(amount);
}

/** A new payment pre-filled with whatever is still due, the common one-tap case. */
export function newTender(id: string, method: TenderMethod, due: Money): Tender {
  return { id, method, amount: due, tendered: null, reference: null };
}
