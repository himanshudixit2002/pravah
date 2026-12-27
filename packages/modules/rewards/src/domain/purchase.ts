import { Money, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { type LineFact } from './rules/types';

/**
 * One purchase rewards has seen (from `InvoiceIssued`), kept in its own ledger so the rule facts about
 * a customer's history are exact whatever order events arrive in, and so simulation can replay real
 * invoices with the history each one had at the time (ADR-0100).
 */
export interface PurchaseRecord {
  readonly organizationId: OrganizationId;
  readonly invoiceId: string;
  readonly invoiceNumber: string;
  readonly customerId: CustomerId | null;
  readonly branchId: string | null;
  readonly issuedAt: Date;
  readonly total: Money;
  readonly lines: readonly LineFact[];
  readonly paymentMethods: readonly string[];
  readonly fingerprint: string;
  readonly status: 'open' | 'void';
}

/** A customer's history before a purchase. */
export interface PriorPurchaseFacts {
  readonly priorVisitCount: number;
  readonly priorSpend: Money;
  readonly lastPurchaseAt: Date | null;
}

/** Issue time, then invoice id: a total order, so "before" is exact even for equal timestamps. */
export function comparePurchases(
  a: Pick<PurchaseRecord, 'issuedAt' | 'invoiceId'>,
  b: Pick<PurchaseRecord, 'issuedAt' | 'invoiceId'>,
): number {
  const diff = a.issuedAt.getTime() - b.issuedAt.getTime();
  if (diff !== 0) return diff;
  return a.invoiceId < b.invoiceId ? -1 : a.invoiceId > b.invoiceId ? 1 : 0;
}

/**
 * The customer's open (not voided) purchases strictly before `before`: count, spend and the latest
 * date. The purchase being evaluated never counts towards its own history.
 */
export function priorFactsOf(
  records: readonly PurchaseRecord[],
  customerId: string,
  before: Pick<PurchaseRecord, 'issuedAt' | 'invoiceId'>,
  currency: string,
): PriorPurchaseFacts {
  let count = 0;
  let spend = Money.zero(currency);
  let last: Date | null = null;
  for (const r of records) {
    if (r.customerId !== customerId || r.status !== 'open' || r.invoiceId === before.invoiceId) continue;
    if (comparePurchases(r, before) >= 0) continue;
    if (r.total.currency.code !== currency) continue;
    count += 1;
    spend = spend.add(r.total);
    if (last === null || r.issuedAt.getTime() > last.getTime()) last = r.issuedAt;
  }
  return { priorVisitCount: count, priorSpend: spend, lastPurchaseAt: last };
}

export function emptyPriorFacts(currency: string): PriorPurchaseFacts {
  return { priorVisitCount: 0, priorSpend: Money.zero(currency), lastPurchaseAt: null };
}
