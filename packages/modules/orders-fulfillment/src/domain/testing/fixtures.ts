import {
  Money,
  asId,
  type BranchId,
  type CustomerId,
  type Id,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type DeliveryAddressInput } from '../address';
import { DEFAULT_SLOT_SETTINGS, type SlotSettings } from '../delivery-slot';
import { Order } from '../order';
import {
  buildOrderDraft,
  type CatalogItem,
  type CheckoutRequest,
  type DraftContext,
  type OrderDraft,
} from '../order-draft';
import { type LineSnapshot } from '../pricing';
import { defaultOrderSettings, type OrderSettings } from '../settings';
import { type StorefrontOrdering } from '../storefront';
import { type OrderId, type ProductId, type VariantId } from '../types';

/** Fixed ids (the same tenants as `WELL_KNOWN` in `@pravah/testing`). */
export const FIXTURE_ORG: OrganizationId = asId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
export const FIXTURE_OTHER_ORG: OrganizationId = asId('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
export const FIXTURE_BRANCH: BranchId = asId('aaaaaaaa-0000-4000-8000-00000000b001');
export const FIXTURE_OWNER: UserId = asId('aaaaaaaa-0000-4000-8000-000000000001');
export const FIXTURE_STAFF: UserId = asId('aaaaaaaa-0000-4000-8000-000000000002');
export const FIXTURE_SHOPPER: UserId = asId('cccccccc-0000-4000-8000-0000000000a1');
export const FIXTURE_CUSTOMER: CustomerId = asId('cccccccc-0000-4000-8000-000000000001');
/** 09:00 IST on a Wednesday. */
export const FIXTURE_NOW = new Date('2026-04-01T03:30:00.000Z');

export const PRODUCT_TEA: ProductId = asId('d0000000-0000-4000-8000-000000000001');
export const VARIANT_TEA: VariantId = asId('d0000000-0000-4000-8000-0000000000a1');
export const PRODUCT_RICE: ProductId = asId('d0000000-0000-4000-8000-000000000002');
export const VARIANT_RICE: VariantId = asId('d0000000-0000-4000-8000-0000000000a2');
export const PRODUCT_SERVICE: ProductId = asId('d0000000-0000-4000-8000-000000000003');
export const VARIANT_SERVICE: VariantId = asId('d0000000-0000-4000-8000-0000000000a3');

/** A counter-based id source so fixtures never need the kernel generator. */
export function fixtureIds(prefix = '10000000-0000-4000-8000-'): {
  next<B extends string>(): Id<B>;
} {
  let counter = 0;
  return {
    next<B extends string>(): Id<B> {
      counter += 1;
      return asId<B>(`${prefix}${counter.toString(16).padStart(12, '0')}`);
    },
  };
}

const inr = (minor: number | bigint) => Money.of(minor, 'INR');

/** Masala chai, ₹100 a box, 5% GST on top. */
export function teaSnapshot(overrides: Partial<LineSnapshot> = {}): LineSnapshot {
  return {
    productId: PRODUCT_TEA,
    variantId: VARIANT_TEA,
    name: 'Masala Chai',
    variantName: null,
    sku: 'CHAI-250',
    hsnSac: '0902',
    unit: 'pcs',
    taxRateBasisPoints: 500,
    cessBasisPoints: 0,
    isTaxInclusive: false,
    sellingPrice: inr(10_000),
    mrp: inr(12_000),
    wholesaleTiers: [],
    categoryId: null,
    categoryPath: null,
    ...overrides,
  };
}

/** Basmati rice by the kg, ₹80 incl. 5% GST, ₹75/kg from 10 kg. */
export function riceSnapshot(overrides: Partial<LineSnapshot> = {}): LineSnapshot {
  return {
    productId: PRODUCT_RICE,
    variantId: VARIANT_RICE,
    name: 'Basmati Rice',
    variantName: 'Loose',
    sku: 'RICE-KG',
    hsnSac: '1006',
    unit: 'kg',
    taxRateBasisPoints: 500,
    cessBasisPoints: 0,
    isTaxInclusive: true,
    sellingPrice: inr(8_000),
    mrp: inr(9_000),
    wholesaleTiers: [{ minQuantity: 10, price: inr(7_500) }],
    categoryId: null,
    categoryPath: 'Food > Grains',
    ...overrides,
  };
}

/** Gift wrapping, a service: never out of stock, 18% GST. */
export function serviceSnapshot(overrides: Partial<LineSnapshot> = {}): LineSnapshot {
  return {
    productId: PRODUCT_SERVICE,
    variantId: VARIANT_SERVICE,
    name: 'Gift Wrapping',
    variantName: null,
    sku: null,
    hsnSac: '998599',
    unit: 'unit',
    taxRateBasisPoints: 1800,
    cessBasisPoints: 0,
    isTaxInclusive: false,
    sellingPrice: inr(5_000),
    mrp: null,
    wholesaleTiers: [],
    categoryId: null,
    categoryPath: null,
    ...overrides,
  };
}

export function catalogItem(
  snapshot: LineSnapshot,
  overrides: Partial<CatalogItem> = {},
): CatalogItem {
  return { snapshot, available: true, tracked: snapshot.unit !== 'unit', ...overrides };
}

export function aStorefront(overrides: Partial<StorefrontOrdering> = {}): StorefrontOrdering {
  return {
    organizationId: FIXTURE_ORG,
    organizationName: 'Chai Point',
    acceptingOrders: true,
    orderingMode: 'pay_at_store_or_delivery',
    pickup: true,
    homeDelivery: true,
    charges: {
      deliveryFee: inr(4_000),
      minimumOrder: inr(10_000),
      freeDeliveryAbove: inr(100_000),
    },
    serviceAreas: [{ kind: 'pincode', value: '400001' }],
    location: { latitude: 18.9388, longitude: 72.8354 },
    timezone: 'Asia/Kolkata',
    currency: 'INR',
    ...overrides,
  };
}

/** Weekday slots 10:00-13:00 and 16:00-20:00, hourly, two hours' notice, three per slot. */
export function aSlotSettings(overrides: Partial<SlotSettings> = {}): SlotSettings {
  const day = [
    { from: '10:00', to: '13:00' },
    { from: '16:00', to: '20:00' },
  ];
  return {
    ...DEFAULT_SLOT_SETTINGS,
    enabled: true,
    required: false,
    slotMinutes: 60,
    leadMinutes: 120,
    daysAhead: 3,
    capacity: 3,
    weekly: { mon: day, tue: day, wed: day, thu: day, fri: day, sat: [], sun: [] },
    ...overrides,
  };
}

export function aSettings(overrides: Partial<OrderSettings> = {}): OrderSettings {
  return { ...defaultOrderSettings(FIXTURE_ORG), ...overrides };
}

export function anAddress(overrides: Partial<DeliveryAddressInput> = {}): DeliveryAddressInput {
  return {
    name: 'Asha Rao',
    phone: '98765 43210',
    line1: '12 Marine Drive',
    line2: null,
    landmark: 'Near the gymkhana',
    city: 'Mumbai',
    stateCode: '27',
    pincode: '400001',
    latitude: null,
    longitude: null,
    ...overrides,
  };
}

export function aCheckout(overrides: Partial<CheckoutRequest> = {}): CheckoutRequest {
  return {
    organizationId: FIXTURE_ORG,
    userId: FIXTURE_SHOPPER,
    branchId: null,
    choice: 'delivery',
    paymentMode: 'pay_on_delivery',
    address: anAddress(),
    slot: null,
    notes: null,
    customerName: 'Asha Rao',
    lines: [{ variantId: VARIANT_TEA, quantityScaled: 2000n, expectedUnitPrice: inr(10_000) }],
    idempotencyKey: 'checkout-1',
    ...overrides,
  };
}

export function aDraftContext(overrides: Partial<DraftContext> = {}): DraftContext {
  return {
    storefront: aStorefront(),
    settings: aSettings(),
    items: new Map([
      [VARIANT_TEA, catalogItem(teaSnapshot())],
      [VARIANT_RICE, catalogItem(riceSnapshot())],
      [VARIANT_SERVICE, catalogItem(serviceSnapshot())],
    ]),
    inStock: new Map([
      [VARIANT_TEA, true],
      [VARIANT_RICE, true],
    ]),
    serviceArea: { served: true, matchedBy: 'pincode' },
    now: FIXTURE_NOW,
    ...overrides,
  };
}

/** A valid draft (throws on an invalid fixture: a test bug, not an expected failure). */
export function aDraft(
  request: Partial<CheckoutRequest> = {},
  context: Partial<DraftContext> = {},
): OrderDraft {
  const draft = buildOrderDraft(aCheckout(request), aDraftContext(context));
  if (!draft.ok) throw new Error(`invalid fixture draft: ${draft.error.toString()}`);
  return draft.value;
}

export const FIXTURE_ORDER_ID: OrderId = asId('e0000000-0000-4000-8000-000000000001');

/** A freshly placed order with its events already pulled. */
export function aPlacedOrder(
  request: Partial<CheckoutRequest> = {},
  context: Partial<DraftContext> = {},
): Order {
  const draft = aDraft(request, context);
  const ids = fixtureIds('e1000000-0000-4000-8000-');
  const order = Order.place(draft, {
    id: FIXTURE_ORDER_ID,
    number: 'ORD/2026-27/0001',
    customerId: FIXTURE_CUSTOMER,
    lineIds: draft.lines.map(() => ids.next()),
    placedAt: FIXTURE_NOW,
  });
  order.pullEvents();
  return order;
}
