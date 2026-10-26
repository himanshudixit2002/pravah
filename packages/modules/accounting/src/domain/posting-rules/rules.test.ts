import {
  CreditNoteIssued,
  ExpenseRecorded,
  GoodsReceived,
  InvoiceIssued,
  InvoicePaymentRecorded,
  InventoryIssued,
  PaymentCaptured,
  PaymentRefunded,
  PointsEarned,
  PointsExpired,
  PointsRedeemed,
  PrizeFulfilled,
  VendorBillPaid,
  VendorBillRecorded,
  VoucherRedeemed,
  parseDomainEvent,
  type AnyDomainEvent,
  type EventEnvelope,
  type EventMeta,
} from '@pravah/events';
import { Money, SequentialIdGenerator, asId } from '@pravah/kernel';
import { WELL_KNOWN, money } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { type Account } from '../account';
import { AccountMapping } from '../account-mapping';
import { type BankAccount } from '../bank';
import { accountFromRecord, chartTemplate, instantiateTemplate } from '../chart-templates';
import { type JournalLineInput, validateJournalLines } from '../journal-line';
import { DEFAULT_ACCOUNTING_SETTINGS } from '../settings';
import { defaultPostingRules } from './index';
import { PostingRuleRegistry } from './registry';
import { bankLedgerAccount, type PostingContext, type PostingDraft } from './types';

const ids = new SequentialIdGenerator();
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
const ORG = WELL_KNOWN.organizationA;
const CUSTOMER = uuid(900);
const VENDOR = uuid(901);
const BANK_ACCOUNT_ID = uuid(902);
const AT = '2026-04-10T10:00:00.000Z';
const inr = (major: number) => ({
  amount: Money.fromMajor(major, 'INR').amount.toString(),
  currency: 'INR',
});

function chart(): Account[] {
  const template = chartTemplate('retail');
  if (!template.ok) throw new Error('template');
  return instantiateTemplate(template.value, ORG, () => ids.next()).map((r) =>
    accountFromRecord(r, new Date(AT)),
  );
}
const accounts = chart();
const key = (k: string): Account => {
  const found = accounts.find((a) => a.systemKey === k);
  if (!found) throw new Error(k);
  return found;
};
const hdfc: Account = {
  ...key('cash'),
  id: ids.next<'AccountId'>(),
  code: '1110',
  name: 'HDFC',
  systemKey: null,
  isBank: true,
  isCash: false,
};
const bankAccount: BankAccount = {
  id: asId<'BankAccountId'>(BANK_ACCOUNT_ID),
  organizationId: ORG,
  accountId: hdfc.id,
  name: 'HDFC Current',
  bankName: 'HDFC',
  accountNumberMasked: 'XXXX1234',
  ifsc: null,
  upiId: null,
  openingBalance: money.zero(),
  currency: 'INR',
  isPettyCash: false,
  version: 1,
  createdAt: new Date(AT),
  updatedAt: new Date(AT),
};
const context: PostingContext = {
  mapping: AccountMapping.fromAccounts([...accounts, hdfc]),
  settings: { ...DEFAULT_ACCOUNTING_SETTINGS, loyaltyPointValue: Money.of(25, 'INR') },
  bankAccounts: [bankAccount],
};
const registry = defaultPostingRules();

interface AnyDefinition {
  create(payload: never, meta: EventMeta): EventEnvelope;
}
type Input<D extends AnyDefinition> = Parameters<D['create']>[0];

function event<D extends AnyDefinition>(definition: D, payload: Input<D>): AnyDomainEvent {
  const meta: EventMeta = { id: ids.next(), occurredAt: new Date(AT), organizationId: ORG };
  // Parsing the envelope narrows it to the catalog union the registry consumes.
  const parsed = parseDomainEvent(definition.create(payload, meta));
  if (!parsed.ok) throw new Error(parsed.error.toString());
  return parsed.value;
}

type Line = [code: string, debit: number, credit: number];
function lines(draft: PostingDraft | null): Line[] {
  if (draft === null) return [];
  const validated = validateJournalLines(draft.lines, 'INR');
  if (!validated.ok) throw new Error(validated.error.toString());
  const byId = new Map([...accounts, hdfc].map((a) => [a.id, a.code]));
  return validated.value.map((l) => [
    byId.get(l.accountId) ?? '?',
    Number(l.debit.amount) / 100,
    Number(l.credit.amount) / 100,
  ]);
}
function build(e: AnyDomainEvent): PostingDraft | null {
  const r = registry.build(e, context);
  if (!r.ok) throw new Error(r.error.toString());
  return r.value;
}

const invoicePayload: Input<typeof InvoiceIssued> = {
  organizationId: ORG,
  branchId: WELL_KNOWN.branchA,
  invoiceId: uuid(1),
  invoiceNumber: 'INV/2026-27/0001',
  customerId: CUSTOMER,
  issuedAt: AT,
  dueAt: null,
  placeOfSupplyStateCode: '27',
  reverseCharge: false,
  currency: 'INR',
  subtotal: inr(1_200),
  discountTotal: inr(200),
  taxTotal: inr(180),
  roundOff: inr(-0.4),
  grandTotal: inr(1_179.6),
  taxBreakup: [
    { taxType: 'CGST', rateBasisPoints: '900', taxableAmount: inr(1_000), taxAmount: inr(90) },
    { taxType: 'SGST', rateBasisPoints: '900', taxableAmount: inr(1_000), taxAmount: inr(90) },
  ],
  lines: [],
  fingerprint: 'fp',
};

describe('sales posting rules', () => {
  it('InvoiceIssued: Dr AR gross, Cr Sales net of discount, Cr GST per type, round-off', () => {
    const draft = build(event(InvoiceIssued, invoicePayload));
    expect(draft).toMatchObject({
      sourceType: 'invoice',
      sourceId: uuid(1),
      journalDate: '2026-04-10',
      branchId: WELL_KNOWN.branchA,
      narration: 'Invoice INV/2026-27/0001',
    });
    expect(lines(draft)).toEqual([
      ['1200', 1_179.6, 0],
      ['4000', 0, 1_000],
      ['2100', 0, 90],
      ['2110', 0, 90],
      ['4900', 0.4, 0],
    ]);
    const ar = draft?.lines[0];
    expect(ar).toMatchObject({ partyType: 'customer', partyId: CUSTOMER });
    expect(draft?.lines[2]).toMatchObject({ taxType: 'CGST', taxRateBasisPoints: 900n });
  });

  it('InvoiceIssued without customer, IGST and positive round-off', () => {
    const draft = build(
      event(InvoiceIssued, {
        ...invoicePayload,
        customerId: null,
        branchId: null,
        discountTotal: inr(0),
        subtotal: inr(1_000),
        roundOff: inr(0.5),
        grandTotal: inr(1_180.5),
        taxBreakup: [
          {
            taxType: 'IGST',
            rateBasisPoints: '1800',
            taxableAmount: inr(1_000),
            taxAmount: inr(180),
          },
        ],
      }),
    );
    expect(lines(draft)).toEqual([
      ['1200', 1_180.5, 0],
      ['4000', 0, 1_000],
      ['2120', 0, 180],
      ['4900', 0, 0.5],
    ]);
    expect(draft?.lines[0]?.partyId ?? null).toBeNull();
  });

  it('InvoiceIssued with inconsistent totals fails validation instead of posting', () => {
    const r = registry.build(
      event(InvoiceIssued, { ...invoicePayload, grandTotal: inr(999) }),
      context,
    );
    expect(r.ok).toBe(true);
    const validated = r.ok && r.value ? validateJournalLines(r.value.lines, 'INR') : null;
    expect(validated && !validated.ok && validated.error.code).toBe('ACCT_JOURNAL_UNBALANCED');
  });

  it('InvoicePaymentRecorded: cash, named bank account, default bank and credit terms', () => {
    const base = {
      organizationId: ORG,
      invoiceId: uuid(1),
      paymentId: uuid(2),
      customerId: CUSTOMER,
      amount: inr(500),
      bankAccountId: null,
      remaining: inr(679.6),
      at: AT,
    };
    expect(lines(build(event(InvoicePaymentRecorded, { ...base, method: 'cash' })))).toEqual([
      ['1000', 500, 0],
      ['1200', 0, 500],
    ]);
    expect(
      lines(
        build(
          event(InvoicePaymentRecorded, { ...base, method: 'upi', bankAccountId: BANK_ACCOUNT_ID }),
        ),
      ),
    ).toEqual([
      ['1110', 500, 0],
      ['1200', 0, 500],
    ]);
    expect(lines(build(event(InvoicePaymentRecorded, { ...base, method: 'card' })))).toEqual([
      ['1100', 500, 0],
      ['1200', 0, 500],
    ]);
    // An id that names no bank account fails loudly instead of guessing where the money went.
    const unknown = registry.build(
      event(InvoicePaymentRecorded, { ...base, method: 'card', bankAccountId: uuid(77) }),
      context,
    );
    expect(!unknown.ok && unknown.error.code).toBe('ACCT_BANK_ACCOUNT_NOT_FOUND');
    expect(build(event(InvoicePaymentRecorded, { ...base, method: 'credit' }))).toBeNull();
    const draft = build(event(InvoicePaymentRecorded, { ...base, method: 'upi' }));
    expect(draft).toMatchObject({ sourceType: 'invoice_payment', sourceId: uuid(2) });
    expect(draft?.lines[1]).toMatchObject({ partyType: 'customer', partyId: CUSTOMER });
  });

  it('CreditNoteIssued mirrors the invoice', () => {
    const draft = build(
      event(CreditNoteIssued, {
        organizationId: ORG,
        creditNoteId: uuid(3),
        creditNoteNumber: 'CN/2026-27/0001',
        invoiceId: uuid(1),
        customerId: CUSTOMER,
        reason: 'returned',
        subtotal: inr(100),
        taxTotal: inr(18),
        total: inr(118),
        taxBreakup: [
          { taxType: 'CGST', rateBasisPoints: '900', taxableAmount: inr(100), taxAmount: inr(9) },
          { taxType: 'SGST', rateBasisPoints: '900', taxableAmount: inr(100), taxAmount: inr(9) },
        ],
        issuedAt: AT,
      }),
    );
    expect(lines(draft)).toEqual([
      ['4000', 100, 0],
      ['2100', 9, 0],
      ['2110', 9, 0],
      ['1200', 0, 118],
    ]);
    expect(draft?.sourceType).toBe('credit_note');
  });
});

describe('payment posting rules', () => {
  const captured: Input<typeof PaymentCaptured> = {
    organizationId: ORG,
    paymentId: uuid(10),
    provider: 'razorpay',
    providerPaymentId: 'pay_123',
    flow: 'business_collection',
    referenceType: 'invoice',
    referenceId: uuid(1),
    customerId: CUSTOMER,
    amount: inr(1_000),
    fee: inr(20),
    tax: inr(3.6),
    method: 'upi',
    capturedAt: AT,
  };

  it('PaymentCaptured posts only the gateway fee, skipping platform billing and fee-less payments', () => {
    expect(lines(build(event(PaymentCaptured, captured)))).toEqual([
      ['5400', 20, 0],
      ['1400', 3.6, 0],
      ['1100', 0, 23.6],
    ]);
    expect(build(event(PaymentCaptured, captured))?.sourceType).toBe('payment_fee');
    expect(lines(build(event(PaymentCaptured, { ...captured, tax: null })))).toEqual([
      ['5400', 20, 0],
      ['1100', 0, 20],
    ]);
    expect(build(event(PaymentCaptured, { ...captured, flow: 'platform_billing' }))).toBeNull();
    expect(build(event(PaymentCaptured, { ...captured, fee: null }))).toBeNull();
    expect(build(event(PaymentCaptured, { ...captured, fee: inr(0), tax: inr(0) }))).toBeNull();
  });

  it('PaymentRefunded: Dr AR / Cr Bank for business collections only', () => {
    const refund: Input<typeof PaymentRefunded> = {
      organizationId: ORG,
      paymentId: uuid(10),
      refundId: uuid(11),
      providerRefundId: null,
      flow: 'business_collection',
      referenceType: 'invoice',
      referenceId: uuid(1),
      customerId: CUSTOMER,
      amount: inr(250),
      isPartial: true,
      reason: 'damaged',
      refundedAt: AT,
    };
    const draft = build(event(PaymentRefunded, refund));
    expect(lines(draft)).toEqual([
      ['1200', 250, 0],
      ['1100', 0, 250],
    ]);
    expect(draft?.narration).toBe('Refund (partial) of payment: damaged');
    expect(build(event(PaymentRefunded, { ...refund, flow: 'platform_billing' }))).toBeNull();
    expect(
      build(event(PaymentRefunded, { ...refund, customerId: null, isPartial: false }))?.narration,
    ).toBe('Refund of payment: damaged');
  });
});

describe('inventory and purchasing posting rules', () => {
  it('InventoryIssued posts COGS, except for prizes', () => {
    const issued: Input<typeof InventoryIssued> = {
      organizationId: ORG,
      sourceType: 'invoice',
      sourceId: uuid(1),
      lines: [
        {
          productId: uuid(50),
          variantId: null,
          quantity: { scaled: '2000', unit: 'pcs' },
          unitCost: inr(150),
          totalCost: inr(300),
        },
      ],
      totalCost: inr(300),
    };
    const draft = build(event(InventoryIssued, issued));
    expect(lines(draft)).toEqual([
      ['5000', 300, 0],
      ['1300', 0, 300],
    ]);
    expect(draft).toMatchObject({
      sourceType: 'inventory_issue',
      sourceId: uuid(1),
      journalDate: '2026-04-10',
    });
    expect(build(event(InventoryIssued, { ...issued, sourceType: 'prize' }))).toBeNull();
  });

  it('GoodsReceived values stock at quantity x unit cost', () => {
    const draft = build(
      event(GoodsReceived, {
        organizationId: ORG,
        receiptId: uuid(20),
        purchaseOrderId: null,
        locationId: uuid(21),
        lines: [
          {
            productId: uuid(50),
            variantId: null,
            quantity: { scaled: '2500', unit: 'kg' },
            unitCost: inr(40),
          },
          {
            productId: uuid(51),
            variantId: null,
            quantity: { scaled: '1000', unit: 'pcs' },
            unitCost: inr(99.99),
          },
        ],
        receivedAt: AT,
      }),
    );
    expect(lines(draft)).toEqual([
      ['1300', 199.99, 0],
      ['2010', 0, 199.99],
    ]);
    expect(draft?.sourceType).toBe('goods_receipt');
  });

  const bill: Input<typeof VendorBillRecorded> = {
    organizationId: ORG,
    billId: uuid(30),
    billNumber: 'B-77',
    vendorId: VENDOR,
    billDate: AT,
    dueAt: null,
    subtotal: inr(1_300),
    taxTotal: inr(234),
    total: inr(1_534),
    taxBreakup: [
      { taxType: 'CGST', rateBasisPoints: '900', taxableAmount: inr(1_300), taxAmount: inr(117) },
      { taxType: 'SGST', rateBasisPoints: '900', taxableAmount: inr(1_300), taxAmount: inr(117) },
    ],
    lines: [
      {
        kind: 'inventory',
        productId: uuid(50),
        expenseCategoryKey: null,
        description: 'Stock',
        quantity: { scaled: '1000', unit: 'pcs' },
        taxableAmount: inr(1_000),
        taxAmount: inr(180),
      },
      {
        kind: 'expense',
        productId: null,
        expenseCategoryKey: 'rent',
        description: 'Rent',
        quantity: null,
        taxableAmount: inr(200),
        taxAmount: inr(36),
      },
      {
        kind: 'asset',
        productId: null,
        expenseCategoryKey: null,
        description: 'Fan',
        quantity: null,
        taxableAmount: inr(100),
        taxAmount: inr(18),
      },
    ],
    reverseCharge: false,
  };

  it('VendorBillRecorded debits GRNI / expense / assets and GST input against AP', () => {
    const draft = build(event(VendorBillRecorded, bill));
    expect(lines(draft)).toEqual([
      ['2010', 1_000, 0],
      ['5110', 200, 0],
      ['1500', 100, 0],
      ['1400', 117, 0],
      ['1400', 117, 0],
      ['2000', 0, 1_534],
    ]);
    expect(draft?.lines.at(-1)).toMatchObject({ partyType: 'vendor', partyId: VENDOR });
    expect(draft?.lines[0]).toMatchObject({ narration: 'Stock' });
    expect(draft?.lines[3]).toMatchObject({ taxType: 'CGST', taxRateBasisPoints: 900n });
    // Without a breakup the input credit is one untyped line.
    const untyped = build(event(VendorBillRecorded, { ...bill, taxBreakup: [] }));
    expect(lines(untyped)).toEqual([
      ['2010', 1_000, 0],
      ['5110', 200, 0],
      ['1500', 100, 0],
      ['1400', 234, 0],
      ['2000', 0, 1_534],
    ]);
    // A breakup that disagrees with the tax total cannot balance.
    const inconsistent = build(
      event(VendorBillRecorded, { ...bill, taxBreakup: bill.taxBreakup.slice(0, 1) }),
    );
    expect(inconsistent === null ? true : validateJournalLines(inconsistent.lines, 'INR').ok).toBe(
      false,
    );
  });

  it('VendorBillRecorded under reverse charge owes the output tax itself', () => {
    const draft = build(event(VendorBillRecorded, { ...bill, reverseCharge: true }));
    expect(lines(draft)).toEqual([
      ['2010', 1_000, 0],
      ['5110', 200, 0],
      ['1500', 100, 0],
      ['1400', 117, 0],
      ['1400', 117, 0],
      ['2100', 0, 117],
      ['2110', 0, 117],
      ['2000', 0, 1_300],
    ]);
  });

  it('VendorBillPaid credits the bank account or cash', () => {
    const paid: Input<typeof VendorBillPaid> = {
      organizationId: ORG,
      billId: uuid(30),
      vendorId: VENDOR,
      paymentId: uuid(31),
      amount: inr(1_534),
      bankAccountId: BANK_ACCOUNT_ID,
      paidAt: AT,
    };
    expect(lines(build(event(VendorBillPaid, paid)))).toEqual([
      ['2000', 1_534, 0],
      ['1110', 0, 1_534],
    ]);
    expect(lines(build(event(VendorBillPaid, { ...paid, bankAccountId: null })))).toEqual([
      ['2000', 1_534, 0],
      ['1000', 0, 1_534],
    ]);
    expect(build(event(VendorBillPaid, paid))?.sourceType).toBe('vendor_bill_payment');
  });

  it('ExpenseRecorded resolves the category and the paying account', () => {
    const expense: Input<typeof ExpenseRecorded> = {
      organizationId: ORG,
      expenseId: uuid(40),
      categoryKey: 'Rent',
      amount: inr(500),
      taxAmount: inr(90),
      paidFromAccountId: null,
      at: AT,
      receiptFileId: null,
    };
    expect(lines(build(event(ExpenseRecorded, expense)))).toEqual([
      ['5110', 500, 0],
      ['1400', 90, 0],
      ['1000', 0, 590],
    ]);
    expect(
      lines(
        build(
          event(ExpenseRecorded, {
            ...expense,
            categoryKey: 'misc',
            paidFromAccountId: BANK_ACCOUNT_ID,
          }),
        ),
      ),
    ).toEqual([
      ['5100', 500, 0],
      ['1400', 90, 0],
      ['1110', 0, 590],
    ]);
    expect(
      lines(
        build(
          event(ExpenseRecorded, {
            ...expense,
            paidFromAccountId: key('petty_cash').id,
            taxAmount: inr(0),
          }),
        ),
      ),
    ).toEqual([
      ['5110', 500, 0],
      ['1010', 0, 500],
    ]);
    expect(build(event(ExpenseRecorded, expense))?.sourceType).toBe('expense');
  });
});

describe('rewards posting rules (ADR-0012)', () => {
  it('VoucherRedeemed: promotional expense only when used as payment', () => {
    const redeemed: Input<typeof VoucherRedeemed> = {
      organizationId: ORG,
      voucherId: uuid(60),
      campaignId: uuid(61),
      customerId: CUSTOMER,
      branchId: null,
      invoiceId: uuid(1),
      value: inr(100),
      accountingTreatment: 'promotional_expense',
      redeemedAt: AT,
    };
    const draft = build(event(VoucherRedeemed, redeemed));
    expect(lines(draft)).toEqual([
      ['5310', 100, 0],
      ['1200', 0, 100],
    ]);
    expect(draft?.lines[1]).toMatchObject({ partyType: 'customer', partyId: CUSTOMER });
    expect(
      build(event(VoucherRedeemed, { ...redeemed, accountingTreatment: 'discount_allowed' })),
    ).toBeNull();
  });

  it('PrizeFulfilled from inventory, cash or voucher', () => {
    const prize: Input<typeof PrizeFulfilled> = {
      organizationId: ORG,
      winnerId: uuid(70),
      customerId: CUSTOMER,
      prizeId: uuid(71),
      value: inr(800),
      costSource: 'inventory',
      productId: uuid(50),
      fulfilledAt: AT,
    };
    expect(lines(build(event(PrizeFulfilled, prize)))).toEqual([
      ['5310', 800, 0],
      ['1300', 0, 800],
    ]);
    expect(
      lines(build(event(PrizeFulfilled, { ...prize, costSource: 'cash', productId: null }))),
    ).toEqual([
      ['5310', 800, 0],
      ['1000', 0, 800],
    ]);
    expect(build(event(PrizeFulfilled, { ...prize, costSource: 'voucher' }))).toBeNull();
  });

  it('loyalty points accrue, redeem and expire against the liability', () => {
    const earned: Input<typeof PointsEarned> = {
      organizationId: ORG,
      customerId: CUSTOMER,
      entryId: uuid(80),
      points: 40,
      sourceType: 'invoice',
      sourceId: uuid(1),
      balance: 40,
      expiresAt: null,
    };
    expect(lines(build(event(PointsEarned, earned)))).toEqual([
      ['5320', 10, 0],
      ['2200', 0, 10],
    ]);
    expect(
      lines(
        build(
          event(PointsRedeemed, {
            organizationId: ORG,
            customerId: CUSTOMER,
            entryId: uuid(81),
            points: 20,
            value: inr(5),
            invoiceId: uuid(1),
            balance: 20,
          }),
        ),
      ),
    ).toEqual([
      ['2200', 5, 0],
      ['1200', 0, 5],
    ]);
    expect(
      lines(
        build(
          event(PointsExpired, {
            organizationId: ORG,
            customerId: CUSTOMER,
            entryId: uuid(82),
            points: 20,
            balance: 0,
          }),
        ),
      ),
    ).toEqual([
      ['2200', 5, 0],
      ['5320', 0, 5],
    ]);
    const noValue: PostingContext = { ...context, settings: DEFAULT_ACCOUNTING_SETTINGS };
    expect(registry.build(event(PointsEarned, earned), noValue)).toEqual({ ok: true, value: null });
    expect(
      registry.build(
        event(PointsExpired, {
          organizationId: ORG,
          customerId: CUSTOMER,
          entryId: uuid(82),
          points: 20,
          balance: 0,
        }),
        noValue,
      ),
    ).toEqual({ ok: true, value: null });
    expect(
      registry.build(
        event(PointsRedeemed, {
          organizationId: ORG,
          customerId: CUSTOMER,
          entryId: uuid(81),
          points: 20,
          value: inr(0),
          invoiceId: null,
          balance: 20,
        }),
        noValue,
      ),
    ).toEqual({ ok: true, value: null });
  });
});

describe('registry', () => {
  it('lists the shipped events, refuses duplicates and reports missing rules or mappings', () => {
    expect(registry.eventNames()).toHaveLength(15);
    expect(registry.has('InvoiceIssued')).toBe(true);
    expect(registry.has('InvoiceVoided')).toBe(false);
    expect(() =>
      defaultPostingRules().register('InvoiceIssued', () => ({ ok: true, value: null })),
    ).toThrow(/already registered/);
    const empty = new PostingRuleRegistry();
    const missing = empty.build(event(InvoiceIssued, invoicePayload), context);
    expect(!missing.ok && missing.error.code).toBe('ACCT_POSTING_RULE_MISSING');
    const noAr = AccountMapping.fromAccounts(accounts.filter((a) => a.systemKey !== 'ar'));
    const failed = registry.build(event(InvoiceIssued, invoicePayload), {
      ...context,
      mapping: noAr,
    });
    expect(!failed.ok && failed.error.code).toBe('ACCT_MAPPING_MISSING');
    const emptyLines = new PostingRuleRegistry().register('InvoiceIssued', () => ({
      ok: true,
      value: {
        journalDate: '2026-04-10' as PostingDraft['journalDate'],
        narration: '',
        sourceType: 'x',
        sourceId: 'y',
        branchId: null,
        lines: [] as JournalLineInput[],
      },
    }));
    expect(emptyLines.build(event(InvoiceIssued, invoicePayload), context)).toEqual({
      ok: true,
      value: null,
    });
    expect(bankLedgerAccount(context, null, 'cash')).toEqual({ ok: true, value: key('cash').id });
  });
});
