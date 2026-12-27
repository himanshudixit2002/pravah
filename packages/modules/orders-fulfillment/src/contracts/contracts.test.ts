import { describe, expect, it } from 'vitest';
import { CaptureProofInputSchema, RequestReturnInputSchema } from './commands';
import { AmountInputSchema, QuantityInputSchema } from './common';
import { PlaceOrderInputSchema } from './place-order';
import { UpdateOrderSettingsInputSchema } from './settings';

const ORG = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const VARIANT = 'd0000000-0000-4000-8000-0000000000a1';

describe('contracts', () => {
  it('fills checkout defaults and keeps quantities as decimal strings', () => {
    const parsed = PlaceOrderInputSchema.parse({
      organizationId: ORG,
      fulfilment: 'pickup',
      paymentMode: 'pay_at_store',
      lines: [{ variantId: VARIANT, quantity: '1.5' }],
      customerName: ' Asha ',
      idempotencyKey: 'checkout-0001',
    });
    expect(parsed).toMatchObject({
      branchId: null,
      deliveryAddress: null,
      deliverySlot: null,
      notes: null,
      customerName: 'Asha',
      lines: [{ quantity: '1.5', expectedUnitPrice: null }],
    });
  });

  it('refuses malformed quantities, unknown currencies and short idempotency keys', () => {
    expect(QuantityInputSchema.safeParse('1.2345').success).toBe(false);
    expect(QuantityInputSchema.safeParse('-1').success).toBe(false);
    expect(AmountInputSchema.safeParse({ amount: '100', currency: 'XYZ' }).success).toBe(false);
    expect(AmountInputSchema.safeParse({ amount: '100', currency: 'INR' }).success).toBe(true);
    const short = PlaceOrderInputSchema.safeParse({
      organizationId: ORG,
      fulfilment: 'delivery',
      paymentMode: 'pay_on_delivery',
      lines: [{ variantId: VARIANT, quantity: '1' }],
      customerName: 'A',
      idempotencyKey: 'short',
    });
    expect(short.success).toBe(false);
  });

  it('distinguishes photo and OTP proof and validates returns and settings', () => {
    expect(
      CaptureProofInputSchema.safeParse({ orderId: ORG, method: 'otp', otp: '12345' }).success,
    ).toBe(false);
    expect(
      CaptureProofInputSchema.safeParse({ orderId: ORG, method: 'photo', fileId: VARIANT }).success,
    ).toBe(true);
    expect(
      RequestReturnInputSchema.safeParse({ orderId: ORG, reason: '', lines: [] }).success,
    ).toBe(false);
    expect(
      UpdateOrderSettingsInputSchema.safeParse({ expectedVersion: 0, returnWindowDays: 91 })
        .success,
    ).toBe(false);
    expect(
      UpdateOrderSettingsInputSchema.safeParse({ expectedVersion: 0, deliveryRadiusKm: null })
        .success,
    ).toBe(true);
  });
});
