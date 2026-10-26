import { z } from 'zod';
import { defineEvent } from '../envelope';
import { IsoDateTimeSchema, UuidSchema } from '../schemas';

export const ReviewPosted = defineEvent(
  'ReviewPosted',
  1,
  z.object({
    organizationId: UuidSchema,
    reviewId: UuidSchema,
    userId: UuidSchema,
    customerId: UuidSchema.nullable(),
    subjectType: z.enum(['business', 'product']),
    subjectId: UuidSchema,
    rating: z.number().int().min(1).max(5),
    verifiedPurchase: z.boolean(),
    invoiceId: UuidSchema.nullable(),
    postedAt: IsoDateTimeSchema,
  }),
);

export const ReviewModerated = defineEvent(
  'ReviewModerated',
  1,
  z.object({
    organizationId: UuidSchema,
    reviewId: UuidSchema,
    action: z.enum(['approved', 'hidden', 'removed']),
    reason: z.string().nullable(),
    moderatedBy: z.string(),
  }),
);

const StarCountSchema = z.number().int().nonnegative();

/**
 * The cached rating of a business or product changed: a review was posted, edited, deleted or
 * moderated. Appended by the `reviews_refresh_aggregate` trigger in the same transaction, so
 * consumers (marketplace's `business_ratings` and directory) receive the new numbers directly
 * instead of recomputing while the triggering write may not be visible yet. `average` has two
 * decimals and is null when no published reviews remain.
 */
export const RatingAggregateChanged = defineEvent(
  'RatingAggregateChanged',
  1,
  z.object({
    organizationId: UuidSchema,
    subjectType: z.enum(['business', 'product']),
    subjectId: UuidSchema,
    count: StarCountSchema,
    average: z.number().min(1).max(5).nullable(),
    histogram: z.object({
      '1': StarCountSchema,
      '2': StarCountSchema,
      '3': StarCountSchema,
      '4': StarCountSchema,
      '5': StarCountSchema,
    }),
    changedAt: IsoDateTimeSchema,
  }),
);

export const reviewEvents = { ReviewPosted, ReviewModerated, RatingAggregateChanged } as const;
