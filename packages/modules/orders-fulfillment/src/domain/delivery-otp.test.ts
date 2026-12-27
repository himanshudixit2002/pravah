import { SeededRandomnessSource } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  generateDeliveryOtp,
  isOtpShaped,
  judgeOtp,
  otpExpiry,
  otpHashInput,
  type StoredOtp,
} from './delivery-otp';
import { validateCourierDetails } from './fulfilment';

const NOW = new Date('2026-04-01T10:00:00Z');

function stored(overrides: Partial<StoredOtp> = {}): StoredOtp {
  return {
    hash: 'right',
    issuedAt: NOW,
    expiresAt: otpExpiry(NOW, 60),
    attempts: 0,
    maxAttempts: 5,
    ...overrides,
  };
}

describe('delivery OTP', () => {
  it('generates six-digit codes deterministically from the randomness source', () => {
    const a = new SeededRandomnessSource(7);
    const b = new SeededRandomnessSource(7);
    const codes = Array.from({ length: 50 }, () => generateDeliveryOtp(a));
    expect(codes.every(isOtpShaped)).toBe(true);
    expect(Array.from({ length: 50 }, () => generateDeliveryOtp(b))).toEqual(codes);
    expect(new Set(codes).size).toBeGreaterThan(45);
  });

  it('binds the hash input to the order', () => {
    expect(otpHashInput('o-1', '123456')).not.toBe(otpHashInput('o-2', '123456'));
    expect(isOtpShaped('12345')).toBe(false);
    expect(isOtpShaped('12a456')).toBe(false);
  });

  it('verifies a matching hash before expiry', () => {
    expect(judgeOtp(stored(), 'right', NOW)).toBe('verified');
    expect(judgeOtp(stored(), 'wrong', NOW)).toBe('invalid');
  });

  it('expires and locks', () => {
    expect(judgeOtp(stored(), 'right', new Date(NOW.getTime() + 61 * 60_000))).toBe('expired');
    expect(judgeOtp(stored({ attempts: 5 }), 'right', NOW)).toBe('locked');
    expect(judgeOtp(stored({ attempts: 4 }), 'right', NOW)).toBe('verified');
  });
});

describe('courier details', () => {
  it('trims and keeps an https tracking link', () => {
    expect(
      validateCourierDetails({
        courierName: ' Delhivery ',
        trackingNumber: 'DL-12345',
        trackingUrl: 'https://track.example.com/DL-12345',
      }),
    ).toEqual({
      ok: true,
      value: {
        courierName: 'Delhivery',
        trackingNumber: 'DL-12345',
        trackingUrl: 'https://track.example.com/DL-12345',
      },
    });
  });

  it.each([
    [{ courierName: '', trackingNumber: 'X1' }, undefined],
    [{ courierName: 'Blue Dart', trackingNumber: '' }, undefined],
    [{ courierName: 'Blue Dart', trackingNumber: 'BAD NUMBER' }, 'trackingNumber'],
    [
      { courierName: 'Blue Dart', trackingNumber: 'X1', trackingUrl: 'http://x.example' },
      'trackingUrl',
    ],
    [{ courierName: 'x'.repeat(81), trackingNumber: 'X1' }, 'courierName'],
  ])('refuses %o', (input, field) => {
    const result = validateCourierDetails(input);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('ORDER_COURIER_DETAILS_REQUIRED');
      if (field !== undefined) expect(result.error.details).toMatchObject({ field });
    }
  });
});
