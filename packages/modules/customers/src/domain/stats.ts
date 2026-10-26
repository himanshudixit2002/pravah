import { Money, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { DEFAULT_CURRENCY, type InvoiceId } from './types';

/**
 * One row per invoice a customer was billed for. Kept so stats can be re-summed exactly (merges) and so
 * every sales event is idempotent and order-independent: the outbox redelivers failed events later
 * (ADR-0004), so a payment, credit note or void may arrive before the issue it refers to. Whichever fact
 * comes first creates the row; each fact sets only its own field; only issued, open rows count.
 */
export interface InvoiceBalance {
  readonly organizationId: OrganizationId;
  readonly invoiceId: InvoiceId;
  readonly customerId: CustomerId;
  readonly currency: string;
  /** Null until `InvoiceIssued` is seen. */
  readonly grandTotalMinor: bigint | null;
  readonly issuedAt: Date | null;
  /** The smallest `remaining` any payment event reported (payments only lower it); null before one. */
  readonly remainingMinor: bigint | null;
  /** `InvoicePaid` was seen. */
  readonly fullyPaid: boolean;
  /** creditNoteId -> credited minor units */
  readonly credits: Readonly<Record<string, bigint>>;
  /** Void is sticky: an issue fact delivered after the void cannot reopen the invoice. */
  readonly status: 'open' | 'void';
  readonly updatedAt: Date;
}

/** An issued, open balance: the only kind that counts toward stats. */
export type CountedBalance = InvoiceBalance & {
  readonly grandTotalMinor: bigint;
  readonly issuedAt: Date;
};

/** Which invoice of which customer a fact is about; the first fact creates the balance from it. */
export interface BalanceRef {
  readonly organizationId: OrganizationId;
  readonly invoiceId: InvoiceId;
  readonly customerId: CustomerId;
  readonly currency: string;
}

export interface CustomerStats {
  readonly customerId: CustomerId;
  readonly organizationId: OrganizationId;
  readonly visitCount: number;
  readonly lifetimeSpend: Money;
  readonly outstanding: Money;
  readonly firstPurchaseAt: Date | null;
  readonly lastPurchaseAt: Date | null;
  readonly updatedAt: Date;
}

export function emptyStats(
  organizationId: OrganizationId,
  customerId: CustomerId,
  now: Date,
  currency: string = DEFAULT_CURRENCY,
): CustomerStats {
  return {
    customerId,
    organizationId,
    visitCount: 0,
    lifetimeSpend: Money.zero(currency),
    outstanding: Money.zero(currency),
    firstPurchaseAt: null,
    lastPurchaseAt: null,
    updatedAt: now,
  };
}

/** The row the first fact about an invoice creates, whichever fact that is. */
export function openBalance(ref: BalanceRef, now: Date): InvoiceBalance {
  return {
    organizationId: ref.organizationId,
    invoiceId: ref.invoiceId,
    customerId: ref.customerId,
    currency: ref.currency,
    grandTotalMinor: null,
    issuedAt: null,
    remainingMinor: null,
    fullyPaid: false,
    credits: {},
    status: 'open',
    updatedAt: now,
  };
}

/** True for an issued, open invoice: voided or not-yet-issued balances count for nothing. */
export function isCounted(balance: InvoiceBalance): balance is CountedBalance {
  return balance.status === 'open' && balance.grandTotalMinor !== null && balance.issuedAt !== null;
}

export function creditedMinor(balance: InvoiceBalance): bigint {
  return Object.values(balance.credits).reduce((a, b) => a + b, 0n);
}

/** Paid so far: everything once `InvoicePaid` was seen, else total minus the smallest remaining (clamped). */
export function paidMinor(balance: InvoiceBalance): bigint {
  const total = balance.grandTotalMinor;
  if (total === null) return 0n;
  if (balance.fullyPaid) return total;
  const paid = total - (balance.remainingMinor ?? total);
  return paid < 0n ? 0n : paid > total ? total : paid;
}

/** Outstanding of one invoice: total minus payments and credits, never negative; zero unless counted. */
export function outstandingMinor(balance: InvoiceBalance): bigint {
  if (!isCounted(balance)) return 0n;
  const due = balance.grandTotalMinor - paidMinor(balance) - creditedMinor(balance);
  return due < 0n ? 0n : due;
}

/**
 * Re-sums a customer's stats from their balances. Visit count and purchase dates follow issued, open
 * invoices; lifetime spend is totals minus credit notes; voided or not-yet-issued rows count for nothing.
 * `app.customers_resum_stats` computes the same in SQL.
 */
export function summarizeBalances(
  organizationId: OrganizationId,
  customerId: CustomerId,
  balances: readonly InvoiceBalance[],
  now: Date,
  currency: string = DEFAULT_CURRENCY,
): CustomerStats {
  let visitCount = 0;
  let lifetime = 0n;
  let outstanding = 0n;
  let first: Date | null = null;
  let last: Date | null = null;
  for (const b of balances) {
    if (b.customerId !== customerId || b.organizationId !== organizationId) continue;
    if (!isCounted(b)) continue;
    visitCount += 1;
    const spend = b.grandTotalMinor - creditedMinor(b);
    lifetime += spend < 0n ? 0n : spend;
    outstanding += outstandingMinor(b);
    if (first === null || b.issuedAt < first) first = b.issuedAt;
    if (last === null || b.issuedAt > last) last = b.issuedAt;
  }
  return {
    customerId,
    organizationId,
    visitCount,
    lifetimeSpend: Money.of(lifetime, currency),
    outstanding: Money.of(outstanding, currency),
    firstPurchaseAt: first,
    lastPurchaseAt: last,
    updatedAt: now,
  };
}

export interface IssuedInput {
  readonly grandTotal: Money;
  readonly issuedAt: Date;
}

/** The first issue fact wins: a redelivered (or late duplicate) issue changes nothing. */
export function recordIssued(
  balance: InvoiceBalance,
  input: IssuedInput,
  now: Date,
): InvoiceBalance {
  if (balance.issuedAt !== null) return balance;
  return {
    ...balance,
    currency: input.grandTotal.currency.code,
    grandTotalMinor: input.grandTotal.amount,
    issuedAt: input.issuedAt,
    updatedAt: now,
  };
}

/** `remaining` comes from the event; the smallest one seen is the latest state, so replays are no-ops. */
export function recordPayment(
  balance: InvoiceBalance,
  remaining: Money,
  now: Date,
): InvoiceBalance {
  const current = balance.remainingMinor;
  if (current !== null && current <= remaining.amount) return balance;
  return { ...balance, remainingMinor: remaining.amount, updatedAt: now };
}

export function recordPaid(balance: InvoiceBalance, now: Date): InvoiceBalance {
  return balance.fullyPaid ? balance : { ...balance, fullyPaid: true, updatedAt: now };
}

export function recordVoided(balance: InvoiceBalance, now: Date): InvoiceBalance {
  return balance.status === 'void' ? balance : { ...balance, status: 'void', updatedAt: now };
}

export function recordCreditNote(
  balance: InvoiceBalance,
  creditNoteId: string,
  total: Money,
  now: Date,
): InvoiceBalance {
  if (Object.prototype.hasOwnProperty.call(balance.credits, creditNoteId)) return balance;
  return {
    ...balance,
    credits: { ...balance.credits, [creditNoteId]: total.amount },
    updatedAt: now,
  };
}
