import { type ClaimDetail, type GrantedReward, type WalletItem } from '../data/rewards';
import { type OrderDetail } from '../data/purchases';

/**
 * Test fixtures for the customer feature's view models and components (test files only). Every
 * builder returns a complete, valid object; tests override the fields they are about.
 */
export const NOW = Date.parse('2026-10-26T10:00:00.000Z');
export const DAY = 86_400_000;

export const ORG_A = '11111111-1111-4111-8111-111111111111';
export const ORG_B = '22222222-2222-4222-8222-222222222222';

export function iso(offsetMs: number): string {
  return new Date(NOW + offsetMs).toISOString();
}

export function walletItem(overrides: Partial<WalletItem> & Pick<WalletItem, 'id'>): WalletItem {
  return {
    kind: 'voucher',
    state: 'active',
    organizationId: ORG_A,
    businessName: 'Chai Point',
    businessSlug: 'chai-point',
    title: '₹100 off',
    subtitle: null,
    code: `CODE-${overrides.id}`,
    value: { amount: '10000', currency: 'INR' },
    issuedAt: iso(-10 * DAY),
    expiresAt: iso(10 * DAY),
    redeemedAt: null,
    terms: null,
    campaignId: null,
    giftName: null,
    ...overrides,
  };
}

export function reward(overrides: Partial<GrantedReward> & Pick<GrantedReward, 'id' | 'kind'>): GrantedReward {
  return {
    title: 'Reward',
    voucherId: null,
    drawId: null,
    points: null,
    playId: null,
    game: null,
    ...overrides,
  };
}

export function claim(overrides: Partial<ClaimDetail> = {}): ClaimDetail {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    organizationId: ORG_A,
    businessName: 'Chai Point',
    method: 'invoice_qr',
    status: 'approved',
    invoiceNumber: 'INV-42',
    amount: { amount: '125000', currency: 'INR' },
    invoiceDate: '2026-10-25',
    submittedAt: iso(-60_000),
    decidedAt: iso(-30_000),
    rejectionReason: null,
    rewards: [],
    history: [],
    evidenceCount: 0,
    ...overrides,
  };
}

const NO_TIMESTAMPS = {
  placedAt: iso(-4 * DAY),
  confirmedAt: null,
  packedAt: null,
  shippedAt: null,
  outForDeliveryAt: null,
  deliveredAt: null,
  cancelledAt: null,
  returnedAt: null,
} as const;

export function order(overrides: Partial<OrderDetail> = {}): OrderDetail {
  return {
    id: '44444444-4444-4444-8444-444444444444',
    organizationId: ORG_A,
    businessName: 'Chai Point',
    businessSlug: 'chai-point',
    number: 'ORD/2026-27/0001',
    status: 'placed',
    placedAt: iso(-4 * DAY),
    total: { amount: '50000', currency: 'INR' },
    itemCount: 2,
    fulfilmentMethod: 'own_delivery',
    courierName: null,
    paymentMode: 'pay_on_delivery',
    paymentStatus: 'unpaid',
    lines: [],
    subtotal: { amount: '45000', currency: 'INR' },
    discount: { amount: '0', currency: 'INR' },
    tax: { amount: '5000', currency: 'INR' },
    deliveryFee: { amount: '0', currency: 'INR' },
    refunded: { amount: '0', currency: 'INR' },
    deliveryAddress: null,
    deliverySlot: null,
    fulfilment: {
      method: 'own_delivery',
      courierName: null,
      trackingNumber: null,
      trackingUrl: null,
      dispatchedAt: null,
      proof: null,
      otpExpiresAt: null,
    },
    timestamps: NO_TIMESTAMPS,
    events: [],
    returns: [],
    returnDeadline: null,
    invoiceId: null,
    cancelReason: null,
    version: 1,
    ...overrides,
  };
}
