import { asId, Money, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { type PaymentId, type RefundId } from './ids';
import { Payment, type NewPayment } from './payment';
import { type PaymentIntent } from './payment-intent';

/**
 * Fixtures shared by the domain and application tests (not exported from the package). Only the
 * kernel is imported, so the domain's import rule holds for this file too.
 */
export const T0 = new Date('2026-04-01T09:00:00.000Z');
export const ORG: OrganizationId = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
export const OTHER_ORG: OrganizationId = asId<'OrganizationId'>(
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
);
export const CUSTOMER: CustomerId = asId<'CustomerId'>('cccccccc-0000-4000-8000-000000000001');
export const INVOICE_ID = 'dddddddd-0000-4000-8000-000000000001';
export const PAYMENT_ID: PaymentId = asId<'PaymentId'>('eeeeeeee-0000-4000-8000-000000000001');

export function inr(minor: number | bigint): Money {
  return Money.of(minor, 'INR');
}

export function at(offsetSeconds: number): Date {
  return new Date(T0.getTime() + offsetSeconds * 1000);
}

export function refundId(n: number): RefundId {
  return asId<'RefundId'>(`ffffffff-0000-4000-8000-${n.toString(16).padStart(12, '0')}`);
}

export function anIntent(overrides: Partial<PaymentIntent> = {}): PaymentIntent {
  return {
    organizationId: ORG,
    flow: 'business_collection',
    referenceType: 'invoice',
    referenceId: INVOICE_ID,
    amount: inr(118_000),
    customerId: CUSTOMER,
    description: 'Invoice INV/2026-27/0001',
    metadata: {},
    idempotencyKey: 'pay-inv-0001',
    ...overrides,
  };
}

export function aPayment(overrides: Partial<NewPayment> = {}): Payment {
  return Payment.create({
    id: PAYMENT_ID,
    intent: anIntent(),
    provider: 'mock',
    collectionMode: 'route',
    gatewayOrderId: 'order_mock_000001',
    at: T0,
    ...overrides,
  });
}

/** A payment captured through `pay_mock_000001` for its whole amount. */
export function capturedPayment(amountMinor = 118_000): Payment {
  const payment = aPayment({ intent: anIntent({ amount: inr(amountMinor) }) });
  const result = payment.capture({
    gatewayPaymentId: 'pay_mock_000001',
    amount: inr(amountMinor),
    fee: inr(2_360),
    tax: inr(425),
    method: 'upi',
    at: at(60),
  });
  if (!result.ok) throw new Error(result.error.toString());
  return result.value.payment;
}
