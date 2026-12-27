import { describe, expect, it } from 'vitest';
import {
  MODULE_NAME,
  createInMemoryReviews,
  createReviewsModule,
  maskAuthorName,
  recompute,
  ReviewErrors,
} from './index';

describe('@pravah/reviews public API', () => {
  it('exposes its name, the factories and the pure rules', () => {
    expect(MODULE_NAME).toBe('reviews');
    const { module, deps } = createInMemoryReviews();
    expect(Object.keys(module.useCases).sort()).toEqual([
      'deleteOwnReview',
      'editReview',
      'postReview',
      'replyToReview',
      'reportReview',
      'voteHelpful',
    ]);
    expect(Object.keys(createReviewsModule(deps).queries).sort()).toEqual([
      'getAggregate',
      'getAggregates',
      'getMyReviewForSubject',
      'listMyReviews',
      'listOrganizationReviews',
      'listReviewsForSubject',
    ]);
    expect(module.handlers.map((h) => [h.name, h.event])).toEqual([
      ['reviews.applyModeration', 'ReviewModerated'],
      ['reviews.foldMergedCustomers', 'CustomerMerged'],
    ]);
    expect(maskAuthorName('Priya Mehta')).toBe('Priya M.');
    expect(recompute([5, 4]).averageHundredths).toBe(450);
    expect(ReviewErrors.AlreadyReviewed.code).toBe('REVIEW_ALREADY_EXISTS');
  });
});
