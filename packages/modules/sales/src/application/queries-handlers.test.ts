import { EventCatalog } from '@pravah/events';
import { describe, expect, it } from 'vitest';
import { KIT, createSalesTestKit, type SalesTestKit } from '../infrastructure/test-kit';

const line = { variantId: KIT.repair, quantity: { value: '1', unit: 'pcs' as const } };

async function issued(kit: SalesTestKit, key = 'issue-q-1') {
  const created = await kit.module.useCases.createDraftInvoice.execute({ branchId: KIT.branch, customerId: KIT.customer, lines: [line] }, kit.ownerCtx);
  if (!created.ok) throw new Error(created.error.toString());
  const done = await kit.module.useCases.issueInvoice.execute({ invoiceId: created.value.id, idempotencyKey: key }, kit.ownerCtx);
  if (!done.ok) throw new Error(done.error.toString());
  return done.value;
}

let eventSeq = 0;
const meta = () => ({
  id: `e0000000-0000-4000-8000-${String(++eventSeq).padStart(12, '0')}`,
  occurredAt: new Date('2026-04-10T06:00:00Z'),
  organizationId: KIT.org,
});

describe('QR codes, print model and payment intents', () => {
  it('signs, verifies and refuses tampered or stale codes', async () => {
    const kit = createSalesTestKit();
    const invoice = await issued(kit);
    const qr = await kit.module.queries.buildQrPayload.execute({ invoiceId: invoice.id }, kit.ownerCtx);
    if (!qr.ok) throw new Error(qr.error.toString());
    const verified = await kit.module.queries.verifyQrPayload.execute({ code: qr.value.link }, kit.buyerCtx);
    expect(verified.ok && verified.value).toMatchObject({ invoiceId: invoice.id, grandTotal: { amount: '59000' }, issueDate: '2026-04-10' });
    const view = await kit.module.queries.getInvoiceByQr.execute({ code: qr.value.token }, kit.buyerCtx);
    expect(view.ok && view.value).toMatchObject({ number: 'INV/2026-27/0001', customerId: KIT.customer, outstanding: { amount: '59000' } });
    const flipped = `${qr.value.token.slice(0, -1)}${qr.value.token.endsWith('0') ? '1' : '0'}`;
    const tampered = await kit.module.queries.verifyQrPayload.execute({ code: flipped }, kit.buyerCtx);
    expect(!tampered.ok && tampered.error.code).toBe('SALES_QR_INVALID');
    await kit.module.useCases.voidInvoice.execute({ invoiceId: invoice.id, reason: 'Cancelled sale', expectedVersion: 2 }, kit.ownerCtx);
    const stale = await kit.module.queries.getInvoiceByQr.execute({ code: qr.value.token }, kit.buyerCtx);
    expect(!stale.ok && stale.error.code).toBe('SALES_QR_MISMATCH');
    const draft = await kit.module.useCases.createDraftInvoice.execute({ lines: [line] }, kit.ownerCtx);
    if (!draft.ok) throw new Error('setup');
    const noQr = await kit.module.queries.buildQrPayload.execute({ invoiceId: draft.value.id }, kit.ownerCtx);
    expect(!noQr.ok && noQr.error.code).toBe('SALES_INVOICE_NOT_OPEN');
  });

  it('builds the print model with GST blocks, QR and the UPI intent for what is due', async () => {
    const kit = createSalesTestKit();
    const invoice = await issued(kit);
    const model = await kit.module.queries.getInvoicePrintModel.execute({ invoiceId: invoice.id, payeeVpa: 'shop@okaxis' }, kit.ownerCtx);
    if (!model.ok) throw new Error(model.error.toString());
    expect(model.value).toMatchObject({
      title: 'Tax Invoice',
      invoice: { number: 'INV/2026-27/0001', placeOfSupply: '27', placeOfSupplyName: 'Maharashtra', dueDate: '2026-05-10' },
      grandTotalText: '₹590.00',
      lines: [{ description: 'Repair service', hsnSac: '998713', taxRateText: '18%', totalText: '₹590.00' }],
    });
    expect(model.value.upiIntent).toBe('upi://pay?pa=shop%40okaxis&pn=Demo%20Business&am=590.00&cu=INR&tn=Invoice%20INV%2F2026-27%2F0001&tr=INV2026270001');
    expect(model.value.qr?.link).toMatch(/\/q\//);
    const upi = await kit.module.queries.buildUpiIntent.execute({ invoiceId: invoice.id, payeeVpa: 'shop@okaxis', payeeName: 'Repair Hub' }, kit.ownerCtx);
    expect(upi.ok && upi.value.amount).toEqual({ amount: '59000', currency: 'INR' });
    await kit.module.useCases.recordPayment.execute({ invoiceId: invoice.id, amount: { amount: '59000', currency: 'INR' }, method: 'cash' }, kit.ownerCtx);
    const paidUpi = await kit.module.queries.buildUpiIntent.execute({ invoiceId: invoice.id, payeeVpa: 'shop@okaxis', payeeName: 'Repair Hub' }, kit.ownerCtx);
    expect(!paidUpi.ok && paidUpi.error.code).toBe('SALES_NOTHING_OUTSTANDING');
  });

  it('shares the invoice link and refuses bad recipients', async () => {
    const kit = createSalesTestKit();
    const invoice = await issued(kit);
    const shared = await kit.module.useCases.shareInvoice.execute({ invoiceId: invoice.id, channel: 'whatsapp', to: '+919876543210' }, kit.ownerCtx);
    expect(shared.ok && shared.value.link).toMatch(/^https:\/\/pravah\.test\/q\//);
    expect(kit.share.sent[0]?.body).toContain('INV/2026-27/0001');
    const bad = await kit.module.useCases.shareInvoice.execute({ invoiceId: invoice.id, channel: 'email', to: 'not-an-email' }, kit.ownerCtx);
    expect(!bad.ok && bad.error.code).toBe('SALES_SHARE_RECIPIENT_REQUIRED');
  });
});

describe('lists and lookups for other modules', () => {
  it('lists invoices by branch scope, filters and pages; the customer sees only linked, issued invoices', async () => {
    const kit = createSalesTestKit();
    const a = await issued(kit, 'issue-q-a');
    await issued(kit, 'issue-q-b');
    const otherBranch = await kit.module.useCases.createDraftInvoice.execute({ branchId: KIT.otherBranch, lines: [line] }, kit.ownerCtx);
    if (!otherBranch.ok) throw new Error('setup');
    const all = await kit.module.queries.listInvoices.execute({ limit: 2 }, kit.ownerCtx);
    expect(all.ok && all.value.items).toHaveLength(2);
    const next = await kit.module.queries.listInvoices.execute({ limit: 2, cursor: all.ok ? all.value.nextCursor : null }, kit.ownerCtx);
    expect(next.ok && next.value.items).toHaveLength(1);
    const scoped = await kit.module.queries.listInvoices.execute({}, kit.cashierCtx);
    expect(scoped.ok && scoped.value.items.every((i) => i.branchId === KIT.branch)).toBe(true);
    const search = await kit.module.queries.listInvoices.execute({ search: '0001', statuses: ['issued'] }, kit.ownerCtx);
    expect(search.ok && search.value.items.map((i) => i.id)).toEqual([a.id]);
    const mine = await kit.module.queries.listMyInvoices.execute({}, kit.buyerCtx);
    expect(mine.ok && mine.value.items.map((i) => i.number).sort()).toEqual(['INV/2026-27/0001', 'INV/2026-27/0002']);
    const got = await kit.module.queries.getInvoice.execute({ invoiceId: otherBranch.value.id }, kit.cashierCtx);
    expect(!got.ok && got.error.code).toBe('FORBIDDEN');
  });

  it('finds invoices by id, typed number or fingerprint; gives payments the outstanding and reviews the purchase', async () => {
    const kit = createSalesTestKit();
    const invoice = await issued(kit);
    const byNumber = await kit.module.queries.getInvoiceFacts.execute({ number: 'inv 2026-27 0001' }, kit.ownerCtx);
    expect(byNumber.ok && byNumber.value?.invoiceId).toBe(invoice.id);
    const byFingerprint = await kit.module.queries.getInvoiceFacts.execute({ fingerprint: invoice.fingerprint ?? '' }, kit.ownerCtx);
    expect(byFingerprint.ok && byFingerprint.value?.number).toBe('INV/2026-27/0001');
    const missing = await kit.module.queries.getInvoiceFacts.execute({ invoiceId: KIT.org }, kit.ownerCtx);
    expect(missing.ok && missing.value).toBeNull();
    const two = await kit.module.queries.getInvoiceFacts.execute({ invoiceId: invoice.id, number: 'x' }, kit.ownerCtx);
    expect(!two.ok && two.error.code).toBe('VALIDATION_FAILED');
    const due = await kit.module.queries.getInvoiceOutstanding.execute({ invoiceId: invoice.id }, kit.member(['payment.record']));
    expect(due.ok && due.value.outstanding).toEqual({ amount: '59000', currency: 'INR' });
    const purchase = await kit.module.queries.verifyPurchase.execute({ organizationId: KIT.org, invoiceId: invoice.id }, kit.buyerCtx);
    expect(purchase.ok && purchase.value?.customerId).toBe(KIT.customer);
    const stranger = await kit.module.queries.verifyPurchase.execute({ organizationId: KIT.org, invoiceId: invoice.id }, kit.cashierCtx);
    expect(stranger.ok && stranger.value).toBeNull();
  });
});

describe('event handlers', () => {
  it('records gateway payments idempotently, turns excess into an advance and applies refunds', async () => {
    const kit = createSalesTestKit();
    kit.subscribe(kit.module.handlers);
    const invoice = await issued(kit);
    const captured = EventCatalog.PaymentCaptured.create({
      organizationId: KIT.org, paymentId: 'c0000000-0000-4000-8000-000000000001', provider: 'mock', providerPaymentId: 'pay_1',
      flow: 'business_collection', referenceType: 'invoice', referenceId: invoice.id, customerId: KIT.customer,
      amount: { amount: '60000', currency: 'INR' }, fee: null, tax: null, method: 'upi', capturedAt: '2026-04-10T06:00:00.000Z',
    }, meta());
    await kit.bus.publish([captured]);
    await kit.bus.publish([{ ...captured, id: meta().id }]);
    const payments = await kit.module.queries.listInvoicePayments.execute({ invoiceId: invoice.id }, kit.ownerCtx);
    expect(payments.ok && payments.value.map((p) => p.amount.amount)).toEqual(['59000']);
    const advances = [...kit.store.payments.values()].filter((p) => p.kind === 'advance');
    expect(advances.map((p) => p.amount.amount)).toEqual([1000n]);
    await kit.bus.publish([
      EventCatalog.PaymentRefunded.create({
        organizationId: KIT.org, paymentId: 'c0000000-0000-4000-8000-000000000001', refundId: 'c0000000-0000-4000-8000-0000000000f1',
        providerRefundId: null, flow: 'business_collection', referenceType: 'invoice', referenceId: invoice.id, customerId: KIT.customer,
        amount: { amount: '9000', currency: 'INR' }, isPartial: true, reason: 'damaged', refundedAt: '2026-04-11T06:00:00.000Z',
      }, meta()),
    ]);
    const after = await kit.module.queries.getInvoice.execute({ invoiceId: invoice.id }, kit.ownerCtx);
    expect(after.ok && after.value).toMatchObject({ status: 'partially_paid', paid: { amount: '50000' } });
    expect(kit.bus.reports.every((r) => r.allSucceeded)).toBe(true);
  });

  it('invoices an order passed inline once, without issuing stock its delivery already issued (ADR-0076)', async () => {
    const kit = createSalesTestKit();
    const input = {
      orderId: 'd0000000-0000-4000-8000-000000000009',
      stockAlreadyIssued: true,
      order: {
        orderNumber: 'ORD/2026-27/0009',
        customerId: KIT.customer,
        branchId: KIT.branch,
        placedAt: '2026-04-10T05:00:00.000Z',
        lines: [{ productId: 'a0000000-0000-4000-8000-0000000000f2', variantId: KIT.laptop, quantity: { value: '1', unit: 'pcs' as const }, unitPrice: { amount: '5000000', currency: 'INR' } }],
      },
    };
    const created = await kit.module.useCases.createInvoiceFromOrder.execute(input, kit.member(['order.manage']));
    expect(created.ok && created.value).toMatchObject({ status: 'issued', sourceType: 'order', totals: { grandTotal: { amount: '5900000' } } });
    expect(kit.stock.calls).toEqual([]);
    const again = await kit.module.useCases.createInvoiceFromOrder.execute(input, kit.member(['order.manage']));
    expect(again.ok && created.ok && again.value.id).toBe(created.ok ? created.value.id : '');
    const unknown = await kit.module.useCases.createInvoiceFromOrder.execute({ orderId: 'd0000000-0000-4000-8000-00000000000a' }, kit.ownerCtx);
    expect(!unknown.ok && unknown.error.code).toBe('NOT_FOUND');
  });

  it('invoices a delivered storefront order with its captured payment, and folds merged customers', async () => {
    const kit = createSalesTestKit();
    kit.subscribe(kit.module.handlers);
    const orderId = 'd0000000-0000-4000-8000-000000000001';
    await kit.bus.publish([
      EventCatalog.OrderPlaced.create({
        organizationId: KIT.org, orderId, orderNumber: 'ORD/2026-27/0001', customerId: KIT.customer, branchId: KIT.branch,
        fulfilmentMethod: 'own_delivery', paymentMode: 'pay_online', total: { amount: '4000', currency: 'INR' },
        lines: [{ productId: 'a0000000-0000-4000-8000-0000000000f1', variantId: KIT.tea, quantity: { scaled: '2000', unit: 'pcs' }, unitPrice: { amount: '2000', currency: 'INR' } }],
        placedAt: '2026-04-10T05:00:00.000Z',
      }, meta()),
      EventCatalog.PaymentCaptured.create({
        organizationId: KIT.org, paymentId: 'c0000000-0000-4000-8000-000000000002', provider: 'mock', providerPaymentId: 'pay_2',
        flow: 'business_collection', referenceType: 'order', referenceId: orderId, customerId: KIT.customer,
        amount: { amount: '4000', currency: 'INR' }, fee: null, tax: null, method: 'card', capturedAt: '2026-04-10T05:01:00.000Z',
      }, meta()),
      EventCatalog.OrderStatusChanged.create({
        organizationId: KIT.org, orderId, customerId: KIT.customer, fromStatus: 'out_for_delivery', toStatus: 'delivered',
        at: '2026-04-10T07:00:00.000Z', note: null, trackingNumber: null, trackingUrl: null, invoiceId: null,
      }, meta()),
    ]);
    expect(kit.bus.reports.every((r) => r.allSucceeded)).toBe(true);
    const fromOrder = [...kit.store.invoices.values()].find((p) => p.source.type === 'order');
    expect(fromOrder).toMatchObject({ status: 'paid', source: { id: orderId } });
    expect(fromOrder?.totals.grandTotal.amount).toBe(4000n);
    await kit.bus.publish([
      EventCatalog.CustomerMerged.create({ organizationId: KIT.org, survivorCustomerId: KIT.b2bCustomer, mergedCustomerIds: [KIT.customer] }, meta()),
    ]);
    expect([...kit.store.invoices.values()].every((p) => p.customerId === KIT.b2bCustomer)).toBe(true);
    expect([...kit.store.payments.values()].every((p) => p.customerId === KIT.b2bCustomer)).toBe(true);
  });
});
