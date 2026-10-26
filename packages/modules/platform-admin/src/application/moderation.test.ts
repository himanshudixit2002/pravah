import { EventDispatcher, InMemoryProcessedEventStore } from '@pravah/events';
import { CommonErrors, err, ok } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { type ModerationActionRequest } from '../domain/moderation-registry';
import { createPlatformAdminTestBed } from '../infrastructure/test-bed';

const REVIEW = '0f0f0f0f-0000-4000-8000-000000000001';
const LISTING = '0e0e0e0e-0000-4000-8000-000000000001';

function setup(handlerResult: 'ok' | 'fail' = 'ok') {
  const applied: ModerationActionRequest[] = [];
  const bed = createPlatformAdminTestBed({
    moderationHandlers: [
      {
        subjectType: 'listing',
        apply: (request) => {
          applied.push(request);
          return Promise.resolve(handlerResult === 'ok' ? ok() : err(CommonErrors.Unexpected()));
        },
      },
    ],
  });
  const shop = bed.kit.business({ slug: 'chai-point' });
  const alice = bed.kit.user({ displayName: 'Alice' });
  const bob = bed.kit.user({ displayName: 'Bob' });
  return { bed, shop, alice, bob, applied };
}

describe('ReportContent', () => {
  it('files a report as the signed-in user', async () => {
    const { bed, shop, alice } = setup();
    const filed = await bed.module.useCases.reportContent.execute(
      {
        subjectType: 'review',
        subjectId: REVIEW,
        organizationId: shop.id,
        reason: 'offensive',
        details: ' Slurs in the text ',
      },
      bed.userCtx(alice.id),
    );
    expect(filed.ok && filed.value).toMatchObject({
      subjectType: 'review',
      subjectId: REVIEW,
      reporterUserId: alice.id,
      status: 'open',
      details: 'Slurs in the text',
      openReportsForSubject: 1,
    });
  });

  it('refuses anonymous reporters, duplicates and unknown businesses', async () => {
    const { bed, shop, alice } = setup();
    const input = {
      subjectType: 'review' as const,
      subjectId: REVIEW,
      organizationId: shop.id,
      reason: 'spam' as const,
    };
    const anonymous = await bed.module.useCases.reportContent.execute(
      input,
      bed.userCtx(alice.id, { actorId: null }),
    );
    expect(anonymous.ok || anonymous.error.code).toBe('UNAUTHENTICATED');
    expect((await bed.module.useCases.reportContent.execute(input, bed.userCtx(alice.id))).ok).toBe(
      true,
    );
    const duplicate = await bed.module.useCases.reportContent.execute(input, bed.userCtx(alice.id));
    expect(duplicate.ok || duplicate.error.code).toBe('ADMIN_REPORT_DUPLICATE');
    const unknown = await bed.module.useCases.reportContent.execute(
      { ...input, organizationId: '00000000-0000-4000-8000-0000000000ff' },
      bed.userCtx(alice.id),
    );
    expect(unknown.ok || unknown.error.code).toBe('ADMIN_BUSINESS_NOT_FOUND');
  });

  it('rate limits reporters per hour using the platform setting', async () => {
    const { bed, shop, alice } = setup();
    await bed.module.useCases.updateGlobalSettings.execute(
      { changes: [{ field: 'reportRateLimitPerHour', value: 2, expectedVersion: 1 }] },
      bed.adminCtx(),
    );
    const report = (i: number) =>
      bed.module.useCases.reportContent.execute(
        {
          subjectType: 'listing',
          subjectId: `0e0e0e0e-0000-4000-8000-00000000000${i}`,
          organizationId: shop.id,
          reason: 'misleading',
        },
        bed.userCtx(alice.id),
      );
    expect((await report(1)).ok).toBe(true);
    expect((await report(2)).ok).toBe(true);
    const limited = await report(3);
    expect(limited.ok || limited.error.code).toBe('ADMIN_REPORT_RATE_LIMITED');
    bed.clock.advance(3_600_001);
    expect((await report(3)).ok).toBe(true);
  });
});

describe('moderation queue and decisions', () => {
  it('lists open reports oldest first with per-subject counts and lets reporters see their own', async () => {
    const { bed, shop, alice, bob } = setup();
    const a = await bed.module.useCases.reportContent.execute(
      { subjectType: 'review', subjectId: REVIEW, organizationId: shop.id, reason: 'spam' },
      bed.userCtx(alice.id),
    );
    bed.clock.advance(1000);
    await bed.module.useCases.reportContent.execute(
      { subjectType: 'review', subjectId: REVIEW, organizationId: shop.id, reason: 'offensive' },
      bed.userCtx(bob.id),
    );
    const queue = await bed.module.queries.listModerationQueue.execute(
      { subjectType: 'review' },
      bed.adminCtx(),
    );
    expect(
      queue.ok && queue.value.items.map((c) => [c.reporterUserId, c.openReportsForSubject]),
    ).toEqual([
      [alice.id, 2],
      [bob.id, 2],
    ]);
    const mine = await bed.module.queries.listMyReports.execute({}, bed.userCtx(alice.id));
    expect(mine.ok && mine.value.items.map((c) => c.id)).toEqual([a.ok ? a.value.id : '']);
    const denied = await bed.module.queries.listModerationQueue.execute({}, bed.userCtx(alice.id));
    expect(denied.ok || denied.error.code).toBe('FORBIDDEN');
  });

  it('decides every open report of a review together with one ReviewModerated and one audit entry', async () => {
    const { bed, shop, alice, bob } = setup();
    bed.bus.attach(
      new EventDispatcher(bed.audit.handlers, new InMemoryProcessedEventStore(), bed.logger),
    );
    const a = await bed.module.useCases.reportContent.execute(
      { subjectType: 'review', subjectId: REVIEW, organizationId: shop.id, reason: 'spam' },
      bed.userCtx(alice.id),
    );
    await bed.module.useCases.reportContent.execute(
      { subjectType: 'review', subjectId: REVIEW, organizationId: shop.id, reason: 'offensive' },
      bed.userCtx(bob.id),
    );
    const decided = await bed.module.useCases.decideModeration.execute(
      {
        caseId: a.ok ? a.value.id : '',
        outcome: 'actioned',
        action: 'remove',
        note: 'Hate speech',
      },
      bed.adminCtx(),
    );
    expect(decided.ok && decided.value).toMatchObject({
      case: {
        status: 'actioned',
        decision: 'remove',
        decisionNote: 'Hate speech',
        decidedBy: bed.adminId,
      },
      closedReports: 2,
      appliedByHandler: false,
    });
    const [event] = bed.bus.ofName('ReviewModerated');
    expect(event?.payload).toEqual({
      organizationId: shop.id,
      reviewId: REVIEW,
      action: 'removed',
      reason: 'Hate speech',
      moderatedBy: bed.adminId,
    });
    const entries = bed.audit.trail.entries.filter((e) => e.action === 'review.moderated');
    expect(entries).toHaveLength(1);
    expect(entries[0]?.eventId).toBe(event?.id);
    const open = await bed.module.queries.listModerationQueue.execute({}, bed.adminCtx());
    expect(open.ok && open.value.items).toHaveLength(0);
  });

  it('applies listing decisions through the registered handler before recording them', async () => {
    const { bed, shop, alice, applied } = setup();
    const filed = await bed.module.useCases.reportContent.execute(
      { subjectType: 'listing', subjectId: LISTING, organizationId: shop.id, reason: 'fraud' },
      bed.userCtx(alice.id),
    );
    const decided = await bed.module.useCases.decideModeration.execute(
      {
        caseId: filed.ok ? filed.value.id : '',
        outcome: 'actioned',
        action: 'hide',
        note: 'Counterfeit',
      },
      bed.adminCtx(),
    );
    expect(decided.ok && decided.value.appliedByHandler).toBe(true);
    expect(applied).toEqual([
      expect.objectContaining({
        subjectType: 'listing',
        subjectId: LISTING,
        action: 'hide',
        note: 'Counterfeit',
        decidedBy: bed.adminId,
      }),
    ]);
    expect(bed.bus.published).toHaveLength(0);
    expect(bed.audit.trail.entries.at(-1)).toMatchObject({
      action: 'moderation_case.decided',
      organizationId: shop.id,
    });
  });

  it('leaves the case open when the owning module fails, and refuses decided cases', async () => {
    const { bed, shop, alice } = setup('fail');
    const filed = await bed.module.useCases.reportContent.execute(
      { subjectType: 'listing', subjectId: LISTING, organizationId: shop.id, reason: 'fraud' },
      bed.userCtx(alice.id),
    );
    const caseId = filed.ok ? filed.value.id : '';
    const failed = await bed.module.useCases.decideModeration.execute(
      { caseId, outcome: 'actioned', action: 'hide', note: 'Counterfeit' },
      bed.adminCtx(),
    );
    expect(failed.ok || failed.error.code).toBe('ADMIN_MODERATION_ACTION_FAILED');
    expect(bed.db.moderationCases.get(caseId)?.status).toBe('open');
    const review = await bed.module.useCases.reportContent.execute(
      { subjectType: 'review', subjectId: REVIEW, organizationId: shop.id, reason: 'spam' },
      bed.userCtx(alice.id),
    );
    const reviewId = review.ok ? review.value.id : '';
    expect(
      (
        await bed.module.useCases.decideModeration.execute(
          { caseId: reviewId, outcome: 'dismissed' },
          bed.adminCtx(),
        )
      ).ok,
    ).toBe(true);
    expect(bed.bus.ofName('ReviewModerated')[0]?.payload.action).toBe('approved');
    const again = await bed.module.useCases.decideModeration.execute(
      { caseId: reviewId, outcome: 'dismissed' },
      bed.adminCtx(),
    );
    expect(again.ok || again.error.code).toBe('ADMIN_MODERATION_ALREADY_DECIDED');
    const invalid = await bed.module.useCases.decideModeration.execute(
      { caseId, outcome: 'actioned', note: 'No action' },
      bed.adminCtx(),
    );
    expect(invalid.ok || invalid.error.code).toBe('VALIDATION_FAILED');
  });
});
