import { asId } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type GatewayPayment } from './gateway';
import { dayWindow, previousDay, reconcile, type LedgerEntry } from './reconciliation';
import { at, inr, ORG } from './test-support';

function gatewayPayment(
  id: string,
  amount: number,
  status: GatewayPayment['status'] = 'captured',
): GatewayPayment {
  return {
    gatewayPaymentId: id,
    gatewayOrderId: null,
    amount: inr(amount),
    status,
    method: 'upi',
    fee: null,
    tax: null,
    refunded: inr(0),
    notes: {},
    failureReason: null,
    createdAt: at(0),
    capturedAt: at(1),
  };
}

function ledgerEntry(
  id: string,
  amount: number,
  overrides: Partial<LedgerEntry> = {},
): LedgerEntry {
  return {
    paymentId: asId<'PaymentId'>(`eeeeeeee-0000-4000-8000-${id.padStart(12, '0').slice(-12)}`),
    organizationId: ORG,
    gatewayPaymentId: id,
    amount: inr(amount),
    flow: 'business_collection',
    referenceType: 'order',
    capturedAt: at(1),
    recordedInSales: null,
    ...overrides,
  };
}

const NOW = at(86_400);

describe('reconcile', () => {
  it('reports payments missing on either side and amount mismatches', () => {
    const summary = reconcile({
      gateway: [
        gatewayPayment('pay_1', 1_000),
        gatewayPayment('pay_2', 2_000),
        gatewayPayment('pay_3', 3_000),
        gatewayPayment('pay_failed', 9_999, 'failed'),
      ],
      ledger: [
        ledgerEntry('pay_1', 1_000),
        ledgerEntry('pay_2', 2_500),
        ledgerEntry('pay_4', 4_000),
      ],
      currency: 'INR',
      now: NOW,
    });
    expect(summary.gatewayCount).toBe(3);
    expect(summary.ledgerCount).toBe(3);
    expect(summary.gatewayTotal.equals(inr(6_000))).toBe(true);
    expect(summary.ledgerTotal.equals(inr(7_500))).toBe(true);
    expect(summary.mismatches.map((m) => [m.kind, m.gatewayPaymentId])).toEqual([
      ['missing_in_ledger', 'pay_3'],
      ['amount_mismatch', 'pay_2'],
      ['missing_in_gateway', 'pay_4'],
    ]);
  });

  it('flags invoice collections sales has not recorded after the grace period only', () => {
    const invoice = { referenceType: 'invoice' as const, recordedInSales: false };
    const late = reconcile({
      gateway: [gatewayPayment('pay_1', 1_000)],
      ledger: [ledgerEntry('pay_1', 1_000, invoice)],
      currency: 'INR',
      now: NOW,
    });
    expect(late.mismatches.map((m) => [m.kind, m.details.ledger])).toEqual([
      ['missing_in_ledger', 'payment_records'],
    ]);
    const fresh = reconcile({
      gateway: [gatewayPayment('pay_1', 1_000)],
      ledger: [ledgerEntry('pay_1', 1_000, invoice)],
      currency: 'INR',
      now: at(60),
    });
    expect(fresh.mismatches).toEqual([]);
    const unknown = reconcile({
      gateway: [gatewayPayment('pay_1', 1_000)],
      ledger: [ledgerEntry('pay_1', 1_000, { referenceType: 'invoice', recordedInSales: null })],
      currency: 'INR',
      now: NOW,
    });
    expect(unknown.mismatches).toEqual([]);
  });

  it('finds nothing when both sides agree, in any order (property)', () => {
    const rows = fc.uniqueArray(
      fc.record({
        id: fc.stringMatching(/^pay_[a-z0-9]{6}$/),
        amount: fc.integer({ min: 1, max: 10_000_000 }),
      }),
      { selector: (r) => r.id, maxLength: 40 },
    );
    fc.assert(
      fc.property(rows, fc.boolean(), (list, reverse) => {
        const gateway = list.map((r) => gatewayPayment(r.id, r.amount));
        const ledger = list.map((r) => ledgerEntry(r.id, r.amount));
        const summary = reconcile({
          gateway: reverse ? [...gateway].reverse() : gateway,
          ledger,
          currency: 'INR',
          now: NOW,
        });
        expect(summary.mismatches).toEqual([]);
        expect(summary.gatewayTotal.equals(summary.ledgerTotal)).toBe(true);
      }),
    );
  });

  it('accounts for every payment exactly once (property)', () => {
    const ids = fc.uniqueArray(fc.integer({ min: 1, max: 500 }), { maxLength: 30 });
    fc.assert(
      fc.property(ids, ids, (g, l) => {
        const summary = reconcile({
          gateway: g.map((n) => gatewayPayment(`pay_${n}`, 100)),
          ledger: l.map((n) => ledgerEntry(`pay_${n}`, 100)),
          currency: 'INR',
          now: NOW,
        });
        const both = g.filter((n) => l.includes(n)).length;
        const kinds = summary.mismatches.map((m) => m.kind);
        expect(kinds.filter((k) => k === 'missing_in_ledger')).toHaveLength(g.length - both);
        expect(kinds.filter((k) => k === 'missing_in_gateway')).toHaveLength(l.length - both);
      }),
    );
  });
});

describe('day windows', () => {
  it('covers one IST day and finds yesterday', () => {
    const window = dayWindow('2026-04-01', 330);
    expect(window.from.toISOString()).toBe('2026-03-31T18:30:00.000Z');
    expect(window.to.toISOString()).toBe('2026-04-01T18:30:00.000Z');
    expect(previousDay(new Date('2026-04-02T00:15:00.000Z'), 330)).toBe('2026-04-01');
    expect(previousDay(new Date('2026-04-01T20:00:00.000Z'), 330)).toBe('2026-04-01');
    expect(() => dayWindow('01-04-2026', 330)).toThrow(RangeError);
  });
});
