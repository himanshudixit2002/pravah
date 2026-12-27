import { z } from 'zod';
import { REPORT_DETAILS_MAX_LENGTH, REVIEW_REPORT_REASONS } from '../domain/engagement-rules';
import { BODY_MAX_LENGTH, MAX_PHOTOS, REPLY_MAX_LENGTH, TITLE_MAX_LENGTH } from '../domain/types';
import {
  PageInputShape,
  RatingSchema,
  ReviewSortSchema,
  ReviewStatusSchema,
  SubjectTypeSchema,
  UuidSchema,
  VersionSchema,
  boundedText,
} from './common';

const TitleSchema = boundedText(TITLE_MAX_LENGTH).nullable();
const BodySchema = boundedText(BODY_MAX_LENGTH).nullable();
const PhotosSchema = z.array(UuidSchema).max(MAX_PHOTOS);

const SubjectShape = { subjectType: SubjectTypeSchema, subjectId: UuidSchema };

/** A customer writes a review; a linked invoice earns the verified-purchase badge. */
export const PostReviewInputSchema = z.object({
  ...SubjectShape,
  rating: RatingSchema,
  title: TitleSchema.optional(),
  body: BodySchema.optional(),
  photoFileIds: PhotosSchema.default([]),
  invoiceId: UuidSchema.nullable().optional(),
});
export type PostReviewInput = z.input<typeof PostReviewInputSchema>;

/** The author edits within 30 days; only the fields present change. */
export const EditReviewInputSchema = z
  .object({
    reviewId: UuidSchema,
    expectedVersion: VersionSchema,
    rating: RatingSchema.optional(),
    title: TitleSchema.optional(),
    body: BodySchema.optional(),
    photoFileIds: PhotosSchema.optional(),
  })
  .refine(
    (input) =>
      input.rating !== undefined ||
      input.title !== undefined ||
      input.body !== undefined ||
      input.photoFileIds !== undefined,
    { message: 'change at least one of rating, title, body or photos' },
  );
export type EditReviewInput = z.input<typeof EditReviewInputSchema>;

export const ReviewRefInputSchema = z.object({ reviewId: UuidSchema });
export type ReviewRefInput = z.input<typeof ReviewRefInputSchema>;

/** The business answers; `expectedVersion` null creates the reply, a number edits it. */
export const ReplyToReviewInputSchema = z.object({
  reviewId: UuidSchema,
  body: boundedText(REPLY_MAX_LENGTH),
  expectedVersion: VersionSchema.nullable().default(null),
});
export type ReplyToReviewInput = z.input<typeof ReplyToReviewInputSchema>;

export const ReportReviewInputSchema = z.object({
  reviewId: UuidSchema,
  reason: z.enum(REVIEW_REPORT_REASONS),
  details: z.string().trim().max(REPORT_DETAILS_MAX_LENGTH).nullable().optional(),
});
export type ReportReviewInput = z.input<typeof ReportReviewInputSchema>;

/** `helpful` true adds the caller's vote, false withdraws it. */
export const VoteHelpfulInputSchema = z.object({
  reviewId: UuidSchema,
  helpful: z.boolean().default(true),
});
export type VoteHelpfulInput = z.input<typeof VoteHelpfulInputSchema>;

export const ListReviewsForSubjectInputSchema = z.object({
  ...SubjectShape,
  sort: ReviewSortSchema.default('recent'),
  ...PageInputShape,
});
export type ListReviewsForSubjectInput = z.input<typeof ListReviewsForSubjectInputSchema>;

export const SubjectInputSchema = z.object(SubjectShape);
export type SubjectInput = z.input<typeof SubjectInputSchema>;

export const GetAggregatesInputSchema = z.object({
  subjectType: SubjectTypeSchema,
  subjectIds: z.array(UuidSchema).min(1).max(100),
});
export type GetAggregatesInput = z.input<typeof GetAggregatesInputSchema>;

export const ListMyReviewsInputSchema = z.object({ ...PageInputShape });
export type ListMyReviewsInput = z.input<typeof ListMyReviewsInputSchema>;

export const ListOrganizationReviewsInputSchema = z.object({
  status: ReviewStatusSchema.optional(),
  subjectType: SubjectTypeSchema.optional(),
  subjectId: UuidSchema.optional(),
  ...PageInputShape,
});
export type ListOrganizationReviewsInput = z.input<typeof ListOrganizationReviewsInputSchema>;
