import { describe, expect, it } from 'vitest';
import { createReviewsTestKit } from '../infrastructure/test-kit';

async function setup() {
  const kit = createReviewsTestKit();
  const business = kit.seedBusiness();
  const reviewer = kit.newReviewer('Ravi Kumar');
  const ctx = kit.customerContext(reviewer);
  const review = await kit.post(reviewer, {
    subjectType: 'business',
    subjectId: business.organizationId,
    rating: 4,
    body: 'Good filter coffee.',
  });
  kit.bus.clear();
  return { kit, business, reviewer, ctx, review };
}

describe('EditReview', () => {
  it('edits within the window, keeps history, bumps the version and refreshes the rating', async () => {
    const { kit, ctx, review } = await setup();
    kit.clock.advanceDays(10);
    const edited = await kit.module.useCases.editReview.execute(
      { reviewId: review.id, expectedVersion: 1, rating: 2, body: 'Cold this time.' },
      ctx,
    );
    expect(edited.ok && edited.value).toMatchObject({
      rating: 2,
      body: 'Cold this time.',
      version: 2,
      editedAt: '2026-04-11T09:00:00.000Z',
      editsRemaining: 9,
      editHistory: [
        {
          rating: 4,
          title: null,
          body: 'Good filter coffee.',
          photoFileIds: [],
          replacedAt: '2026-04-11T09:00:00.000Z',
        },
      ],
    });
    expect(kit.bus.ofName('RatingAggregateChanged')[0]?.payload).toMatchObject({
      count: 1,
      average: 2,
    });
  });

  it('closes the edit window 30 days after posting (FixedClock)', async () => {
    const { kit, ctx, review } = await setup();
    kit.clock.advanceDays(30);
    const lastDay = await kit.module.useCases.editReview.execute(
      { reviewId: review.id, expectedVersion: 1, rating: 5 },
      ctx,
    );
    expect(lastDay.ok).toBe(true);
    kit.clock.advance(1);
    const late = await kit.module.useCases.editReview.execute(
      { reviewId: review.id, expectedVersion: 2, rating: 3 },
      ctx,
    );
    expect(!late.ok && late.error.code).toBe('REVIEW_EDIT_WINDOW_CLOSED');
    const listed = await kit.module.queries.listMyReviews.execute({}, ctx);
    expect(listed.ok && listed.value.items[0]).toMatchObject({ canEdit: false, rating: 5 });
  });

  it('refuses a stale version, other users and missing reviews', async () => {
    const { kit, business, ctx, review } = await setup();
    const stale = await kit.module.useCases.editReview.execute(
      { reviewId: review.id, expectedVersion: 7, rating: 5 },
      ctx,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const stranger = await kit.module.useCases.editReview.execute(
      { reviewId: review.id, expectedVersion: 1, rating: 1 },
      kit.customerContext(business.ownerId),
    );
    expect(!stranger.ok && stranger.error.code).toBe('FORBIDDEN');
    const missing = await kit.module.useCases.editReview.execute(
      { reviewId: '0000aaaa-0000-4000-8000-0000000000ff', expectedVersion: 1, rating: 1 },
      ctx,
    );
    expect(!missing.ok && missing.error.code).toBe('REVIEW_NOT_FOUND');
    const empty = await kit.module.useCases.editReview.execute(
      { reviewId: review.id, expectedVersion: 1 },
      ctx,
    );
    expect(!empty.ok && empty.error.code).toBe('VALIDATION_FAILED');
  });

  it('treats an unchanged edit as a no-op and checks only newly added photos', async () => {
    const { kit, business, reviewer, ctx, review } = await setup();
    const same = await kit.module.useCases.editReview.execute(
      { reviewId: review.id, expectedVersion: 1, body: ' Good filter coffee. ' },
      ctx,
    );
    expect(same.ok && same.value.version).toBe(1);
    expect(kit.bus.published).toHaveLength(0);
    const theirs = kit.seedPhoto(business.ownerId);
    const refused = await kit.module.useCases.editReview.execute(
      { reviewId: review.id, expectedVersion: 1, photoFileIds: [theirs] },
      ctx,
    );
    expect(!refused.ok && refused.error.code).toBe('REVIEW_PHOTOS_NOT_USABLE');
    const mine = kit.seedPhoto(reviewer);
    const added = await kit.module.useCases.editReview.execute(
      { reviewId: review.id, expectedVersion: 1, photoFileIds: [mine] },
      ctx,
    );
    expect(added.ok && added.value).toMatchObject({ photoFileIds: [mine], version: 2 });
  });

  it('refuses edits while moderation keeps the review hidden', async () => {
    const { kit, ctx, review } = await setup();
    const stored = kit.store.reviews.get(review.id);
    if (stored === undefined) throw new Error('missing');
    kit.store.reviews.set(review.id, { ...stored, status: 'hidden' });
    const result = await kit.module.useCases.editReview.execute(
      { reviewId: review.id, expectedVersion: 1, rating: 5 },
      ctx,
    );
    expect(!result.ok && result.error.code).toBe('REVIEW_NOT_EDITABLE');
  });
});

describe('DeleteOwnReview', () => {
  it('removes the review from listings and the rating, idempotently', async () => {
    const { kit, business, ctx, review } = await setup();
    const deleted = await kit.module.useCases.deleteOwnReview.execute({ reviewId: review.id }, ctx);
    expect(deleted.ok).toBe(true);
    expect(kit.store.reviews.get(review.id)).toMatchObject({
      status: 'removed',
      removedReason: 'author',
      version: 2,
    });
    expect(kit.bus.ofName('RatingAggregateChanged')[0]?.payload).toMatchObject({
      count: 0,
      average: null,
    });
    const again = await kit.module.useCases.deleteOwnReview.execute({ reviewId: review.id }, ctx);
    expect(again.ok).toBe(true);
    expect(kit.store.reviews.get(review.id)?.version).toBe(2);
    const listed = await kit.module.queries.listReviewsForSubject.execute(
      { subjectType: 'business', subjectId: business.organizationId },
      kit.anonymousContext(),
    );
    expect(listed.ok && listed.value.items).toEqual([]);
    const mine = await kit.module.queries.listMyReviews.execute({}, ctx);
    expect(mine.ok && mine.value.items).toEqual([]);
  });

  it('only lets the author delete', async () => {
    const { kit, business, review } = await setup();
    const result = await kit.module.useCases.deleteOwnReview.execute(
      { reviewId: review.id },
      kit.customerContext(business.ownerId),
    );
    expect(!result.ok && result.error.code).toBe('FORBIDDEN');
    const missing = await kit.module.useCases.deleteOwnReview.execute(
      { reviewId: '0000aaaa-0000-4000-8000-0000000000ff' },
      kit.customerContext(business.ownerId),
    );
    expect(!missing.ok && missing.error.code).toBe('REVIEW_NOT_FOUND');
  });
});
