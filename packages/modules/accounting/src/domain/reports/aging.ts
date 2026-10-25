import { Money } from '@pravah/kernel';
import { daysBetween, type IsoDate } from '../dates';
import { type PartyType } from '../journal-line';
import { type PartyEntry } from './types';

export const AGING_BUCKETS = ['current', 'days31to60', 'days61to90', 'over90'] as const;
export type AgingBucket = (typeof AGING_BUCKETS)[number];

export interface AgingOpenItem {
  readonly journalId: PartyEntry['journalId'];
  readonly journalNumber: string | null;
  readonly sourceType: string | null;
  readonly sourceId: string | null;
  readonly date: IsoDate;
  readonly ageDays: number;
  readonly bucket: AgingBucket;
  readonly outstanding: Money;
}

export interface AgingParty {
  readonly partyId: string;
  readonly buckets: Readonly<Record<AgingBucket, Money>>;
  readonly total: Money;
  readonly openItems: readonly AgingOpenItem[];
}

export interface AgingReport {
  readonly partyType: PartyType;
  readonly asOf: IsoDate;
  readonly parties: readonly AgingParty[];
  readonly buckets: Readonly<Record<AgingBucket, Money>>;
  readonly total: Money;
}

export function agingBucket(ageDays: number): AgingBucket {
  if (ageDays <= 30) return 'current';
  if (ageDays <= 60) return 'days31to60';
  if (ageDays <= 90) return 'days61to90';
  return 'over90';
}

function emptyBuckets(currency: string): Record<AgingBucket, Money> {
  const zero = Money.zero(currency);
  return { current: zero, days31to60: zero, days61to90: zero, over90: zero };
}

/**
 * Ages the open items of a control account with FIFO settlement: receivables are debit entries
 * (invoices) settled by credits (receipts, credit notes) oldest first; payables mirror that. A
 * party whose settlements exceed its items carries a negative "current" balance (an advance).
 */
export function computeAging(
  entries: readonly PartyEntry[],
  partyType: PartyType,
  asOf: IsoDate,
  currency: string,
): AgingReport {
  const openSide: 'debit' | 'credit' = partyType === 'customer' ? 'debit' : 'credit';
  const byParty = new Map<string, PartyEntry[]>();
  for (const entry of entries) {
    if (entry.journalDate > asOf) continue;
    const list = byParty.get(entry.partyId) ?? [];
    list.push(entry);
    byParty.set(entry.partyId, list);
  }
  const parties: AgingParty[] = [];
  const totals = emptyBuckets(currency);
  for (const [partyId, list] of [...byParty.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const sorted = [...list].sort(
      (a, b) =>
        a.journalDate.localeCompare(b.journalDate) || a.journalId.localeCompare(b.journalId),
    );
    let settlements = Money.zero(currency);
    for (const e of sorted)
      settlements = settlements.add(openSide === 'debit' ? e.credit : e.debit);
    const openItems: AgingOpenItem[] = [];
    const buckets = emptyBuckets(currency);
    for (const e of sorted) {
      const amount = openSide === 'debit' ? e.debit : e.credit;
      if (amount.isZero()) continue;
      const applied = Money.min(amount, settlements);
      settlements = settlements.subtract(applied);
      const outstanding = amount.subtract(applied);
      if (outstanding.isZero()) continue;
      const ageDays = daysBetween(e.journalDate, asOf);
      const bucket = agingBucket(ageDays);
      buckets[bucket] = buckets[bucket].add(outstanding);
      openItems.push({
        journalId: e.journalId,
        journalNumber: e.journalNumber,
        sourceType: e.sourceType,
        sourceId: e.sourceId,
        date: e.journalDate,
        ageDays,
        bucket,
        outstanding,
      });
    }
    // Unapplied settlements are money held on account: shown as a negative current balance.
    if (settlements.isPositive()) buckets.current = buckets.current.subtract(settlements);
    const total = Money.sum(Object.values(buckets), currency);
    if (total.isZero() && openItems.length === 0) continue;
    for (const key of AGING_BUCKETS) totals[key] = totals[key].add(buckets[key]);
    parties.push({ partyId, buckets, total, openItems });
  }
  return {
    partyType,
    asOf,
    parties,
    buckets: totals,
    total: Money.sum(Object.values(totals), currency),
  };
}
