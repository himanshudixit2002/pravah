import { Money, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { DEFAULT_CURRENCY, type InvoiceId } from './types';

/**
 * One row per invoice a customer was billed for. Kept so stats can be re-summed exactly (merges) and so
 * every sales event is idempotent: a redelivered payment event sets the same `paid`, a redelivered
 * credit note is recognised by id.
 */
export interface InvoiceBalance {
  readonly organizationId: OrganizationId;
  readonly invoiceId: InvoiceId;
  readonly customerId: CustomerId;
  readonly currency: string;
  readonly grandTotalMinor: bigint;
  readonly paidMinor: bigint;
  /** creditNoteId -> credited minor units */
  readonly credits: Readonly<Record<string, bigint>>;
  readonly status: 'open' | 'void';
  readonly issuedAt: Date;
  readonly updatedAt: Date;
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

export function creditedMinor(balance: InvoiceBalance): bigint {
  return Object.values(balance.credits).reduce((a, b) => a + b, 0n);
}

/** Outstanding of one invoice: total minus payments and credits, never negative. */
export function outstandingMinor(balance: InvoiceBalance): bigint {
  if (balance.status === 'void') return 0n;
  const due = balance.grandTotalMinor - balance.paidMinor - creditedMinor(balance);
  return due < 0n ? 0n : due;
}

/**
 * Re-sums a customer's stats from their balances. Visit count and purchase dates follow open invoices;
 * lifetime spend is totals minus credit notes; voided invoices count for nothing.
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
    if (b.status === 'void') continue;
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
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly invoiceId: InvoiceId;
  readonly grandTotal: Money;
  readonly issuedAt: Date;
}

/** Idempotent: an invoice already recorded keeps its balance (the event was redelivered). */
export function recordIssued(
  existing: InvoiceBalance | null,
  input: IssuedInput,
  now: Date,
): InvoiceBalance {
  if (existing !== null) return existing;
  return {
    organizationId: input.organizationId,
    invoiceId: input.invoiceId,
    customerId: input.customerId,
    currency: input.grandTotal.currency.code,
    grandTotalMinor: input.grandTotal.amount,
    paidMinor: 0n,
    credits: {},
    status: 'open',
    issuedAt: input.issuedAt,
    updatedAt: now,
  };
}

/** `remaining` comes from the event, so paid = total - remaining is exact and replay-safe; never goes down. */
export function recordPayment(
  balance: InvoiceBalance,
  remaining: Money,
  now: Date,
): InvoiceBalance {
  const paid = balance.grandTotalMinor - remaining.amount;
  const clamped = paid < 0n ? 0n : paid > balance.grandTotalMinor ? balance.grandTotalMinor : paid;
  return {
    ...balance,
    paidMinor: clamped > balance.paidMinor ? clamped : balance.paidMinor,
    updatedAt: now,
  };
}

export function recordPaid(balance: InvoiceBalance, now: Date): InvoiceBalance {
  return { ...balance, paidMinor: balance.grandTotalMinor, updatedAt: now };
}

export function recordVoided(balance: InvoiceBalance, now: Date): InvoiceBalance {
  return { ...balance, status: 'void', updatedAt: now };
}

export function recordCreditNote(
  balance: InvoiceBalance,
  creditNoteId: string,
  total: Money,
  now: Date,
): InvoiceBalance {
  if (creditNoteId in balance.credits) return balance;
  return {
    ...balance,
    credits: { ...balance.credits, [creditNoteId]: total.amount },
    updatedAt: now,
  };
}
