import { describe, expect, it } from 'vitest';
import { createReviewsTestKit } from '../infrastructure/test-kit';

function setup() {
  const kit = createReviewsTestKit();
  const business = kit.seedBusiness();
  const productId = kit.seedProduct(business.organizationId);
  const reviewer = kit.newReviewer('Priya Mehta');
  const post = kit.module.useCases.postReview;
  return { kit, business, productId, reviewer, post, ctx: kit.customerContext(reviewer) };
}

describe('PostReview', () => {
  it('posts a visible business review with a masked author and emits ReviewPosted', async () => {
    const { kit, business, reviewer, post, ctx } = setup();
    const result = await post.execute(
      {
        subjectType: 'business',
        subjectId: business.organizationId,
        rating: 4,
        title: ' Great chai ',
      },
      ctx,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({
      organizationId: business.organizationId,
      subjectType: 'business',
      rating: 4,
      title: 'Great chai',
      body: null,
      status: 'visible',
      version: 1,
      verifiedPurchase: false,
      invoiceId: null,
      authorName: 'Priya M.',
      viewerIsAuthor: true,
      canEdit: true,
      editsRemaining: 10,
      editableUntil: '2026-05-01T09:00:00.000Z',
      postedAt: '2026-04-01T09:00:00.000Z',
    });
    const posted = kit.bus.ofName('ReviewPosted');
    expect(posted).toHaveLength(1);
    expect(posted[0]?.payload).toMatchObject({
      reviewId: result.value.id,
      userId: reviewer,
      customerId: null,
      rating: 4,
      verifiedPurchase: false,
    });
    expect(posted[0]?.organizationId).toBe(business.organizationId);
    expect(kit.bus.ofName('RatingAggregateChanged')[0]?.payload).toMatchObject({
      subjectType: 'business',
      subjectId: business.organizationId,
      count: 1,
      average: 4,
    });
  });

  it('refuses unknown, inactive and archived subjects', async () => {
    const { kit, business, post, ctx } = setup();
    const unknown = await post.execute(
      { subjectType: 'product', subjectId: '0000cccc-0000-4000-8000-0000000000ff', rating: 3 },
      ctx,
    );
    expect(!unknown.ok && unknown.error.code).toBe('REVIEW_SUBJECT_NOT_FOUND');
    const archived = kit.seedProduct(business.organizationId, { active: false });
    const onArchived = await post.execute(
      { subjectType: 'product', subjectId: archived, rating: 3 },
      ctx,
    );
    expect(!onArchived.ok && onArchived.error.code).toBe('REVIEW_SUBJECT_NOT_FOUND');
    const closed = kit.seedBusiness({ active: false });
    const onClosed = await post.execute(
      { subjectType: 'business', subjectId: closed.organizationId, rating: 3 },
      ctx,
    );
    expect(!onClosed.ok && onClosed.error.code).toBe('REVIEW_SUBJECT_NOT_FOUND');
  });

  it('does not let members review their own business or its products', async () => {
    const { kit, business, productId, post } = setup();
    const ctx = kit.customerContext(business.ownerId);
    for (const subject of [
      { subjectType: 'business', subjectId: business.organizationId },
      { subjectType: 'product', subjectId: productId },
    ] as const) {
      const result = await post.execute({ ...subject, rating: 5 }, ctx);
      expect(!result.ok && result.error.code).toBe('REVIEW_SELF_REVIEW');
    }
    expect(kit.store.reviews.size).toBe(0);
  });

  it('keeps one live review per reviewer and subject, and frees the slot after deletion', async () => {
    const { kit, productId, post, ctx } = setup();
    const first = await post.execute(
      { subjectType: 'product', subjectId: productId, rating: 2 },
      ctx,
    );
    const again = await post.execute(
      { subjectType: 'product', subjectId: productId.toUpperCase(), rating: 5 },
      ctx,
    );
    expect(!again.ok && again.error.code).toBe('REVIEW_ALREADY_EXISTS');
    if (!first.ok) throw new Error('first post failed');
    await kit.module.useCases.deleteOwnReview.execute({ reviewId: first.value.id }, ctx);
    const afterDelete = await post.execute(
      { subjectType: 'product', subjectId: productId, rating: 5 },
      ctx,
    );
    expect(afterDelete.ok).toBe(true);
  });

  it("awards the verified badge for the reviewer's recent invoice and takes its customer", async () => {
    const { kit, business, productId, reviewer, post, ctx } = setup();
    const invoiceId = kit.seedInvoice({
      organizationId: business.organizationId,
      reviewerId: reviewer,
      productIds: [productId],
    });
    const result = await post.execute(
      { subjectType: 'product', subjectId: productId, rating: 5, invoiceId },
      ctx,
    );
    expect(result.ok && result.value).toMatchObject({ verifiedPurchase: true, invoiceId });
    const event = kit.bus.ofName('ReviewPosted')[0];
    expect(event?.payload).toMatchObject({ verifiedPurchase: true, invoiceId });
    expect(event?.payload.customerId).not.toBeNull();
  });

  it.each([
    ["someone else's invoice", { reviewerId: null }, 'not_found'],
    ['a draft', { status: 'draft' }, 'not_issued'],
    ['a voided invoice', { status: 'void' }, 'not_issued'],
    ['a proforma', { isProforma: true }, 'not_issued'],
    ['an invoice older than 90 days', { issuedDaysAgo: 91 }, 'too_old'],
    ['an invoice without the product', { productIds: [] }, 'product_not_on_invoice'],
  ] as const)('refuses %s with the reason', async (_label, overrides, reason) => {
    const { kit, business, productId, reviewer, post, ctx } = setup();
    const invoiceId = kit.seedInvoice({
      organizationId: business.organizationId,
      reviewerId: reviewer,
      productIds: [productId],
      ...overrides,
    });
    const result = await post.execute(
      { subjectType: 'product', subjectId: productId, rating: 5, invoiceId },
      ctx,
    );
    expect(!result.ok && result.error.code).toBe('REVIEW_INVOICE_NOT_ELIGIBLE');
    expect(!result.ok && result.error.details).toMatchObject({ reason, invoiceId });
    expect(kit.store.reviews.size).toBe(0);
  });

  it("refuses another business's invoice for a business review", async () => {
    const { kit, business, reviewer, post, ctx } = setup();
    const other = kit.seedBusiness();
    const invoiceId = kit.seedInvoice({
      organizationId: other.organizationId,
      reviewerId: reviewer,
    });
    const result = await post.execute(
      { subjectType: 'business', subjectId: business.organizationId, rating: 5, invoiceId },
      ctx,
    );
    expect(!result.ok && result.error.details).toMatchObject({ reason: 'not_found' });
  });

  it("records the reviewer's linked customer record without an invoice", async () => {
    const { kit, business, reviewer, post, ctx } = setup();
    const customerId = kit.linkCustomer(business.organizationId, reviewer);
    const result = await post.execute(
      { subjectType: 'business', subjectId: business.organizationId, rating: 3 },
      ctx,
    );
    if (!result.ok) throw new Error(result.error.toString());
    expect(kit.store.reviews.get(result.value.id)?.customerId).toBe(customerId);
  });

  it("accepts only the reviewer's own finished public photos", async () => {
    const { kit, business, reviewer, post, ctx } = setup();
    const mine = kit.seedPhoto(reviewer);
    const theirs = kit.seedPhoto(business.ownerId);
    const privatePhoto = kit.seedPhoto(reviewer, { visibility: 'private' });
    const pending = kit.seedPhoto(reviewer, { ready: false });
    const refused = await post.execute(
      {
        subjectType: 'business',
        subjectId: business.organizationId,
        rating: 4,
        photoFileIds: [mine, theirs, privatePhoto, pending],
      },
      ctx,
    );
    expect(!refused.ok && refused.error.code).toBe('REVIEW_PHOTOS_NOT_USABLE');
    expect(!refused.ok && refused.error.details).toEqual({
      fileIds: [theirs, privatePhoto, pending],
    });
    const accepted = await post.execute(
      {
        subjectType: 'business',
        subjectId: business.organizationId,
        rating: 4,
        photoFileIds: [mine],
      },
      ctx,
    );
    expect(accepted.ok && accepted.value.photoFileIds).toEqual([mine]);
  });

  it('requires a signed-in user and a valid rating', async () => {
    const { kit, business, post, ctx } = setup();
    const anonymous = await post.execute(
      { subjectType: 'business', subjectId: business.organizationId, rating: 4 },
      kit.anonymousContext(),
    );
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
    const bad = await post.execute(
      { subjectType: 'business', subjectId: business.organizationId, rating: 0 },
      ctx,
    );
    expect(!bad.ok && bad.error.code).toBe('VALIDATION_FAILED');
  });
});
