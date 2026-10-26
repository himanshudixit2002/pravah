import { createClient } from '@supabase/supabase-js';
import { asId, unlimitedEntitlements } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { aRecordedBill, billContent, FIXTURE_ORG } from '../../domain/testing/fixtures';
import { type VendorId } from '../../domain/types';
import { createSupabasePurchasing } from '../factories';
import { SupabaseVendorBillRepository } from './bill-repository';
import {
  asPurchasingClientLike,
  mapSupabaseError,
  type PurchasingClientLike,
  type PurchasingFilterBuilder,
  type PurchasingQueryBuilder,
  type QueryResponse,
} from './client';
import {
  SupabaseGoodsReceiptRepository,
  SupabasePurchaseOrderRepository,
} from './document-repositories';
import {
  SupabaseExpenseCategoryRepository,
  SupabaseExpenseRepository,
  SupabaseRecurringExpenseRepository,
} from './expense-repositories';
import { SupabaseBusinessProfiles, SupabaseProductCatalog, stockMovedBySql } from './gateways';
import {
  SupabaseDebitNoteRepository,
  SupabasePayablesReminderRepository,
  SupabaseVendorPaymentRepository,
} from './settlement-repositories';
import { SupabaseVendorRepository, searchTerm } from './vendor-repository';

interface Recorded {
  readonly kind: 'rpc' | 'from';
  readonly name: string;
  readonly args: Record<string, unknown> | undefined;
  readonly chain: [string, unknown[]][];
}

/** A supabase-js stand-in: records every call and answers with the queued responses in order. */
class ScriptedClient implements PurchasingClientLike {
  readonly calls: Recorded[] = [];
  constructor(private readonly responses: QueryResponse[]) {}

  private next(): QueryResponse {
    return this.responses.shift() ?? { data: null, error: null };
  }

  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<unknown> {
    this.calls.push({ kind: 'rpc', name: fn, args, chain: [] });
    return Promise.resolve(this.next());
  }

  from(table: string): PurchasingQueryBuilder {
    const call: Recorded = { kind: 'from', name: table, args: undefined, chain: [] };
    this.calls.push(call);
    const response = this.next();
    const step =
      (name: string) =>
      (...args: unknown[]): PurchasingFilterBuilder => {
        call.chain.push([name, args]);
        return builder;
      };
    const builder: PurchasingFilterBuilder & PurchasingQueryBuilder = {
      then: (onfulfilled, onrejected) => Promise.resolve(response).then(onfulfilled, onrejected),
      select: step('select'),
      insert: step('insert'),
      update: step('update'),
      eq: step('eq'),
      in: step('in'),
      is: step('is'),
      gte: step('gte'),
      lt: step('lt'),
      or: step('or'),
      order: step('order'),
      limit: step('limit'),
      maybeSingle: () => {
        call.chain.push(['maybeSingle', []]);
        return Promise.resolve(response);
      },
    };
    return builder;
  }
}

const ORG = FIXTURE_ORG;
const ID = (n: number) => `10000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const TS = '2026-04-10T06:30:00.123+00:00';
const META = {
  at: new Date(TS),
  actorId: null,
  correlationId: 'corr-1',
  idempotencyKey: 'key-0001',
};
const BREAKUP = [
  {
    taxType: 'CGST',
    rateBasisPoints: '900',
    taxableAmount: { amount: '20000', currency: 'INR' },
    taxAmount: { amount: '1800', currency: 'INR' },
  },
  {
    taxType: 'SGST',
    rateBasisPoints: '900',
    taxableAmount: { amount: '20000', currency: 'INR' },
    taxAmount: { amount: '1800', currency: 'INR' },
  },
];

const vendorRow = (n = 1, name = 'Sharma Traders') => ({
  id: ID(n),
  organization_id: ORG,
  name,
  name_key: name.toLowerCase(),
  legal_name: null,
  gst_treatment: 'unregistered',
  gstin: null,
  pan: null,
  state_code: '27',
  email: null,
  phone: null,
  contact_person: null,
  address: { city: 'Pune' },
  payment_terms_days: 30,
  bank_account_holder: null,
  bank_name: null,
  bank_account_masked: 'XXXXXXXX9012',
  bank_ifsc: null,
  bank_upi_id: null,
  notes: null,
  version: 2,
  created_at: TS,
  updated_at: TS,
  deleted_at: null,
});

const billRow = {
  id: ID(20),
  organization_id: ORG,
  number: 'BILL/2026-27/0001',
  vendor_id: ID(1),
  vendor_invoice_number: 'ST/1',
  purchase_order_id: null,
  bill_date: TS,
  due_at: '2026-05-10T06:30:00+00:00',
  supplier_state_code: '27',
  place_of_supply_state_code: '27',
  charges_gst: true,
  reverse_charge: false,
  currency: 'INR',
  subtotal_minor: 20000,
  tax_total_minor: 3600,
  total_minor: 23600,
  payable_minor: 23600,
  paid_minor: 3600,
  debited_minor: 0,
  tax_breakup: BREAKUP,
  status: 'partially_paid',
  notes: null,
  attachment_file_id: null,
  recorded_at: TS,
  voided_at: null,
  void_reason: null,
  version: 3,
  created_at: TS,
  updated_at: TS,
  lines: [
    {
      id: ID(21),
      line_no: 1,
      kind: 'inventory',
      goods_receipt_line_id: ID(31),
      product_id: ID(40),
      variant_id: ID(41),
      expense_category_key: null,
      description: 'Masala Chai',
      hsn_sac: '0902',
      unit: 'pcs',
      quantity_scaled: 2000,
      unit_cost_minor: '10000',
      currency: 'INR',
      tax_rate_bp: 1800,
      cess_bp: 0,
      supply_type: 'taxable',
      taxable_minor: 20000,
      tax_minor: 3600,
      debited_scaled: 0,
      debited_taxable_minor: 0,
      debited_tax_minor: 0,
    },
  ],
  reminders: [{ stage: 'due_soon', reminded_at: TS }],
};

const expenseRow = {
  id: ID(50),
  organization_id: ORG,
  number: 'EXP/2026-27/0001',
  category_key: 'rent',
  description: 'Shop rent',
  vendor_id: null,
  payee_name: null,
  branch_id: null,
  at: TS,
  currency: 'INR',
  tax_rate_bp: 0,
  subtotal_minor: 2500000,
  tax_total_minor: 0,
  total_minor: 2500000,
  tax_breakup: [],
  method: 'bank_transfer',
  paid_from_account_id: null,
  reference: null,
  receipt_file_id: null,
  recurring_expense_id: ID(60),
  occurrence_on: '2026-04-01',
  created_at: TS,
};

const recurringRow = {
  id: ID(60),
  organization_id: ORG,
  name: 'Shop rent',
  category_key: 'rent',
  description: 'Shop rent',
  vendor_id: null,
  branch_id: null,
  currency: 'INR',
  tax_rate_bp: 0,
  subtotal_minor: 2500000,
  tax_total_minor: 0,
  total_minor: 2500000,
  tax_breakup: [],
  method: 'bank_transfer',
  paid_from_account_id: null,
  frequency: 'monthly',
  start_on: '2026-04-01',
  end_on: null,
  occurrences_run: 1,
  next_run_on: '2026-05-01',
  last_run_on: '2026-04-01',
  is_active: true,
  version: 2,
  created_at: TS,
  updated_at: TS,
};

describe('vendor adapter', () => {
  it('maps rows, writes under optimistic concurrency and pages by name key', async () => {
    const client = new ScriptedClient([
      { data: vendorRow(), error: null },
      { data: null, error: null },
      { data: [vendorRow(1, 'Alpha'), vendorRow(2, 'Beta'), vendorRow(3, 'Gamma')], error: null },
    ]);
    const vendors = new SupabaseVendorRepository(client);
    const found = await vendors.findById(ORG, ID(1) as VendorId);
    expect(found.ok && found.value).toMatchObject({
      name: 'Sharma Traders',
      version: 2,
      bank: { accountNumberMasked: 'XXXXXXXX9012' },
    });
    if (!found.ok || found.value === null) return;
    const stale = await vendors.save(found.value);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    expect(client.calls[1]?.chain.filter(([s]) => s === 'eq').map(([, a]) => a[0])).toEqual([
      'id',
      'organization_id',
      'version',
    ]);
    const page = await vendors.list({
      organizationId: ORG,
      search: 'al,(pha',
      includeArchived: false,
      limit: 2,
      cursor: null,
    });
    expect(page.ok && page.value.items.map((v) => v.name)).toEqual(['Alpha', 'Beta']);
    expect(page.ok && page.value.nextCursor).not.toBeNull();
    const chain = client.calls[2]?.chain ?? [];
    expect(chain.find(([s]) => s === 'is')?.[1]).toEqual(['deleted_at', null]);
    expect(String(chain.find(([s]) => s === 'or')?.[1][0])).toContain('name.ilike."*al  pha*"');
    expect(searchTerm('  *%  ')).toBeNull();
  });

  it('combines a search with the keyset cursor in one or-filter', async () => {
    const client = new ScriptedClient([{ data: [], error: null }]);
    const vendors = new SupabaseVendorRepository(client);
    const cursor = 'JTVCJTIyYWxwaGElMjIlMkMlMjIxJTIyJTVE';
    await vendors.list({
      organizationId: ORG,
      search: 'shop',
      includeArchived: true,
      limit: 5,
      cursor,
    });
    const or = String(client.calls[0]?.chain.find(([s]) => s === 'or')?.[1][0]);
    expect(or.startsWith('and(or(name.ilike."*shop*"')).toBe(true);
    expect(or).toContain('name_key.gt."alpha"');
  });
});

describe('document adapters', () => {
  it('records a bill through purchasing_record_bill with the TypeScript totals and maps the row back', async () => {
    const client = new ScriptedClient([{ data: billRow, error: null }]);
    const bills = new SupabaseVendorBillRepository(client);
    const bill = aRecordedBill(billContent(asId<'VendorId'>(ID(1)), [{}]));
    const recorded = await bills.record(bill, META);
    expect(recorded.ok).toBe(true);
    if (!recorded.ok) return;
    expect(recorded.value).toMatchObject({
      number: 'BILL/2026-27/0001',
      status: 'partially_paid',
      dueSoonRemindedAt: new Date(TS),
    });
    expect(recorded.value.amountPaid.amount).toBe(3600n);
    expect(recorded.value.lines[0]?.quantity?.toDecimalString()).toBe('2');
    const call = client.calls[0];
    expect(call).toMatchObject({ kind: 'rpc', name: 'purchasing_record_bill' });
    expect(call?.args).toMatchObject({
      p_org: ORG,
      p_as_draft: false,
      p_expected_version: 1,
      p_idempotency_key: 'key-0001',
      p_correlation_id: 'corr-1',
      p_bill: {
        subtotalMinor: '20000',
        taxTotalMinor: '3600',
        totalMinor: '23600',
        payableMinor: '23600',
        reverseCharge: false,
      },
    });
  });

  it('voids, lists with the due filter and reads the payables summary', async () => {
    const summary = {
      asOf: TS,
      currency: 'INR',
      openBillCount: 1,
      overdueBillCount: 0,
      outstandingMinor: '20000',
      overdueMinor: '0',
      dueSoonMinor: '20000',
      dueSoonDays: 7,
      aging: {
        current: '20000',
        days_1_30: '0',
        days_31_60: '0',
        days_61_90: '0',
        days_over_90: '0',
      },
      vendors: [
        {
          vendorId: ID(1),
          vendorName: 'Sharma Traders',
          billCount: 1,
          outstandingMinor: '20000',
          overdueMinor: '0',
        },
      ],
    };
    const client = new ScriptedClient([
      { data: { ...billRow, status: 'void', voided_at: TS, void_reason: 'dup' }, error: null },
      { data: [billRow], error: null },
      { data: summary, error: null },
    ]);
    const bills = new SupabaseVendorBillRepository(client);
    const bill = aRecordedBill(billContent(asId<'VendorId'>(ID(1)), [{}]), { voidReason: 'dup' });
    const voided = await bills.void(bill, META);
    expect(voided.ok && voided.value.status).toBe('void');
    expect(client.calls[0]?.args).toMatchObject({
      p_bill_id: bill.id,
      p_reason: 'dup',
      p_expected_version: 1,
    });
    const listed = await bills.list({
      organizationId: ORG,
      statuses: null,
      vendorId: null,
      due: 'overdue',
      dueSoonDays: 7,
      asOf: new Date(TS),
      limit: 10,
      cursor: null,
    });
    expect(listed.ok && listed.value.items).toHaveLength(1);
    expect(client.calls[1]?.chain.find(([s]) => s === 'lt')?.[1][0]).toBe('due_at');
    const read = await bills.payablesSummary(ORG, new Date(TS), 7, 5);
    expect(read.ok && read.value.outstanding.amount).toBe(20000n);
    expect(read.ok && read.value.vendors[0]?.vendorName).toBe('Sharma Traders');
  });

  it('maps errors raised by the SQL functions and constraints', async () => {
    const client = new ScriptedClient([
      {
        data: null,
        error: { message: 'PURCHASING_OVERPAYMENT: bill has 10 outstanding', code: 'P0001' },
      },
    ]);
    const payments = new SupabaseVendorPaymentRepository(client);
    const failed = await payments.record([], META);
    expect(!failed.ok && failed.error.code).toBe('PURCHASING_OVERPAYMENT');
    expect(
      mapSupabaseError({
        message: 'duplicate key value violates unique constraint "vendor_bills_vendor_invoice_idx"',
        code: '23505',
      }).code,
    ).toBe('PURCHASING_DUPLICATE_VENDOR_INVOICE');
    expect(
      mapSupabaseError({
        message: 'new row violates check constraint "goods_receipt_lines_billed_within"',
        code: '23514',
      }).code,
    ).toBe('PURCHASING_OVER_BILLED');
    expect(mapSupabaseError({ message: 'permission denied', code: '42501' }).code).toBe(
      'FORBIDDEN',
    );
    expect(mapSupabaseError({ message: 'jwt', code: '28000' }).code).toBe('UNAUTHENTICATED');
    expect(mapSupabaseError({ message: 'other', code: '23505' }).code).toBe('CONFLICT');
    expect(mapSupabaseError({ message: 'bad', code: '23503' }).code).toBe('VALIDATION_FAILED');
    expect(mapSupabaseError({ message: 'boom' }).code).toBe('UNEXPECTED');
  });

  it('reports rows that do not match their schema', async () => {
    const client = new ScriptedClient([
      { data: { id: 'nope' }, error: null },
      { data: { not: 'an array' }, error: null },
    ]);
    const orders = new SupabasePurchaseOrderRepository(client);
    const bad = await orders.findById(ORG, asId(ID(9)));
    expect(!bad.ok && bad.error.code).toBe('ROW_SHAPE_INVALID');
    const receipts = new SupabaseGoodsReceiptRepository(client);
    const notArray = await receipts.findLines(ORG, [asId(ID(31))]);
    expect(!notArray.ok && notArray.error.code).toBe('ROW_SHAPE_INVALID');
    expect(await receipts.findLines(ORG, [])).toEqual({ ok: true, value: [] });
  });
});

describe('expense and job adapters', () => {
  it('records expenses, runs a recurring occurrence and lists due templates', async () => {
    const client = new ScriptedClient([
      { data: expenseRow, error: null },
      { data: { recurring: recurringRow, expense: expenseRow }, error: null },
      { data: null, error: null },
      { data: [recurringRow], error: null },
      {
        data: [
          {
            categoryKey: 'rent',
            count: 1,
            amountMinor: 2500000,
            taxMinor: 0,
            totalMinor: 2500000,
            currency: 'INR',
          },
        ],
        error: null,
      },
    ]);
    const expenses = new SupabaseExpenseRepository(client);
    const recurring = new SupabaseRecurringExpenseRepository(client);
    const recorded = await expenses.record({ ...(await toDomain(expenseRow)), number: null }, META);
    expect(recorded.ok && recorded.value.number).toBe('EXP/2026-27/0001');
    expect(client.calls[0]?.args).toMatchObject({
      p_expense: { categoryKey: 'rent', totalMinor: '2500000' },
    });
    const template = await toRecurringDomain();
    const ran = await recurring.recordOccurrence(template, await toDomain(expenseRow), META);
    expect(ran.ok && ran.value?.recurring.nextRunOn).toBe('2026-05-01');
    expect(client.calls[1]?.args).toMatchObject({
      p_recurring_id: ID(60),
      p_occurrence_on: '2026-04-01',
      p_expense_id: ID(50),
    });
    const replay = await recurring.recordOccurrence(template, await toDomain(expenseRow), META);
    expect(replay).toEqual({ ok: true, value: null });
    const due = await recurring.listDue(null, 10);
    expect(due.ok && due.value.map((r) => r.id)).toEqual([ID(60)]);
    const totals = await expenses.totalsByCategory(
      ORG,
      new Date('2026-04-01'),
      new Date('2026-05-01'),
    );
    expect(totals.ok && totals.value[0]?.total.amount).toBe(2500000n);
  });

  it('reads categories, product facts, the business profile and payables reminders', async () => {
    const category = {
      id: ID(70),
      organization_id: ORG,
      key: 'rent',
      name: 'Rent',
      is_system: true,
      is_active: true,
      created_at: TS,
    };
    const facts = [
      {
        productId: ID(40),
        variantId: ID(41),
        type: 'product',
        name: 'Masala Chai',
        sku: null,
        hsnSac: '0902',
        unit: 'pcs',
        taxRateBasisPoints: 500,
        cessBasisPoints: 0,
        costMinor: 6000,
        currency: 'INR',
      },
    ];
    const client = new ScriptedClient([
      { data: [category], error: null },
      { data: facts, error: null },
      { data: { state_code: '27' }, error: null },
      { data: { id: ID(80) }, error: null },
      { data: [{ stage: 'overdue', bill: billRow }], error: null },
    ]);
    const categories = await new SupabaseExpenseCategoryRepository(client).ensureDefaults(ORG);
    expect(categories.ok && categories.value[0]?.key).toBe('rent');
    const catalog = await new SupabaseProductCatalog(client).snapshots(ORG, [asId(ID(41))]);
    expect(catalog.ok && catalog.value[0]?.costPrice?.amount).toBe(6000n);
    const profile = await new SupabaseBusinessProfiles(client).profile(ORG);
    expect(profile).toEqual({ ok: true, value: { stateCode: '27', defaultLocationId: ID(80) } });
    const reminders = await new SupabasePayablesReminderRepository(client).remindDue(
      new Date(TS),
      3,
      10,
      META,
    );
    expect(reminders.ok && reminders.value[0]?.stage).toBe('overdue');
    expect(await new SupabaseProductCatalog(client).snapshots(ORG, [])).toEqual({
      ok: true,
      value: [],
    });
    expect((await stockMovedBySql.receive(ORG, asId(ID(1)), [], META)).ok).toBe(true);
    expect((await stockMovedBySql.returnToVendor(ORG, asId(ID(1)), 'r', [], META)).ok).toBe(true);
    const notes = new SupabaseDebitNoteRepository(
      new ScriptedClient([{ data: null, error: null }]),
    );
    expect(await notes.findById(ORG, asId(ID(90)))).toEqual({ ok: true, value: null });
  });
});

describe('real supabase-js client', () => {
  it('exposes every step the adapters chain and composes the module', () => {
    const real = createClient('http://127.0.0.1:54321', 'anon-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const like = asPurchasingClientLike(real);
    const table = like.from('vendor_bills');
    for (const start of [table.select('*'), table.insert({}), table.update({})]) {
      expect(typeof start.then).toBe('function');
    }
    const chain = table
      .select('*')
      .eq('organization_id', ORG)
      .in('status', ['recorded'])
      .is('deleted_at', null)
      .gte('due_at', TS)
      .lt('due_at', TS)
      .or('id.eq.x')
      .order('bill_date', { ascending: false })
      .limit(1);
    expect(typeof chain.then).toBe('function');
    expect(typeof chain.maybeSingle().then).toBe('function');
    expect(typeof like.rpc('purchasing_record_bill', {}).then).toBe('function');
    const composed = createSupabasePurchasing({
      client: real,
      entitlements: unlimitedEntitlements,
    });
    expect(Object.keys(composed.module.useCases)).toHaveLength(18);
  });
});

async function toDomain(row: typeof expenseRow) {
  const { ExpenseRowSchema, toExpense } = await import('./rows-expenses');
  return toExpense(ExpenseRowSchema.parse(row));
}

async function toRecurringDomain() {
  const { RecurringRowSchema, toRecurring } = await import('./rows-masters');
  return toRecurring(RecurringRowSchema.parse(recurringRow));
}
