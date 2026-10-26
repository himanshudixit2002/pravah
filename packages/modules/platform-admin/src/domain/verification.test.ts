import { asId, type UserId } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import {
  decideVerification,
  verificationDecisionMachine,
  type VerificationQueueItem,
} from './verification';

const ADMIN = asId<'UserId'>('dddddddd-0000-4000-8000-000000000001') as UserId;
const AT = new Date('2026-05-02T08:30:00.000Z');

function pending(overrides: Partial<VerificationQueueItem> = {}): VerificationQueueItem {
  return {
    id: 'eeeeeeee-0000-4000-8000-000000000001',
    organizationId: WELL_KNOWN.organizationA,
    businessName: 'Chai Point',
    businessSlug: 'chai-point',
    businessStatus: 'active',
    status: 'pending',
    documentFileIds: ['ffffffff-0000-4000-8000-000000000001'],
    notes: null,
    requestedBy: WELL_KNOWN.ownerA,
    decidedBy: null,
    decidedAt: null,
    reason: null,
    createdAt: new Date('2026-05-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('decideVerification', () => {
  it('approves with VerificationDecided and OrganizationVerified', () => {
    const outcome = decideVerification(pending(), 'approved', null, ADMIN, AT);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.value.decided).toMatchObject({
      status: 'approved',
      decidedBy: ADMIN,
      decidedAt: AT,
      reason: null,
    });
    expect(outcome.value.events.map((e) => e.name)).toEqual([
      'VerificationDecided',
      'OrganizationVerified',
    ]);
    expect(outcome.value.events[0]?.payload).toEqual({
      organizationId: WELL_KNOWN.organizationA,
      requestId: 'eeeeeeee-0000-4000-8000-000000000001',
      decision: 'approved',
      reason: null,
      decidedBy: ADMIN,
      decidedAt: '2026-05-02T08:30:00.000Z',
    });
    expect(outcome.value.events[1]?.payload).toEqual({
      organizationId: WELL_KNOWN.organizationA,
      verifiedAt: '2026-05-02T08:30:00.000Z',
    });
  });

  it('keeps an optional approval note', () => {
    const outcome = decideVerification(pending(), 'approved', '  GST checked ', ADMIN, AT);
    expect(outcome.ok && outcome.value.decided.reason).toBe('GST checked');
  });

  it('rejects only with a reason and emits no OrganizationVerified', () => {
    const missing = decideVerification(pending(), 'rejected', '  ', ADMIN, AT);
    expect(missing.ok || missing.error.code).toBe('ADMIN_REASON_REQUIRED');
    const outcome = decideVerification(pending(), 'rejected', 'Blurry PAN card', ADMIN, AT);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.value.decided.status).toBe('rejected');
    expect(outcome.value.events.map((e) => e.name)).toEqual(['VerificationDecided']);
    expect(outcome.value.events[0]?.payload).toMatchObject({
      decision: 'rejected',
      reason: 'Blurry PAN card',
    });
  });

  it('decides a request only once and never for a closed business', () => {
    const decided = decideVerification(
      pending({ status: 'approved' }),
      'rejected',
      'No',
      ADMIN,
      AT,
    );
    expect(decided.ok || decided.error.code).toBe('ADMIN_VERIFICATION_ALREADY_DECIDED');
    const closed = decideVerification(
      pending({ businessStatus: 'closed' }),
      'approved',
      null,
      ADMIN,
      AT,
    );
    expect(closed.ok || closed.error.code).toBe('ADMIN_BUSINESS_CLOSED');
    expect(verificationDecisionMachine.isTerminal('rejected')).toBe(true);
  });
});
