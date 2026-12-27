import { Money, asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { maskIdentity, maskName, maskPhone } from './masked-identity';
import { Prize } from './prize';
import { Winner, winnerStatusMachine, type DeliveryAddress } from './winner';

const ANNOUNCED = new Date('2026-11-15T15:00:00.000Z');
const ADDRESS: DeliveryAddress = {
  line1: '12 MG Road',
  line2: null,
  city: 'Pune',
  stateCode: '27',
  pincode: '411001',
  phone: null,
};

function prize(methods: ('pickup' | 'delivery')[] = ['delivery']): Prize {
  const r = Prize.create({
    id: asId('10000000-0000-4000-8000-000000000001'),
    organizationId: asId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
    name: 'Smart watch',
    value: Money.of(250_000, 'INR'),
    costSource: 'inventory',
    productId: '50000000-0000-4000-8000-000000000001',
    fulfilmentMethods: methods,
    claimWindowDays: 7,
    stock: 1,
    now: ANNOUNCED,
  });
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
}

function announce(p = prize()): Winner {
  return Winner.announce({
    id: asId('60000000-0000-4000-8000-000000000001'),
    organizationId: asId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
    drawId: asId('20000000-0000-4000-8000-000000000001'),
    playId: null,
    customerId: asId('cccccccc-0000-4000-8000-000000000001'),
    prize: p,
    tierNo: 1,
    announcedAt: ANNOUNCED,
  });
}

const at = (iso: string) => new Date(iso);
const VERIFIER = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001');

describe('Winner', () => {
  it('runs notified → verified → claimed → fulfilling → delivered with its events', () => {
    const p = prize();
    const w = announce(p);
    expect(w.snapshot().claimDeadline.toISOString()).toBe('2026-11-22T15:00:00.000Z');
    expect(w.verify(VERIFIER, at('2026-11-16T09:00:00.000Z')).ok).toBe(true);
    expect(
      w.claimPrize({ method: 'delivery', address: ADDRESS }, p, at('2026-11-17T09:00:00.000Z')).ok,
    ).toBe(true);
    expect(
      w.startFulfilment(
        { carrier: 'Shiprocket', trackingRef: 'SR1', note: null },
        at('2026-11-18T09:00:00.000Z'),
      ).ok,
    ).toBe(true);
    expect(w.markDelivered(p, at('2026-11-20T09:00:00.000Z')).ok).toBe(true);
    expect(w.status).toBe('delivered');
    const events = w.pullEvents();
    expect(events.map((e) => e.name)).toEqual([
      'WinnerAnnounced',
      'PrizeClaimed',
      'PrizeFulfilled',
    ]);
    expect(events[2]?.payload).toMatchObject({
      value: { amount: '250000', currency: 'INR' },
      costSource: 'inventory',
      productId: '50000000-0000-4000-8000-000000000001',
    });
  });

  it('refuses claims after the deadline, by an unoffered method or with an incomplete address', () => {
    const p = prize(['delivery']);
    const w = announce(p);
    w.verify(VERIFIER, ANNOUNCED);
    const late = w.claimPrize(
      { method: 'delivery', address: ADDRESS },
      p,
      at('2026-11-23T00:00:00.000Z'),
    );
    expect(!late.ok && late.error.code).toBe('CLAIM_DEADLINE_PASSED');
    const pickup = w.claimPrize(
      { method: 'pickup', pickupAt: '2026-11-18T10:00:00.000Z', branchId: null },
      p,
      ANNOUNCED,
    );
    expect(!pickup.ok && pickup.error.code).toBe('CLAIM_METHOD_UNAVAILABLE');
    const badPin = w.claimPrize(
      { method: 'delivery', address: { ...ADDRESS, pincode: '12' } },
      p,
      ANNOUNCED,
    );
    expect(!badPin.ok && badPin.error.code).toBe('CLAIM_DETAILS_INVALID');
    const unverified = announce(p).claimPrize(
      { method: 'delivery', address: ADDRESS },
      p,
      ANNOUNCED,
    );
    expect(!unverified.ok && unverified.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('forfeits at the deadline only, naming the replacement', () => {
    const w = announce();
    expect(w.isPastDeadline(at('2026-11-22T15:00:00.000Z'))).toBe(false);
    const early = w.forfeit('deadline', null, null, at('2026-11-20T00:00:00.000Z'));
    expect(early.ok).toBe(false);
    expect(w.isPastDeadline(at('2026-11-22T15:00:01.000Z'))).toBe(true);
    const replacement = asId<'WinnerId'>('60000000-0000-4000-8000-000000000002');
    expect(w.forfeit('deadline', null, replacement, at('2026-11-23T00:00:00.000Z')).ok).toBe(true);
    expect(w.pullEvents().at(-1)?.payload).toMatchObject({
      reason: 'deadline',
      replacementWinnerId: replacement,
    });
    expect(winnerStatusMachine.isTerminal('forfeited')).toBe(true);
  });

  it('disqualifies at any time before fulfilment and handles photo opt-in', () => {
    const w = announce();
    expect(w.setPublicity(true, asId('f1'), ' Thank you Pravah! ').ok).toBe(true);
    expect(w.snapshot()).toMatchObject({ photoOptIn: true, testimonial: 'Thank you Pravah!' });
    expect(w.setPublicity(false, asId('f1'), 'x').ok).toBe(true);
    expect(w.snapshot()).toMatchObject({ photoOptIn: false, photoFileId: null, testimonial: null });
    expect(w.forfeit('disqualified', 'Duplicate identity', null, ANNOUNCED).ok).toBe(true);
    expect(w.setPublicity(true, null, null).ok).toBe(false);
  });
});

describe('MaskedIdentity', () => {
  it('masks names to first name and last initial', () => {
    expect(maskName('Rahul Kumar Sharma')).toBe('Rahul S.');
    expect(maskName('  rahul   sharma ')).toBe('rahul S.');
    expect(maskName('Asha')).toBe('Asha');
    expect(maskName('राहुल शर्मा')).toBe('राहुल श.');
    expect(maskName('   ')).toBe('Customer');
  });

  it('masks phones like the kernel and falls back for unusual numbers', () => {
    expect(maskPhone('+919876543210')).toBe('+91 98XXX XX210');
    expect(maskPhone('+14155550123')).toBe('+14XXXXXX123');
    expect(maskPhone('+911234567890')).toBe('+91XXXXXXX890');
    expect(maskPhone(null)).toBeNull();
    expect(maskIdentity('Meera Iyer', '+919876543211')).toEqual({
      name: 'Meera I.',
      phone: '+91 98XXX XX211',
    });
  });
});
