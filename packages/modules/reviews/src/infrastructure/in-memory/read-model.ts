import { ok, type AsyncResult, type OrganizationId, type UserId } from '@pravah/kernel';
import { maskAuthorName } from '../../domain/author-name';
import {
  type AuthorListQuery,
  type OrganizationListQuery,
  type ReviewReadModel,
  type SubjectListQuery,
} from '../../domain/ports';
import { type ReviewProps } from '../../domain/review';
import {
  compareForSort,
  isAfterCursor,
  type ReviewCursor,
  type SortKeys,
} from '../../domain/review-cursor';
import { toReplyView, type PublicReviewView, type ReviewRecord } from '../../domain/review-view';
import { subjectKey, type ReviewId, type ReviewSort, type SubjectRef } from '../../domain/types';
import { type InMemoryReviewsStore } from './store';

const keysOf = (r: ReviewProps): SortKeys => ({
  id: r.id,
  postedAt: r.postedAt,
  rating: r.rating,
  helpfulCount: r.helpfulCount,
});

/**
 * Mirrors the SQL read functions: masked names (`app.reviews_mask_name`), published reviews of
 * public subjects only for the public, each listing's order and keyset cursor.
 */
export class InMemoryReviewReadModel implements ReviewReadModel {
  constructor(private readonly store: InMemoryReviewsStore) {}

  getForViewer(reviewId: ReviewId, viewerId: UserId | null): AsyncResult<PublicReviewView | null> {
    const review = this.store.reviews.get(reviewId);
    if (review === undefined) return Promise.resolve(ok(null));
    const isAuthor = viewerId !== null && review.userId === viewerId;
    const isPublic = review.status === 'visible' && this.isPublicSubject(review);
    return Promise.resolve(ok(isPublic || isAuthor ? this.toView(review, viewerId) : null));
  }

  listForSubject(
    query: SubjectListQuery,
    viewerId: UserId | null,
  ): AsyncResult<PublicReviewView[]> {
    const key = subjectKey(query.subject);
    const rows = [...this.store.reviews.values()].filter(
      (r) => subjectKey(r) === key && r.status === 'visible' && this.isPublicSubject(r),
    );
    return Promise.resolve(
      ok(
        this.page(rows, query.sort, query.cursor, query.limit).map((r) => this.toView(r, viewerId)),
      ),
    );
  }

  listByAuthor(userId: UserId, query: AuthorListQuery): AsyncResult<ReviewRecord[]> {
    const rows = [...this.store.reviews.values()].filter(
      (r) => r.userId === userId && !(r.status === 'removed' && r.removedReason === 'author'),
    );
    return Promise.resolve(
      ok(this.page(rows, 'recent', query.cursor, query.limit).map((r) => this.toRecord(r))),
    );
  }

  findByAuthorAndSubject(userId: UserId, subject: SubjectRef): AsyncResult<ReviewRecord | null> {
    const key = subjectKey(subject);
    const live = [...this.store.reviews.values()].find(
      (r) => r.userId === userId && subjectKey(r) === key && r.status !== 'removed',
    );
    return Promise.resolve(ok(live === undefined ? null : this.toRecord(live)));
  }

  listForOrganization(
    organizationId: OrganizationId,
    query: OrganizationListQuery,
  ): AsyncResult<ReviewRecord[]> {
    const rows = [...this.store.reviews.values()].filter(
      (r) =>
        r.organizationId === organizationId &&
        (query.status === null || r.status === query.status) &&
        (query.subjectType === null || r.subjectType === query.subjectType) &&
        (query.subjectId === null || r.subjectId === query.subjectId.toLowerCase()),
    );
    return Promise.resolve(
      ok(this.page(rows, 'recent', query.cursor, query.limit).map((r) => this.toRecord(r))),
    );
  }

  private page(
    rows: readonly ReviewProps[],
    sort: ReviewSort,
    cursor: ReviewCursor | null,
    limit: number,
  ): ReviewProps[] {
    const compare = compareForSort(sort);
    return rows
      .filter((r) => cursor === null || isAfterCursor(keysOf(r), cursor))
      .sort((a, b) => compare(keysOf(a), keysOf(b)))
      .slice(0, limit);
  }

  /** Active business; for a product also an active (not draft, not archived) product. */
  private isPublicSubject(review: ReviewProps): boolean {
    const business = this.store.businesses.get(review.organizationId);
    if (!business?.active) return false;
    if (review.subjectType === 'business') return true;
    const product = this.store.products.get(review.subjectId);
    return (
      product !== undefined && product.active && product.organizationId === review.organizationId
    );
  }

  private authorName(userId: string): string | null {
    const profile = this.store.reviewers.get(userId);
    return profile === undefined || profile.deleted ? null : maskAuthorName(profile.displayName);
  }

  private toView(review: ReviewProps, viewerId: UserId | null): PublicReviewView {
    return {
      id: review.id,
      organizationId: review.organizationId,
      subjectType: review.subjectType,
      subjectId: review.subjectId,
      rating: review.rating,
      title: review.title,
      body: review.body,
      photoFileIds: [...review.photoFileIds],
      verifiedPurchase: review.verifiedPurchase,
      status: review.status,
      authorName: this.authorName(review.userId),
      postedAt: review.postedAt,
      editedAt: review.editedAt,
      helpfulCount: review.helpfulCount,
      reply: toReplyView(this.store.replies.get(review.id) ?? null),
      viewerIsAuthor: viewerId !== null && review.userId === viewerId,
      viewerHasVoted:
        viewerId !== null && this.store.votes.has(this.store.voteKey(review.id, viewerId)),
    };
  }

  private toRecord(review: ReviewProps): ReviewRecord {
    const reply = this.store.replies.get(review.id);
    return {
      review: { ...review, photoFileIds: [...review.photoFileIds] },
      reply: reply === undefined ? null : { ...reply },
      authorName: this.authorName(review.userId),
    };
  }
}
