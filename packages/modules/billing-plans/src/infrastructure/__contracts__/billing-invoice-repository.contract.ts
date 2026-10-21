import { Money, asId, type OrganizationId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type BillingInvoiceRepository, type SubscriptionRepository } from '../../domain/ports';

export interface BillingInvoiceRepositoryFixture {
  readonly invoices: BillingInvoiceRepository;
  readonly subscriptions: SubscriptionRepository;
  readonly organizationId: OrganizationId;
}

const meta = { actorId: null, correlationId: 'contract' };
const PAYMENT = asId<'PaymentId'>('00000000-0000-4000-8000-00000000b001');

export const billingInvoiceRepositoryContract: ContractSuite<BillingInvoiceRepositoryFixture> = (
  factory,
) => {
  it('lists, settles (idempotently) and recovers the subscription', async () => {
    const { invoices, subscriptions, organizationId } = await factory();
    const started = await subscriptions.start({
      ...meta,
      organizationId,
      planCode: 'growth',
      trialPlanCode: null,
      billingCycle: 'month',
    });
    if (!started.ok || started.value.invoice === null) throw new Error('expected an invoice');
    const invoice = started.value.invoice;
    const subscriptionId = started.value.subscription.id;
    const found = await invoices.findById(invoice.id);
    expect(found.ok && found.value?.number).toBe(invoice.number);
    const none = await invoices.findById(asId('00000000-0000-4000-8000-0000000000ef'));
    expect(none.ok && none.value).toBeNull();
    await subscriptions.markPastDue({ ...meta, organizationId, graceDays: 7 });
    const short = await invoices.recordPayment({
      ...meta,
      organizationId,
      invoiceId: invoice.id,
      subscriptionId: null,
      paymentId: PAYMENT,
      amount: Money.of(1, 'INR'),
      paidAt: new Date(),
    });
    expect(!short.ok && short.error.code).toBe('BILLING_PAYMENT_AMOUNT_MISMATCH');
    const paid = await invoices.recordPayment({
      ...meta,
      organizationId,
      invoiceId: null,
      subscriptionId,
      paymentId: PAYMENT,
      amount: invoice.total,
      paidAt: new Date(),
    });
    expect(paid.ok && paid.value).toMatchObject({ changed: true, subscriptionRecovered: true });
    expect(paid.ok && paid.value.invoice.status).toBe('paid');
    const again = await invoices.recordPayment({
      ...meta,
      organizationId,
      invoiceId: invoice.id,
      subscriptionId: null,
      paymentId: PAYMENT,
      amount: invoice.total,
      paidAt: new Date(),
    });
    expect(again.ok && again.value).toMatchObject({ changed: false, subscriptionRecovered: false });
    const other = await invoices.recordPayment({
      ...meta,
      organizationId,
      invoiceId: invoice.id,
      subscriptionId: null,
      paymentId: asId('00000000-0000-4000-8000-00000000b002'),
      amount: invoice.total,
      paidAt: new Date(),
    });
    expect(!other.ok && other.error.code).toBe('BILLING_INVOICE_ALREADY_PAID');
    const nothingDue = await invoices.recordPayment({
      ...meta,
      organizationId,
      invoiceId: null,
      subscriptionId,
      paymentId: PAYMENT,
      amount: invoice.total,
      paidAt: new Date(),
    });
    expect(!nothingDue.ok && nothingDue.error.code).toBe('BILLING_INVOICE_NOT_FOUND');
    const listed = await invoices.listByOrganization(organizationId, 10);
    expect(listed.ok && listed.value.map((i) => i.status)).toEqual(['paid']);
    const withPdf = await invoices.attachPdf(
      invoice.id,
      asId('00000000-0000-4000-8000-00000000f001'),
    );
    expect(withPdf.ok && withPdf.value.pdfFileId).toBe('00000000-0000-4000-8000-00000000f001');
    const noInvoice = await invoices.attachPdf(
      asId('00000000-0000-4000-8000-0000000000ef'),
      asId('00000000-0000-4000-8000-00000000f001'),
    );
    expect(!noInvoice.ok && noInvoice.error.code).toBe('BILLING_INVOICE_NOT_FOUND');
  });
};
