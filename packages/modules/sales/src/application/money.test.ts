import { describe, expect, it } from 'vitest';
import { KIT, createSalesTestKit, type SalesTestKit } from '../infrastructure/test-kit';

const inr = (amount: number) => ({ amount: String(amount), currency: 'INR' });

/** An issued ₹590 invoice (one repair service at 18%) for the linked customer. */
async function issued(kit: SalesTestKit, key = 'issue-key-1', customerId: string = KIT.customer) {
  const created = await kit.module.useCases.createDraftInvoice.execute(
    { branchId: KIT.branch, customerId, lines: [{ variantId: KIT.repair, quantity: { value: '1', unit: 'pcs' } }] },
    kit.ownerCtx,
  );
  if (!created.ok) throw new Error(created.error.toString());
  const done = await kit.module.useCases.issueInvoice.execute({ invoiceId: created.value.id, idempotencyKey: key }, kit.ownerCtx);
  if (!done.ok) throw new Error(done.error.toString());
  return done.value;
}

describe('payments', () => {
  it('takes partial payments to paid, refuses overpayment and replays by key', async () => {
    const kit = createSalesTestKit();
    const invoice = await issued(kit);
    const pay = kit.module.useCases.recordPayment;
    const first = await pay.execute({ invoiceId: invoice.id, amount: inr(20000), method: 'cash', idempotencyKey: 'pay-0001' }, kit.cashierCtx);
    expect(first.ok && first.value.invoice).toMatchObject({ status: 'partially_paid', outstanding: inr(39000) });
    const again = await pay.execute({ invoiceId: invoice.id, amount: inr(20000), method: 'cash', idempotencyKey: 'pay-0001' }, kit.cashierCtx);
    expect(again.ok && again.value.invoice.outstanding).toEqual(inr(39000));
    const over = await pay.execute({ invoiceId: invoice.id, amount: inr(39001), method: 'upi' }, kit.cashierCtx);
    expect(!over.ok && over.error.code).toBe('SALES_PAYMENT_EXCEEDS_OUTSTANDING');
    const usd = await pay.execute({ invoiceId: invoice.id, amount: { amount: '1', currency: 'USD' }, method: 'upi' }, kit.cashierCtx);
    expect(!usd.ok && usd.error.code).toBe('VALIDATION_FAILED');
    const rest = await pay.execute({ invoiceId: invoice.id, amount: inr(39000), method: 'upi', reference: 'UTR123' }, kit.cashierCtx);
    expect(rest.ok && rest.value.invoice.status).toBe('paid');
    const recorded = kit.bus.ofName('InvoicePaymentRecorded');
    expect(recorded.map((e) => e.payload.remaining.amount)).toEqual(['39000', '0']);
    expect(kit.bus.ofName('InvoicePaid')[0]?.payload).toMatchObject({ totalPaid: inr(59000), methods: ['cash', 'upi'] });
    const listed = await kit.module.queries.listInvoicePayments.execute({ invoiceId: invoice.id }, kit.ownerCtx);
    expect(listed.ok && listed.value.map((p) => p.method)).toEqual(['cash', 'upi']);
    const denied = await pay.execute({ invoiceId: invoice.id, amount: inr(1), method: 'cash' }, kit.member(['invoice.view']));
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
  });

  it('holds advances and allocates them to the same customer only', async () => {
    const kit = createSalesTestKit();
    const invoice = await issued(kit);
    const advance = await kit.module.useCases.recordAdvance.execute(
      { customerId: KIT.customer, amount: inr(100000), method: 'bank_transfer', idempotencyKey: 'adv-00001' },
      kit.ownerCtx,
    );
    if (!advance.ok) throw new Error(advance.error.toString());
    expect(advance.value).toMatchObject({ kind: 'advance', invoiceId: null, unallocated: inr(100000) });
    const allocated = await kit.module.useCases.allocateAdvance.execute(
      { advanceId: advance.value.id, invoiceId: invoice.id, amount: inr(59000) },
      kit.ownerCtx,
    );
    expect(allocated.ok && allocated.value.invoice.status).toBe('paid');
    expect(allocated.ok && allocated.value.payment).toMatchObject({ kind: 'allocation', method: 'bank_transfer' });
    expect(kit.bus.ofName('InvoicePaymentRecorded')).toHaveLength(1);
    const other = await issued(kit, 'issue-key-2', KIT.b2bCustomer);
    const mismatch = await kit.module.useCases.allocateAdvance.execute({ advanceId: advance.value.id, invoiceId: other.id, amount: inr(100) }, kit.ownerCtx);
    expect(!mismatch.ok && mismatch.error.code).toBe('SALES_ADVANCE_CUSTOMER_MISMATCH');
    const third = await issued(kit, 'issue-key-3');
    const exceeded = await kit.module.useCases.allocateAdvance.execute({ advanceId: advance.value.id, invoiceId: third.id, amount: inr(41001) }, kit.ownerCtx);
    expect(!exceeded.ok && exceeded.error.code).toBe('SALES_ADVANCE_EXCEEDED');
    const notAdvance = await kit.module.useCases.allocateAdvance.execute({ advanceId: third.id, invoiceId: third.id, amount: inr(1) }, kit.ownerCtx);
    expect(!notAdvance.ok && notAdvance.error.code).toBe('SALES_PAYMENT_NOT_FOUND');
  });
});

describe('write-off and void', () => {
  it('writes off the balance (InvoiceWrittenOff then InvoicePaid) and voids only untouched invoices', async () => {
    const kit = createSalesTestKit();
    const invoice = await issued(kit);
    await kit.module.useCases.recordPayment.execute({ invoiceId: invoice.id, amount: inr(58000), method: 'cash' }, kit.ownerCtx);
    const voidPaid = await kit.module.useCases.voidInvoice.execute({ invoiceId: invoice.id, reason: 'Wrong bill', expectedVersion: 3 }, kit.ownerCtx);
    expect(!voidPaid.ok && voidPaid.error.code).toBe('SALES_INVOICE_HAS_PAYMENTS');
    const written = await kit.module.useCases.writeOffInvoice.execute({ invoiceId: invoice.id, reason: 'Small balance', expectedVersion: 3 }, kit.ownerCtx);
    expect(written.ok && written.value).toMatchObject({ status: 'paid', writtenOff: inr(1000), outstanding: inr(0) });
    expect(kit.bus.ofName('InvoiceWrittenOff')[0]?.payload).toMatchObject({ amount: inr(1000), reason: 'Small balance' });
    expect(kit.bus.ofName('InvoicePaid')).toHaveLength(1);
    const again = await kit.module.useCases.writeOffInvoice.execute({ invoiceId: invoice.id, reason: 'Again', expectedVersion: 4 }, kit.ownerCtx);
    expect(!again.ok && again.error.code).toBe('SALES_INVOICE_NOT_OPEN');

    const fresh = await issued(kit, 'issue-key-9');
    const stale = await kit.module.useCases.voidInvoice.execute({ invoiceId: fresh.id, reason: 'Duplicate bill', expectedVersion: 1 }, kit.ownerCtx);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const voided = await kit.module.useCases.voidInvoice.execute({ invoiceId: fresh.id, reason: 'Duplicate bill', expectedVersion: fresh.version }, kit.ownerCtx);
    expect(voided.ok && voided.value).toMatchObject({ status: 'void', voidReason: 'Duplicate bill' });
    expect(kit.bus.ofName('InvoiceVoided')[0]?.payload).toMatchObject({ invoiceId: fresh.id, reason: 'Duplicate bill', grandTotal: inr(59000) });
    expect(kit.stock.calls.some((c) => c.kind === 'return' && c.referenceType === 'invoice_void' && c.referenceId === fresh.id)).toBe(true);
    const cashier = await kit.module.useCases.voidInvoice.execute({ invoiceId: fresh.id, reason: 'x', expectedVersion: 3 }, kit.cashierCtx);
    expect(!cashier.ok && cashier.error.code).toBe('FORBIDDEN');
  });
});

describe('credit notes', () => {
  it('returns goods to stock, caps credits and publishes CreditNoteIssued', async () => {
    const kit = createSalesTestKit();
    const created = await kit.module.useCases.createDraftInvoice.execute(
      { branchId: KIT.branch, customerId: KIT.customer, lines: [{ variantId: KIT.laptop, quantity: { value: '2', unit: 'pcs' } }] },
      kit.ownerCtx,
    );
    if (!created.ok) throw new Error('setup');
    const invoice = await kit.module.useCases.issueInvoice.execute({ invoiceId: created.value.id, idempotencyKey: 'issue-laptops' }, kit.ownerCtx);
    if (!invoice.ok) throw new Error('setup');
    const line = invoice.value.lines[0];
    if (line === undefined) throw new Error('setup');
    const issueNote = kit.module.useCases.issueCreditNote;
    const note = await issueNote.execute(
      { invoiceId: invoice.value.id, reason: 'One laptop returned', returns: [{ invoiceLineId: line.id, quantity: { value: '1', unit: 'pcs' }, restock: true }], idempotencyKey: 'cn-000001' },
      kit.ownerCtx,
    );
    expect(note.ok).toBe(true);
    if (!note.ok) return;
    expect(note.value.creditNote).toMatchObject({ number: 'CN/2026-27/0001', subtotal: inr(5000000), taxTotal: inr(900000), total: inr(5900000) });
    expect(note.value.invoice).toMatchObject({ status: 'partially_paid', credited: inr(5900000), outstanding: inr(5900000) });
    expect(kit.stock.calls.find((c) => c.referenceType === 'credit_note')?.lines?.[0]?.variantId).toBe(KIT.laptop);
    expect(kit.bus.ofName('CreditNoteIssued')[0]?.payload).toMatchObject({ creditNoteNumber: 'CN/2026-27/0001', total: inr(5900000) });
    const replay = await issueNote.execute(
      { invoiceId: invoice.value.id, reason: 'One laptop returned', returns: [{ invoiceLineId: line.id, quantity: { value: '1', unit: 'pcs' }, restock: true }], idempotencyKey: 'cn-000001' },
      kit.ownerCtx,
    );
    expect(replay.ok && replay.value.creditNote.id).toBe(note.value.creditNote.id);
    const tooMany = await issueNote.execute(
      { invoiceId: invoice.value.id, reason: 'Two more back', returns: [{ invoiceLineId: line.id, quantity: { value: '2', unit: 'pcs' }, restock: false }], idempotencyKey: 'cn-000002' },
      kit.ownerCtx,
    );
    expect(!tooMany.ok && tooMany.error.code).toBe('SALES_CREDIT_NOTE_LINE_INVALID');
    const rest = await issueNote.execute(
      { invoiceId: invoice.value.id, reason: 'Second laptop back', returns: [{ invoiceLineId: line.id, quantity: { value: '1', unit: 'pcs' }, restock: true }], idempotencyKey: 'cn-000003' },
      kit.ownerCtx,
    );
    expect(rest.ok && rest.value.invoice.status).toBe('paid');
    const listed = await kit.module.queries.listCreditNotes.execute({ invoiceId: invoice.value.id }, kit.ownerCtx);
    expect(listed.ok && listed.value.map((n) => n.number)).toEqual(['CN/2026-27/0001', 'CN/2026-27/0002']);
    const voidCredited = await kit.module.useCases.voidInvoice.execute({ invoiceId: invoice.value.id, reason: 'Too late', expectedVersion: 4 }, kit.ownerCtx);
    expect(!voidCredited.ok && voidCredited.error.code).toBe('SALES_INVOICE_HAS_CREDITS');
  });
});
