import { describe, expect, it } from 'vitest';
import { PERMISSION_REVIEW_REPLY } from './access';
import { createReviewsTestKit } from '../infrastructure/test-kit';

async function setup() {
  const kit = createReviewsTestKit();
  const business = kit.seedBusiness();
  const author = kit.newReviewer('Meera Iyer');
  const visitor = kit.newReviewer('Arjun Rao');
  const review = await kit.post(author, {
    subjectType: 'business',
    subjectId: business.organizationId,
    rating: 2,
    body: 'Slow service.',
  });
  return { kit, business, author, visitor, review };
}

describe('ReplyToReview', () => {
  it('creates the business reply and edits it under its version', async () => {
    const { kit, business, review } = await setup();
    const reply = kit.module.useCases.replyToReview;
    const created = await reply.execute(
      { reviewId: review.id, body: 'Sorry, we were short-staffed.' },
      business.ownerCtx,
    );
    expect(created.ok && created.value).toMatchObject({
      reviewId: review.id,
      organizationId: business.organizationId,
      body: 'Sorry, we were short-staffed.',
      repliedBy: business.ownerId,
      version: 1,
      editedAt: null,
    });
    const twice = await reply.execute(
      { reviewId: review.id, body: 'Second reply' },
      business.ownerCtx,
    );
    expect(!twice.ok && twice.error.code).toBe('CONFLICT');
    kit.clock.advanceDays(1);
    const edited = await reply.execute(
      { reviewId: review.id, body: 'We have hired more staff.', expectedVersion: 1 },
      business.ownerCtx,
    );
    expect(edited.ok && edited.value).toMatchObject({
      version: 2,
      editedAt: '2026-04-02T09:00:00.000Z',
    });
    const stale = await reply.execute(
      { reviewId: review.id, body: 'Again', expectedVersion: 1 },
      business.ownerCtx,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const same = await reply.execute(
      { reviewId: review.id, body: 'We have hired more staff.', expectedVersion: 2 },
      business.ownerCtx,
    );
    expect(same.ok && same.value.version).toBe(2);
    const listed = await kit.module.queries.listReviewsForSubject.execute(
      { subjectType: 'business', subjectId: business.organizationId },
      kit.anonymousContext(),
    );
    expect(listed.ok && listed.value.items[0]?.reply).toMatchObject({
      body: 'We have hired more staff.',
    });
  });

  it("needs review.reply in the review's own business", async () => {
    const { kit, business, visitor, review } = await setup();
    const viewer = kit.memberContext(business.organizationId, visitor, ['product.view']);
    const forbidden = await kit.module.useCases.replyToReview.execute(
      { reviewId: review.id, body: 'Hi' },
      viewer,
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const other = kit.seedBusiness();
    const elsewhere = await kit.module.useCases.replyToReview.execute(
      { reviewId: review.id, body: 'Not ours' },
      kit.memberContext(other.organizationId, other.ownerId, [PERMISSION_REVIEW_REPLY]),
    );
    expect(!elsewhere.ok && elsewhere.error.code).toBe('REVIEW_NOT_FOUND');
    const customer = await kit.module.useCases.replyToReview.execute(
      { reviewId: review.id, body: 'Hi' },
      kit.customerContext(visitor),
    );
    expect(!customer.ok && customer.error.code).toBe('FORBIDDEN');
  });

  it('refuses replies to removed reviews', async () => {
    const { kit, business, author, review } = await setup();
    await kit.module.useCases.deleteOwnReview.execute(
      { reviewId: review.id },
      kit.customerContext(author),
    );
    const result = await kit.module.useCases.replyToReview.execute(
      { reviewId: review.id, body: 'Too late' },
      business.ownerCtx,
    );
    expect(!result.ok && result.error.code).toBe('REVIEW_REMOVED');
  });
});

describe('ReportReview', () => {
  it('files a moderation case for a visitor, once', async () => {
    const { kit, business, visitor, review } = await setup();
    const ctx = kit.customerContext(visitor);
    const filed = await kit.module.useCases.reportReview.execute(
      { reviewId: review.id, reason: 'offensive', details: '  rude words  ' },
      ctx,
    );
    expect(filed.ok && filed.value.reviewId).toBe(review.id);
    expect(kit.store.reports).toEqual([
      expect.objectContaining({
        reviewId: review.id,
        organizationId: business.organizationId,
        reporterUserId: visitor,
        reason: 'offensive',
        details: 'rude words',
      }),
    ]);
    const again = await kit.module.useCases.reportReview.execute(
      { reviewId: review.id, reason: 'spam' },
      ctx,
    );
    expect(!again.ok && again.error.code).toBe('DUPLICATE_REQUEST');
  });

  it('refuses the author, hidden reviews and unknown ids', async () => {
    const { kit, author, visitor, review } = await setup();
    const own = await kit.module.useCases.reportReview.execute(
      { reviewId: review.id, reason: 'spam' },
      kit.customerContext(author),
    );
    expect(!own.ok && own.error.code).toBe('REVIEW_OWN_REPORT');
    const stored = kit.store.reviews.get(review.id);
    if (stored === undefined) throw new Error('missing');
    kit.store.reviews.set(review.id, { ...stored, status: 'hidden' });
    const hidden = await kit.module.useCases.reportReview.execute(
      { reviewId: review.id, reason: 'spam' },
      kit.customerContext(visitor),
    );
    expect(!hidden.ok && hidden.error.code).toBe('REVIEW_NOT_FOUND');
    const ownHidden = await kit.module.useCases.reportReview.execute(
      { reviewId: review.id, reason: 'spam' },
      kit.customerContext(author),
    );
    expect(!ownHidden.ok && ownHidden.error.code).toBe('REVIEW_NOT_VISIBLE');
  });

  it('asks review.reply of a member reporting from their own business', async () => {
    const { kit, business, visitor, review } = await setup();
    const staff = kit.memberContext(business.organizationId, visitor, ['product.view']);
    const refused = await kit.module.useCases.reportReview.execute(
      { reviewId: review.id, reason: 'fraud' },
      staff,
    );
    expect(!refused.ok && refused.error.code).toBe('FORBIDDEN');
    const filed = await kit.module.useCases.reportReview.execute(
      { reviewId: review.id, reason: 'fraud' },
      business.ownerCtx,
    );
    expect(filed.ok).toBe(true);
  });
});

describe('VoteHelpful', () => {
  it('counts one vote per user, withdraws it and never bumps the review version', async () => {
    const { kit, business, visitor, review } = await setup();
    const vote = kit.module.useCases.voteHelpful;
    const ctx = kit.customerContext(visitor);
    expect(await vote.execute({ reviewId: review.id }, ctx)).toEqual({
      ok: true,
      value: { reviewId: review.id, helpfulCount: 1, voted: true },
    });
    expect((await vote.execute({ reviewId: review.id, helpful: true }, ctx)).ok).toBe(true);
    const second = kit.newReviewer('Kavya Nair');
    const counted = await vote.execute({ reviewId: review.id }, kit.customerContext(second));
    expect(counted.ok && counted.value.helpfulCount).toBe(2);
    const listed = await kit.module.queries.listReviewsForSubject.execute(
      { subjectType: 'business', subjectId: business.organizationId },
      ctx,
    );
    expect(listed.ok && listed.value.items[0]).toMatchObject({
      helpfulCount: 2,
      viewerHasVoted: true,
    });
    const withdrawn = await vote.execute({ reviewId: review.id, helpful: false }, ctx);
    expect(withdrawn.ok && withdrawn.value).toMatchObject({ helpfulCount: 1, voted: false });
    expect(kit.store.reviews.get(review.id)?.version).toBe(1);
  });

  it("refuses votes on one's own review and on reviews the voter cannot see", async () => {
    const { kit, author, visitor, review } = await setup();
    const own = await kit.module.useCases.voteHelpful.execute(
      { reviewId: review.id },
      kit.customerContext(author),
    );
    expect(!own.ok && own.error.code).toBe('REVIEW_OWN_VOTE');
    const missing = await kit.module.useCases.voteHelpful.execute(
      { reviewId: '0000aaaa-0000-4000-8000-0000000000ff' },
      kit.customerContext(visitor),
    );
    expect(!missing.ok && missing.error.code).toBe('REVIEW_NOT_FOUND');
    const anonymous = await kit.module.useCases.voteHelpful.execute(
      { reviewId: review.id },
      kit.anonymousContext(),
    );
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
  });
});
