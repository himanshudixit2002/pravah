import { Money } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { KIT, createSalesTestKit, type SalesTestKit } from '../infrastructure/test-kit';

const inr = (amount: number) => ({ amount: String(amount), currency: 'INR' });
const SESSION = 'a0000000-0000-4000-8000-00000000c501';

async function openTill(kit: SalesTestKit) {
  const opened = await kit.module.useCases.openCashSession.execute(
    { id: SESSION, branchId: KIT.branch, openingFloat: inr(200000) },
    kit.cashierCtx,
  );
  if (!opened.ok) throw new Error(opened.error.toString());
  return opened.value;
}

describe('POS checkout', () => {
  it('sells with split tenders, gives change, applies a coupon and a voucher tender, and issues atomically', async () => {
    const kit = createSalesTestKit();
    await openTill(kit);
    kit.rewards.register('SAVE10', { kind: 'coupon', campaignId: null, treatment: 'discount_allowed', percentBasisPoints: 1000, cap: Money.of(10000, 'INR') });
    kit.rewards.register('GIFT50', { kind: 'voucher', campaignId: null, treatment: 'promotional_expense', flat: Money.of(5000, 'INR') });
    const receipt = await kit.module.useCases.posCheckout.execute(
      {
        branchId: KIT.branch,
        cashSessionId: SESSION,
        customerId: KIT.customer,
        lines: [
          { variantId: KIT.tea, quantity: { value: '5', unit: 'pcs' } },
          { variantId: KIT.repair, quantity: { value: '1', unit: 'pcs' } },
        ],
        codes: ['SAVE10', 'gift50'],
        tenders: [
          { method: 'upi', amount: inr(30000), reference: 'UTR9' },
          { method: 'cash', amount: inr(27100), tendered: inr(30000) },
        ],
        idempotencyKey: 'pos-000001',
      },
      kit.cashierCtx,
    );
    expect(receipt.ok).toBe(true);
    if (!receipt.ok) return;
    const r = receipt.value;
    // tea ₹100 MRP-inclusive + repair ₹500 + 18%; the 10% coupon (₹60) cuts the taxable value before tax
    expect(r.invoice.status).toBe('paid');
    expect(r.invoice.number).toBe('INV/2026-27/0001');
    expect(r.invoice.totals.discountTotal).toEqual(inr(6000));
    expect(r.invoice.totals.grandTotal).toEqual(inr(62100));
    expect(r.change).toEqual(inr(2900));
    expect(r.payments.map((p) => [p.kind, p.method, p.amount.amount])).toEqual([
      ['payment', 'upi', '30000'],
      ['payment', 'cash', '27100'],
      ['voucher', 'other', '5000'],
    ]);
    expect(r.invoice.appliedRewards.map((a) => [a.code, a.treatment])).toEqual([
      ['SAVE10', 'discount_allowed'],
      ['GIFT50', 'promotional_expense'],
    ]);
    expect(kit.bus.ofName('InvoicePaymentRecorded')).toHaveLength(2);
    expect(kit.bus.ofName('InvoicePaid')).toHaveLength(1);
    expect(r.qr.link).toMatch(/^https:\/\/pravah\.test\/q\//);
    const replay = await kit.module.useCases.posCheckout.execute(
      { invoiceId: r.invoice.id, branchId: KIT.branch, cashSessionId: SESSION, lines: [{ variantId: KIT.tea, quantity: { value: '5', unit: 'pcs' } }], tenders: [], idempotencyKey: 'pos-000001' },
      kit.cashierCtx,
    );
    expect(replay.ok && replay.value.invoice.number).toBe('INV/2026-27/0001');
    expect(kit.bus.ofName('InvoiceIssued')).toHaveLength(1);
  });

  it('refuses rejected codes, short payments without a customer, a closed till and a plan without POS', async () => {
    const kit = createSalesTestKit();
    const base = { branchId: KIT.branch, cashSessionId: SESSION, lines: [{ variantId: KIT.tea, quantity: { value: '1', unit: 'pcs' as const } }], idempotencyKey: 'pos-000002' };
    const closed = await kit.module.useCases.posCheckout.execute({ ...base, tenders: [{ method: 'cash', amount: inr(2000) }] }, kit.cashierCtx);
    expect(!closed.ok && closed.error.code).toBe('SALES_CASH_SESSION_NOT_OPEN');
    await openTill(kit);
    const unknown = await kit.module.useCases.posCheckout.execute({ ...base, codes: ['NOPE'], tenders: [] }, kit.cashierCtx);
    expect(!unknown.ok && unknown.error).toMatchObject({ code: 'SALES_REDEMPTION_REJECTED', details: { reason: 'CODE_NOT_FOUND' } });
    const credit = await kit.module.useCases.posCheckout.execute({ ...base, tenders: [{ method: 'cash', amount: inr(1000) }] }, kit.cashierCtx);
    expect(!credit.ok && credit.error.code).toBe('SALES_CREDIT_REQUIRES_CUSTOMER');
    const over = await kit.module.useCases.posCheckout.execute({ ...base, tenders: [{ method: 'card', amount: inr(3000) }] }, kit.cashierCtx);
    expect(!over.ok && over.error.code).toBe('SALES_TENDER_INVALID');
    kit.rewards.register('ONCE', { kind: 'coupon', campaignId: null, treatment: 'discount_allowed', flat: Money.of(100, 'INR') });
    kit.stock.markShort(KIT.tea);
    const short = await kit.module.useCases.posCheckout.execute({ ...base, codes: ['ONCE'], tenders: [{ method: 'cash', amount: inr(1900) }] }, kit.cashierCtx);
    expect(!short.ok && short.error.code).toBe('INSUFFICIENT_STOCK');
    expect(kit.rewards.released).toEqual(['ONCE']);
    kit.entitlements.disable('pos');
    const noPos = await kit.module.useCases.posCheckout.execute({ ...base, tenders: [] }, kit.cashierCtx);
    expect(!noPos.ok && noPos.error.code).toBe('FEATURE_NOT_IN_PLAN');
  });
});

describe('cash sessions', () => {
  it('opens one till per branch and closes with variance per method (CashSessionClosed)', async () => {
    const kit = createSalesTestKit();
    const session = await openTill(kit);
    expect(session).toMatchObject({ status: 'open', openingFloat: inr(200000) });
    const second = await kit.module.useCases.openCashSession.execute({ branchId: KIT.branch, openingFloat: inr(0) }, kit.cashierCtx);
    expect(!second.ok && second.error.code).toBe('SALES_CASH_SESSION_ALREADY_OPEN');
    await kit.module.useCases.posCheckout.execute(
      { branchId: KIT.branch, cashSessionId: SESSION, lines: [{ variantId: KIT.tea, quantity: { value: '2', unit: 'pcs' } }], tenders: [{ method: 'cash', amount: inr(4000), tendered: inr(5000) }], idempotencyKey: 'pos-000003' },
      kit.cashierCtx,
    );
    const closed = await kit.module.useCases.closeCashSession.execute(
      { sessionId: SESSION, counted: [{ method: 'cash', amount: inr(203500) }], notes: 'short', expectedVersion: 1 },
      kit.cashierCtx,
    );
    expect(closed.ok && closed.value).toMatchObject({
      status: 'closed',
      expected: [{ method: 'cash', amount: inr(204000) }],
      variance: [{ method: 'cash', amount: inr(-500) }],
      varianceTotal: inr(-500),
    });
    expect(kit.bus.ofName('CashSessionClosed')[0]?.payload.variance).toEqual(inr(-500));
    const again = await kit.module.useCases.closeCashSession.execute({ sessionId: SESSION, counted: [], expectedVersion: 2 }, kit.cashierCtx);
    expect(!again.ok && again.error.code).toBe('SALES_CASH_SESSION_NOT_OPEN');
    const listed = await kit.module.queries.listCashSessions.execute({}, kit.cashierCtx);
    expect(listed.ok && listed.value.items.map((s) => s.status)).toEqual(['closed']);
    const got = await kit.module.queries.getCashSession.execute({ id: SESSION }, kit.ownerCtx);
    expect(got.ok && got.value.varianceTotal).toEqual(inr(-500));
  });

  it('finds products for the POS by search or by scanned code', async () => {
    const kit = createSalesTestKit();
    const found = await kit.module.queries.searchPosProducts.execute({ query: 'tea' }, kit.cashierCtx);
    expect(found.ok && found.value.map((h) => h.name)).toEqual(['Masala Tea']);
    const scanned = await kit.module.queries.searchPosProducts.execute({ code: '8901234567890' }, kit.cashierCtx);
    expect(scanned.ok && scanned.value[0]?.sellingPrice).toEqual(inr(2000));
    const none = await kit.module.queries.searchPosProducts.execute({ code: 'missing' }, kit.cashierCtx);
    expect(none.ok && none.value).toEqual([]);
  });
});
