import { SeededRandomnessSource } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import {
  IMPERSONATION_MINUTES,
  checkTokenUsable,
  grantOf,
  isWellFormedToken,
  toHex,
  validateImpersonatedAction,
  validateImpersonationRequest,
  type ImpersonationTokenRecord,
  type StartImpersonationCommand,
} from './impersonation';

const ADMIN = WELL_KNOWN.ownerB;
const NOW = new Date('2026-06-04T10:00:00.000Z');

const command: StartImpersonationCommand = {
  organizationId: WELL_KNOWN.organizationA,
  targetUserId: WELL_KNOWN.ownerA,
  consentReference: '  TICKET-4411  ',
  reason: '  Invoice totals look wrong ',
  ip: null,
  device: null,
};

describe('validateImpersonationRequest', () => {
  it('trims the consent reference and reason', () => {
    expect(validateImpersonationRequest(command, ADMIN)).toEqual({
      ok: true,
      value: { ...command, consentReference: 'TICKET-4411', reason: 'Invoice totals look wrong' },
    });
  });

  it('refuses viewing as yourself, missing consent and missing reasons', () => {
    const self = validateImpersonationRequest({ ...command, targetUserId: ADMIN }, ADMIN);
    expect(self.ok || self.error.code).toBe('ADMIN_SELF_IMPERSONATION');
    const consent = validateImpersonationRequest({ ...command, consentReference: '  ' }, ADMIN);
    expect(consent.ok || consent.error.code).toBe('ADMIN_CONSENT_REQUIRED');
    const longConsent = validateImpersonationRequest(
      { ...command, consentReference: 'c'.repeat(201) },
      ADMIN,
    );
    expect(longConsent.ok || longConsent.error.code).toBe('ADMIN_CONSENT_REQUIRED');
    const reason = validateImpersonationRequest({ ...command, reason: '' }, ADMIN);
    expect(reason.ok || reason.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('tokens', () => {
  const record: ImpersonationTokenRecord = {
    id: '5e5e5e5e-0000-4000-8000-000000000001',
    sessionId: '6f6f6f6f-0000-4000-8000-000000000001',
    adminUserId: ADMIN,
    targetUserId: WELL_KNOWN.ownerA,
    organizationId: WELL_KNOWN.organizationA,
    consentReference: 'TICKET-4411',
    tokenHash: 'a'.repeat(64),
    expiresAt: new Date(NOW.getTime() + IMPERSONATION_MINUTES * 60_000),
    endedAt: null,
    endedBy: null,
    createdAt: NOW,
  };

  it('is usable until it expires or ends, and "ended" wins over "expired"', () => {
    expect(checkTokenUsable(record, NOW).ok).toBe(true);
    const later = new Date(record.expiresAt.getTime());
    const expired = checkTokenUsable(record, later);
    expect(expired.ok || expired.error.code).toBe('ADMIN_IMPERSONATION_EXPIRED');
    const ended = checkTokenUsable({ ...record, endedAt: NOW }, later);
    expect(ended.ok || ended.error.code).toBe('ADMIN_IMPERSONATION_ENDED');
  });

  it('exposes the grant without the hash', () => {
    const grant = grantOf(record);
    expect(grant).toEqual({
      tokenId: record.id,
      sessionId: record.sessionId,
      adminUserId: ADMIN,
      targetUserId: WELL_KNOWN.ownerA,
      organizationId: WELL_KNOWN.organizationA,
      consentReference: 'TICKET-4411',
      expiresAt: record.expiresAt,
      endedAt: null,
    });
    expect(Object.keys(grant)).not.toContain('tokenHash');
  });

  it('formats 32 random bytes as a 64-character hex token', () => {
    const token = toHex(new SeededRandomnessSource(7).bytes(32));
    expect(isWellFormedToken(token)).toBe(true);
    expect(isWellFormedToken(token.toUpperCase())).toBe(false);
    expect(isWellFormedToken('abc')).toBe(false);
    expect(toHex(Uint8Array.from([0, 15, 255]))).toBe('000fff');
  });
});

describe('validateImpersonatedAction', () => {
  it('accepts an action with or without a subject', () => {
    expect(
      validateImpersonatedAction({
        action: 'invoice.viewed',
        subjectType: 'invoice',
        subjectId: ' inv-1 ',
      }),
    ).toEqual({
      ok: true,
      value: { action: 'invoice.viewed', subjectType: 'invoice', subjectId: 'inv-1', details: {} },
    });
    expect(
      validateImpersonatedAction({ action: 'dashboard.viewed', details: { path: '/app' } }).ok,
    ).toBe(true);
  });

  it('refuses malformed actions and half subjects', () => {
    const results = [
      validateImpersonatedAction({ action: 'Viewed' }),
      validateImpersonatedAction({ action: 'invoice.viewed', subjectType: 'invoice' }),
      validateImpersonatedAction({
        action: 'invoice.viewed',
        subjectType: 'Invoice',
        subjectId: '1',
      }),
      validateImpersonatedAction({
        action: 'invoice.viewed',
        subjectType: 'invoice',
        subjectId: 'x'.repeat(201),
      }),
    ];
    expect(results.map((r) => (r.ok ? 'ok' : r.error.code))).toEqual(
      Array(4).fill('VALIDATION_FAILED'),
    );
  });
});
