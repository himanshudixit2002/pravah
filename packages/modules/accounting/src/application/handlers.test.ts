import {
  CreditNoteIssued,
  ExpenseRecorded,
  GoodsReceived,
  InvoiceIssued,
  InvoicePaymentRecorded,
  InvoiceVoided,
  InventoryIssued,
  OrganizationCreated,
  PaymentCaptured,
  PaymentRefunded,
  PointsEarned,
  PointsExpired,
  PointsRedeemed,
  PrizeFulfilled,
  VendorBillPaid,
  VendorBillRecorded,
  VoucherRedeemed,
  type EventDefinition,
  type EventMeta,
} from '@pravah/events';
import { Money, unwrapOrThrow } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import { type z } from 'zod';
import { createAccountingTestKit, type AccountingTestKit } from '../infrastructure/test-kit';
import { handlerNameFor } from './handlers/auto-post';

const inr = (major: number) => ({ amount: String(Math.round(major * 100)), currency: 'INR' });
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
const AT = '2026-04-10T10:00:00.000Z';
const CUSTOMER = uuid(900);
const VENDOR = uuid(901);

type Input<D> = D extends EventDefinition<string, infer S> ? z.input<S> : never;

describe('accounting event handlers', () => {
  let kit: AccountingTestKit;
  const publish = async <N extends string, S extends z.ZodType>(
    definition: EventDefinition<N, S>,
    payload: z.input<S>,
    id?: string,
  ) => {
    const meta: EventMeta = {
      id: id ?? kit.ids.next(),
      occurredAt: new Date(AT),
      organizationId: kit.organizationId,
      correlationId: 'corr-1',
    };
    await kit.bus.publish([definition.create(payload, meta)]);
    const report = kit.bus.reports.at(-1);
    if (!report) throw new Error('no report');
    return report;
  };
  const lines = (sourceType: string, sourceId: string) => {
    const journal = kit.db.findBySource(kit.organizationId, sourceType, sourceId);
    if (!journal) throw new Error(`no journal for ${sourceType}:${sourceId}`);
    const codes = new Map(kit.accounts().map((a) => [a.id, a.code]));
    return journal.lines.map((l) => [
      codes.get(l.accountId),
      Number(l.debit.amount) / 100,
      Number(l.credit.amount) / 100,
    ]);
  };

  beforeEach(async () => {
    kit = createAccountingTestKit();
    await kit.seedChart();
    kit.updateSettings({ loyaltyPointValue: Money.of(25, 'INR') });
    kit.subscribe(kit.module.handlers);
  });

  it('registers one handler per posting rule plus the void and organization handlers', () => {
    const names = kit.module.handlers.map((h) => h.name);
    expect(names).toHaveLength(17);
    expect(names).toContain(handlerNameFor('InvoiceIssued'));
    expect(names).toContain('accounting.onInvoiceVoided');
    expect(names).toContain('accounting.onOrganizationCreated');
    expect(new Set(names).size).toBe(names.length);
  });

  const invoice: Input<typeof InvoiceIssued> = {
    organizationId: uuid(0),
    branchId: null,
    invoiceId: uuid(1),
    invoiceNumber: 'INV/2026-27/0001',
    customerId: CUSTOMER,
    issuedAt: AT,
    dueAt: null,
    placeOfSupplyStateCode: '27',
    reverseCharge: false,
    currency: 'INR',
    subtotal: inr(1_000),
    discountTotal: inr(0),
    taxTotal: inr(180),
    roundOff: inr(0),
    grandTotal: inr(1_180),
    taxBreakup: [
      { taxType: 'CGST', rateBasisPoints: '900', taxableAmount: inr(1_000), taxAmount: inr(90) },
      { taxType: 'SGST', rateBasisPoints: '900', taxableAmount: inr(1_000), taxAmount: inr(90) },
    ],
    lines: [],
    fingerprint: 'fp',
  };

  it('posts the invoice journal once, even when the event is redelivered under a new id', async () => {
    const report = await publish(InvoiceIssued, { ...invoice, organizationId: kit.organizationId });
    expect(report.allSucceeded).toBe(true);
    expect(lines('invoice', uuid(1))).toEqual([
      ['1200', 1_180, 0],
      ['4000', 0, 1_000],
      ['2100', 0, 90],
      ['2110', 0, 90],
    ]);
    const journalEvents = kit.bus.ofName('JournalPosted');
    expect(journalEvents).toHaveLength(1);
    expect(journalEvents[0]?.correlationId).toBe('corr-1');
    const again = await publish(InvoiceIssued, { ...invoice, organizationId: kit.organizationId });
    expect(again.allSucceeded).toBe(true);
    expect(kit.db.journalsOf(kit.organizationId)).toHaveLength(1);
    expect(kit.bus.ofName('JournalPosted')).toHaveLength(1);
  });

  it('reverses the invoice journal when the invoice is voided, once, and retries until the invoice is posted', async () => {
    await publish(InvoiceIssued, { ...invoice, organizationId: kit.organizationId });
    const voided: Input<typeof InvoiceVoided> = {
      organizationId: kit.organizationId,
      invoiceId: uuid(1),
      customerId: CUSTOMER,
      reason: 'duplicate',
      voidedAt: AT,
      grandTotal: inr(1_180),
    };
    const report = await publish(InvoiceVoided, voided);
    expect(
      report.outcomes.find((o) => o.handlerName === 'accounting.onInvoiceVoided')?.status,
    ).toBe('handled');
    const original = kit.db.findBySource(kit.organizationId, 'invoice', uuid(1));
    expect(original?.status).toBe('reversed');
    expect(lines('reversal', original?.id ?? '')).toEqual([
      ['1200', 0, 1_180],
      ['4000', 1_000, 0],
      ['2100', 90, 0],
      ['2110', 90, 0],
    ]);
    const again = await publish(InvoiceVoided, voided);
    expect(again.allSucceeded).toBe(true);
    expect(kit.db.journalsOf(kit.organizationId)).toHaveLength(2);
    // Delivered before its InvoiceIssued: the handler fails so the worker retries it later.
    const early = await publish(InvoiceVoided, { ...voided, invoiceId: uuid(77) });
    expect(
      early.outcomes.find((o) => o.handlerName === 'accounting.onInvoiceVoided'),
    ).toMatchObject({
      status: 'failed',
      errorCode: 'ACCT_JOURNAL_NOT_FOUND',
    });
  });

  it('posts receipts, credit notes, fees, refunds, stock, bills, expenses and rewards', async () => {
    const org = kit.organizationId;
    const bank = await kit.createBankAccount('HDFC', 0);
    await publish(InvoicePaymentRecorded, {
      organizationId: org,
      invoiceId: uuid(1),
      paymentId: uuid(2),
      customerId: CUSTOMER,
      amount: inr(500),
      method: 'upi',
      bankAccountId: bank.id,
      remaining: inr(680),
      at: AT,
    });
    expect(lines('invoice_payment', uuid(2))).toEqual([
      ['1101', 500, 0],
      ['1200', 0, 500],
    ]);
    await publish(CreditNoteIssued, {
      organizationId: org,
      creditNoteId: uuid(3),
      creditNoteNumber: 'CN-1',
      invoiceId: uuid(1),
      customerId: CUSTOMER,
      reason: 'r',
      subtotal: inr(100),
      taxTotal: inr(18),
      total: inr(118),
      taxBreakup: [
        { taxType: 'IGST', rateBasisPoints: '1800', taxableAmount: inr(100), taxAmount: inr(18) },
      ],
      issuedAt: AT,
    });
    expect(lines('credit_note', uuid(3))).toEqual([
      ['4000', 100, 0],
      ['2120', 18, 0],
      ['1200', 0, 118],
    ]);
    await publish(PaymentCaptured, {
      organizationId: org,
      paymentId: uuid(4),
      provider: 'razorpay',
      providerPaymentId: 'pay_1',
      flow: 'business_collection',
      referenceType: 'invoice',
      referenceId: uuid(1),
      customerId: CUSTOMER,
      amount: inr(500),
      fee: inr(10),
      tax: inr(1.8),
      method: 'upi',
      capturedAt: AT,
    });
    expect(lines('payment_fee', uuid(4))).toEqual([
      ['5400', 10, 0],
      ['1400', 1.8, 0],
      ['1100', 0, 11.8],
    ]);
    const billing = await publish(PaymentCaptured, {
      organizationId: org,
      paymentId: uuid(5),
      provider: 'razorpay',
      providerPaymentId: 'pay_2',
      flow: 'platform_billing',
      referenceType: 'subscription',
      referenceId: uuid(9),
      customerId: null,
      amount: inr(999),
      fee: inr(20),
      tax: null,
      method: 'card',
      capturedAt: AT,
    });
    expect(billing.allSucceeded).toBe(true);
    expect(kit.db.findBySource(org, 'payment_fee', uuid(5))).toBeNull();
    await publish(PaymentRefunded, {
      organizationId: org,
      paymentId: uuid(4),
      refundId: uuid(6),
      providerRefundId: null,
      flow: 'business_collection',
      referenceType: 'invoice',
      referenceId: uuid(1),
      customerId: CUSTOMER,
      amount: inr(200),
      isPartial: true,
      reason: 'damaged',
      refundedAt: AT,
    });
    expect(lines('payment_refund', uuid(6))).toEqual([
      ['1200', 200, 0],
      ['1100', 0, 200],
    ]);
    await publish(InventoryIssued, {
      organizationId: org,
      sourceType: 'invoice',
      sourceId: uuid(1),
      lines: [],
      totalCost: inr(400),
    });
    expect(lines('inventory_issue', uuid(1))).toEqual([
      ['5000', 400, 0],
      ['1300', 0, 400],
    ]);
    await publish(GoodsReceived, {
      organizationId: org,
      receiptId: uuid(7),
      purchaseOrderId: null,
      locationId: uuid(8),
      lines: [
        {
          productId: uuid(50),
          variantId: null,
          quantity: { scaled: '2000', unit: 'pcs' },
          unitCost: inr(150),
        },
      ],
      receivedAt: AT,
    });
    expect(lines('goods_receipt', uuid(7))).toEqual([
      ['1300', 300, 0],
      ['2010', 0, 300],
    ]);
    await publish(VendorBillRecorded, {
      organizationId: org,
      billId: uuid(10),
      billNumber: 'B-1',
      vendorId: VENDOR,
      billDate: AT,
      dueAt: null,
      subtotal: inr(300),
      taxTotal: inr(54),
      total: inr(354),
      reverseCharge: false,
      taxBreakup: [
        { taxType: 'CGST', rateBasisPoints: '900', taxableAmount: inr(300), taxAmount: inr(27) },
        { taxType: 'SGST', rateBasisPoints: '900', taxableAmount: inr(300), taxAmount: inr(27) },
      ],
      lines: [
        {
          kind: 'inventory',
          productId: uuid(50),
          expenseCategoryKey: null,
          description: 'Stock',
          quantity: { scaled: '2000', unit: 'pcs' },
          taxableAmount: inr(300),
          taxAmount: inr(54),
        },
      ],
    });
    expect(lines('vendor_bill', uuid(10))).toEqual([
      ['2010', 300, 0],
      ['1400', 27, 0],
      ['1400', 27, 0],
      ['2000', 0, 354],
    ]);
    await publish(VendorBillPaid, {
      organizationId: org,
      billId: uuid(10),
      vendorId: VENDOR,
      paymentId: uuid(11),
      amount: inr(354),
      bankAccountId: bank.id,
      paidAt: AT,
    });
    expect(lines('vendor_bill_payment', uuid(11))).toEqual([
      ['2000', 354, 0],
      ['1101', 0, 354],
    ]);
    await publish(ExpenseRecorded, {
      organizationId: org,
      expenseId: uuid(12),
      categoryKey: 'utilities',
      amount: inr(1_000),
      taxAmount: inr(0),
      paidFromAccountId: null,
      at: AT,
      receiptFileId: null,
    });
    expect(lines('expense', uuid(12))).toEqual([
      ['5130', 1_000, 0],
      ['1000', 0, 1_000],
    ]);
    await publish(VoucherRedeemed, {
      organizationId: org,
      voucherId: uuid(13),
      campaignId: uuid(14),
      customerId: CUSTOMER,
      branchId: null,
      invoiceId: uuid(1),
      value: inr(50),
      accountingTreatment: 'promotional_expense',
      redeemedAt: AT,
    });
    expect(lines('voucher_redemption', uuid(13))).toEqual([
      ['5310', 50, 0],
      ['1200', 0, 50],
    ]);
    const discount = await publish(VoucherRedeemed, {
      organizationId: org,
      voucherId: uuid(15),
      campaignId: uuid(14),
      customerId: CUSTOMER,
      branchId: null,
      invoiceId: uuid(1),
      value: inr(50),
      accountingTreatment: 'discount_allowed',
      redeemedAt: AT,
    });
    expect(discount.allSucceeded).toBe(true);
    expect(kit.db.findBySource(org, 'voucher_redemption', uuid(15))).toBeNull();
    await publish(PrizeFulfilled, {
      organizationId: org,
      winnerId: uuid(16),
      customerId: CUSTOMER,
      prizeId: uuid(17),
      value: inr(800),
      costSource: 'inventory',
      productId: uuid(50),
      fulfilledAt: AT,
    });
    expect(lines('prize_fulfilment', uuid(16))).toEqual([
      ['5310', 800, 0],
      ['1300', 0, 800],
    ]);
    await publish(PointsEarned, {
      organizationId: org,
      customerId: CUSTOMER,
      entryId: uuid(18),
      points: 40,
      sourceType: 'invoice',
      sourceId: uuid(1),
      balance: 40,
      expiresAt: null,
    });
    expect(lines('points_earned', uuid(18))).toEqual([
      ['5320', 10, 0],
      ['2200', 0, 10],
    ]);
    await publish(PointsRedeemed, {
      organizationId: org,
      customerId: CUSTOMER,
      entryId: uuid(19),
      points: 20,
      value: inr(5),
      invoiceId: uuid(1),
      balance: 20,
    });
    expect(lines('points_redeemed', uuid(19))).toEqual([
      ['2200', 5, 0],
      ['1200', 0, 5],
    ]);
    await publish(PointsExpired, {
      organizationId: org,
      customerId: CUSTOMER,
      entryId: uuid(20),
      points: 20,
      balance: 0,
    });
    expect(lines('points_expired', uuid(20))).toEqual([
      ['2200', 5, 0],
      ['5320', 0, 5],
    ]);
    const tb = unwrapOrThrow(
      await kit.module.queries.getTrialBalance.execute(
        { from: '2026-04-01', to: '2026-04-30' },
        kit.ownerContext(),
      ),
    );
    expect(tb.isBalanced).toBe(true);
    expect(kit.bus.reports.every((r) => r.allSucceeded)).toBe(true);
  });

  it('reports a failure when the chart lacks a mapping or the payload does not balance', async () => {
    const ar = kit.account('ar');
    kit.db.accounts.set(ar.id, { ...ar, isActive: false });
    const noMapping = await publish(InvoiceIssued, {
      ...invoice,
      organizationId: kit.organizationId,
    });
    expect(noMapping.outcomes[0]).toMatchObject({
      status: 'failed',
      errorCode: 'ACCT_MAPPING_MISSING',
    });
    kit.db.accounts.set(ar.id, ar);
    const unbalanced = await publish(InvoiceIssued, {
      ...invoice,
      organizationId: kit.organizationId,
      invoiceId: uuid(2),
      grandTotal: inr(999),
    });
    expect(unbalanced.outcomes[0]).toMatchObject({
      status: 'failed',
      errorCode: 'ACCT_SOURCE_UNBALANCED',
    });
    const april = unwrapOrThrow(
      await kit.module.queries.ensurePeriod.execute({ date: '2026-04-10' }, kit.ownerContext()),
    );
    unwrapOrThrow(
      await kit.module.useCases.lockPeriod.execute(
        { periodId: april.period.id },
        kit.ownerContext(),
      ),
    );
    const locked = await publish(InvoiceIssued, {
      ...invoice,
      organizationId: kit.organizationId,
      invoiceId: uuid(3),
    });
    expect(locked.outcomes[0]).toMatchObject({ status: 'failed', errorCode: 'ACCT_PERIOD_LOCKED' });
    const noOrg = await kit.bus.publish([
      InvoiceIssued.create(
        { ...invoice, organizationId: kit.organizationId, invoiceId: uuid(4) },
        { id: kit.ids.next(), occurredAt: new Date(AT), organizationId: null },
      ),
    ]);
    expect(noOrg).toBeUndefined();
    expect(kit.bus.reports.at(-1)?.outcomes[0]).toMatchObject({
      status: 'failed',
      errorCode: 'ACCT_MAPPING_MISSING',
    });
  });

  it('OrganizationCreated seeds the chart for a new organisation', async () => {
    const fresh = createAccountingTestKit();
    fresh.updateSettings({ businessType: 'cafe' });
    fresh.subscribe(fresh.module.handlers);
    const meta: EventMeta = {
      id: fresh.ids.next(),
      occurredAt: new Date(AT),
      organizationId: fresh.organizationId,
    };
    await fresh.bus.publish([
      OrganizationCreated.create(
        {
          organizationId: fresh.organizationId,
          name: 'Chai Point',
          slug: 'chai-point',
          planCode: 'starter',
          ownerUserId: uuid(1),
          categoryKeys: ['food'],
        },
        meta,
      ),
    ]);
    expect(fresh.bus.reports.at(-1)?.allSucceeded).toBe(true);
    expect(fresh.accounts().some((a) => a.name === 'Dine-in Sales')).toBe(true);
    await fresh.bus.publish([
      OrganizationCreated.create(
        {
          organizationId: fresh.organizationId,
          name: 'Chai Point',
          slug: 'chai-point',
          planCode: 'starter',
          ownerUserId: uuid(1),
          categoryKeys: ['food'],
        },
        { ...meta, id: fresh.ids.next() },
      ),
    ]);
    expect(fresh.bus.reports.at(-1)?.allSucceeded).toBe(true);
  });
});
