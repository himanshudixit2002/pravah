import { describe, expect, it } from 'vitest';
import { createPaymentIntent, sameIntent, validateMetadata } from './payment-intent';
import { anIntent, inr } from './test-support';

describe('createPaymentIntent', () => {
  it('accepts a valid intent and trims the description', () => {
    const intent = createPaymentIntent(anIntent({ description: '  Invoice 42  ' }));
    expect(intent.ok && intent.value.description).toBe('Invoice 42');
    const blank = createPaymentIntent(anIntent({ description: '   ' }));
    expect(blank.ok && blank.value.description).toBeNull();
  });

  it('refuses references a flow cannot pay', () => {
    const subscription = createPaymentIntent(
      anIntent({ flow: 'business_collection', referenceType: 'subscription' }),
    );
    expect(!subscription.ok && subscription.error.code).toBe('PAYMENTS_REFERENCE_UNSUPPORTED');
    const order = createPaymentIntent(
      anIntent({ flow: 'platform_billing', referenceType: 'order' }),
    );
    expect(!order.ok && order.error.code).toBe('PAYMENTS_REFERENCE_UNSUPPORTED');
  });

  it('refuses non-positive amounts, bad keys, bad reference ids and long descriptions', () => {
    const cases = [
      anIntent({ amount: inr(0) }),
      anIntent({ amount: inr(-5) }),
      anIntent({ idempotencyKey: 'short' }),
      anIntent({ idempotencyKey: 'has spaces in it' }),
      anIntent({ referenceId: 'INV-1' }),
      anIntent({ description: 'x'.repeat(256) }),
    ];
    expect(cases.map((c) => createPaymentIntent(c).ok)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });
});

describe('validateMetadata', () => {
  it('limits keys, reserves the pravah_ prefix and caps values', () => {
    expect(validateMetadata({ table_no: '7' }).ok).toBe(true);
    expect(validateMetadata({ pravah_payment_id: 'x' }).ok).toBe(false);
    expect(validateMetadata({ 'Bad Key': 'x' }).ok).toBe(false);
    expect(validateMetadata({ note: 'x'.repeat(257) }).ok).toBe(false);
    const many = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`k${i}`, 'v']));
    expect(validateMetadata(many).ok).toBe(false);
  });
});

describe('sameIntent', () => {
  it('compares flow, reference and amount', () => {
    expect(sameIntent(anIntent(), anIntent())).toBe(true);
    expect(sameIntent(anIntent(), anIntent({ amount: inr(1) }))).toBe(false);
    expect(sameIntent(anIntent(), anIntent({ referenceType: 'order' }))).toBe(false);
  });
});
