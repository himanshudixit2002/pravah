import { type Winning } from '../data/engagement';
import { validateAddress } from '../shared/address';
import { DAY, iso, NOW, ORG_A } from '../testing/fixtures';
import { tierProgress } from './LoyaltyCard';
import { canClaimPrize, toPrizeClaim, winnerTone } from './prize-claim';

jest.mock('@expo/vector-icons/Ionicons', () => jest.requireActual<object>('../testing/icon-stub'));

const winning: Winning = {
  id: 'w1',
  drawId: 'd1',
  drawName: 'Diwali draw',
  organizationId: ORG_A,
  businessName: 'Chai Point',
  prizeName: 'Smart watch',
  prizeValue: { amount: '499900', currency: 'INR' },
  status: 'verified',
  claimDeadline: iso(3 * DAY),
  methods: ['delivery', 'pickup'],
  pickupSlots: [],
  fulfilmentNote: null,
  announcedAt: iso(-DAY),
};

describe('canClaimPrize', () => {
  it('opens the claim once verified and before the deadline', () => {
    expect(canClaimPrize(winning, NOW)).toBe(true);
    expect(canClaimPrize({ ...winning, claimDeadline: null }, NOW)).toBe(true);
    expect(canClaimPrize({ ...winning, claimDeadline: iso(-1) }, NOW)).toBe(false);
    expect(canClaimPrize({ ...winning, status: 'notified' }, NOW)).toBe(false);
    expect(canClaimPrize({ ...winning, status: 'claimed' }, NOW)).toBe(false);
    expect(winnerTone('forfeited')).toBe('danger');
  });
});

describe('toPrizeClaim', () => {
  it('needs a pickup slot for pickup', () => {
    expect(toPrizeClaim('w1', { method: 'pickup', pickupSlotId: null })).toEqual({
      ok: false,
      errors: {},
      slotMissing: true,
    });
    expect(toPrizeClaim('w1', { method: 'pickup', pickupSlotId: 's1' })).toEqual({
      ok: true,
      value: { winnerId: 'w1', method: 'pickup', pickupSlotId: 's1' },
    });
  });

  it('needs a valid Indian address for delivery', () => {
    const result = toPrizeClaim('w1', {
      method: 'delivery',
      address: { name: 'Rahul', phone: '09876543210', line1: '4 Park St', line2: ' Flat 2 ', city: 'Kolkata', pincode: '700016' },
    });
    expect(result).toEqual({
      ok: true,
      value: {
        winnerId: 'w1',
        method: 'delivery',
        address: {
          name: 'Rahul',
          phone: '+919876543210',
          line1: '4 Park St',
          line2: 'Flat 2',
          city: 'Kolkata',
          pincode: '700016',
          stateCode: null,
        },
      },
    });
  });
});

describe('validateAddress', () => {
  it('rejects short phones and PIN codes starting with 0', () => {
    const result = validateAddress({ name: 'A', phone: '12345', line1: 'x', line2: '', city: 'y', pincode: '012345' });
    expect(result).toEqual({ ok: false, errors: { phone: 'invalid', pincode: 'invalid' } });
  });

  it('accepts +91 numbers', () => {
    const result = validateAddress({ name: 'A', phone: '+91 91234 56789', line1: 'x', line2: '', city: 'y', pincode: '560001' });
    expect(result.ok && result.value.phone).toBe('+919123456789');
  });
});

describe('tierProgress', () => {
  it('measures progress between the current and the next tier on lifetime points', () => {
    const silver = { key: 'silver', name: 'Silver', threshold: 100 };
    const gold = { key: 'gold', name: 'Gold', threshold: 500 };
    expect(tierProgress({ lifetimePoints: 300, tier: silver, nextTier: gold })).toBe(0.5);
    expect(tierProgress({ lifetimePoints: 50, tier: null, nextTier: silver })).toBe(0.5);
    expect(tierProgress({ lifetimePoints: 900, tier: gold, nextTier: null })).toBe(1);
    expect(tierProgress({ lifetimePoints: 50, tier: silver, nextTier: gold })).toBe(0);
  });
});
