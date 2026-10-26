import {
  CommonErrors,
  FixedClock,
  MemoryLogger,
  createActorContext,
  err,
  ok,
} from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import {
  decideCase,
  isReportRateLimited,
  moderationEvents,
  reviewModerationAction,
  validateDecision,
  validateReport,
  type ModerationCase,
} from './moderation';
import { ModerationActionRegistry, type ModerationActionRequest } from './moderation-registry';

const ORG = WELL_KNOWN.organizationA;
const ADMIN = WELL_KNOWN.ownerB;
const REVIEW = '0f0f0f0f-0000-4000-8000-000000000001';
const AT = new Date('2026-06-01T12:00:00.000Z');

function openCase(overrides: Partial<ModerationCase> = {}): ModerationCase {
  return {
    id: '1a1a1a1a-0000-4000-8000-000000000001',
    subjectType: 'review',
    subjectId: REVIEW,
    organizationId: ORG,
    reporterUserId: WELL_KNOWN.ownerA,
    reason: 'offensive',
    details: null,
    status: 'open',
    decision: null,
    decisionNote: null,
    decidedBy: null,
    decidedAt: null,
    createdAt: new Date('2026-06-01T00:00:00.000Z'),
    openReportsForSubject: 2,
    ...overrides,
  };
}

describe('validateReport', () => {
  it('normalises the subject id and details', () => {
    const report = validateReport({
      subjectType: 'review',
      subjectId: REVIEW.toUpperCase(),
      organizationId: ORG,
      reporterUserId: WELL_KNOWN.ownerA,
      reason: 'spam',
      details: '   ',
    });
    expect(report).toEqual({
      ok: true,
      value: {
        subjectType: 'review',
        subjectId: REVIEW,
        organizationId: ORG,
        reporterUserId: WELL_KNOWN.ownerA,
        reason: 'spam',
        details: null,
      },
    });
  });

  it('refuses non-UUID subjects, foreign business subjects and long details', () => {
    const base = {
      subjectType: 'review' as const,
      subjectId: REVIEW,
      organizationId: ORG,
      reporterUserId: WELL_KNOWN.ownerA,
      reason: 'spam' as const,
    };
    const results = [
      validateReport({ ...base, subjectId: 'review-1' }),
      validateReport({ ...base, subjectType: 'business', subjectId: WELL_KNOWN.organizationB }),
      validateReport({ ...base, details: 'x'.repeat(2001) }),
    ];
    expect(results.map((r) => (r.ok ? 'ok' : r.error.code))).toEqual(
      Array(3).fill('VALIDATION_FAILED'),
    );
    expect(validateReport({ ...base, subjectType: 'business', subjectId: ORG }).ok).toBe(true);
  });

  it('rate limits at the configured number of reports per hour', () => {
    expect(isReportRateLimited(9, 10)).toBe(false);
    expect(isReportRateLimited(10, 10)).toBe(true);
  });
});

describe('validateDecision', () => {
  it('requires an action and a note to action a case', () => {
    expect(validateDecision({ outcome: 'actioned', note: 'Abusive' }).ok).toBe(false);
    const noNote = validateDecision({ outcome: 'actioned', action: 'hide', note: '' });
    expect(noNote.ok || noNote.error.code).toBe('ADMIN_REASON_REQUIRED');
    expect(validateDecision({ outcome: 'actioned', action: 'remove', note: ' Abusive ' })).toEqual({
      ok: true,
      value: { outcome: 'actioned', action: 'remove', note: 'Abusive' },
    });
  });

  it('dismisses without an action, with an optional note', () => {
    expect(validateDecision({ outcome: 'dismissed', action: 'hide' }).ok).toBe(false);
    expect(validateDecision({ outcome: 'dismissed' })).toEqual({
      ok: true,
      value: { outcome: 'dismissed', action: null, note: null },
    });
  });
});

describe('decideCase and moderation events', () => {
  it('closes an open case and maps review decisions to ReviewModerated', () => {
    const decision = { outcome: 'actioned' as const, action: 'hide' as const, note: 'Abusive' };
    const decided = decideCase(openCase(), decision, ADMIN, AT);
    expect(decided.ok).toBe(true);
    if (!decided.ok) return;
    expect(decided.value).toMatchObject({
      status: 'actioned',
      decision: 'hide',
      decisionNote: 'Abusive',
      decidedBy: ADMIN,
      decidedAt: AT,
    });
    expect(moderationEvents(decided.value, decision, ADMIN)).toEqual([
      {
        name: 'ReviewModerated',
        payload: {
          organizationId: ORG,
          reviewId: REVIEW,
          action: 'hidden',
          reason: 'Abusive',
          moderatedBy: ADMIN,
        },
      },
    ]);
  });

  it('maps dismissals to approved and removals to removed', () => {
    expect(reviewModerationAction({ outcome: 'dismissed', action: null, note: null })).toBe(
      'approved',
    );
    expect(reviewModerationAction({ outcome: 'actioned', action: 'remove', note: 'x' })).toBe(
      'removed',
    );
  });

  it('publishes nothing for other subject types and refuses decided cases', () => {
    const listing = openCase({ subjectType: 'listing' });
    const decision = { outcome: 'dismissed' as const, action: null, note: null };
    expect(moderationEvents(listing, decision, ADMIN)).toEqual([]);
    const again = decideCase(openCase({ status: 'dismissed' }), decision, ADMIN, AT);
    expect(again.ok || again.error.code).toBe('ADMIN_MODERATION_ALREADY_DECIDED');
  });
});

describe('ModerationActionRegistry', () => {
  const ctx = createActorContext({
    actorId: ADMIN,
    isPlatformAdmin: true,
    clock: new FixedClock(),
    logger: new MemoryLogger(),
  });
  const request: ModerationActionRequest = {
    caseId: 'c1',
    subjectType: 'listing',
    subjectId: REVIEW,
    organizationId: ORG,
    outcome: 'actioned',
    action: 'hide',
    note: 'Counterfeit',
    decidedBy: ADMIN,
    decidedAt: AT,
  };

  it('dispatches to the handler registered for the subject type', async () => {
    const applied: ModerationActionRequest[] = [];
    const registry = new ModerationActionRegistry([
      {
        subjectType: 'listing',
        apply: (r) => {
          applied.push(r);
          return Promise.resolve(ok());
        },
      },
    ]);
    expect(registry.has('listing')).toBe(true);
    expect(registry.has('campaign')).toBe(false);
    expect(await registry.dispatch(request, ctx)).toEqual({ ok: true, value: { handled: true } });
    expect(applied).toEqual([request]);
    expect(await registry.dispatch({ ...request, subjectType: 'campaign' }, ctx)).toEqual({
      ok: true,
      value: { handled: false },
    });
    expect(registry.subjectTypes).toEqual(['listing']);
  });

  it('wraps handler failures and refuses double registration', async () => {
    const registry = new ModerationActionRegistry();
    registry.register({
      subjectType: 'listing',
      apply: () => Promise.resolve(err(CommonErrors.NotFound())),
    });
    const failed = await registry.dispatch(request, ctx);
    expect(failed.ok).toBe(false);
    if (failed.ok) return;
    expect(failed.error.code).toBe('ADMIN_MODERATION_ACTION_FAILED');
    expect(failed.error.details).toMatchObject({ cause: 'NOT_FOUND', subjectType: 'listing' });
    expect(() =>
      registry.register({ subjectType: 'listing', apply: () => Promise.resolve(ok()) }),
    ).toThrow(/already registered/);
  });
});
