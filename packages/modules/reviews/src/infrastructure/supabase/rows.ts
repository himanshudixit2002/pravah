import { asId } from '@pravah/kernel';
import { z } from 'zod';
import { histogramFrom, hundredthsFrom, type RatingAggregate } from '../../domain/rating-aggregate';
import { type ReplyProps } from '../../domain/reply';
import { type ReviewEdit, type ReviewProps } from '../../domain/review';
import {
  type PublicReviewView,
  type ReviewRecord,
  type VoteOutcome,
} from '../../domain/review-view';
import { REMOVED_REASONS, REVIEW_STATUSES, SUBJECT_TYPES, type Rating } from '../../domain/types';

/** Timestamps arrive as ISO strings with an offset, from PostgREST or `to_jsonb` (microseconds). */
export const TimestampSchema = z.string().transform((value, ctx) => {
  // Postgres renders microseconds; JavaScript engines agree only on milliseconds, so trim the rest.
  const date = new Date(value.replace(/(\.\d{3})\d+/, '$1'));
  if (Number.isNaN(date.getTime())) {
    ctx.addIssue({ code: 'custom', message: `invalid timestamp ${value}` });
    return z.NEVER;
  }
  return date;
});
const NullableTimestamp = TimestampSchema.nullable();
const Uuid = z.uuid();
const RatingRow = z
  .number()
  .int()
  .min(1)
  .max(5)
  .transform((n) => n as Rating);

/** One superseded version, as `reviews_edit` writes it into `edit_history` (camelCase). */
const EditRowSchema = z.object({
  rating: RatingRow,
  title: z.string().nullable(),
  body: z.string().nullable(),
  photoFileIds: z.array(Uuid),
  replacedAt: TimestampSchema,
});

export const ReviewRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  subject_type: z.enum(SUBJECT_TYPES),
  subject_id: Uuid,
  user_id: Uuid,
  customer_id: Uuid.nullable(),
  rating: RatingRow,
  title: z.string().nullable(),
  body: z.string().nullable(),
  photo_file_ids: z.array(Uuid),
  invoice_id: Uuid.nullable(),
  verified_purchase: z.boolean(),
  status: z.enum(REVIEW_STATUSES),
  removed_reason: z.enum(REMOVED_REASONS).nullable(),
  removed_at: NullableTimestamp,
  moderation_reason: z.string().nullable(),
  moderated_by: z.string().nullable(),
  moderated_at: NullableTimestamp,
  edited_at: NullableTimestamp,
  edit_history: z.array(EditRowSchema),
  helpful_count: z.number().int().nonnegative(),
  version: z.number().int().positive(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type ReviewRow = z.output<typeof ReviewRowSchema>;

export function toReviewProps(row: ReviewRow): ReviewProps {
  const history: ReviewEdit[] = row.edit_history.map((e) => ({ ...e }));
  return {
    id: asId<'ReviewId'>(row.id),
    organizationId: asId<'OrganizationId'>(row.organization_id),
    subjectType: row.subject_type,
    subjectId: row.subject_id,
    userId: asId<'UserId'>(row.user_id),
    customerId: row.customer_id === null ? null : asId<'CustomerId'>(row.customer_id),
    rating: row.rating,
    title: row.title,
    body: row.body,
    photoFileIds: row.photo_file_ids,
    invoiceId: row.invoice_id,
    verifiedPurchase: row.verified_purchase,
    status: row.status,
    removedReason: row.removed_reason,
    removedAt: row.removed_at,
    moderationReason: row.moderation_reason,
    moderatedBy: row.moderated_by,
    moderatedAt: row.moderated_at,
    editedAt: row.edited_at,
    editHistory: history,
    helpfulCount: row.helpful_count,
    version: row.version,
    postedAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const ReplyRowSchema = z.object({
  review_id: Uuid,
  organization_id: Uuid,
  body: z.string(),
  replied_by: Uuid,
  replied_at: TimestampSchema,
  edited_by: Uuid.nullable(),
  edited_at: NullableTimestamp,
  version: z.number().int().positive(),
});
export type ReplyRow = z.output<typeof ReplyRowSchema>;

export function toReplyProps(row: ReplyRow): ReplyProps {
  return {
    reviewId: asId<'ReviewId'>(row.review_id),
    organizationId: asId<'OrganizationId'>(row.organization_id),
    body: row.body,
    repliedBy: asId<'UserId'>(row.replied_by),
    repliedAt: row.replied_at,
    editedBy: row.edited_by === null ? null : asId<'UserId'>(row.edited_by),
    editedAt: row.edited_at,
    version: row.version,
  };
}

export const AggregateRowSchema = z.object({
  subject_type: z.enum(SUBJECT_TYPES),
  subject_id: Uuid,
  organization_id: Uuid,
  review_count: z.number().int().nonnegative(),
  // numeric(3,2): PostgREST sends a JSON number, jsonb built in SQL may carry a string
  average: z.union([z.number(), z.string()]).nullable(),
  histogram: z.record(z.string(), z.number().int().nonnegative()),
  updated_at: TimestampSchema,
});
export type AggregateRow = z.output<typeof AggregateRowSchema>;

export function toAggregate(row: AggregateRow): RatingAggregate {
  return {
    subjectType: row.subject_type,
    subjectId: row.subject_id,
    organizationId: row.organization_id,
    count: row.review_count,
    averageHundredths: hundredthsFrom(row.average),
    histogram: histogramFrom(row.histogram),
    updatedAt: row.updated_at,
  };
}

/** The public projection `reviews_list_public` / `reviews_get_public` build with `jsonb_build_object`. */
export const PublicReviewRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  subject_type: z.enum(SUBJECT_TYPES),
  subject_id: Uuid,
  rating: RatingRow,
  title: z.string().nullable(),
  body: z.string().nullable(),
  photo_file_ids: z.array(Uuid),
  verified_purchase: z.boolean(),
  status: z.enum(REVIEW_STATUSES),
  author_name: z.string().nullable(),
  posted_at: TimestampSchema,
  edited_at: NullableTimestamp,
  helpful_count: z.number().int().nonnegative(),
  reply: z
    .object({ body: z.string(), replied_at: TimestampSchema, edited_at: NullableTimestamp })
    .nullable(),
  viewer_is_author: z.boolean(),
  viewer_has_voted: z.boolean(),
});
export type PublicReviewRow = z.output<typeof PublicReviewRowSchema>;

export function toPublicView(row: PublicReviewRow): PublicReviewView {
  return {
    id: row.id,
    organizationId: row.organization_id,
    subjectType: row.subject_type,
    subjectId: row.subject_id,
    rating: row.rating,
    title: row.title,
    body: row.body,
    photoFileIds: row.photo_file_ids,
    verifiedPurchase: row.verified_purchase,
    status: row.status,
    authorName: row.author_name,
    postedAt: row.posted_at,
    editedAt: row.edited_at,
    helpfulCount: row.helpful_count,
    reply:
      row.reply === null
        ? null
        : { body: row.reply.body, repliedAt: row.reply.replied_at, editedAt: row.reply.edited_at },
    viewerIsAuthor: row.viewer_is_author,
    viewerHasVoted: row.viewer_has_voted,
  };
}

/** A full record as `reviews_list_mine`, `reviews_find_mine` and the organization listing return it. */
export const ReviewRecordRowSchema = z.object({
  review: ReviewRowSchema,
  reply: ReplyRowSchema.nullable(),
  author_name: z.string().nullable(),
});

export function toRecord(row: z.output<typeof ReviewRecordRowSchema>): ReviewRecord {
  return {
    review: toReviewProps(row.review),
    reply: row.reply === null ? null : toReplyProps(row.reply),
    authorName: row.author_name,
  };
}

export const VoteOutcomeRowSchema = z.object({
  review_id: Uuid,
  helpful_count: z.number().int().nonnegative(),
  voted: z.boolean(),
});

export function toVoteOutcome(row: z.output<typeof VoteOutcomeRowSchema>): VoteOutcome {
  return { reviewId: row.review_id, helpfulCount: row.helpful_count, voted: row.voted };
}

export const SubjectContextRowSchema = z.object({
  subject_type: z.enum(SUBJECT_TYPES),
  subject_id: Uuid,
  organization_id: Uuid,
  reviewer_is_member: z.boolean(),
});

export const UuidListSchema = z.array(Uuid);
