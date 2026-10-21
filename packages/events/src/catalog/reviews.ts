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

export const reviewEvents = { ReviewPosted, ReviewModerated } as const;
