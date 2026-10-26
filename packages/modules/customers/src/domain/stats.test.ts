import { asId } from '@pravah/kernel';
import { WELL_KNOWN, money } from '@pravah/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type InvoiceId } from './types';
import {
  creditedMinor,
  emptyStats,
  isCounted,
  openBalance,
  outstandingMinor,
  paidMinor,
  recordCreditNote,
  recordIssued,
  recordPaid,
  recordPayment,
  recordVoided,
  summarizeBalances,
  type InvoiceBalance,
} from './stats';

const NOW = new Date('2026-04-01T09:00:00.000Z');
const ORG = WELL_KNOWN.organizationA;
const CUST = WELL_KNOWN.customer1;
const invoiceId = (n: number): InvoiceId =>
  asId(`10000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`);
const fresh = (n: number): InvoiceBalance =>
  openBalance(
    { organizationId: ORG, invoiceId: invoiceId(n), customerId: CUST, currency: 'INR' },
    NOW,
  );
const issue = (n: number, total: number, at: string): InvoiceBalance =>
  recordIssued(fresh(n), { grandTotal: money.paise(total), issuedAt: new Date(at) }, NOW);

describe('stats reducers', () => {
  it('issue then void nets to zero', () => {
    const b = issue(1, 50_000, '2026-03-01T00:00:00.000Z');
    const after = summarizeBalances(ORG, CUST, [b], NOW);
    expect(after).toMatchObject({
      visitCount: 1,
      firstPurchaseAt: new Date('2026-03-01T00:00:00.000Z'),
    });
    expect(after.lifetimeSpend.amount).toBe(50_000n);
    expect(after.outstanding.amount).toBe(50_000n);
    const voided = summarizeBalances(ORG, CUST, [recordVoided(b, NOW)], NOW);
    expect(voided).toEqual(emptyStats(ORG, CUST, NOW));
  });

  it('is idempotent on redelivery', () => {
    const b = issue(1, 50_000, '2026-03-01T00:00:00.000Z');
    expect(recordIssued(b, { grandTotal: money.paise(1), issuedAt: NOW }, NOW)).toBe(b);
    const paid = recordPayment(b, money.paise(20_000), NOW);
    expect(paidMinor(paid)).toBe(30_000n);
    expect(recordPayment(paid, money.paise(20_000), NOW)).toBe(paid);
    // an older payment event arriving late never lowers paid
    expect(paidMinor(recordPayment(paid, money.paise(40_000), NOW))).toBe(30_000n);
    expect(paidMinor(recordPayment(paid, money.paise(-5), NOW))).toBe(50_000n);
    expect(paidMinor(recordPayment(paid, money.paise(60_000), NOW))).toBe(30_000n);
    const credited = recordCreditNote(paid, 'cn-1', money.paise(5_000), NOW);
    expect(recordCreditNote(credited, 'cn-1', money.paise(5_000), NOW)).toBe(credited);
    expect(creditedMinor(credited)).toBe(5_000n);
    expect(outstandingMinor(credited)).toBe(15_000n);
    const settled = recordPaid(credited, NOW);
    expect(outstandingMinor(settled)).toBe(0n);
    expect(recordPaid(settled, NOW)).toBe(settled);
    const voided = recordVoided(credited, NOW);
    expect(outstandingMinor(voided)).toBe(0n);
    expect(recordVoided(voided, NOW)).toBe(voided);
    const over = recordCreditNote(credited, 'cn-2', money.paise(100_000), NOW);
    expect(outstandingMinor(over)).toBe(0n);
    // credit note ids are matched as own keys only
    expect(recordCreditNote(credited, 'toString', money.paise(1), NOW).credits).toHaveProperty(
      'toString',
      1n,
    );
  });

  it('counts nothing for an invoice whose issue has not arrived yet', () => {
    const early = recordCreditNote(
      recordPaid(recordPayment(fresh(1), money.paise(0), NOW), NOW),
      'cn-1',
      money.paise(5_000),
      NOW,
    );
    expect(isCounted(early)).toBe(false);
    expect(paidMinor(early)).toBe(0n);
    expect(outstandingMinor(early)).toBe(0n);
    expect(summarizeBalances(ORG, CUST, [early], NOW)).toEqual(emptyStats(ORG, CUST, NOW));
    const issued = recordIssued(
      early,
      { grandTotal: money.paise(50_000), issuedAt: new Date('2026-03-01T00:00:00.000Z') },
      NOW,
    );
    const stats = summarizeBalances(ORG, CUST, [issued], NOW);
    expect(stats.visitCount).toBe(1);
    expect(stats.lifetimeSpend.amount).toBe(45_000n);
    expect(stats.outstanding.amount).toBe(0n);
    // a void that arrived first keeps the invoice out of the stats when the issue lands
    const voidFirst = recordIssued(
      recordVoided(fresh(2), NOW),
      { grandTotal: money.paise(9_000), issuedAt: NOW },
      NOW,
    );
    expect(summarizeBalances(ORG, CUST, [voidFirst], NOW).visitCount).toBe(0);
  });

  it('sums across invoices and ignores other customers', () => {
    const a = issue(1, 10_000, '2026-02-01T00:00:00.000Z');
    const b = recordPaid(issue(2, 25_000, '2026-03-05T00:00:00.000Z'), NOW);
    const c = recordCreditNote(
      issue(3, 5_000, '2026-01-10T00:00:00.000Z'),
      'cn',
      money.paise(6_000),
      NOW,
    );
    const other: InvoiceBalance = {
      ...issue(4, 99_999, '2026-01-01T00:00:00.000Z'),
      customerId: asId('dddddddd-0000-4000-8000-000000000001'),
    };
    const otherOrg: InvoiceBalance = {
      ...issue(5, 99_999, '2026-01-01T00:00:00.000Z'),
      organizationId: WELL_KNOWN.organizationB,
    };
    const s = summarizeBalances(ORG, CUST, [a, b, c, other, otherOrg], NOW);
    expect(s.visitCount).toBe(3);
    expect(s.lifetimeSpend.amount).toBe(35_000n);
    expect(s.outstanding.amount).toBe(10_000n);
    expect(s.firstPurchaseAt).toEqual(new Date('2026-01-10T00:00:00.000Z'));
    expect(s.lastPurchaseAt).toEqual(new Date('2026-03-05T00:00:00.000Z'));
  });
});

type Fact =
  | {
      readonly kind: 'issued';
      readonly invoice: number;
      readonly total: number;
      readonly day: number;
    }
  | { readonly kind: 'payment'; readonly invoice: number; readonly remaining: number }
  | { readonly kind: 'paid'; readonly invoice: number }
  | { readonly kind: 'voided'; readonly invoice: number }
  | {
      readonly kind: 'credit';
      readonly invoice: number;
      readonly id: number;
      readonly total: number;
    };

function apply(balances: Map<number, InvoiceBalance>, fact: Fact): void {
  const balance = balances.get(fact.invoice) ?? fresh(fact.invoice);
  const next = (() => {
    switch (fact.kind) {
      case 'issued':
        return recordIssued(
          balance,
          {
            grandTotal: money.paise(fact.total),
            issuedAt: new Date(Date.UTC(2026, 0, 1 + fact.day)),
          },
          NOW,
        );
      case 'payment':
        return recordPayment(balance, money.paise(fact.remaining), NOW);
      case 'paid':
        return recordPaid(balance, NOW);
      case 'voided':
        return recordVoided(balance, NOW);
      case 'credit':
        return recordCreditNote(balance, `cn-${fact.id}`, money.paise(fact.total), NOW);
    }
  })();
  balances.set(fact.invoice, next);
}

function statsAfter(facts: readonly Fact[]) {
  const balances = new Map<number, InvoiceBalance>();
  for (const fact of facts) apply(balances, fact);
  return summarizeBalances(ORG, CUST, [...balances.values()], NOW);
}

/** One issue per invoice (sales issues once), any mix of payments, credits, paid and void. */
const factsArb = fc
  .array(
    fc.record({
      total: fc.integer({ min: 0, max: 1_000_000 }),
      day: fc.integer({ min: 0, max: 365 }),
      remaining: fc.array(fc.integer({ min: 0, max: 1_000_000 }), { maxLength: 3 }),
      credits: fc.array(fc.integer({ min: 0, max: 200_000 }), { maxLength: 2 }),
      paid: fc.boolean(),
      voided: fc.boolean(),
    }),
    { minLength: 1, maxLength: 4 },
  )
  .map((invoices) =>
    invoices.flatMap((inv, n): Fact[] => [
      { kind: 'issued', invoice: n, total: inv.total, day: inv.day },
      ...inv.remaining.map((remaining): Fact => ({ kind: 'payment', invoice: n, remaining })),
      ...inv.credits.map((total, id): Fact => ({ kind: 'credit', invoice: n, id, total })),
      ...(inv.paid ? [{ kind: 'paid', invoice: n } as const] : []),
      ...(inv.voided ? [{ kind: 'voided', invoice: n } as const] : []),
    ]),
  );

describe('stats are independent of delivery order (ADR-0004)', () => {
  it('any permutation, with redeliveries, yields the stats of the in-order stream', () => {
    fc.assert(
      fc.property(
        factsArb.chain((facts) =>
          fc.tuple(
            fc.constant(facts),
            fc.shuffledSubarray(facts, { minLength: facts.length, maxLength: facts.length }),
            fc.array(fc.constantFrom(...facts), { maxLength: 4 }),
          ),
        ),
        ([inOrder, shuffled, redelivered]) => {
          expect(statsAfter([...shuffled, ...redelivered])).toEqual(statsAfter(inOrder));
        },
      ),
      { numRuns: 300 },
    );
  });
});
