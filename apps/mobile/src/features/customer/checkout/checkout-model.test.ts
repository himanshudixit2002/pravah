import { type BusinessCart } from '../cart/cart';
import { EMPTY_ADDRESS } from '../shared/address';
import { ORG_A } from '../testing/fixtures';
import { buildPlaceOrder, checkoutLines, paymentModeFor, type CheckoutDraft } from './checkout-model';

const cart: BusinessCart = {
  organizationId: ORG_A,
  businessSlug: 'chai-point',
  businessName: 'Chai Point',
  orderingMode: 'pay_at_store_or_delivery',
  lines: [
    {
      variantId: '81111111-1111-4111-8111-111111111111',
      productId: '90000000-0000-4000-8000-000000000000',
      productSlug: 'masala-chai',
      name: 'Masala chai',
      variantName: 'Large',
      imageUrl: null,
      unitPrice: { amount: '2500', currency: 'INR' },
      quantity: 2,
    },
  ],
};

const address = {
  name: 'Priya Mehta',
  phone: '+91 98765 43210',
  line1: '12 MG Road',
  line2: '',
  city: 'Pune',
  pincode: '411001',
};

const draft: CheckoutDraft = {
  fulfilment: 'pickup',
  address: EMPTY_ADDRESS,
  slot: null,
  slotRequired: false,
  customerName: ' Priya ',
  notes: '  ',
};

describe('paymentModeFor', () => {
  it('derives the payment mode from the ordering mode and fulfilment', () => {
    expect(paymentModeFor('enquiry', 'delivery')).toBe('enquiry');
    expect(paymentModeFor('pay_online', 'pickup')).toBe('pay_online');
    expect(paymentModeFor('pay_at_store_or_delivery', 'pickup')).toBe('pay_at_store');
    expect(paymentModeFor('pay_at_store_or_delivery', 'delivery')).toBe('pay_on_delivery');
  });
});

describe('buildPlaceOrder', () => {
  it('sends the shown prices as expected prices so a moved price is refused', () => {
    expect(checkoutLines(cart)).toEqual([
      {
        variantId: '81111111-1111-4111-8111-111111111111',
        quantity: '2',
        expectedUnitPrice: { amount: '2500', currency: 'INR' },
      },
    ]);
  });

  it('places a pickup order without an address', () => {
    const result = buildPlaceOrder(cart, draft, 'key-0000001');
    expect(result).toEqual({
      ok: true,
      value: expect.objectContaining({
        organizationId: ORG_A,
        fulfilment: 'pickup',
        paymentMode: 'pay_at_store',
        deliveryAddress: null,
        deliverySlot: null,
        notes: null,
        customerName: 'Priya',
        idempotencyKey: 'key-0000001',
      }),
    });
  });

  it('needs a valid address, a slot when required, and a name for delivery', () => {
    const result = buildPlaceOrder(
      cart,
      { ...draft, fulfilment: 'delivery', slotRequired: true, customerName: '' },
      'key-0000002',
    );
    expect(result).toEqual({
      ok: false,
      problems: {
        address: { name: 'required', phone: 'required', line1: 'required', city: 'required', pincode: 'required' },
        slot: true,
        name: true,
      },
    });
  });

  it('builds a delivery order with the normalised address and the chosen slot', () => {
    const slot = { date: '2026-10-27', start: '10:00', end: '12:00' };
    const result = buildPlaceOrder(
      cart,
      { ...draft, fulfilment: 'delivery', address, slot, slotRequired: true, notes: 'Ring twice' },
      'key-0000003',
    );
    expect(result.ok && result.value.deliveryAddress).toEqual({
      name: 'Priya Mehta',
      phone: '+919876543210',
      line1: '12 MG Road',
      line2: null,
      landmark: null,
      city: 'Pune',
      stateCode: null,
      pincode: '411001',
      latitude: null,
      longitude: null,
    });
    expect(result.ok && result.value.deliverySlot).toEqual(slot);
    expect(result.ok && result.value.paymentMode).toBe('pay_on_delivery');
    expect(result.ok && result.value.notes).toBe('Ring twice');
  });
});
