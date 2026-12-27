import { defaultSalesSettings } from '../domain/settings';
import { describe, expect, it } from 'vitest';
import { KIT, createSalesTestKit, type SalesTestKit } from '../infrastructure/test-kit';

const line = { variantId: KIT.repair, quantity: { value: '2', unit: 'pcs' as const } };

async function acceptedQuotation(kit: SalesTestKit) {
  const created = await kit.module.useCases.createQuotation.execute(
    { branchId: KIT.branch, customerId: KIT.customer, lines: [line], validUntil: '2026-04-20' },
    kit.ownerCtx,
  );
  if (!created.ok) throw new Error(created.error.toString());
  const sent = await kit.module.useCases.sendQuotation.execute({ quotationId: created.value.id, expectedVersion: 1 }, kit.ownerCtx);
  if (!sent.ok) throw new Error(sent.error.toString());
  const accepted = await kit.module.useCases.acceptQuotation.execute({ quotationId: created.value.id, expectedVersion: 2 }, kit.ownerCtx);
  if (!accepted.ok) throw new Error(accepted.error.toString());
  return accepted.value;
}

describe('quotations and sales orders', () => {
  it('runs quotation → sales order → invoice, copying lines and totals', async () => {
    const kit = createSalesTestKit();
    const q = await acceptedQuotation(kit);
    expect(q).toMatchObject({ status: 'accepted', number: 'QTN/2026-27/0001', totals: { grandTotal: { amount: '118000' } } });
    const order = await kit.module.useCases.convertQuotationToOrder.execute({ quotationId: q.id, expectedVersion: 3 }, kit.ownerCtx);
    if (!order.ok) throw new Error(order.error.toString());
    expect(order.value).toMatchObject({ status: 'draft', quotationId: q.id, totals: { grandTotal: { amount: '118000' } } });
    const again = await kit.module.useCases.convertQuotationToOrder.execute({ quotationId: q.id, expectedVersion: 4 }, kit.ownerCtx);
    expect(again.ok && again.value.id).toBe(order.value.id);
    const confirmed = await kit.module.useCases.confirmSalesOrder.execute({ salesOrderId: order.value.id, expectedVersion: 1 }, kit.ownerCtx);
    expect(confirmed.ok && confirmed.value.number).toBe('SO/2026-27/0001');
    const invoice = await kit.module.useCases.convertToInvoice.execute({ sourceType: 'sales_order', sourceId: order.value.id }, kit.ownerCtx);
    if (!invoice.ok) throw new Error(invoice.error.toString());
    expect(invoice.value).toMatchObject({ status: 'draft', sourceType: 'sales_order', sourceId: order.value.id, paymentTermsDays: 30 });
    expect(invoice.value.totals.grandTotal.amount).toBe('118000');
    const so = await kit.module.queries.getSalesOrder.execute({ id: order.value.id }, kit.ownerCtx);
    expect(so.ok && so.value).toMatchObject({ status: 'fulfilled', invoiceId: invoice.value.id });
    const twice = await kit.module.useCases.convertToInvoice.execute({ sourceType: 'sales_order', sourceId: order.value.id }, kit.ownerCtx);
    expect(twice.ok && twice.value.id).toBe(invoice.value.id);
    const listed = await kit.module.queries.listQuotations.execute({}, kit.ownerCtx);
    expect(listed.ok && listed.value.items.map((x) => x.status)).toEqual(['converted']);
    const orders = await kit.module.queries.listSalesOrders.execute({}, kit.ownerCtx);
    expect(orders.ok && orders.value.items).toHaveLength(1);
  });

  it('expires, rejects and guards quotation transitions; cancels sales orders', async () => {
    const kit = createSalesTestKit();
    const created = await kit.module.useCases.createQuotation.execute({ lines: [line], validUntil: '2026-04-11' }, kit.ownerCtx);
    if (!created.ok) throw new Error('setup');
    const accepting = await kit.module.useCases.acceptQuotation.execute({ quotationId: created.value.id, expectedVersion: 1 }, kit.ownerCtx);
    expect(!accepting.ok && accepting.error.code).toBe('INVALID_STATE_TRANSITION');
    const updated = await kit.module.useCases.updateQuotation.execute({ quotationId: created.value.id, expectedVersion: 1, lines: [line, line], validUntil: '2026-04-11' }, kit.ownerCtx);
    expect(updated.ok && updated.value.lines).toHaveLength(2);
    await kit.module.useCases.sendQuotation.execute({ quotationId: created.value.id, expectedVersion: 2 }, kit.ownerCtx);
    kit.clock.advanceDays(3);
    const late = await kit.module.useCases.acceptQuotation.execute({ quotationId: created.value.id, expectedVersion: 3 }, kit.ownerCtx);
    expect(!late.ok && late.error.code).toBe('SALES_QUOTATION_EXPIRED');
    const job = await kit.module.jobs.expireQuotations.execute({}, kit.systemCtx);
    expect(job.ok && job.value).toMatchObject({ processed: 1, succeeded: 1 });
    const expired = await kit.module.queries.getQuotation.execute({ id: created.value.id }, kit.ownerCtx);
    expect(expired.ok && expired.value.status).toBe('expired');
    const notJob = await kit.module.jobs.expireQuotations.execute({}, kit.ownerCtx);
    expect(!notJob.ok && notJob.error.code).toBe('FORBIDDEN');
    const other = await kit.module.useCases.createQuotation.execute({ lines: [line] }, kit.ownerCtx);
    if (!other.ok) throw new Error('setup');
    await kit.module.useCases.sendQuotation.execute({ quotationId: other.value.id, expectedVersion: 1 }, kit.ownerCtx);
    const rejected = await kit.module.useCases.rejectQuotation.execute({ quotationId: other.value.id, expectedVersion: 2, reason: 'Too costly' }, kit.ownerCtx);
    expect(rejected.ok && rejected.value).toMatchObject({ status: 'rejected', rejectionReason: 'Too costly' });
    const convertRejected = await kit.module.useCases.convertToInvoice.execute({ sourceType: 'quotation', sourceId: other.value.id }, kit.ownerCtx);
    expect(!convertRejected.ok && convertRejected.error.code).toBe('SALES_ALREADY_CONVERTED');
    const so = await kit.module.useCases.createSalesOrder.execute({ lines: [line] }, kit.ownerCtx);
    if (!so.ok) throw new Error('setup');
    const cancelled = await kit.module.useCases.cancelSalesOrder.execute({ salesOrderId: so.value.id, expectedVersion: 1, reason: 'Customer changed mind' }, kit.ownerCtx);
    expect(cancelled.ok && cancelled.value.status).toBe('cancelled');
    const fulfil = await kit.module.useCases.fulfilSalesOrder.execute({ salesOrderId: so.value.id, expectedVersion: 2 }, kit.ownerCtx);
    expect(!fulfil.ok && fulfil.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('converts a proforma into a tax invoice once and voids the proforma', async () => {
    const kit = createSalesTestKit();
    const proforma = await kit.module.useCases.createProforma.execute({ customerId: KIT.customer, lines: [line], paymentTermsDays: 7 }, kit.ownerCtx);
    if (!proforma.ok) throw new Error('setup');
    const invoice = await kit.module.useCases.convertToInvoice.execute({ sourceType: 'proforma', sourceId: proforma.value.id }, kit.ownerCtx);
    expect(invoice.ok && invoice.value).toMatchObject({ isProforma: false, paymentTermsDays: 7, sourceType: 'proforma' });
    const pi = await kit.module.queries.getInvoice.execute({ invoiceId: proforma.value.id }, kit.ownerCtx);
    expect(pi.ok && pi.value.status).toBe('void');
  });
});

describe('delivery challans', () => {
  it('numbers challans and moves them to delivered or cancelled', async () => {
    const kit = createSalesTestKit();
    const created = await kit.module.useCases.createChallan.execute(
      {
        branchId: KIT.branch,
        customerId: KIT.b2bCustomer,
        purpose: 'job_work',
        lines: [
          { variantId: KIT.laptop, quantity: { value: '1', unit: 'pcs' }, value: { amount: '5000000', currency: 'INR' } },
          { description: 'Cartons', quantity: { value: '4', unit: 'box' } },
        ],
      },
      kit.ownerCtx,
    );
    if (!created.ok) throw new Error(created.error.toString());
    expect(created.value).toMatchObject({ number: 'DC/2026-27/0001', status: 'issued', lines: [{ description: 'Laptop', hsnSac: '84713010' }, { description: 'Cartons' }] });
    const delivered = await kit.module.useCases.updateChallanStatus.execute({ challanId: created.value.id, action: 'deliver' }, kit.ownerCtx);
    expect(delivered.ok && delivered.value.status).toBe('delivered');
    const cancel = await kit.module.useCases.updateChallanStatus.execute({ challanId: created.value.id, action: 'cancel', reason: 'Lost' }, kit.ownerCtx);
    expect(!cancel.ok && cancel.error.code).toBe('INVALID_STATE_TRANSITION');
    const listed = await kit.module.queries.listChallans.execute({}, kit.ownerCtx);
    expect(listed.ok && listed.value.items).toHaveLength(1);
    const got = await kit.module.queries.getChallan.execute({ id: created.value.id }, kit.ownerCtx);
    expect(got.ok && got.value.purpose).toBe('job_work');
  });
});

describe('recurring invoices and jobs', () => {
  it('raises and issues each run once, then advances the schedule', async () => {
    const kit = createSalesTestKit({ now: '2026-04-30T04:00:00.000Z' });
    const created = await kit.module.useCases.createRecurringInvoice.execute(
      {
        name: 'Monthly AMC',
        customerId: KIT.customer,
        branchId: KIT.branch,
        lines: [{ variantId: KIT.repair, quantity: { value: '1', unit: 'pcs' } }],
        schedule: { frequency: 'monthly', startOn: '2026-04-30', maxRuns: 2 },
        autoIssue: true,
      },
      kit.ownerCtx,
    );
    if (!created.ok) throw new Error(created.error.toString());
    expect(created.value).toMatchObject({ status: 'active', nextRunOn: '2026-04-30', runCount: 0 });
    const run = await kit.module.jobs.runRecurringInvoices.execute({}, kit.systemCtx);
    expect(run.ok && run.value).toMatchObject({ processed: 1, succeeded: 1, failed: [] });
    expect(kit.bus.ofName('InvoiceIssued')).toHaveLength(1);
    const rerun = await kit.module.jobs.runRecurringInvoices.execute({}, kit.systemCtx);
    expect(rerun.ok && rerun.value.processed).toBe(0);
    const after = await kit.module.queries.getRecurringInvoice.execute({ id: created.value.id }, kit.ownerCtx);
    expect(after.ok && after.value).toMatchObject({ nextRunOn: '2026-05-30', runCount: 1 });
    const paused = await kit.module.useCases.setRecurringStatus.execute({ recurringInvoiceId: created.value.id, action: 'pause', expectedVersion: 2 }, kit.ownerCtx);
    expect(paused.ok && paused.value.status).toBe('paused');
    const list = await kit.module.queries.listRecurringInvoices.execute({}, kit.ownerCtx);
    expect(list.ok && list.value.items).toHaveLength(1);
  });

  it('marks overdue invoices, sends reminders on the cadence and drafts monthly late fees', async () => {
    const kit = createSalesTestKit();
    kit.settings.set(KIT.org, defaultSalesSettings({ supplierStateCode: '27', lateFeeBasisPoints: 200, defaultDueDays: 15 }));
    const created = await kit.module.useCases.createDraftInvoice.execute({ branchId: KIT.branch, customerId: KIT.customer, lines: [line] }, kit.ownerCtx);
    if (!created.ok) throw new Error('setup');
    await kit.module.useCases.issueInvoice.execute({ invoiceId: created.value.id, idempotencyKey: 'issue-late-1' }, kit.ownerCtx);
    kit.clock.advanceDays(13);
    const soon = await kit.module.jobs.sendPaymentReminders.execute({}, kit.systemCtx);
    expect(soon.ok && soon.value).toMatchObject({ succeeded: 1, overdueMarked: 0 });
    expect(kit.share.sent[0]).toMatchObject({ channel: 'sms', to: '+919876543210', documentType: 'reminder' });
    kit.clock.advanceDays(3);
    const overdue = await kit.module.jobs.sendPaymentReminders.execute({}, kit.systemCtx);
    expect(overdue.ok && overdue.value).toMatchObject({ succeeded: 1, overdueMarked: 1 });
    expect(kit.bus.ofName('InvoiceOverdue')[0]?.payload).toMatchObject({ invoiceId: created.value.id, outstanding: { amount: '118000' } });
    const sameDay = await kit.module.jobs.sendPaymentReminders.execute({}, kit.systemCtx);
    expect(sameDay.ok && sameDay.value.succeeded).toBe(0);
    const marked = await kit.module.jobs.markOverdueInvoices.execute({}, kit.systemCtx);
    expect(marked.ok && marked.value.marked).toBe(0);
    const fees = await kit.module.jobs.applyLateFees.execute({}, kit.systemCtx);
    expect(fees.ok && fees.value).toMatchObject({ succeeded: 1 });
    const feesAgain = await kit.module.jobs.applyLateFees.execute({}, kit.systemCtx);
    expect(feesAgain.ok && feesAgain.value.succeeded).toBe(0);
    const drafts = await kit.module.queries.listInvoices.execute({ statuses: ['draft'] }, kit.ownerCtx);
    expect(drafts.ok && drafts.value.items[0]).toMatchObject({ sourceType: 'late_fee', grandTotal: { amount: '2800' } });
  });
});
