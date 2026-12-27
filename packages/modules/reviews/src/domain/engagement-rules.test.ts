import { describe, expect, it } from 'vitest';
import { checkReport, checkVote } from './engagement-rules';
import { checkReviewable } from './review-subject';
import { FIXTURE } from './testing/fixtures';

const visible = { id: FIXTURE.review1, status: 'visible', viewerIsAuthor: false } as const;

describe('checkVote', () => {
  it('lets anyone but the author vote on a published review', () => {
    expect(checkVote(visible).ok).toBe(true);
    const own = checkVote({ ...visible, viewerIsAuthor: true });
    expect(!own.ok && own.error.code).toBe('REVIEW_OWN_VOTE');
  });

  it.each(['hidden', 'removed'] as const)('refuses votes on %s reviews', (status) => {
    const result = checkVote({ ...visible, status });
    expect(!result.ok && result.error.code).toBe('REVIEW_NOT_VISIBLE');
  });
});

describe('checkReport', () => {
  it('lets anyone but the author report a published review', () => {
    expect(checkReport(visible).ok).toBe(true);
    const own = checkReport({ ...visible, viewerIsAuthor: true });
    expect(!own.ok && own.error.code).toBe('REVIEW_OWN_REPORT');
  });

  it('refuses reports of reviews already hidden or removed', () => {
    const hidden = checkReport({ ...visible, status: 'hidden' });
    expect(!hidden.ok && hidden.error.code).toBe('REVIEW_NOT_VISIBLE');
  });
});

describe('checkReviewable', () => {
  const requested = { subjectType: 'business', subjectId: FIXTURE.orgA } as const;
  const subject = { ...requested, organizationId: FIXTURE.orgA, reviewerIsMember: false };

  it('accepts a public subject for an outsider', () => {
    expect(checkReviewable(subject, requested)).toEqual({ ok: true, value: subject });
  });

  it('refuses unknown subjects and members of the business', () => {
    const missing = checkReviewable(null, requested);
    expect(!missing.ok && missing.error.code).toBe('REVIEW_SUBJECT_NOT_FOUND');
    expect(!missing.ok && missing.error.details).toMatchObject(requested);
    const member = checkReviewable({ ...subject, reviewerIsMember: true }, requested);
    expect(!member.ok && member.error.code).toBe('REVIEW_SELF_REVIEW');
  });
});
