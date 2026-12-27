import { describe, expect, it } from 'vitest';
import { Review } from './review';
import { DAY_MS, EDIT_WINDOW_DAYS, MAX_EDITS } from './types';
import { FIXTURE, SAMPLE_CONTENT, newReview, postedReview } from './testing/fixtures';

const at = (days: number): Date => new Date(FIXTURE.postedAt.getTime() + days * DAY_MS);

describe('Review.post', () => {
  it('creates a visible review at version 1 and records ReviewPosted', () => {
    const review = Review.post(newReview());
    expect(review.props).toMatchObject({
      status: 'visible',
      version: 1,
      helpfulCount: 0,
      verifiedPurchase: false,
      invoiceId: null,
      editHistory: [],
      editedAt: null,
      rating: 4,
    });
    const events = review.pullEvents();
    expect(events).toEqual([
      {
        name: 'ReviewPosted',
        payload: {
          organizationId: FIXTURE.orgA,
          reviewId: FIXTURE.review1,
          userId: FIXTURE.author,
          customerId: null,
          subjectType: 'business',
          subjectId: FIXTURE.orgA,
          rating: 4,
          verifiedPurchase: false,
          invoiceId: null,
          postedAt: FIXTURE.postedAt.toISOString(),
        },
      },
    ]);
    expect(review.pullEvents()).toEqual([]);
  });

  it('takes the verified badge and the customer from a checked purchase', () => {
    const review = Review.post(
      newReview({
        customerId: null,
        purchase: { invoiceId: FIXTURE.invoice, customerId: FIXTURE.customer, issuedAt: at(-3) },
      }),
    );
    expect(review.props).toMatchObject({
      verifiedPurchase: true,
      invoiceId: FIXTURE.invoice,
      customerId: FIXTURE.customer,
    });
    expect(review.pullEvents()[0]?.payload).toMatchObject({
      verifiedPurchase: true,
      invoiceId: FIXTURE.invoice,
      customerId: FIXTURE.customer,
    });
  });

  it('lower-cases the subject id so the one-per-subject rule cannot be dodged by case', () => {
    const review = Review.post(
      newReview({ subjectType: 'product', subjectId: FIXTURE.productA.toUpperCase() }),
    );
    expect(review.props.subjectId).toBe(FIXTURE.productA);
  });
});

describe('editing', () => {
  it('replaces content, keeps the previous version and bumps the version', () => {
    const review = postedReview();
    const edited = review.edit({ rating: 2, body: 'Gone downhill.' }, at(5));
    expect(edited).toEqual({ ok: true, value: { changed: true } });
    expect(review.props).toMatchObject({
      rating: 2,
      body: 'Gone downhill.',
      title: SAMPLE_CONTENT.title,
      version: 2,
      editedAt: at(5),
      updatedAt: at(5),
    });
    expect(review.props.editHistory).toEqual([{ ...SAMPLE_CONTENT, replacedAt: at(5) }]);
  });

  it('treats an edit to the same content as a no-op', () => {
    const review = postedReview();
    expect(review.edit({ rating: 4, title: '  Lovely chai  ' }, at(1))).toEqual({
      ok: true,
      value: { changed: false },
    });
    expect(review.props.version).toBe(1);
    expect(review.props.editHistory).toHaveLength(0);
  });

  it('allows edits up to the last millisecond of the 30-day window and refuses after it', () => {
    const review = postedReview();
    expect(review.editableUntil()).toEqual(at(EDIT_WINDOW_DAYS));
    expect(review.edit({ rating: 5 }, at(EDIT_WINDOW_DAYS)).ok).toBe(true);
    const late = review.edit({ rating: 3 }, new Date(at(EDIT_WINDOW_DAYS).getTime() + 1));
    expect(!late.ok && late.error.code).toBe('REVIEW_EDIT_WINDOW_CLOSED');
    expect(review.props.rating).toBe(5);
  });

  it('caps the number of edits', () => {
    const review = postedReview();
    for (let i = 0; i < MAX_EDITS; i += 1) {
      expect(review.edit({ body: `version ${i}` }, at(1)).ok).toBe(true);
    }
    expect(review.editsRemaining()).toBe(0);
    const over = review.edit({ body: 'one more' }, at(1));
    expect(!over.ok && over.error.code).toBe('REVIEW_EDIT_LIMIT_REACHED');
    expect(review.props.editHistory).toHaveLength(MAX_EDITS);
  });

  it('refuses edits of hidden or removed reviews', () => {
    const hidden = postedReview();
    hidden.moderate('hidden', 'abusive', 'admin', at(1));
    const result = hidden.edit({ rating: 5 }, at(2));
    expect(!result.ok && result.error.code).toBe('REVIEW_NOT_EDITABLE');
  });

  it('validates the patched content', () => {
    const review = postedReview();
    const bad = review.edit({ rating: 6 }, at(1));
    expect(!bad.ok && bad.error.code).toBe('VALIDATION_FAILED');
    expect(review.props.version).toBe(1);
  });
});

describe('author removal', () => {
  it('removes the review for its author and is idempotent', () => {
    const review = postedReview();
    expect(review.removeByAuthor(FIXTURE.author, at(2))).toEqual({
      ok: true,
      value: { changed: true },
    });
    expect(review.props).toMatchObject({
      status: 'removed',
      removedReason: 'author',
      removedAt: at(2),
      version: 2,
    });
    expect(review.removeByAuthor(FIXTURE.author, at(3))).toEqual({
      ok: true,
      value: { changed: false },
    });
    expect(review.props.version).toBe(2);
  });

  it('refuses anyone but the author', () => {
    const review = postedReview();
    const result = review.removeByAuthor(FIXTURE.other, at(1));
    expect(!result.ok && result.error.code).toBe('FORBIDDEN');
    expect(review.props.status).toBe('visible');
  });

  it('lets the author delete a hidden review too', () => {
    const review = postedReview();
    review.moderate('hidden', null, 'admin', at(1));
    expect(review.removeByAuthor(FIXTURE.author, at(2)).ok).toBe(true);
    expect(review.props.status).toBe('removed');
  });
});

describe('moderation', () => {
  it('hides, restores and removes following the status machine', () => {
    const review = postedReview();
    expect(review.moderate('hidden', 'reported', 'admin-1', at(1))).toEqual({
      ok: true,
      value: { changed: true },
    });
    expect(review.props).toMatchObject({
      status: 'hidden',
      moderationReason: 'reported',
      moderatedBy: 'admin-1',
      moderatedAt: at(1),
      removedReason: null,
    });
    expect(review.moderate('approved', null, 'admin-2', at(2)).ok).toBe(true);
    expect(review.props.status).toBe('visible');
    expect(review.moderate('removed', 'spam', 'admin-3', at(3)).ok).toBe(true);
    expect(review.props).toMatchObject({
      status: 'removed',
      removedReason: 'moderation',
      removedAt: at(3),
      moderationReason: 'spam',
      version: 4,
    });
  });

  it('is idempotent and never resurrects a removed review', () => {
    const review = postedReview();
    expect(review.moderate('approved', null, 'admin', at(1)).ok).toBe(true);
    expect(review.props.version).toBe(1);
    review.moderate('removed', 'spam', 'admin', at(2));
    expect(review.moderate('approved', null, 'admin', at(3))).toEqual({
      ok: true,
      value: { changed: false },
    });
    expect(review.moderate('hidden', null, 'admin', at(3))).toEqual({
      ok: true,
      value: { changed: false },
    });
    expect(review.props).toMatchObject({ status: 'removed', removedReason: 'moderation' });
  });

  it('keeps an author deletion when moderation removes later', () => {
    const review = postedReview();
    review.removeByAuthor(FIXTURE.author, at(1));
    review.moderate('removed', 'spam', 'admin', at(2));
    expect(review.props.removedReason).toBe('author');
  });
});

describe('replies and authorship', () => {
  it('accepts replies unless removed', () => {
    const review = postedReview();
    expect(review.acceptsReply().ok).toBe(true);
    review.moderate('hidden', null, 'admin', at(1));
    expect(review.acceptsReply().ok).toBe(true);
    review.moderate('removed', null, 'admin', at(2));
    const refused = review.acceptsReply();
    expect(!refused.ok && refused.error.code).toBe('REVIEW_REMOVED');
  });

  it('knows its author and exposes the content', () => {
    const review = postedReview();
    expect(review.isAuthor(FIXTURE.author)).toBe(true);
    expect(review.isAuthor(FIXTURE.other)).toBe(false);
    expect(review.content).toEqual(SAMPLE_CONTENT);
    expect(Review.rehydrate(review.props).props).toEqual(review.props);
  });
});
