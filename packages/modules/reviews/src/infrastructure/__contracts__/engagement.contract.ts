import { expect, it } from 'vitest';
import { Reply } from '../../domain/reply';
import { type BundleFactory, postedBy, stored } from './fixtures';

/** Liskov check for `ReplyRepository`: one reply per review, versioned, never on removed reviews. */
export function replyRepositoryContract(factory: BundleFactory): void {
  it('creates one reply per review and edits it at its version', async () => {
    const bundle = await factory();
    const review = await stored(bundle, postedBy(bundle, bundle.author, 3));
    const created = Reply.create({
      reviewId: review.id,
      organizationId: bundle.organizationId,
      body: 'Thanks for the feedback',
      by: bundle.manager,
      at: bundle.now,
    });
    if (!created.ok) throw new Error(created.error.toString());
    const saved = await bundle.replies.save(created.value, null);
    expect(saved.ok && saved.value.props).toMatchObject({
      body: 'Thanks for the feedback',
      version: 1,
    });
    const duplicate = await bundle.replies.save(created.value, null);
    expect(!duplicate.ok && duplicate.error.code).toBe('CONFLICT');
    const found = await bundle.replies.findByReview(review.id);
    if (!found.ok || found.value === null) throw new Error('reply missing');
    expect(found.value.edit('Updated answer', bundle.manager, bundle.now).ok).toBe(true);
    const edited = await bundle.replies.save(found.value, 1);
    expect(edited.ok && edited.value.props).toMatchObject({ body: 'Updated answer', version: 2 });
    const stale = await bundle.replies.save(found.value, 1);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
  });

  it('refuses replies to removed reviews', async () => {
    const bundle = await factory();
    const review = await stored(bundle, postedBy(bundle, bundle.author, 3));
    review.removeByAuthor(bundle.author, bundle.now);
    await bundle.reviews.saveAuthorRemoval(review);
    const reply = Reply.create({
      reviewId: review.id,
      organizationId: bundle.organizationId,
      body: 'Too late',
      by: bundle.manager,
      at: bundle.now,
    });
    if (!reply.ok) throw new Error(reply.error.toString());
    const result = await bundle.replies.save(reply.value, null);
    expect(!result.ok && result.error.code).toBe('REVIEW_REMOVED');
  });
}

/** Liskov check for `HelpfulVoteRepository`: idempotent marks, the count equals the marks. */
export function helpfulVoteRepositoryContract(factory: BundleFactory): void {
  it('adds and withdraws marks idempotently without touching the review version', async () => {
    const bundle = await factory();
    const review = await stored(bundle, postedBy(bundle, bundle.author, 5));
    expect(await bundle.votes.cast(review.id, bundle.otherAuthor, true)).toEqual({
      ok: true,
      value: { reviewId: review.id, helpfulCount: 1, voted: true },
    });
    const twice = await bundle.votes.cast(review.id, bundle.otherAuthor, true);
    expect(twice.ok && twice.value.helpfulCount).toBe(1);
    const withdrawn = await bundle.votes.cast(review.id, bundle.otherAuthor, false);
    expect(withdrawn.ok && withdrawn.value).toMatchObject({ helpfulCount: 0, voted: false });
    const found = await bundle.reviews.findById(review.id);
    expect(found.ok && found.value?.props).toMatchObject({ helpfulCount: 0, version: 1 });
  });

  it("refuses marks on the voter's own review and on hidden reviews", async () => {
    const bundle = await factory();
    const review = await stored(bundle, postedBy(bundle, bundle.author, 5));
    const own = await bundle.votes.cast(review.id, bundle.author, true);
    expect(!own.ok && own.error.code).toBe('REVIEW_OWN_VOTE');
    review.moderate('hidden', null, bundle.manager, bundle.now);
    await bundle.reviews.saveModeration(review);
    const hidden = await bundle.votes.cast(review.id, bundle.otherAuthor, true);
    expect(!hidden.ok && hidden.error.code).toBe('REVIEW_NOT_VISIBLE');
  });
}
