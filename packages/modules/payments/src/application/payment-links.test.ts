import { InvoicePaid, InvoiceVoided } from '@pravah/events';
import { describe, expect, it } from 'vitest';
import {
  createPaymentsHarness,
  INVOICE_A,
  ORG_A,
  type PaymentsHarness,
} from '../infrastructure/test-kit';

const linkInput = (key: string, overrides: Record<string, unknown> = {}) => ({
  organizationId: ORG_A,
  invoiceId: INVOICE_A,
  idempotencyKey: key,
  ...overrides,
});

async function setup() {
  const h = createPaymentsHarness();
  await h.activateCollections();
  h.addInvoice();
  return h;
}

async function dispatch(h: PaymentsHarness, name: 'InvoicePaid' | 'InvoiceVoided') {
  const handler = h.module.handlers.find((x) => x.event === name);
  if (!handler) throw new Error(`no ${name} handler`);
  const event =
    name === 'InvoicePaid'
      ? InvoicePaid.create(
          {
            organizationId: ORG_A,
            invoiceId: INVOICE_A,
            customerId: null,
            paidAt: '2026-04-01T10:00:00.000Z',
            totalPaid: { amount: '118000', currency: 'INR' },
            methods: ['cash'],
          },
          {
            id: 'ffffffff-0000-4000-8000-000000000101',
            occurredAt: new Date('2026-04-01T10:00:00Z'),
            organizationId: ORG_A,
          },
        )
      : InvoiceVoided.create(
          {
            organizationId: ORG_A,
            invoiceId: INVOICE_A,
            customerId: null,
            reason: 'duplicate',
            voidedAt: '2026-04-01T10:00:00.000Z',
            grandTotal: { amount: '118000', currency: 'INR' },
          },
          {
            id: 'ffffffff-0000-4000-8000-000000000102',
            occurredAt: new Date('2026-04-01T10:00:00Z'),
            organizationId: ORG_A,
          },
        );
  return handler.handle(event, { logger: h.logger, attempt: 1 });
}

describe('CreateInvoicePaymentLink', () => {
  it('creates a link with a backing payment, idempotently', async () => {
    const h = await setup();
    const result = await h.module.useCases.createInvoicePaymentLink.execute(
      linkInput('link-inv-0042', { expiresInDays: 7 }),
      h.cashier,
    );
    expect(result.ok && result.value).toMatchObject({
      created: true,
      link: {
        status: 'created',
        gatewayLinkId: 'plink_mock_000001',
        amount: { amount: '118000', currency: 'INR' },
        expiresAt: '2026-04-08T09:00:00.000Z',
      },
    });
    const again = await h.module.useCases.createInvoicePaymentLink.execute(
      linkInput('link-inv-0042', { expiresInDays: 7 }),
      h.cashier,
    );
    expect(again.ok && again.value.created).toBe(false);
    if (!result.ok) return;
    const payment = await h.module.queries.getPayment.execute(
      { paymentId: result.value.link.paymentId },
      h.cashier,
    );
    expect(payment.ok && payment.value).toMatchObject({ status: 'created', gatewayOrderId: null });
  });

  it('settles the payment when the link is paid and lists the links of the invoice', async () => {
    const h = await setup();
    const result = await h.module.useCases.createInvoicePaymentLink.execute(
      linkInput('link-inv-0042'),
      h.cashier,
    );
    if (!result.ok || h.module.mock === null) throw new Error('setup failed');
    const webhook = await h.module.mock.simulator.payLink(result.value.link.gatewayLinkId);
    if (!webhook.ok) throw new Error(webhook.error.toString());
    const handled = await h.module.useCases.handleWebhook.execute(
      {
        provider: 'mock',
        rawBody: webhook.value.rawBody,
        signature: webhook.value.signature,
        eventId: webhook.value.eventId,
      },
      h.service,
    );
    expect(handled.ok && handled.value.status).toBe('processed');
    const links = await h.module.queries.listPaymentLinks.execute(
      { organizationId: ORG_A, invoiceId: INVOICE_A },
      h.viewer,
    );
    expect(links.ok && links.value.map((l) => l.status)).toEqual(['paid']);
    expect(h.published('PaymentCaptured')).toHaveLength(1);
  });

  it('refuses a key already used for checkout and amounts above the outstanding', async () => {
    const h = await setup();
    await h.module.useCases.createPaymentOrder.execute(
      {
        organizationId: ORG_A,
        flow: 'business_collection',
        referenceType: 'invoice',
        referenceId: INVOICE_A,
        idempotencyKey: 'shared-key-0001',
      },
      h.cashier,
    );
    const reused = await h.module.useCases.createInvoicePaymentLink.execute(
      linkInput('shared-key-0001'),
      h.cashier,
    );
    expect(!reused.ok && reused.error.code).toBe('PAYMENTS_IDEMPOTENCY_KEY_REUSED');
    const over = await h.module.useCases.createInvoicePaymentLink.execute(
      linkInput('link-over-0001', { amount: { amount: '999999', currency: 'INR' } }),
      h.cashier,
    );
    expect(!over.ok && over.error.code).toBe('PAYMENTS_AMOUNT_EXCEEDS_OUTSTANDING');
  });
});

describe('cancelling links', () => {
  it('cancels an open link and abandons its payment; a closed link cannot be cancelled again', async () => {
    const h = await setup();
    const created = await h.module.useCases.createInvoicePaymentLink.execute(
      linkInput('link-cancel-001'),
      h.cashier,
    );
    if (!created.ok) throw new Error(created.error.toString());
    const cancelled = await h.module.useCases.cancelPaymentLink.execute(
      { linkId: created.value.link.id },
      h.cashier,
    );
    expect(cancelled.ok && cancelled.value.status).toBe('cancelled');
    const payment = await h.module.queries.getPayment.execute(
      { paymentId: created.value.link.paymentId },
      h.cashier,
    );
    expect(payment.ok && payment.value.status).toBe('cancelled');
    const again = await h.module.useCases.cancelPaymentLink.execute(
      { linkId: created.value.link.id },
      h.cashier,
    );
    expect(!again.ok && again.error.code).toBe('PAYMENTS_LINK_NOT_ACTIVE');
    const viewer = await h.module.useCases.cancelPaymentLink.execute(
      { linkId: created.value.link.id },
      h.viewer,
    );
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
  });

  it('cancels open links when the invoice is paid by other means or voided', async () => {
    for (const name of ['InvoicePaid', 'InvoiceVoided'] as const) {
      const h = await setup();
      const created = await h.module.useCases.createInvoicePaymentLink.execute(
        linkInput(`link-${name}-01`),
        h.cashier,
      );
      if (!created.ok) throw new Error(created.error.toString());
      const handled = await dispatch(h, name);
      expect(handled.ok).toBe(true);
      const links = await h.module.queries.listPaymentLinks.execute(
        { organizationId: ORG_A, invoiceId: INVOICE_A },
        h.cashier,
      );
      expect(links.ok && links.value.map((l) => l.status)).toEqual(['cancelled']);
      expect((await dispatch(h, name)).ok).toBe(true);
    }
  });
});
