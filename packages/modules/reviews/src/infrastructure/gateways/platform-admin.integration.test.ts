import { REPORT_REASONS, createInMemoryPlatformAdmin } from '@pravah/platform-admin';
import { createActorContext } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { createReviewsModule } from '../../application/module';
import { REVIEW_REPORT_REASONS } from '../../domain/engagement-rules';
import { createReviewsTestKit } from '../test-kit';
import { PlatformAdminReviewReporter } from './platform-admin-reporter';

describe('reviews with platform-admin (in memory)', () => {
  it('offers exactly the report reasons platform-admin accepts', () => {
    expect([...REVIEW_REPORT_REASONS]).toEqual([...REPORT_REASONS]);
  });

  it("files a report as a moderation case and applies the admin's decision through ReviewModerated", async () => {
    const kit = createReviewsTestKit();
    const admin = createInMemoryPlatformAdmin({ clock: kit.clock, publisher: kit.bus });
    const reviews = createReviewsModule({
      ...kit.deps,
      reporter: new PlatformAdminReviewReporter(admin.module.ports.reportContent),
    });
    kit.subscribe(reviews.handlers);
    const business = kit.seedBusiness();
    admin.kit.business({ id: business.organizationId, slug: 'chai-point' });
    const author = kit.newReviewer('Meera Iyer');
    const visitor = kit.newReviewer('Arjun Rao');
    const review = await kit.post(author, {
      subjectType: 'business',
      subjectId: business.organizationId,
      rating: 1,
      body: 'Abusive words here',
    });

    const filed = await reviews.useCases.reportReview.execute(
      { reviewId: review.id, reason: 'offensive', details: 'insults the staff' },
      kit.customerContext(visitor),
    );
    if (!filed.ok) throw new Error(filed.error.toString());
    const again = await reviews.useCases.reportReview.execute(
      { reviewId: review.id, reason: 'spam' },
      kit.customerContext(visitor),
    );
    expect(!again.ok && again.error.code).toBe('ADMIN_REPORT_DUPLICATE');

    const adminId = admin.kit.admin();
    const decided = await admin.module.useCases.decideModeration.execute(
      { caseId: filed.value.caseId, outcome: 'actioned', action: 'hide', note: 'Abusive language' },
      createActorContext({
        actorId: adminId,
        isPlatformAdmin: true,
        clock: kit.clock,
        logger: kit.logger,
      }),
    );
    expect(decided.ok).toBe(true);
    expect(kit.bus.ofName('ReviewModerated')[0]?.payload).toMatchObject({
      reviewId: review.id,
      action: 'hidden',
      reason: 'Abusive language',
    });
    expect(kit.store.reviews.get(review.id)).toMatchObject({
      status: 'hidden',
      moderationReason: 'Abusive language',
      moderatedBy: adminId,
    });
    const aggregate = await reviews.queries.getAggregate.execute({
      subjectType: 'business',
      subjectId: business.organizationId,
    });
    expect(aggregate.ok && aggregate.value.count).toBe(0);
  });
});
