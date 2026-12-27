import { expect, it } from 'vitest';
import { type BundleFactory, postedBy, stored } from './fixtures';

/** Liskov check for `ReviewRepository`: every adapter behaves like the in-memory one. */
export function reviewRepositoryContract(factory: BundleFactory): void {
  it('stores a posted review and reads it back by id and by author and subject', async () => {
    const bundle = await factory();
    const created = await stored(bundle, postedBy(bundle, bundle.author, 4));
    expect(created.props).toMatchObject({
      organizationId: bundle.organizationId,
      subjectType: bundle.subject.subjectType,
      subjectId: bundle.subject.subjectId,
      userId: bundle.author,
      rating: 4,
      status: 'visible',
      version: 1,
      helpfulCount: 0,
    });
    const byId = await bundle.reviews.findById(created.id);
    expect(byId.ok && byId.value?.props).toMatchObject({ id: created.id, rating: 4 });
    const live = await bundle.reviews.findLiveByAuthor(bundle.author, bundle.subject);
    expect(live.ok && live.value?.id).toBe(created.id);
    const none = await bundle.reviews.findLiveByAuthor(bundle.otherAuthor, bundle.subject);
    expect(none).toEqual({ ok: true, value: null });
  });

  it('refuses a second live review of the same subject by the same author, not by others', async () => {
    const bundle = await factory();
    await stored(bundle, postedBy(bundle, bundle.author, 4));
    const duplicate = await bundle.reviews.create(postedBy(bundle, bundle.author, 2));
    expect(!duplicate.ok && duplicate.error.code).toBe('REVIEW_ALREADY_EXISTS');
    expect((await bundle.reviews.create(postedBy(bundle, bundle.otherAuthor, 2))).ok).toBe(true);
    expect(
      (await bundle.reviews.create(postedBy(bundle, bundle.author, 2, bundle.otherSubject))).ok,
    ).toBe(true);
  });

  it('saves an edit at the expected version only', async () => {
    const bundle = await factory();
    const review = await stored(bundle, postedBy(bundle, bundle.author, 4));
    const at = new Date(bundle.now.getTime() + 60_000);
    expect(review.edit({ rating: 2, body: 'Changed my mind' }, at).ok).toBe(true);
    const saved = await bundle.reviews.saveEdit(review, 1);
    expect(saved.ok && saved.value.props).toMatchObject({
      rating: 2,
      body: 'Changed my mind',
      version: 2,
    });
    expect(saved.ok && saved.value.props.editHistory).toHaveLength(1);
    expect(saved.ok && saved.value.props.editHistory[0]).toMatchObject({
      rating: 4,
      title: 'Rated 4',
    });
    const stale = await bundle.reviews.saveEdit(review, 1);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
  });

  it("stores the author's removal and frees the subject for a new review", async () => {
    const bundle = await factory();
    const review = await stored(bundle, postedBy(bundle, bundle.author, 3));
    expect(review.removeByAuthor(bundle.author, bundle.now).ok).toBe(true);
    const removed = await bundle.reviews.saveAuthorRemoval(review);
    expect(removed.ok && removed.value.props).toMatchObject({
      status: 'removed',
      removedReason: 'author',
    });
    const live = await bundle.reviews.findLiveByAuthor(bundle.author, bundle.subject);
    expect(live).toEqual({ ok: true, value: null });
    expect((await bundle.reviews.create(postedBy(bundle, bundle.author, 5))).ok).toBe(true);
  });

  it('stores moderation outcomes', async () => {
    const bundle = await factory();
    const review = await stored(bundle, postedBy(bundle, bundle.author, 1));
    review.moderate('hidden', 'abusive', bundle.manager, bundle.now);
    const hidden = await bundle.reviews.saveModeration(review);
    expect(hidden.ok && hidden.value.props).toMatchObject({
      status: 'hidden',
      moderationReason: 'abusive',
    });
    review.moderate('removed', 'spam', bundle.manager, bundle.now);
    const removed = await bundle.reviews.saveModeration(review);
    expect(removed.ok && removed.value.props).toMatchObject({
      status: 'removed',
      removedReason: 'moderation',
    });
  });

  it("moves merged customers' reviews to the survivor, idempotently", async () => {
    const bundle = await factory();
    const review = await stored(
      bundle,
      postedBy(bundle, bundle.author, 4, bundle.subject, bundle.loser),
    );
    const moved = await bundle.reviews.reassignCustomers(bundle.organizationId, bundle.survivor, [
      bundle.loser,
    ]);
    expect(moved).toEqual({ ok: true, value: 1 });
    const again = await bundle.reviews.reassignCustomers(bundle.organizationId, bundle.survivor, [
      bundle.loser,
    ]);
    expect(again).toEqual({ ok: true, value: 0 });
    const found = await bundle.reviews.findById(review.id);
    expect(found.ok && found.value?.props.customerId).toBe(bundle.survivor);
  });
}
