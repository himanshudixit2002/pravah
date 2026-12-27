import { Money, SeededRandomnessSource, asId } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { defaultReferralSettings } from '../loyalty/program';
import {
  REFERRAL_CODE_ALPHABET,
  REFERRAL_CODE_PATTERN,
  generateReferralCode,
  normalizeReferralCode,
  referralLink,
} from './code';
import { assessReferral, isSuspicious, type ReferralFraudFacts } from './fraud';
import { Referral, referralStatusMachine, type ReferralCodeProps } from './referral';

const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
const REFERRER = asId<'CustomerId'>('cccccccc-0000-4000-8000-000000000001');
const REFERRED = asId<'CustomerId'>('cccccccc-0000-4000-8000-000000000002');
const NOW = new Date('2026-11-01T00:00:00.000Z');

const CODE: ReferralCodeProps = {
  id: asId('80000000-0000-4000-8000-000000000001'),
  organizationId: ORG,
  customerId: REFERRER,
  code: 'K7QW2MZP',
  linkSlug: 'k7qw2mzp',
  deviceId: 'device-referrer',
  createdAt: NOW,
};

function facts(overrides: Partial<ReferralFraudFacts> = {}): ReferralFraudFacts {
  return {
    referrer: {
      customerId: REFERRER,
      phone: '+919876543210',
      email: 'ravi@example.com',
      deviceId: 'device-referrer',
    },
    referred: {
      customerId: REFERRED,
      phone: '+919876543211',
      email: 'meera@example.com',
      deviceId: 'device-new',
    },
    referredVisitCount: 0,
    deviceReferralsInWindow: 0,
    referrerReferralCount: 0,
    blocklisted: { device: false, contact: false },
    settings: { ...defaultReferralSettings(), enabled: true, maxReferralsPerReferrer: 3 },
    ...overrides,
  };
}

describe('referral codes', () => {
  it('generates codes from the friendly alphabet only, with almost no collisions (property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 2 ** 31 }), (seed) => {
        const random = new SeededRandomnessSource(seed);
        const codes = Array.from({ length: 200 }, () => generateReferralCode(random));
        expect(codes.every((c) => REFERRAL_CODE_PATTERN.test(c))).toBe(true);
        expect(new Set(codes).size).toBeGreaterThanOrEqual(199);
      }),
      { numRuns: 30 },
    );
    expect(REFERRAL_CODE_ALPHABET).not.toMatch(/[01OI]/);
  });

  it('normalises typed codes and builds links', () => {
    expect(normalizeReferralCode(' k7qw-2mzp ')).toBe('K7QW2MZP');
    expect(normalizeReferralCode('K7QW2MZ0')).toBeNull();
    expect(referralLink('https://pravah.app/', 'K7QW2MZP')).toBe('https://pravah.app/r/K7QW2MZP');
  });
});

describe('referral fraud rules', () => {
  it('passes a clean referral', () => {
    expect(assessReferral(facts())).toEqual({ flags: [], blocked: false, score: 0 });
  });

  it('flags self-referral by customer, phone, email and device', () => {
    const self = assessReferral(
      facts({
        referred: {
          customerId: REFERRER,
          phone: '+919876543210',
          email: 'RAVI@example.com ',
          deviceId: 'device-referrer',
        },
      }),
    );
    expect(self.flags).toEqual([
      'self_referral_customer',
      'self_referral_phone',
      'self_referral_email',
      'self_referral_device',
    ]);
    expect(self.score).toBe(100);
    expect(isSuspicious(self.flags)).toBe(true);
  });

  it('flags blocklists, device reuse, existing customers and the referrer limit', () => {
    const r = assessReferral(
      facts({
        blocklisted: { device: true, contact: true },
        deviceReferralsInWindow: 2,
        referredVisitCount: 3,
        referrerReferralCount: 3,
      }),
    );
    expect(r.flags).toEqual([
      'device_blocklisted',
      'contact_blocklisted',
      'device_reuse',
      'not_new_customer',
      'referrer_limit',
    ]);
    expect(isSuspicious(['not_new_customer', 'referrer_limit'])).toBe(false);
    const noDevice = assessReferral(
      facts({ referred: { ...facts().referred, deviceId: null }, deviceReferralsInWindow: 9 }),
    );
    expect(noDevice.flags).toEqual([]);
    const settings = { ...defaultReferralSettings(), minQualifyingInvoice: Money.zero('INR') };
    expect(assessReferral(facts({ settings, referrerReferralCount: 1000 })).blocked).toBe(false);
  });
});

describe('Referral', () => {
  it('goes pending → qualified (emitting ReferralCompleted) → rewarded', () => {
    const r = Referral.apply({
      id: asId('90000000-0000-4000-8000-000000000001'),
      organizationId: ORG,
      code: CODE,
      referredCustomerId: REFERRED,
      referredDeviceId: null,
      flags: [],
      now: NOW,
    });
    expect(r.status).toBe('pending');
    expect(r.qualify(asId('invoice-1'), NOW).ok).toBe(true);
    expect(r.pullEvents()[0]?.payload).toMatchObject({
      referrerCustomerId: REFERRER,
      referredCustomerId: REFERRED,
      qualifyingInvoiceId: 'invoice-1',
    });
    expect(r.markRewarded(NOW).ok).toBe(true);
    expect(r.markRewarded(NOW).ok).toBe(true);
    expect(r.status).toBe('rewarded');
  });

  it('starts rejected when flagged, and rejects later with merged flags', () => {
    const flagged = Referral.apply({
      id: asId('r1'),
      organizationId: ORG,
      code: CODE,
      referredCustomerId: REFERRED,
      referredDeviceId: 'd',
      flags: ['device_reuse'],
      now: NOW,
    });
    expect(flagged.snapshot()).toMatchObject({ status: 'rejected', rejectReason: 'device_reuse' });
    const pending = Referral.apply({
      id: asId('r2'),
      organizationId: ORG,
      code: CODE,
      referredCustomerId: REFERRED,
      referredDeviceId: null,
      flags: [],
      now: NOW,
    });
    expect(pending.reject(['self_referral_phone'], "phone changed to the referrer's", NOW).ok).toBe(
      true,
    );
    expect(pending.snapshot().fraudFlags).toEqual(['self_referral_phone']);
    expect(pending.qualify(asId('i'), NOW).ok).toBe(false);
    expect(referralStatusMachine.canTransition('rewarded', 'reject')).toBe(false);
  });
});
