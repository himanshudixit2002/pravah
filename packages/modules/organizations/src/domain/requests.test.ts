import { asId, type OrganizationId, type UserId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { CLOSURE_GRACE_DAYS, ClosureRequest } from './closure-request';
import { VerificationRequest } from './verification-request';

const ORG = asId<'OrganizationId'>('11111111-1111-4111-8111-111111111111') as OrganizationId;
const USER = asId<'UserId'>('22222222-2222-4222-8222-222222222222') as UserId;
const ADMIN = asId<'UserId'>('33333333-3333-4333-8333-333333333333') as UserId;
const NOW = new Date('2026-04-01T09:00:00.000Z');
const FILE = '55555555-5555-4555-8555-555555555555';

describe('VerificationRequest', () => {
  it('requires documents, dedupes them and records VerificationRequested', () => {
    const r = VerificationRequest.create({
      id: 'v1',
      organizationId: ORG,
      documentFileIds: [FILE, FILE],
      requestedBy: USER,
      now: NOW,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.props.documentFileIds).toEqual([FILE]);
    expect(r.value.status).toBe('pending');
    expect(r.value.pullEvents()).toEqual([
      {
        name: 'VerificationRequested',
        payload: { organizationId: ORG, requestId: 'v1', requestedAt: NOW.toISOString() },
      },
    ]);
    const none = VerificationRequest.create({
      id: 'v2',
      organizationId: ORG,
      documentFileIds: [],
      requestedBy: USER,
      now: NOW,
    });
    expect(!none.ok && none.error.code).toBe('ORG_VERIFICATION_DOCUMENTS_REQUIRED');
    const files = Array.from({ length: 11 }, (_, i) => `f${i}`);
    const tooMany = VerificationRequest.create({
      id: 'v3',
      organizationId: ORG,
      documentFileIds: files,
      requestedBy: USER,
      now: NOW,
    });
    expect(tooMany.ok).toBe(false);
  });

  it('is decided once', () => {
    const r = VerificationRequest.create({
      id: 'v1',
      organizationId: ORG,
      documentFileIds: [FILE],
      notes: 'GST cert',
      requestedBy: USER,
      now: NOW,
    });
    if (!r.ok) throw new Error('setup');
    expect(r.value.decide('rejected', ADMIN, NOW, 'blurry').ok).toBe(true);
    expect(r.value.props).toMatchObject({
      status: 'rejected',
      decidedBy: ADMIN,
      reason: 'blurry',
      notes: 'GST cert',
    });
    expect(r.value.decide('approved', ADMIN, NOW, null).ok).toBe(false);
    expect(VerificationRequest.rehydrate(r.value.props).status).toBe('rejected');
  });
});

describe('ClosureRequest', () => {
  it('schedules after the grace period, completes with an export and cancels', () => {
    const req = ClosureRequest.create({
      id: 'c1',
      organizationId: ORG,
      requestedBy: USER,
      now: NOW,
    });
    expect(req.status).toBe('pending');
    expect(req.props.scheduledFor.getTime()).toBe(NOW.getTime() + CLOSURE_GRACE_DAYS * 86_400_000);
    expect(req.complete(FILE, NOW).ok).toBe(true);
    expect(req.props).toMatchObject({ status: 'completed', exportFileId: FILE, completedAt: NOW });
    expect(req.cancel().ok).toBe(false);
    const other = ClosureRequest.create({
      id: 'c2',
      organizationId: ORG,
      requestedBy: USER,
      now: NOW,
      graceDays: 1,
    });
    expect(other.props.scheduledFor.toISOString()).toBe('2026-04-02T09:00:00.000Z');
    expect(other.cancel().ok).toBe(true);
    expect(ClosureRequest.rehydrate(other.props).status).toBe('cancelled');
  });
});
