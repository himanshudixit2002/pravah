import { describe, expect, it } from 'vitest';
import {
  decodePendingVerification,
  encodePendingVerification,
  maskTarget,
  type PendingVerification,
} from './pending-verification';

const pending: PendingVerification = {
  channel: 'sms',
  target: '+919876543210',
  purpose: 'sign-up',
  confirmation: false,
  sentAt: Date.parse('2026-10-26T10:00:00Z'),
  next: '/onboarding',
  displayName: 'आशा वर्मा',
  marketingConsent: true,
};

describe('pending verification cookie', () => {
  it('round-trips, Devanagari names included, as cookie-safe text', () => {
    const encoded = encodePendingVerification(pending);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodePendingVerification(encoded)).toEqual(pending);
  });

  it('treats missing, malformed and tampered values as nothing pending', () => {
    expect(decodePendingVerification(undefined)).toBeNull();
    expect(decodePendingVerification('not base64 !')).toBeNull();
    expect(decodePendingVerification(btoa('{"channel":"fax"}'))).toBeNull();
    const encoded = encodePendingVerification(pending);
    expect(decodePendingVerification(`${encoded.slice(0, -4)}AAAA`)).toBeNull();
  });

  it('refuses to encode an invalid value', () => {
    expect(() => encodePendingVerification({ ...pending, sentAt: -1 })).toThrow();
  });
});

describe('maskTarget', () => {
  it('masks phone numbers and e-mail addresses for display', () => {
    expect(maskTarget({ channel: 'sms', target: '+919876543210' })).toBe('+91 98XXX XX210');
    expect(maskTarget({ channel: 'email', target: 'rahul@example.com' })).toBe('ra•••@example.com');
  });
});
