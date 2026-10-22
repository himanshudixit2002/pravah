import { asId } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import {
  canTransition,
  endImpersonationSession,
  impersonationState,
  isImpersonationActive,
  prepareImpersonationSession,
  transition,
  type ImpersonationSession,
} from './impersonation';

const now = new Date('2026-04-01T09:00:00.000Z');
const command = {
  adminUserId: WELL_KNOWN.ownerB,
  organizationId: WELL_KNOWN.organizationA,
  targetUserId: WELL_KNOWN.ownerA,
  consentReference: ' TICKET-42 ',
  reason: 'Reproduce invoice bug ',
};

describe('state machine', () => {
  it('allows end and expire only from active', () => {
    expect(canTransition('active', 'end')).toBe(true);
    expect(canTransition('active', 'expire')).toBe(true);
    expect(canTransition('ended', 'end')).toBe(false);
    expect(canTransition('expired', 'end')).toBe(false);
    expect(transition('active', 'end')).toEqual({ ok: true, value: 'ended' });
    const bad = transition('ended', 'expire');
    expect(!bad.ok && bad.error.code).toBe('INVALID_STATE_TRANSITION');
  });
});

describe('prepareImpersonationSession', () => {
  it('trims, stamps the window and defaults to 60 minutes', () => {
    const result = prepareImpersonationSession(command, now);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({
      adminUserId: WELL_KNOWN.ownerB,
      organizationId: WELL_KNOWN.organizationA,
      targetUserId: WELL_KNOWN.ownerA,
      consentReference: 'TICKET-42',
      reason: 'Reproduce invoice bug',
      status: 'active',
      startedAt: now,
      expiresAt: new Date('2026-04-01T10:00:00.000Z'),
      endedAt: null,
      endedBy: null,
      ip: null,
      device: null,
    });
    const custom = prepareImpersonationSession(
      { ...command, maxMinutes: 15, ip: '::1', device: ' mac ' },
      now,
    );
    expect(custom.ok && custom.value.expiresAt.toISOString()).toBe('2026-04-01T09:15:00.000Z');
    expect(custom.ok && custom.value.ip).toBe('::1');
    expect(custom.ok && custom.value.device).toBe('mac');
  });

  it('rejects self impersonation, missing consent, empty reason and bad durations', () => {
    expect(
      prepareImpersonationSession({ ...command, targetUserId: WELL_KNOWN.ownerB }, now),
    ).toMatchObject({ ok: false, error: { code: 'AUDIT_SELF_IMPERSONATION' } });
    expect(prepareImpersonationSession({ ...command, consentReference: '  ' }, now)).toMatchObject({
      ok: false,
      error: { code: 'AUDIT_CONSENT_REQUIRED' },
    });
    expect(
      prepareImpersonationSession({ ...command, consentReference: 'x'.repeat(201) }, now),
    ).toMatchObject({ ok: false, error: { code: 'AUDIT_CONSENT_REQUIRED' } });
    expect(prepareImpersonationSession({ ...command, reason: '' }, now)).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED' },
    });
    expect(prepareImpersonationSession({ ...command, maxMinutes: 0 }, now)).toMatchObject({
      ok: false,
      error: { code: 'AUDIT_INVALID_IMPERSONATION_DURATION' },
    });
    expect(prepareImpersonationSession({ ...command, maxMinutes: 241 }, now)).toMatchObject({
      ok: false,
      error: { code: 'AUDIT_INVALID_IMPERSONATION_DURATION' },
    });
    expect(prepareImpersonationSession({ ...command, maxMinutes: 1.5 }, now)).toMatchObject({
      ok: false,
      error: { code: 'AUDIT_INVALID_IMPERSONATION_DURATION' },
    });
  });

  it('validates the ip like audit entries do, so a bad address never reaches the inet column', () => {
    expect(prepareImpersonationSession({ ...command, ip: 'not-an-ip' }, now)).toMatchObject({
      ok: false,
      error: { code: 'AUDIT_INVALID_IP' },
    });
    expect(prepareImpersonationSession({ ...command, ip: '203.0.113.9:443' }, now)).toMatchObject({
      ok: false,
      error: { code: 'AUDIT_INVALID_IP' },
    });
    const mapped = prepareImpersonationSession({ ...command, ip: ' ::ffff:203.0.113.9 ' }, now);
    expect(mapped.ok && mapped.value.ip).toBe('::ffff:203.0.113.9');
    const blank = prepareImpersonationSession({ ...command, ip: '   ' }, now);
    expect(blank.ok && blank.value.ip).toBeNull();
  });
});

function storedSession(): ImpersonationSession {
  const prepared = prepareImpersonationSession(command, now);
  if (!prepared.ok) throw new Error(`fixture: ${prepared.error.code}`);
  return { ...prepared.value, id: asId('00000000-0000-4000-8000-000000000001'), version: 1 };
}

describe('impersonationState / endImpersonationSession', () => {
  const session = storedSession();

  it('derives expiry from the clock', () => {
    expect(impersonationState(session, now)).toBe('active');
    expect(isImpersonationActive(session, now)).toBe(true);
    expect(impersonationState(session, new Date('2026-04-01T10:00:00.000Z'))).toBe('expired');
    expect(impersonationState({ ...session, status: 'ended' }, now)).toBe('ended');
  });

  it('ends an active session once', () => {
    const later = new Date('2026-04-01T09:30:00.000Z');
    const ended = endImpersonationSession(session, later, WELL_KNOWN.ownerB);
    expect(ended.ok).toBe(true);
    if (!ended.ok) return;
    expect(ended.value.status).toBe('ended');
    expect(ended.value.endedAt).toEqual(later);
    expect(ended.value.endedBy).toBe(WELL_KNOWN.ownerB);
    expect(ended.value.version).toBe(2);
    const again = endImpersonationSession(ended.value, later, WELL_KNOWN.ownerB);
    expect(!again.ok && again.error.code).toBe('INVALID_STATE_TRANSITION');
    const expired = endImpersonationSession(
      session,
      new Date('2026-04-01T11:00:00.000Z'),
      WELL_KNOWN.ownerB,
    );
    expect(!expired.ok && expired.error.code).toBe('INVALID_STATE_TRANSITION');
  });
});
