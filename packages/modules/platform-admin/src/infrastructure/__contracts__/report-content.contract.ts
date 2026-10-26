import { type ContractSuite } from '@pravah/testing';
import { type ActorContext, type OrganizationId, type UserId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type ReportContent } from '../../application/moderation/report-content';

export interface ReportContentFixture {
  readonly reportContent: ReportContent;
  /** A business the reported content belongs to. */
  readonly organizationId: OrganizationId;
  /** Two signed-in users who may report. */
  readonly reporters: readonly [UserId, UserId];
  /** The context of a signed-in user (or anonymous for `null`). */
  ctx(userId: UserId | null): ActorContext;
}

const REVIEW = '0f0f0f0f-0000-4000-8000-000000000001';

/** Behaviour every `ReportContent` shares (reviews files review reports through it). */
export const reportContentContract: ContractSuite<ReportContentFixture> = (factory) => {
  it('files an open report with the signed-in user as the reporter', async () => {
    const f = await factory();
    const [alice] = f.reporters;
    const filed = await f.reportContent.execute(
      {
        subjectType: 'review',
        subjectId: REVIEW,
        organizationId: f.organizationId,
        reason: 'offensive',
        details: 'Abusive words',
      },
      f.ctx(alice),
    );
    expect(filed.ok && filed.value).toMatchObject({
      subjectType: 'review',
      subjectId: REVIEW,
      organizationId: f.organizationId,
      reporterUserId: alice,
      reason: 'offensive',
      details: 'Abusive words',
      status: 'open',
      decision: null,
    });
  });

  it('allows one open report per reporter and subject, and counts reports per subject', async () => {
    const f = await factory();
    const [alice, bob] = f.reporters;
    const input = {
      subjectType: 'review' as const,
      subjectId: REVIEW,
      organizationId: f.organizationId,
      reason: 'spam' as const,
    };
    expect((await f.reportContent.execute(input, f.ctx(alice))).ok).toBe(true);
    const duplicate = await f.reportContent.execute(input, f.ctx(alice));
    expect(duplicate.ok || duplicate.error.code).toBe('ADMIN_REPORT_DUPLICATE');
    const second = await f.reportContent.execute(input, f.ctx(bob));
    expect(second.ok && second.value.openReportsForSubject).toBe(2);
  });

  it('refuses anonymous reporters and malformed reports', async () => {
    const f = await factory();
    const anonymous = await f.reportContent.execute(
      {
        subjectType: 'review',
        subjectId: REVIEW,
        organizationId: f.organizationId,
        reason: 'spam',
      },
      f.ctx(null),
    );
    expect(anonymous.ok || anonymous.error.code).toBe('UNAUTHENTICATED');
    const malformed = await f.reportContent.execute(
      {
        subjectType: 'review',
        subjectId: 'review-1',
        organizationId: f.organizationId,
        reason: 'spam',
      },
      f.ctx(f.reporters[0]),
    );
    expect(malformed.ok || malformed.error.code).toBe('VALIDATION_FAILED');
  });
};
