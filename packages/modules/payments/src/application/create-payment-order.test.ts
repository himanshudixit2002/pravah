import { describe, expect, it } from 'vitest';
import {
  BILLING_INVOICE_A,
  createPaymentsHarness,
  INVOICE_A,
  ORG_A,
  ORG_B,
} from '../infrastructure/test-kit';

const orderInput = (overrides: Record<string, unknown> = {}) => ({
  organizationId: ORG_A,
  flow: 'business_collection',
  referenceType: 'invoice',
  referenceId: INVOICE_A,
  idempotencyKey: 'checkout-inv-0042',
  ...overrides,
});

describe('CreatePaymentOrder (business collections)', () => {
  it('collects the outstanding amount and returns a checkout descriptor with public data only', async () => {
    const h = createPaymentsHarness();
    await h.activateCollections();
    h.addInvoice();
    const result = await h.module.useCases.createPaymentOrder.execute(orderInput(), h.cashier);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { payment, checkout, created } = result.value;
    expect(created).toBe(true);
    expect(payment).toMatchObject({
      status: 'created',
      amount: { amount: '118000', currency: 'INR' },
      provider: 'mock',
      collectionMode: 'route',
      gatewayOrderId: 'order_mock_000001',
      description: 'Invoice INV/2026-27/0042',
    });
    expect(checkout).toMatchObject({
      keyId: 'rzp_test_mock',
      orderId: 'order_mock_000001',
      currency: 'INR',
      name: 'Chai Point',
      prefill: { name: 'Ravi Kumar', email: 'ravi@example.com', contact: '+919812345678' },
    });
    expect(checkout.notes).toMatchObject({
      pravah_payment_id: payment.id,
      pravah_organization_id: ORG_A,
      pravah_reference_type: 'invoice',
      pravah_reference_id: INVOICE_A,
    });
    expect(JSON.stringify(checkout)).not.toContain('secret');
  });

  it('is idempotent by key and refuses the same key for a different request', async () => {
    const h = createPaymentsHarness();
    await h.activateCollections();
    h.addInvoice();
    const first = await h.module.useCases.createPaymentOrder.execute(orderInput(), h.cashier);
    const again = await h.module.useCases.createPaymentOrder.execute(orderInput(), h.cashier);
    expect(again.ok && again.value.created).toBe(false);
    expect(again.ok && first.ok && again.value.payment.id === first.value.payment.id).toBe(true);
    expect(h.module.fakes.store.payments.size).toBe(1);
    const reused = await h.module.useCases.createPaymentOrder.execute(
      orderInput({ amount: { amount: '1000', currency: 'INR' } }),
      h.cashier,
    );
    expect(!reused.ok && reused.error.code).toBe('PAYMENTS_IDEMPOTENCY_KEY_REUSED');
  });

  it('allows a part payment but never more than what is due', async () => {
    const h = createPaymentsHarness();
    await h.activateCollections();
    h.addInvoice();
    const part = await h.module.useCases.createPaymentOrder.execute(
      orderInput({ amount: { amount: '50000', currency: 'INR' } }),
      h.cashier,
    );
    expect(part.ok && part.value.payment.amount.amount).toBe('50000');
    const over = await h.module.useCases.createPaymentOrder.execute(
      orderInput({
        idempotencyKey: 'checkout-over-1',
        amount: { amount: '118001', currency: 'INR' },
      }),
      h.cashier,
    );
    expect(!over.ok && over.error.code).toBe('PAYMENTS_AMOUNT_EXCEEDS_OUTSTANDING');
  });

  it('refuses unpayable invoices, missing setup, missing permission and other tenants', async () => {
    const h = createPaymentsHarness();
    h.addInvoice();
    const noSetup = await h.module.useCases.createPaymentOrder.execute(orderInput(), h.cashier);
    expect(!noSetup.ok && noSetup.error.code).toBe('PAYMENTS_COLLECTIONS_NOT_ACTIVE');
    await h.activateCollections();
    const viewer = await h.module.useCases.createPaymentOrder.execute(orderInput(), h.viewer);
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
    const other = await h.module.useCases.createPaymentOrder.execute(
      orderInput({ organizationId: ORG_B }),
      h.cashier,
    );
    expect(!other.ok && other.error.code).toBe('FORBIDDEN');
    h.addInvoice({ payable: false });
    const voided = await h.module.useCases.createPaymentOrder.execute(orderInput(), h.cashier);
    expect(!voided.ok && voided.error.code).toBe('PAYMENTS_REFERENCE_NOT_PAYABLE');
    const missing = await h.module.useCases.createPaymentOrder.execute(
      orderInput({ referenceId: 'dddddddd-0000-4000-8000-00000000ffff' }),
      h.cashier,
    );
    expect(!missing.ok && missing.error.code).toBe('PAYMENTS_REFERENCE_NOT_FOUND');
    const invalid = await h.module.useCases.createPaymentOrder.execute(
      orderInput({ idempotencyKey: 'x' }),
      h.cashier,
    );
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
  });

  it('prices orders by the stated amount and needs one', async () => {
    const h = createPaymentsHarness();
    await h.activateCollections();
    const order = { referenceType: 'order', referenceId: 'dddddddd-0000-4000-8000-0000000000aa' };
    const noAmount = await h.module.useCases.createPaymentOrder.execute(
      orderInput(order),
      h.cashier,
    );
    expect(!noAmount.ok && noAmount.error.code).toBe('VALIDATION_FAILED');
    const priced = await h.module.useCases.createPaymentOrder.execute(
      orderInput({ ...order, amount: { amount: '45000', currency: 'INR' } }),
      h.service,
    );
    expect(priced.ok && priced.value.payment).toMatchObject({
      referenceType: 'order',
      customerId: null,
    });
  });
});

describe('CreatePaymentOrder (customer self-checkout)', () => {
  it('lets the linked customer pay their invoice and hides it from anyone else', async () => {
    const h = createPaymentsHarness();
    await h.activateCollections();
    h.addInvoice();
    const mine = await h.module.useCases.createPaymentOrder.execute(
      orderInput({ payer: 'customer' }),
      h.shopper,
    );
    expect(mine.ok && mine.value.payment.customerId).toBe('cccccccc-0000-4000-8000-000000000001');
    const theirs = await h.module.useCases.createPaymentOrder.execute(
      orderInput({ payer: 'customer', idempotencyKey: 'stranger-checkout' }),
      h.stranger,
    );
    expect(!theirs.ok && theirs.error.code).toBe('PAYMENTS_REFERENCE_NOT_FOUND');
    const order = await h.module.useCases.createPaymentOrder.execute(
      orderInput({ payer: 'customer', referenceType: 'order', idempotencyKey: 'shopper-order-1' }),
      h.shopper,
    );
    expect(!order.ok && order.error.code).toBe('FORBIDDEN');
  });
});

describe('CreatePaymentOrder (platform billing)', () => {
  const billing = (overrides: Record<string, unknown> = {}) =>
    orderInput({
      flow: 'platform_billing',
      referenceType: 'invoice',
      referenceId: BILLING_INVOICE_A,
      idempotencyKey: 'billing-prv-0001',
      ...overrides,
    });

  it('charges the platform invoice total on the platform account without collection setup', async () => {
    const h = createPaymentsHarness();
    h.addBillingInvoice();
    const result = await h.module.useCases.createPaymentOrder.execute(billing(), h.owner);
    expect(result.ok && result.value.payment).toMatchObject({
      flow: 'platform_billing',
      collectionMode: null,
      customerId: null,
      amount: { amount: '117882', currency: 'INR' },
    });
    expect(result.ok && result.value.checkout.name).toBe('Pravah');
  });

  it('needs billing.manage, a due invoice and the exact total; subscriptions go through autopay', async () => {
    const h = createPaymentsHarness();
    h.addBillingInvoice();
    const cashier = await h.module.useCases.createPaymentOrder.execute(billing(), h.cashier);
    expect(!cashier.ok && cashier.error.code).toBe('FORBIDDEN');
    const partial = await h.module.useCases.createPaymentOrder.execute(
      billing({ amount: { amount: '100', currency: 'INR' } }),
      h.owner,
    );
    expect(!partial.ok && partial.error.code).toBe('PAYMENTS_AMOUNT_MISMATCH');
    h.addBillingInvoice({ status: 'paid' });
    const paid = await h.module.useCases.createPaymentOrder.execute(billing(), h.owner);
    expect(!paid.ok && paid.error.code).toBe('PAYMENTS_REFERENCE_NOT_PAYABLE');
    const subscription = await h.module.useCases.createPaymentOrder.execute(
      billing({ referenceType: 'subscription' }),
      h.owner,
    );
    expect(!subscription.ok && subscription.error.code).toBe('PAYMENTS_REFERENCE_UNSUPPORTED');
  });
});

describe('GetCheckoutDescriptor', () => {
  it('re-opens checkout for the payer while the order is open', async () => {
    const h = createPaymentsHarness();
    await h.activateCollections();
    h.addInvoice();
    const created = await h.module.useCases.createPaymentOrder.execute(orderInput(), h.cashier);
    if (!created.ok) throw new Error(created.error.toString());
    const paymentId = created.value.payment.id;
    const descriptor = await h.module.useCases.getCheckoutDescriptor.execute(
      { paymentId, prefill: { name: 'Ravi' } },
      h.shopper,
    );
    expect(descriptor.ok && descriptor.value).toMatchObject({
      orderId: 'order_mock_000001',
      prefill: { name: 'Ravi' },
    });
    const stranger = await h.module.useCases.getCheckoutDescriptor.execute(
      { paymentId },
      h.stranger,
    );
    expect(!stranger.ok && stranger.error.code).toBe('PAYMENTS_PAYMENT_NOT_FOUND');
    await h.module.useCases.simulateMockPayment.execute(
      { paymentId, outcome: 'captured' },
      h.shopper,
    );
    const closed = await h.module.useCases.getCheckoutDescriptor.execute({ paymentId }, h.cashier);
    expect(!closed.ok && closed.error.code).toBe('PAYMENTS_CHECKOUT_UNAVAILABLE');
  });
});
