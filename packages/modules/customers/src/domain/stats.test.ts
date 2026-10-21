import { asId } from '@pravah/kernel';
import { WELL_KNOWN, money } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import {
  creditedMinor,
  emptyStats,
  outstandingMinor,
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
const issue = (n: number, total: number, at: string): InvoiceBalance =>
  recordIssued(
    null,
    {
      organizationId: ORG,
      customerId: CUST,
      invoiceId: asId(`10000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`),
      grandTotal: money.paise(total),
      issuedAt: new Date(at),
    },
    NOW,
  );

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
    expect(
      recordIssued(
        b,
        {
          organizationId: ORG,
          customerId: CUST,
          invoiceId: b.invoiceId,
          grandTotal: money.paise(1),
          issuedAt: NOW,
        },
        NOW,
      ),
    ).toBe(b);
    const paid = recordPayment(b, money.paise(20_000), NOW);
    expect(paid.paidMinor).toBe(30_000n);
    expect(recordPayment(paid, money.paise(20_000), NOW).paidMinor).toBe(30_000n);
    // an older payment event arriving late never lowers paid
    expect(recordPayment(paid, money.paise(40_000), NOW).paidMinor).toBe(30_000n);
    expect(recordPayment(paid, money.paise(-5), NOW).paidMinor).toBe(50_000n);
    expect(recordPayment(paid, money.paise(60_000), NOW).paidMinor).toBe(30_000n);
    const credited = recordCreditNote(paid, 'cn-1', money.paise(5_000), NOW);
    expect(recordCreditNote(credited, 'cn-1', money.paise(5_000), NOW)).toBe(credited);
    expect(creditedMinor(credited)).toBe(5_000n);
    expect(outstandingMinor(credited)).toBe(15_000n);
    expect(outstandingMinor(recordPaid(credited, NOW))).toBe(0n);
    expect(outstandingMinor(recordVoided(credited, NOW))).toBe(0n);
    const over = recordCreditNote(credited, 'cn-2', money.paise(100_000), NOW);
    expect(outstandingMinor(over)).toBe(0n);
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
