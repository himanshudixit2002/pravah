import { DAY, iso, NOW, ORG_A, ORG_B, walletItem } from '../testing/fixtures';
import {
  DEFAULT_WALLET_FILTER,
  filterWallet,
  isExpiringSoon,
  walletBusinesses,
  walletCounts,
  walletTabOf,
} from './wallet-filter';

const items = [
  walletItem({ id: 'late', expiresAt: iso(20 * DAY) }),
  walletItem({ id: 'soon', expiresAt: iso(DAY) }),
  walletItem({ id: 'forever', expiresAt: null, issuedAt: iso(-DAY) }),
  walletItem({ id: 'used-old', state: 'redeemed', redeemedAt: iso(-5 * DAY) }),
  walletItem({ id: 'used-new', state: 'redeemed', redeemedAt: iso(-DAY) }),
  walletItem({ id: 'expired', state: 'expired', expiresAt: iso(-2 * DAY) }),
  walletItem({ id: 'revoked', state: 'revoked', expiresAt: iso(-DAY) }),
  walletItem({ id: 'stale', state: 'active', expiresAt: iso(-60_000) }),
  walletItem({
    id: 'coupon-b',
    kind: 'coupon',
    organizationId: ORG_B,
    businessName: 'Biryani House',
    expiresAt: iso(5 * DAY),
  }),
];

const ids = (list: readonly { id: string }[]) => list.map((item) => item.id);

describe('walletTabOf', () => {
  it('maps states to tabs and treats a cached active item past its expiry as expired', () => {
    expect(walletTabOf(walletItem({ id: 'a' }), NOW)).toBe('active');
    expect(walletTabOf(walletItem({ id: 'b', state: 'redeemed' }), NOW)).toBe('used');
    expect(walletTabOf(walletItem({ id: 'c', state: 'revoked' }), NOW)).toBe('expired');
    expect(walletTabOf(walletItem({ id: 'd', expiresAt: iso(-1) }), NOW)).toBe('expired');
    expect(walletTabOf(walletItem({ id: 'e', expiresAt: null }), NOW)).toBe('active');
  });
});

describe('filterWallet', () => {
  it('shows active items soonest expiry first, without expiry last', () => {
    expect(ids(filterWallet(items, DEFAULT_WALLET_FILTER, NOW))).toEqual([
      'soon',
      'coupon-b',
      'late',
      'forever',
    ]);
  });

  it('shows used items latest first and expired ones (with revoked and stale) latest first', () => {
    expect(ids(filterWallet(items, { ...DEFAULT_WALLET_FILTER, tab: 'used' }, NOW))).toEqual([
      'used-new',
      'used-old',
    ]);
    expect(ids(filterWallet(items, { ...DEFAULT_WALLET_FILTER, tab: 'expired' }, NOW))).toEqual([
      'stale',
      'revoked',
      'expired',
    ]);
  });

  it('narrows to one business and one kind', () => {
    expect(ids(filterWallet(items, { tab: 'active', organizationId: ORG_B, kind: null }, NOW))).toEqual([
      'coupon-b',
    ]);
    expect(ids(filterWallet(items, { tab: 'active', organizationId: null, kind: 'coupon' }, NOW))).toEqual([
      'coupon-b',
    ]);
    expect(filterWallet(items, { tab: 'used', organizationId: ORG_B, kind: null }, NOW)).toEqual([]);
  });
});

describe('walletCounts and walletBusinesses', () => {
  it('counts each tab after the business filter', () => {
    expect(walletCounts(items, { organizationId: null, kind: null }, NOW)).toEqual({
      active: 4,
      used: 2,
      expired: 3,
    });
    expect(walletCounts(items, { organizationId: ORG_A, kind: 'voucher' }, NOW)).toEqual({
      active: 3,
      used: 2,
      expired: 3,
    });
  });

  it('lists businesses by how many items they issued', () => {
    expect(walletBusinesses(items)).toEqual([
      { organizationId: ORG_A, name: 'Chai Point', count: 8 },
      { organizationId: ORG_B, name: 'Biryani House', count: 1 },
    ]);
  });

  it('flags active items expiring within three days', () => {
    expect(isExpiringSoon(walletItem({ id: 'x', expiresAt: iso(2 * DAY) }), NOW)).toBe(true);
    expect(isExpiringSoon(walletItem({ id: 'y', expiresAt: iso(4 * DAY) }), NOW)).toBe(false);
    expect(isExpiringSoon(walletItem({ id: 'z', state: 'redeemed', expiresAt: iso(DAY) }), NOW)).toBe(false);
  });
});
