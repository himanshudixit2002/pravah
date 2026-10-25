import { SeededRandomnessSource, asId } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import {
  capVerification,
  checkOtp,
  createLinkVerification,
  generateOtp,
  isRateLimited,
  otpHashInput,
  toLinkVerificationView,
} from './link-verification';

const NOW = new Date('2026-04-01T09:00:00.000Z');
const ID = asId<'LinkVerificationId'>('e0000000-0000-4000-8000-000000000001');

describe('link verification', () => {
  it('generates six digits deterministically from the randomness port', () => {
    const otp = generateOtp(new SeededRandomnessSource(7));
    expect(otp).toMatch(/^\d{6}$/);
    expect(generateOtp(new SeededRandomnessSource(7))).toBe(otp);
    expect(otpHashInput(ID, otp)).toBe(`${ID}:${otp}`);
  });

  it('creates with defaults and exposes a safe view', () => {
    const v = createLinkVerification({
      id: ID,
      userId: WELL_KNOWN.ownerA,
      contact: { type: 'phone', value: '+919876543210' },
      otpHash: 'h',
      now: NOW,
    });
    expect(v.expiresAt).toEqual(new Date('2026-04-01T09:10:00.000Z'));
    expect(v.maxAttempts).toBe(5);
    expect(v.contactMasked).toBe('+91 98XXX XX210');
    const view = toLinkVerificationView(v);
    expect(view).not.toHaveProperty('otpHash');
    expect(view).not.toHaveProperty('contact');
    expect(view.contactType).toBe('phone');
  });

  it('verifies, consumes attempts, expires and caps', () => {
    const v = createLinkVerification({
      id: ID,
      userId: WELL_KNOWN.ownerA,
      contact: { type: 'email', value: 'a@b.co' },
      otpHash: 'right',
      now: NOW,
      maxAttempts: 2,
    });
    const wrong = checkOtp(v, 'wrong', NOW);
    expect(wrong.ok && wrong.value.outcome === 'rejected' && wrong.value.error.code).toBe(
      'LINK_OTP_INVALID',
    );
    expect(wrong.ok && wrong.value.verification.attempts).toBe(1);
    const second = checkOtp(wrong.ok ? wrong.value.verification : v, 'wrong', NOW);
    expect(second.ok && second.value.outcome === 'rejected' && second.value.error.code).toBe(
      'LINK_OTP_MAX_ATTEMPTS',
    );
    const exhausted = checkOtp(second.ok ? second.value.verification : v, 'right', NOW);
    expect(!exhausted.ok && exhausted.error.code).toBe('LINK_OTP_MAX_ATTEMPTS');
    const right = checkOtp(v, 'right', NOW);
    expect(right.ok && right.value.outcome).toBe('verified');
    expect(right.ok && right.value.verification.verifiedAt).toEqual(NOW);
    const again = checkOtp(right.ok ? right.value.verification : v, 'right', NOW);
    expect(!again.ok && again.error.code).toBe('LINK_ALREADY_VERIFIED');
    const expired = checkOtp(v, 'right', new Date('2026-04-01T09:10:00.000Z'));
    expect(!expired.ok && expired.error.code).toBe('LINK_OTP_EXPIRED');
  });

  it('caps expiry and attempts at the platform maximums whatever the caller asked', () => {
    const generous = createLinkVerification({
      id: ID,
      userId: WELL_KNOWN.ownerA,
      contact: { type: 'phone', value: '+919876543210' },
      otpHash: 'h',
      now: NOW,
      ttlSeconds: 24 * 60 * 60,
      maxAttempts: 1_000,
    });
    const capped = capVerification(generous, NOW);
    expect(capped.expiresAt).toEqual(new Date('2026-04-01T09:10:00.000Z'));
    expect(capped.maxAttempts).toBe(5);
    expect(capVerification({ ...generous, maxAttempts: 0 }, NOW).maxAttempts).toBe(1);
    const modest = createLinkVerification({
      id: ID,
      userId: WELL_KNOWN.ownerA,
      contact: { type: 'phone', value: '+919876543210' },
      otpHash: 'h',
      now: NOW,
      ttlSeconds: 60,
      maxAttempts: 2,
    });
    expect(capVerification(modest, NOW)).toEqual(modest);
  });

  it('rate limits three starts per rolling hour', () => {
    const t = (m: number) => new Date(NOW.getTime() - m * 60_000);
    expect(isRateLimited([t(5), t(10)], NOW)).toBe(false);
    expect(isRateLimited([t(5), t(10), t(59)], NOW)).toBe(true);
    expect(isRateLimited([t(5), t(10), t(61)], NOW)).toBe(false);
  });
});
