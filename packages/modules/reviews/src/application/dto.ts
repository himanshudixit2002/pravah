import {
  type AggregateDto,
  type BusinessReplyDto,
  type BusinessReviewDto,
  type OwnReviewDto,
  type ReplyResultDto,
  type ReviewDto,
  type ReviewEditDto,
} from '../contracts/dtos';
import {
  EMPTY_HISTOGRAM,
  averageOf,
  type Histogram,
  type RatingAggregate,
} from '../domain/rating-aggregate';
import { type ReplyProps } from '../domain/reply';
import { Review, type ReviewEdit, type ReviewProps } from '../domain/review';
import { cursorAfter, encodeReviewCursor, type SortKeys } from '../domain/review-cursor';
import { toReplyView, type PublicReviewView, type ReviewRecord } from '../domain/review-view';
import { type ReviewSort, type SubjectRef } from '../domain/types';

const iso = (d: Date): string => d.toISOString();
const isoOrNull = (d: Date | null): string | null => (d === null ? null : d.toISOString());

export function toReviewDto(view: PublicReviewView): ReviewDto {
  return {
    id: view.id,
    organizationId: view.organizationId,
    subjectType: view.subjectType,
    subjectId: view.subjectId,
    rating: view.rating,
    title: view.title,
    body: view.body,
    photoFileIds: [...view.photoFileIds],
    verifiedPurchase: view.verifiedPurchase,
    authorName: view.authorName,
    postedAt: iso(view.postedAt),
    editedAt: isoOrNull(view.editedAt),
    helpfulCount: view.helpfulCount,
    reply:
      view.reply === null
        ? null
        : {
            body: view.reply.body,
            repliedAt: iso(view.reply.repliedAt),
            editedAt: isoOrNull(view.reply.editedAt),
          },
    viewerIsAuthor: view.viewerIsAuthor,
    viewerHasVoted: view.viewerHasVoted,
  };
}

function toEditDto(edit: ReviewEdit): ReviewEditDto {
  return {
    rating: edit.rating,
    title: edit.title,
    body: edit.body,
    photoFileIds: [...edit.photoFileIds],
    replacedAt: iso(edit.replacedAt),
  };
}

/** The public projection of a full record (what anyone would see, plus the caller flags). */
export function recordToView(
  record: ReviewRecord,
  viewer: { readonly isAuthor: boolean; readonly hasVoted: boolean },
): PublicReviewView {
  const r = record.review;
  return {
    id: r.id,
    organizationId: r.organizationId,
    subjectType: r.subjectType,
    subjectId: r.subjectId,
    rating: r.rating,
    title: r.title,
    body: r.body,
    photoFileIds: r.photoFileIds,
    verifiedPurchase: r.verifiedPurchase,
    status: r.status,
    authorName: record.authorName,
    postedAt: r.postedAt,
    editedAt: r.editedAt,
    helpfulCount: r.helpfulCount,
    reply: toReplyView(record.reply),
    viewerIsAuthor: viewer.isAuthor,
    viewerHasVoted: viewer.hasVoted,
  };
}

/** "Reviews I wrote": the record plus what the author may still do at `now`. */
export function toOwnReviewDto(record: ReviewRecord, now: Date): OwnReviewDto {
  const review = Review.rehydrate(record.review);
  const r = record.review;
  return {
    ...toReviewDto(recordToView(record, { isAuthor: true, hasVoted: false })),
    status: r.status,
    version: r.version,
    invoiceId: r.invoiceId,
    editableUntil: iso(review.editableUntil()),
    canEdit: review.canEdit(now).ok,
    editsRemaining: review.editsRemaining(),
    editHistory: r.editHistory.map(toEditDto),
    removedReason: r.removedReason,
    moderationReason: r.moderationReason,
  };
}

function toBusinessReplyDto(reply: ReplyProps): BusinessReplyDto {
  return {
    body: reply.body,
    repliedAt: iso(reply.repliedAt),
    editedAt: isoOrNull(reply.editedAt),
    repliedBy: reply.repliedBy,
    editedBy: reply.editedBy,
    version: reply.version,
  };
}

export function toBusinessReviewDto(record: ReviewRecord): BusinessReviewDto {
  const r: ReviewProps = record.review;
  const {
    reply: _reply,
    viewerIsAuthor: _a,
    viewerHasVoted: _v,
    ...base
  } = toReviewDto(recordToView(record, { isAuthor: false, hasVoted: false }));
  return {
    ...base,
    status: r.status,
    customerId: r.customerId,
    invoiceId: r.invoiceId,
    editHistory: r.editHistory.map(toEditDto),
    removedReason: r.removedReason,
    moderationReason: r.moderationReason,
    moderatedAt: isoOrNull(r.moderatedAt),
    reply: record.reply === null ? null : toBusinessReplyDto(record.reply),
  };
}

export function toReplyResultDto(reply: ReplyProps): ReplyResultDto {
  return {
    ...toBusinessReplyDto(reply),
    reviewId: reply.reviewId,
    organizationId: reply.organizationId,
  };
}

function histogramDto(histogram: Histogram): AggregateDto['histogram'] {
  return {
    '1': histogram[1],
    '2': histogram[2],
    '3': histogram[3],
    '4': histogram[4],
    '5': histogram[5],
  };
}

/** A subject without reviews still has an aggregate: zero reviews, no average. */
export function toAggregateDto(
  aggregate: RatingAggregate | null,
  subject: SubjectRef,
): AggregateDto {
  if (aggregate === null) {
    return {
      subjectType: subject.subjectType,
      subjectId: subject.subjectId.toLowerCase(),
      organizationId: null,
      count: 0,
      average: null,
      histogram: histogramDto(EMPTY_HISTOGRAM),
      updatedAt: null,
    };
  }
  return {
    subjectType: aggregate.subjectType,
    subjectId: aggregate.subjectId,
    organizationId: aggregate.organizationId,
    count: aggregate.count,
    average: averageOf(aggregate),
    histogram: histogramDto(aggregate.histogram),
    updatedAt: iso(aggregate.updatedAt),
  };
}

export function viewKeys(view: PublicReviewView): SortKeys {
  return {
    id: view.id,
    postedAt: view.postedAt,
    rating: view.rating,
    helpfulCount: view.helpfulCount,
  };
}

export function recordKeys(record: ReviewRecord): SortKeys {
  const r = record.review;
  return { id: r.id, postedAt: r.postedAt, rating: r.rating, helpfulCount: r.helpfulCount };
}

/**
 * Builds a page from `limit + 1` rows: the extra row only says another page exists, and the cursor
 * points after the last kept row in the listing's sort.
 */
export function toPage<T, D>(
  rows: readonly T[],
  limit: number,
  sort: ReviewSort,
  keysOf: (row: T) => SortKeys,
  map: (row: T) => D,
): { items: D[]; nextCursor: string | null } {
  const kept = rows.slice(0, limit);
  const last = kept[kept.length - 1];
  const nextCursor =
    rows.length > limit && last !== undefined
      ? encodeReviewCursor(cursorAfter(sort, keysOf(last)))
      : null;
  return { items: kept.map(map), nextCursor };
}
