import { Money } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { buildOrderDraft } from './order-draft';
import { allowedPaymentModes } from './storefront';
import {
  VARIANT_RICE,
  VARIANT_SERVICE,
  VARIANT_TEA,
  aCheckout,
  aDraftContext,
  aSettings,
  aSlotSettings,
  aStorefront,
  catalogItem,
  teaSnapshot,
} from './testing/fixtures';

const inr = (minor: number) => Money.of(minor, 'INR');

function failure(result: ReturnType<typeof buildOrderDraft>): string {
  return result.ok ? 'ok' : result.error.code;
}

describe('buildOrderDraft', () => {
  it('prices a delivery order with the fee and the default delivery method', () => {
    const result = buildOrderDraft(aCheckout(), aDraftContext());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.method).toBe('own_delivery');
    expect(result.value.deliveryAddress?.phone).toBe('+919876543210');
    expect(result.value.totals.total.amount).toBe(21_000n + 4_000n);
    expect(result.value.returnWindowDays).toBe(7);
  });

  it('charges no fee for pickups and needs no address', () => {
    const result = buildOrderDraft(
      aCheckout({ choice: 'pickup', paymentMode: 'pay_at_store', address: null }),
      aDraftContext({ serviceArea: null }),
    );
    expect(result.ok && result.value.method).toBe('pickup');
    expect(result.ok && result.value.totals.deliveryFee.amount).toBe(0n);
    expect(result.ok && result.value.deliveryAddress).toBeNull();
  });

  it('follows the storefront ordering mode', () => {
    expect(allowedPaymentModes('enquiry', 'delivery')).toEqual(['enquiry']);
    expect(allowedPaymentModes('pay_at_store_or_delivery', 'pickup')).toEqual(['pay_at_store']);
    expect(allowedPaymentModes('pay_online', 'pickup')).toEqual(['pay_online']);
    const online = aDraftContext({ storefront: aStorefront({ orderingMode: 'pay_online' }) });
    expect(failure(buildOrderDraft(aCheckout(), online))).toBe('ORDER_PAYMENT_MODE_NOT_ALLOWED');
    expect(buildOrderDraft(aCheckout({ paymentMode: 'pay_online' }), online).ok).toBe(true);
  });

  it.each([
    [
      'closed storefront',
      { storefront: aStorefront({ acceptingOrders: false }) },
      {},
      'ORDER_STOREFRONT_CLOSED',
    ],
    [
      'no home delivery',
      { storefront: aStorefront({ homeDelivery: false }) },
      {},
      'ORDER_FULFILMENT_NOT_ALLOWED',
    ],
    [
      'no pickup',
      { storefront: aStorefront({ pickup: false }) },
      { choice: 'pickup' as const, paymentMode: 'pay_at_store' as const },
      'ORDER_FULFILMENT_NOT_ALLOWED',
    ],
    ['missing address', {}, { address: null }, 'ORDER_ADDRESS_REQUIRED'],
    [
      'outside the area',
      { serviceArea: { served: false as const, reason: 'not_listed' as const } },
      {},
      'ORDER_OUTSIDE_SERVICE_AREA',
    ],
    ['unchecked area', { serviceArea: null }, {}, 'ORDER_OUTSIDE_SERVICE_AREA'],
    ['empty cart', {}, { lines: [] }, 'ORDER_EMPTY'],
    [
      'duplicate line',
      {},
      {
        lines: [
          { variantId: VARIANT_TEA, quantityScaled: 1000n, expectedUnitPrice: null },
          { variantId: VARIANT_TEA, quantityScaled: 1000n, expectedUnitPrice: null },
        ],
      },
      'ORDER_DUPLICATE_LINE',
    ],
    [
      'zero quantity',
      {},
      { lines: [{ variantId: VARIANT_TEA, quantityScaled: 0n, expectedUnitPrice: null }] },
      'ORDER_INVALID_QUANTITY',
    ],
    ['unknown product', { items: new Map() }, {}, 'ORDER_PRODUCT_UNAVAILABLE'],
    [
      'unpublished product',
      { items: new Map([[VARIANT_TEA, catalogItem(teaSnapshot(), { available: false })]]) },
      {},
      'ORDER_PRODUCT_UNAVAILABLE',
    ],
    [
      'foreign currency',
      {
        items: new Map([
          [VARIANT_TEA, catalogItem(teaSnapshot({ sellingPrice: Money.of(100, 'USD') }))],
        ]),
      },
      {},
      'ORDER_CURRENCY_MISMATCH',
    ],
    [
      'changed price',
      {},
      { lines: [{ variantId: VARIANT_TEA, quantityScaled: 2000n, expectedUnitPrice: inr(9_500) }] },
      'ORDER_PRICE_CHANGED',
    ],
    ['out of stock', { inStock: new Map([[VARIANT_TEA, false]]) }, {}, 'ORDER_OUT_OF_STOCK'],
    [
      'below the minimum',
      {},
      { lines: [{ variantId: VARIANT_TEA, quantityScaled: 500n, expectedUnitPrice: null }] },
      'ORDER_BELOW_MINIMUM',
    ],
  ])('refuses: %s', (_label, context, request, code) => {
    expect(failure(buildOrderDraft(aCheckout(request), aDraftContext(context)))).toBe(code);
  });

  it('reports which lines changed price', () => {
    const result = buildOrderDraft(
      aCheckout({
        lines: [{ variantId: VARIANT_TEA, quantityScaled: 2000n, expectedUnitPrice: inr(9_500) }],
      }),
      aDraftContext(),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.details).toEqual({
        lines: [
          {
            variantId: VARIANT_TEA,
            expected: { amount: '9500', currency: 'INR' },
            current: { amount: '10000', currency: 'INR' },
          },
        ],
      });
    }
  });

  it('never checks stock of untracked items such as services', () => {
    const result = buildOrderDraft(
      aCheckout({
        lines: [
          { variantId: VARIANT_TEA, quantityScaled: 1000n, expectedUnitPrice: null },
          { variantId: VARIANT_SERVICE, quantityScaled: 1000n, expectedUnitPrice: null },
        ],
      }),
      aDraftContext(),
    );
    expect(result.ok).toBe(true);
  });

  it('ships free above the bar and validates slots', () => {
    const big = aCheckout({
      lines: [{ variantId: VARIANT_RICE, quantityScaled: 20_000n, expectedUnitPrice: null }],
    });
    const free = buildOrderDraft(big, aDraftContext());
    expect(free.ok && free.value.totals.deliveryFee.amount).toBe(0n);

    const slots = aSettings({ slots: aSlotSettings({ required: true }) });
    expect(failure(buildOrderDraft(aCheckout(), aDraftContext({ settings: slots })))).toBe(
      'ORDER_SLOT_REQUIRED',
    );
    const slot = { date: '2026-04-02', start: '10:00', end: '11:00' };
    const booked = buildOrderDraft(aCheckout({ slot }), aDraftContext({ settings: slots }));
    expect(booked.ok && booked.value.deliverySlot).toEqual(slot);
    const off = buildOrderDraft(aCheckout({ slot }), aDraftContext());
    expect(failure(off)).toBe('ORDER_SLOT_UNAVAILABLE');
  });

  it('uses the courier when that is the business default', () => {
    const result = buildOrderDraft(
      aCheckout(),
      aDraftContext({ settings: aSettings({ defaultDeliveryMethod: 'courier' }) }),
    );
    expect(result.ok && result.value.method).toBe('courier');
  });
});
