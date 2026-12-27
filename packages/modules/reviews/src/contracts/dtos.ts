import { z } from 'zod';
import {
  IsoDateTimeSchema,
  RatingSchema,
  RemovedReasonSchema,
  ReviewStatusSchema,
  SubjectTypeSchema,
  UuidSchema,
  VersionSchema,
  pageDtoSchema,
} from './common';

export const ReplyDtoSchema = z.object({
  body: z.string(),
  repliedAt: IsoDateTimeSchema,
  editedAt: IsoDateTimeSchema.nullable(),
});
export type ReplyDto = z.infer<typeof ReplyDtoSchema>;

/**
 * A review as the public sees it: the author's name masked ("Priya M.", `null` for an unknown or
 * deleted account, which the UI shows as "A customer"), the verified-purchase badge, and whether
 * the caller wrote it or already found it helpful.
 */
export const ReviewDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  subjectType: SubjectTypeSchema,
  subjectId: UuidSchema,
  rating: RatingSchema,
  title: z.string().nullable(),
  body: z.string().nullable(),
  photoFileIds: z.array(UuidSchema),
  verifiedPurchase: z.boolean(),
  authorName: z.string().nullable(),
  postedAt: IsoDateTimeSchema,
  editedAt: IsoDateTimeSchema.nullable(),
  helpfulCount: z.number().int().nonnegative(),
  reply: ReplyDtoSchema.nullable(),
  viewerIsAuthor: z.boolean(),
  viewerHasVoted: z.boolean(),
});
export type ReviewDto = z.infer<typeof ReviewDtoSchema>;

export const ReviewPageDtoSchema = pageDtoSchema(ReviewDtoSchema);
export type ReviewPageDto = z.infer<typeof ReviewPageDtoSchema>;

export const ReviewEditDtoSchema = z.object({
  rating: RatingSchema,
  title: z.string().nullable(),
  body: z.string().nullable(),
  photoFileIds: z.array(UuidSchema),
  replacedAt: IsoDateTimeSchema,
});
export type ReviewEditDto = z.infer<typeof ReviewEditDtoSchema>;

/** The author's own review ("reviews I wrote"), with what they may still do to it. */
export const OwnReviewDtoSchema = ReviewDtoSchema.extend({
  status: ReviewStatusSchema,
  version: VersionSchema,
  invoiceId: UuidSchema.nullable(),
  editableUntil: IsoDateTimeSchema,
  canEdit: z.boolean(),
  editsRemaining: z.number().int().nonnegative(),
  editHistory: z.array(ReviewEditDtoSchema),
  removedReason: RemovedReasonSchema.nullable(),
  moderationReason: z.string().nullable(),
});
export type OwnReviewDto = z.infer<typeof OwnReviewDtoSchema>;

export const OwnReviewPageDtoSchema = pageDtoSchema(OwnReviewDtoSchema);
export type OwnReviewPageDto = z.infer<typeof OwnReviewPageDtoSchema>;

export const BusinessReplyDtoSchema = ReplyDtoSchema.extend({
  repliedBy: UuidSchema,
  editedBy: UuidSchema.nullable(),
  version: VersionSchema,
});
export type BusinessReplyDto = z.infer<typeof BusinessReplyDtoSchema>;

/** A review in the business dashboard: every status, the customer link and the edit history. */
export const BusinessReviewDtoSchema = ReviewDtoSchema.omit({
  reply: true,
  viewerIsAuthor: true,
  viewerHasVoted: true,
}).extend({
  status: ReviewStatusSchema,
  customerId: UuidSchema.nullable(),
  invoiceId: UuidSchema.nullable(),
  editHistory: z.array(ReviewEditDtoSchema),
  removedReason: RemovedReasonSchema.nullable(),
  moderationReason: z.string().nullable(),
  moderatedAt: IsoDateTimeSchema.nullable(),
  reply: BusinessReplyDtoSchema.nullable(),
});
export type BusinessReviewDto = z.infer<typeof BusinessReviewDtoSchema>;

export const BusinessReviewPageDtoSchema = pageDtoSchema(BusinessReviewDtoSchema);
export type BusinessReviewPageDto = z.infer<typeof BusinessReviewPageDtoSchema>;

export const ReplyResultDtoSchema = BusinessReplyDtoSchema.extend({
  reviewId: UuidSchema,
  organizationId: UuidSchema,
});
export type ReplyResultDto = z.infer<typeof ReplyResultDtoSchema>;

export const HistogramDtoSchema = z.object({
  '1': z.number().int().nonnegative(),
  '2': z.number().int().nonnegative(),
  '3': z.number().int().nonnegative(),
  '4': z.number().int().nonnegative(),
  '5': z.number().int().nonnegative(),
});
export type HistogramDto = z.infer<typeof HistogramDtoSchema>;

/**
 * The cached rating of a subject: count of published reviews, average to two decimals (`null`
 * without reviews) and the per-star histogram. `organizationId`/`updatedAt` are `null` until the
 * subject's first review.
 */
export const AggregateDtoSchema = z.object({
  subjectType: SubjectTypeSchema,
  subjectId: UuidSchema,
  organizationId: UuidSchema.nullable(),
  count: z.number().int().nonnegative(),
  average: z.number().min(1).max(5).nullable(),
  histogram: HistogramDtoSchema,
  updatedAt: IsoDateTimeSchema.nullable(),
});
export type AggregateDto = z.infer<typeof AggregateDtoSchema>;

export const VoteResultDtoSchema = z.object({
  reviewId: UuidSchema,
  helpfulCount: z.number().int().nonnegative(),
  voted: z.boolean(),
});
export type VoteResultDto = z.infer<typeof VoteResultDtoSchema>;

export const ReportResultDtoSchema = z.object({ reviewId: UuidSchema, caseId: UuidSchema });
export type ReportResultDto = z.infer<typeof ReportResultDtoSchema>;
