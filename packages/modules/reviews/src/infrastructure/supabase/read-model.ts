import { ok, type AsyncResult, type OrganizationId, type UserId } from '@pravah/kernel';
import {
  type AuthorListQuery,
  type OrganizationListQuery,
  type ReviewReadModel,
  type SubjectListQuery,
} from '../../domain/ports';
import { type ReviewCursor } from '../../domain/review-cursor';
import { type PublicReviewView, type ReviewRecord } from '../../domain/review-view';
import { type ReviewId, type SubjectRef } from '../../domain/types';
import { FUNCTIONS, type SupabaseLike } from './client';
import { many, one } from './errors';
import { PublicReviewRowSchema, ReviewRecordRowSchema, toPublicView, toRecord } from './rows';

/** The cursor as the SQL functions take it: the sort keys after which the page starts. */
function afterArgs(cursor: ReviewCursor | null): Record<string, unknown> {
  return {
    p_after_at: cursor === null ? null : cursor.postedAt.toISOString(),
    p_after_id: cursor?.id ?? null,
    p_after_rating: cursor?.rating ?? null,
    p_after_helpful: cursor?.helpfulCount ?? null,
  };
}

/**
 * Every read goes through a security definer function that masks the author's name in SQL
 * (`app.reviews_mask_name`), so neither anonymous callers nor businesses ever receive the account
 * behind a review. The viewer is the session's user (`auth.uid()`); `viewerId` is the same user.
 */
export class SupabaseReviewReadModel implements ReviewReadModel {
  constructor(private readonly client: SupabaseLike) {}

  async getForViewer(
    reviewId: ReviewId,
    _viewerId: UserId | null,
  ): AsyncResult<PublicReviewView | null> {
    const row = await one(
      this.client.rpc(FUNCTIONS.getPublic, { p_review_id: reviewId }),
      PublicReviewRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toPublicView(row.value));
  }

  async listForSubject(
    query: SubjectListQuery,
    _viewerId: UserId | null,
  ): AsyncResult<PublicReviewView[]> {
    const rows = await many(
      this.client.rpc(FUNCTIONS.listPublic, {
        p_subject_type: query.subject.subjectType,
        p_subject_id: query.subject.subjectId.toLowerCase(),
        p_sort: query.sort,
        ...afterArgs(query.cursor),
        p_limit: query.limit,
      }),
      PublicReviewRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toPublicView)) : rows;
  }

  async listByAuthor(_userId: UserId, query: AuthorListQuery): AsyncResult<ReviewRecord[]> {
    const { p_after_at, p_after_id } = afterArgs(query.cursor);
    const rows = await many(
      this.client.rpc(FUNCTIONS.listMine, { p_after_at, p_after_id, p_limit: query.limit }),
      ReviewRecordRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toRecord)) : rows;
  }

  async findByAuthorAndSubject(
    _userId: UserId,
    subject: SubjectRef,
  ): AsyncResult<ReviewRecord | null> {
    const row = await one(
      this.client.rpc(FUNCTIONS.findMine, {
        p_subject_type: subject.subjectType,
        p_subject_id: subject.subjectId.toLowerCase(),
      }),
      ReviewRecordRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toRecord(row.value));
  }

  async listForOrganization(
    organizationId: OrganizationId,
    query: OrganizationListQuery,
  ): AsyncResult<ReviewRecord[]> {
    const { p_after_at, p_after_id } = afterArgs(query.cursor);
    const rows = await many(
      this.client.rpc(FUNCTIONS.listForOrganization, {
        p_organization_id: organizationId,
        p_status: query.status,
        p_subject_type: query.subjectType,
        p_subject_id: query.subjectId,
        p_after_at,
        p_after_id,
        p_limit: query.limit,
      }),
      ReviewRecordRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toRecord)) : rows;
  }
}
