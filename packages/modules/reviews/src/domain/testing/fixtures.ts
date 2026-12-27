import { asId, type CustomerId, type OrganizationId, type UserId } from '@pravah/kernel';
import { Review, type NewReview, type ReviewProps } from '../review';
import { type ReviewContent } from '../review-content';
import { type ReviewId } from '../types';

/** Deterministic ids and builders shared by the domain, application and adapter tests. */
export const FIXTURE = {
  orgA: asId<'OrganizationId'>('a0000000-0000-4000-8000-00000000000a') as OrganizationId,
  orgB: asId<'OrganizationId'>('b0000000-0000-4000-8000-00000000000b') as OrganizationId,
  productA: 'a0000000-0000-4000-8000-0000000000a1',
  productB: 'b0000000-0000-4000-8000-0000000000b1',
  author: asId<'UserId'>('c0000000-0000-4000-8000-000000000001') as UserId,
  other: asId<'UserId'>('c0000000-0000-4000-8000-000000000002') as UserId,
  customer: asId<'CustomerId'>('d0000000-0000-4000-8000-000000000001') as CustomerId,
  invoice: 'e0000000-0000-4000-8000-000000000001',
  photo1: 'f0000000-0000-4000-8000-000000000001',
  photo2: 'f0000000-0000-4000-8000-000000000002',
  review1: asId<'ReviewId'>('90000000-0000-4000-8000-000000000001') as ReviewId,
  postedAt: new Date('2026-04-01T09:00:00.000Z'),
} as const;

export const SAMPLE_CONTENT: ReviewContent = {
  rating: 4,
  title: 'Lovely chai',
  body: 'Strong, fresh and served quickly.',
  photoFileIds: [],
};

export function newReview(overrides: Partial<NewReview> = {}): NewReview {
  return {
    id: FIXTURE.review1,
    organizationId: FIXTURE.orgA,
    subjectType: 'business',
    subjectId: FIXTURE.orgA,
    userId: FIXTURE.author,
    customerId: null,
    content: SAMPLE_CONTENT,
    purchase: null,
    at: FIXTURE.postedAt,
    ...overrides,
  };
}

/** A posted review with its `ReviewPosted` event already pulled. */
export function postedReview(overrides: Partial<NewReview> = {}): Review {
  const review = Review.post(newReview(overrides));
  review.pullEvents();
  return review;
}

export function reviewProps(overrides: Partial<ReviewProps> = {}): ReviewProps {
  return { ...postedReview().props, ...overrides };
}
