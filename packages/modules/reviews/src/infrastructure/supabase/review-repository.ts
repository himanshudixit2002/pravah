import {
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { z } from 'zod';
import { type ReviewRepository } from '../../domain/ports';
import { Review } from '../../domain/review';
import {
  MODERATION_ACTIONS,
  moderationTarget,
  type ModerationAction,
} from '../../domain/review-status';
import { type ReviewId, type ReviewStatus, type SubjectRef } from '../../domain/types';
import { FUNCTIONS, TABLES, type SupabaseLike } from './client';
import { one, required } from './errors';
import { ReviewRowSchema, toReviewProps } from './rows';

/** The action that moves a review to `status` (the inverse of `moderationTarget`). */
function actionFor(status: ReviewStatus): ModerationAction {
  const action = MODERATION_ACTIONS.find((a) => moderationTarget(a) === status);
  if (action === undefined) throw new Error(`no moderation action leads to ${status}`);
  return action;
}

const FoldedCountSchema = z.number().int().nonnegative();

export class SupabaseReviewRepository implements ReviewRepository {
  constructor(private readonly client: SupabaseLike) {}

  async findById(id: ReviewId): AsyncResult<Review | null> {
    const row = await one(
      this.client.from(TABLES.reviews).select('*').eq('id', id).maybeSingle(),
      ReviewRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Review.rehydrate(toReviewProps(row.value)));
  }

  async findLiveByAuthor(userId: UserId, subject: SubjectRef): AsyncResult<Review | null> {
    const row = await one(
      this.client
        .from(TABLES.reviews)
        .select('*')
        .eq('user_id', userId)
        .eq('subject_type', subject.subjectType)
        .eq('subject_id', subject.subjectId.toLowerCase())
        .neq('status', 'removed')
        .limit(1)
        .maybeSingle(),
      ReviewRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Review.rehydrate(toReviewProps(row.value)));
  }

  /** `reviews_post` decides the customer link and the verified badge itself from the invoice id. */
  async create(review: Review): AsyncResult<Review> {
    const p = review.props;
    const row = await required(
      this.client.rpc(FUNCTIONS.post, {
        p_id: p.id,
        p_subject_type: p.subjectType,
        p_subject_id: p.subjectId,
        p_rating: p.rating,
        p_title: p.title,
        p_body: p.body,
        p_photo_file_ids: p.photoFileIds,
        p_invoice_id: p.invoiceId,
      }),
      ReviewRowSchema,
      FUNCTIONS.post,
    );
    return row.ok ? ok(Review.rehydrate(toReviewProps(row.value))) : row;
  }

  async saveEdit(review: Review, expectedVersion: number): AsyncResult<Review> {
    const p = review.props;
    const row = await required(
      this.client.rpc(FUNCTIONS.edit, {
        p_review_id: p.id,
        p_expected_version: expectedVersion,
        p_rating: p.rating,
        p_title: p.title,
        p_body: p.body,
        p_photo_file_ids: p.photoFileIds,
      }),
      ReviewRowSchema,
      FUNCTIONS.edit,
    );
    return row.ok ? ok(Review.rehydrate(toReviewProps(row.value))) : row;
  }

  async saveAuthorRemoval(review: Review): AsyncResult<Review> {
    const row = await required(
      this.client.rpc(FUNCTIONS.deleteOwn, { p_review_id: review.id }),
      ReviewRowSchema,
      FUNCTIONS.deleteOwn,
    );
    return row.ok ? ok(Review.rehydrate(toReviewProps(row.value))) : row;
  }

  async saveModeration(review: Review): AsyncResult<Review> {
    const p = review.props;
    const row = await required(
      this.client.rpc(FUNCTIONS.applyModeration, {
        p_review_id: p.id,
        p_organization_id: p.organizationId,
        p_action: actionFor(p.status),
        p_reason: p.moderationReason,
        p_moderated_by: p.moderatedBy,
      }),
      ReviewRowSchema,
      FUNCTIONS.applyModeration,
    );
    return row.ok ? ok(Review.rehydrate(toReviewProps(row.value))) : row;
  }

  async reassignCustomers(
    organizationId: OrganizationId,
    survivor: CustomerId,
    losers: readonly CustomerId[],
  ): AsyncResult<number> {
    const moved = await required(
      this.client.rpc(FUNCTIONS.foldMergedCustomers, {
        p_organization_id: organizationId,
        p_survivor: survivor,
        p_losers: losers,
      }),
      FoldedCountSchema,
      FUNCTIONS.foldMergedCustomers,
    );
    return moved;
  }
}
