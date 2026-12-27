import { describe, expect, it } from 'vitest';
import { PERMISSION_REVIEW_REPLY } from './access';
import { createReviewsTestKit } from '../infrastructure/test-kit';

/** Five reviews of one business, posted a minute apart, with votes on two of them. */
async function seeded() {
  const kit = createReviewsTestKit();
  const business = kit.seedBusiness();
  const ratings = [5, 1, 4, 1, 3];
  const names = ['Priya Mehta', 'Rahul Sharma', 'Anil', 'Sana Shaikh', 'Dev Patel'];
  const ids: string[] = [];
  for (const [i, rating] of ratings.entries()) {
    const author = kit.newReviewer(names[i]);
    const posted = await kit.post(author, {
      subjectType: 'business',
      subjectId: business.organizationId,
      rating,
    });
    ids.push(posted.id);
    kit.clock.advance(60_000);
  }
  for (const [reviewIndex, voters] of [
    [2, 2],
    [3, 1],
  ] as const) {
    for (let v = 0; v < voters; v += 1) {
      const voter = kit.newReviewer('Voter Person');
      await kit.module.useCases.voteHelpful.execute(
        { reviewId: ids[reviewIndex] ?? '' },
        kit.customerContext(voter),
      );
    }
  }
  return { kit, business, ids };
}

describe('ListReviewsForSubject', () => {
  it.each([
    ['recent', [4, 3, 2, 1, 0]],
    ['highest', [0, 2, 4, 3, 1]],
    ['lowest', [3, 1, 4, 2, 0]],
    ['most_helpful', [2, 3, 4, 1, 0]],
  ] as const)('orders by %s', async (sort, order) => {
    const { kit, business, ids } = await seeded();
    const page = await kit.module.queries.listReviewsForSubject.execute(
      { subjectType: 'business', subjectId: business.organizationId, sort },
      kit.anonymousContext(),
    );
    expect(page.ok && page.value.items.map((r) => r.id)).toEqual(order.map((i) => ids[i]));
  });

  it('pages with a keyset cursor and refuses a cursor from another sort', async () => {
    const { kit, business, ids } = await seeded();
    const list = kit.module.queries.listReviewsForSubject;
    const subject = { subjectType: 'business', subjectId: business.organizationId } as const;
    const first = await list.execute(
      { ...subject, sort: 'highest', limit: 2 },
      kit.anonymousContext(),
    );
    if (!first.ok) throw new Error(first.error.toString());
    expect(first.value.items.map((r) => r.id)).toEqual([ids[0], ids[2]]);
    expect(first.value.nextCursor).not.toBeNull();
    const second = await list.execute(
      { ...subject, sort: 'highest', limit: 2, cursor: first.value.nextCursor },
      kit.anonymousContext(),
    );
    const third = await list.execute(
      { ...subject, sort: 'highest', limit: 2, cursor: second.ok ? second.value.nextCursor : null },
      kit.anonymousContext(),
    );
    expect(second.ok && second.value.items.map((r) => r.id)).toEqual([ids[4], ids[3]]);
    expect(third.ok && third.value).toEqual({
      items: [expect.objectContaining({ id: ids[1] })],
      nextCursor: null,
    });
    const mixed = await list.execute(
      { ...subject, sort: 'recent', cursor: first.value.nextCursor },
      kit.anonymousContext(),
    );
    expect(!mixed.ok && mixed.error.code).toBe('REVIEW_CURSOR_INVALID');
  });

  it('masks names, hides non-public reviews and businesses, and flags nothing for anonymous callers', async () => {
    const { kit, business, ids } = await seeded();
    const list = kit.module.queries.listReviewsForSubject;
    const subject = { subjectType: 'business', subjectId: business.organizationId } as const;
    const page = await list.execute(subject, kit.anonymousContext());
    expect(page.ok && page.value.items.map((r) => r.authorName)).toEqual([
      'Dev P.',
      'Sana S.',
      'Anil',
      'Rahul S.',
      'Priya M.',
    ]);
    expect(page.ok && page.value.items.every((r) => !r.viewerIsAuthor && !r.viewerHasVoted)).toBe(
      true,
    );
    const hiddenId = ids[0] ?? '';
    const stored = kit.store.reviews.get(hiddenId);
    if (stored === undefined) throw new Error('missing');
    kit.store.reviews.set(hiddenId, { ...stored, status: 'hidden' });
    kit.store.registerReviewer(kit.store.reviews.get(ids[1] ?? '')?.userId ?? '', 'Rahul Sharma', {
      deleted: true,
    });
    const filtered = await list.execute(subject, kit.anonymousContext());
    expect(filtered.ok && filtered.value.items.map((r) => r.id)).not.toContain(hiddenId);
    expect(filtered.ok && filtered.value.items.find((r) => r.id === ids[1])?.authorName).toBeNull();
    const business2 = kit.store.businesses.get(business.organizationId);
    if (business2 !== undefined) business2.active = false;
    const suspended = await list.execute(subject, kit.anonymousContext());
    expect(suspended.ok && suspended.value.items).toEqual([]);
  });
});

describe('aggregates', () => {
  it('reads the cached rating, and an empty aggregate before the first review', async () => {
    const { kit, business } = await seeded();
    const aggregate = await kit.module.queries.getAggregate.execute({
      subjectType: 'business',
      subjectId: business.organizationId,
    });
    if (!aggregate.ok) throw new Error(aggregate.error.toString());
    const { updatedAt, ...numbers } = aggregate.value;
    expect(numbers).toEqual({
      subjectType: 'business',
      subjectId: business.organizationId,
      organizationId: business.organizationId,
      count: 5,
      average: 2.8,
      histogram: { '1': 2, '2': 0, '3': 1, '4': 1, '5': 1 },
    });
    expect(updatedAt).toBe(
      kit.store.aggregates.get(`business:${business.organizationId}`)?.updatedAt.toISOString(),
    );
    const productId = kit.seedProduct(business.organizationId);
    const empty = await kit.module.queries.getAggregate.execute({
      subjectType: 'product',
      subjectId: productId,
    });
    expect(empty.ok && empty.value).toMatchObject({
      count: 0,
      average: null,
      organizationId: null,
      updatedAt: null,
    });
  });

  it('reads many aggregates in the order asked', async () => {
    const { kit, business } = await seeded();
    const productId = kit.seedProduct(business.organizationId);
    const reviewer = kit.newReviewer();
    await kit.post(reviewer, { subjectType: 'product', subjectId: productId, rating: 5 });
    const other = kit.seedProduct(business.organizationId);
    const many = await kit.module.queries.getAggregates.execute({
      subjectType: 'product',
      subjectIds: [other, productId.toUpperCase(), other],
    });
    expect(many.ok && many.value.map((a) => [a.subjectId, a.count, a.average])).toEqual([
      [other, 0, null],
      [productId, 1, 5],
    ]);
  });
});

describe('ListMyReviews and GetMyReviewForSubject', () => {
  it("lists the author's reviews newest first, with moderation removals but not their own deletions", async () => {
    const kit = createReviewsTestKit();
    const author = kit.newReviewer('Neha Gupta');
    const ctx = kit.customerContext(author);
    const shops = [kit.seedBusiness(), kit.seedBusiness(), kit.seedBusiness()];
    const posted = [];
    for (const shop of shops) {
      posted.push(
        await kit.post(author, {
          subjectType: 'business',
          subjectId: shop.organizationId,
          rating: 3,
        }),
      );
      kit.clock.advance(1000);
    }
    const [kept, moderated, deleted] = posted;
    if (kept === undefined || moderated === undefined || deleted === undefined)
      throw new Error('setup');
    await kit.module.useCases.deleteOwnReview.execute({ reviewId: deleted.id }, ctx);
    const stored = kit.store.reviews.get(moderated.id);
    if (stored === undefined) throw new Error('missing');
    kit.store.reviews.set(moderated.id, {
      ...stored,
      status: 'removed',
      removedReason: 'moderation',
      moderationReason: 'spam',
    });
    const page = await kit.module.queries.listMyReviews.execute({ limit: 1 }, ctx);
    if (!page.ok) throw new Error(page.error.toString());
    expect(page.value.items.map((r) => [r.id, r.status, r.moderationReason])).toEqual([
      [moderated.id, 'removed', 'spam'],
    ]);
    const next = await kit.module.queries.listMyReviews.execute(
      { limit: 1, cursor: page.value.nextCursor },
      ctx,
    );
    expect(next.ok && next.value).toEqual({
      items: [expect.objectContaining({ id: kept.id, canEdit: true })],
      nextCursor: null,
    });
    const unauthenticated = await kit.module.queries.listMyReviews.execute(
      {},
      kit.anonymousContext(),
    );
    expect(!unauthenticated.ok && unauthenticated.error.code).toBe('UNAUTHENTICATED');
  });

  it("finds the author's live review of a subject", async () => {
    const kit = createReviewsTestKit();
    const shop = kit.seedBusiness();
    const author = kit.newReviewer();
    const ctx = kit.customerContext(author);
    const subject = { subjectType: 'business', subjectId: shop.organizationId } as const;
    expect(await kit.module.queries.getMyReviewForSubject.execute(subject, ctx)).toEqual({
      ok: true,
      value: null,
    });
    const posted = await kit.post(author, { ...subject, rating: 4 });
    const found = await kit.module.queries.getMyReviewForSubject.execute(subject, ctx);
    expect(found.ok && found.value).toMatchObject({
      id: posted.id,
      viewerIsAuthor: true,
      canEdit: true,
    });
  });
});

describe('ListOrganizationReviews', () => {
  it("lists every status of the business's own reviews for review.reply holders, with filters", async () => {
    const { kit, business, ids } = await seeded();
    const productId = kit.seedProduct(business.organizationId);
    const productReview = await kit.post(kit.newReviewer(), {
      subjectType: 'product',
      subjectId: productId,
      rating: 2,
    });
    const other = kit.seedBusiness();
    await kit.post(kit.newReviewer(), {
      subjectType: 'business',
      subjectId: other.organizationId,
      rating: 5,
    });
    const stored = kit.store.reviews.get(ids[0] ?? '');
    if (stored === undefined) throw new Error('missing');
    kit.store.reviews.set(stored.id, { ...stored, status: 'hidden' });
    const manager = kit.memberContext(business.organizationId, business.ownerId, [
      PERMISSION_REVIEW_REPLY,
    ]);
    const list = kit.module.queries.listOrganizationReviews;
    const all = await list.execute({}, manager);
    expect(all.ok && all.value.items).toHaveLength(6);
    expect(all.ok && all.value.items[0]).toMatchObject({
      id: productReview.id,
      customerId: null,
      reply: null,
    });
    const hidden = await list.execute({ status: 'hidden' }, manager);
    expect(hidden.ok && hidden.value.items.map((r) => r.id)).toEqual([ids[0]]);
    const products = await list.execute({ subjectType: 'product', subjectId: productId }, manager);
    expect(products.ok && products.value.items.map((r) => r.id)).toEqual([productReview.id]);
    const viewer = kit.memberContext(business.organizationId, business.ownerId, ['product.view']);
    const forbidden = await list.execute({}, viewer);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
  });
});
