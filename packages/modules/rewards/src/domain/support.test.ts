import { Money, asId, type CustomerId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { planClawback } from './clawback';
import { MAX_JOB_CODES, createCodeJob, nextChunkSize } from './code-job';
import { parseCsv, spreadsheetSafe, toCsv } from './csv';
import { CAMPAIGN_ID, CUSTOMER, NOW, ORG, OTHER_CUSTOMER, inr } from './fixtures';
import { normalizeSaleDate, parseImportedSales } from './imported-sale';
import { toJsonObject, toJsonValue } from './json';
import { comparePurchases, emptyPriorFacts, priorFactsOf, type PurchaseRecord } from './purchase';
import { addDays, daysBetween, isValidTimezone, localDate, localParts, parseIsoDate, zonedInstant } from './time';
import { assembleWallet, walletState, type WalletEntry } from './wallet';

function purchase(invoiceId: string, iso: string, rupees: number, customerId: CustomerId | null = CUSTOMER, status: 'open' | 'void' = 'open'): PurchaseRecord {
  return {
    organizationId: ORG,
    invoiceId,
    invoiceNumber: invoiceId.toUpperCase(),
    customerId,
    branchId: null,
    issuedAt: new Date(iso),
    total: inr(rupees),
    lines: [],
    paymentMethods: [],
    fingerprint: invoiceId,
    status,
  };
}

describe('purchase history (prior facts)', () => {
  const history = [
    purchase('a', '2026-01-10T10:00:00Z', 100),
    purchase('b', '2026-02-10T10:00:00Z', 200),
    purchase('c', '2026-02-10T10:00:00Z', 300),
    purchase('d', '2026-03-01T10:00:00Z', 400, CUSTOMER, 'void'),
    purchase('e', '2026-03-05T10:00:00Z', 500, OTHER_CUSTOMER),
  ];

  it('counts open purchases strictly before, ordering ties by invoice id', () => {
    const beforeC = priorFactsOf(history, CUSTOMER, { issuedAt: new Date('2026-02-10T10:00:00Z'), invoiceId: 'c' }, 'INR');
    expect(beforeC.priorVisitCount).toBe(2);
    expect(beforeC.priorSpend.equals(inr(300))).toBe(true);
    expect(beforeC.lastPurchaseAt?.toISOString()).toBe('2026-02-10T10:00:00.000Z');
    const later = priorFactsOf(history, CUSTOMER, { issuedAt: new Date('2026-04-01T00:00:00Z'), invoiceId: 'z' }, 'INR');
    expect(later.priorVisitCount).toBe(3);
    const first = priorFactsOf(history, CUSTOMER, { issuedAt: new Date('2026-01-10T10:00:00Z'), invoiceId: 'a' }, 'INR');
    expect(first).toEqual(emptyPriorFacts('INR'));
    expect(
      comparePurchases(purchase('b', '2026-02-10T10:00:00Z', 1), purchase('c', '2026-02-10T10:00:00Z', 1)),
    ).toBeLessThan(0);
  });
});

describe('planClawback', () => {
  it('revokes open vouchers and applies the policy to consumed rewards', () => {
    const plan = planClawback([
      { grantId: 'g1', campaignId: 'c', rewardType: 'voucher', voucherStatus: 'issued', policy: 'ignore' },
      { grantId: 'g2', campaignId: 'c', rewardType: 'voucher', voucherStatus: 'redeemed', policy: 'flag' },
      { grantId: 'g3', campaignId: 'c', rewardType: 'points', voucherStatus: null, policy: 'revoke_points' },
      { grantId: 'g4', campaignId: 'c', rewardType: 'draw_entries', voucherStatus: null, policy: 'revoke_points' },
      { grantId: 'g5', campaignId: 'c', rewardType: 'voucher', voucherStatus: 'redeemed', policy: 'ignore' },
      { grantId: 'g6', campaignId: 'c', rewardType: 'voucher', voucherStatus: 'expired', policy: 'flag' },
      { grantId: 'g7', campaignId: 'c', rewardType: 'points_multiplier', voucherStatus: null, policy: 'flag' },
    ]);
    expect(plan.map((a) => `${a.grantId}:${a.kind}`)).toEqual([
      'g1:revoke_voucher',
      'g2:flag',
      'g3:revoke_reward',
      'g4:ignore',
      'g5:ignore',
      'g6:ignore',
      'g7:flag',
    ]);
  });
});

function entry(overrides: Partial<WalletEntry>): WalletEntry {
  return {
    kind: 'voucher',
    id: 'v',
    organizationId: ORG,
    organizationName: 'Chai Point',
    organizationSlug: 'chai-point',
    campaignId: CAMPAIGN_ID,
    campaignName: 'Festive',
    code: 'ABCDEFGHJK',
    status: 'issued',
    value: inr(100),
    giftId: null,
    tierKey: null,
    issuedAt: NOW,
    redeemedAt: null,
    expiresAt: new Date('2026-05-01T00:00:00Z'),
    usesLeft: null,
    ...overrides,
  };
}

describe('wallet assembly', () => {
  it('maps statuses to wallet states', () => {
    expect(walletState(entry({}), NOW)).toBe('active');
    expect(walletState(entry({ status: 'redeemed' }), NOW)).toBe('used');
    expect(walletState(entry({ expiresAt: NOW }), NOW)).toBe('expired');
    expect(walletState(entry({ status: 'revoked' }), NOW)).toBe('revoked');
    expect(walletState(entry({ kind: 'coupon', status: 'active', usesLeft: 0 }), NOW)).toBe('used');
    expect(walletState(entry({ kind: 'coupon', status: 'paused' }), NOW)).toBe('revoked');
  });

  it('groups active items by soonest expiry and history newest first', () => {
    const groups = assembleWallet(
      [
        entry({ id: 'late', expiresAt: new Date('2026-06-01T00:00:00Z') }),
        entry({ id: 'soon', expiresAt: new Date('2026-04-05T00:00:00Z') }),
        entry({ id: 'open', expiresAt: null }),
        entry({ id: 'used-old', status: 'redeemed', redeemedAt: new Date('2026-02-01T00:00:00Z') }),
        entry({ id: 'used-new', status: 'redeemed', redeemedAt: new Date('2026-03-01T00:00:00Z') }),
      ],
      NOW,
    );
    expect(groups.active.map((e) => e.id)).toEqual(['soon', 'late', 'open']);
    expect(groups.used.map((e) => e.id)).toEqual(['used-new', 'used-old']);
    expect(groups.expired).toEqual([]);
  });
});

describe('CSV', () => {
  it('parses quoted fields, doubled quotes, CRLF and a BOM', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\n\n1,2')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['1', '2'],
    ]);
  });

  it('writes spreadsheet-safe cells', () => {
    expect(spreadsheetSafe('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(toCsv([['code', 'note'], ['ABC', 'a,b'], ['DEF', '+1']])).toBe('code,note\r\nABC,"a,b"\r\nDEF,\'+1\r\n');
  });
});

describe('imported sales', () => {
  it('parses valid rows and reports row errors', () => {
    const csv = [
      'invoice_number,amount,date,customer_phone',
      'INV-1,1234.50,2026-03-01,98765 43210',
      'INV-2,"2,000",01/03/2026,',
      ',100,2026-03-01,',
      'INV-3,abc,2026-03-01,',
      'INV-4,10,2026-02-30,',
      'INV-5,10,2026-03-01,12345',
      'inv-1,99,2026-03-02,',
    ].join('\n');
    const { rows, errors } = parseImportedSales(csv, 'INR');
    expect(rows.map((r) => [r.invoiceNumber, r.amount.amount, r.soldOn, r.customerPhone])).toEqual([
      ['INV-1', 123_450n, '2026-03-01', '+919876543210'],
      ['INV-2', 200_000n, '2026-03-01', null],
    ]);
    expect(errors.map((e) => e.rowNumber)).toEqual([4, 5, 6, 7, 8]);
    expect(errors[4]?.message).toContain('appears twice');
  });

  it('requires the header columns', () => {
    expect(parseImportedSales('number,total\n1,2', 'INR').errors[0]?.message).toContain('header');
    expect(normalizeSaleDate('31/12/2026')).toBe('2026-12-31');
    expect(normalizeSaleDate('2026-13-01')).toBeNull();
  });
});

describe('code jobs', () => {
  const base = {
    id: asId<'CodeJobId'>('90909090-9090-4090-8090-909090909090'),
    organizationId: ORG,
    campaignId: CAMPAIGN_ID,
    kind: 'voucher' as const,
    count: 2500,
    spec: { prefix: 'DIWALI', length: 10 },
    voucherValue: inr(100),
    giftId: null,
    tierKey: null,
    expiresAt: null,
    now: NOW,
    actorId: null,
  };

  it('validates size, spec and voucher value, then chunks', () => {
    const job = createCodeJob(base);
    expect(job.ok && job.value).toMatchObject({ status: 'queued', generated: 0, count: 2500 });
    if (job.ok) {
      expect(nextChunkSize(job.value)).toBe(1000);
      expect(nextChunkSize({ ...job.value, generated: 2000 })).toBe(500);
      expect(nextChunkSize({ ...job.value, generated: 2500 })).toBe(0);
    }
    expect(createCodeJob({ ...base, count: MAX_JOB_CODES + 1 })).toMatchObject({ ok: false, error: { code: 'CODE_JOB_TOO_LARGE' } });
    expect(createCodeJob({ ...base, spec: { prefix: 'bad', length: 10 } })).toMatchObject({ ok: false, error: { code: 'CODE_SPEC_INVALID' } });
    expect(createCodeJob({ ...base, voucherValue: null })).toMatchObject({ ok: false, error: { code: 'CODE_INVALID' } });
    expect(createCodeJob({ ...base, kind: 'coupon', voucherValue: null }).ok).toBe(true);
    expect(createCodeJob({ ...base, expiresAt: NOW }).ok).toBe(false);
  });
});

describe('time helpers', () => {
  it('reads wall clocks in IST and converts back', () => {
    expect(localParts(new Date('2026-04-01T18:45:00Z'))).toMatchObject({ day: 2, hour: 0, minute: 15, weekday: 4 });
    expect(localDate(new Date('2026-04-01T18:45:00Z'))).toBe('2026-04-02');
    expect(zonedInstant('2026-04-02', 'Asia/Kolkata')?.toISOString()).toBe('2026-04-01T18:30:00.000Z');
    expect(zonedInstant('2026-04-02', 'Asia/Kolkata', '25:00')).toBeNull();
    expect(isValidTimezone('Asia/Kolkata')).toBe(true);
    expect(isValidTimezone('Mars/Base')).toBe(false);
    expect(isValidTimezone(' Asia/Kolkata')).toBe(false);
  });

  it('does calendar arithmetic on dates', () => {
    expect(daysBetween('2026-02-27', '2026-03-02')).toBe(3);
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(parseIsoDate('2028-02-29')).toEqual([2028, 2, 29]);
    expect(parseIsoDate('2027-02-29')).toBeNull();
    expect(Number.isNaN(daysBetween('x', '2026-01-01'))).toBe(true);
  });
});

describe('JSON conversion', () => {
  it('turns money, dates and bigints into JSON', () => {
    expect(toJsonValue({ m: Money.of(5, 'INR'), d: NOW, b: 7n, u: undefined, n: Number.NaN, list: [1, 'a'] })).toEqual({
      m: { amount: '5', currency: 'INR' },
      d: NOW.toISOString(),
      b: '7',
      n: null,
      list: [1, 'a'],
    });
    expect(toJsonObject('scalar')).toEqual({});
  });
});
