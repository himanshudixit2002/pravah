import { type Id } from '@pravah/kernel';

/** What can be reviewed. A business review's subject id is the organization id itself. */
export const SUBJECT_TYPES = ['business', 'product'] as const;
export type SubjectType = (typeof SUBJECT_TYPES)[number];

/**
 * `visible` reviews are public and count towards the rating; `hidden` ones wait on moderation;
 * `removed` is terminal (author deletion or a moderation removal) and frees the one-per-subject slot.
 */
export const REVIEW_STATUSES = ['visible', 'hidden', 'removed'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

/** Why a review was removed: its author deleted it, or a platform moderator removed it. */
export const REMOVED_REASONS = ['author', 'moderation'] as const;
export type RemovedReason = (typeof REMOVED_REASONS)[number];

/** Public listing orders; each has a keyset cursor ending in `(posted_at, id)`. */
export const REVIEW_SORTS = ['recent', 'highest', 'lowest', 'most_helpful'] as const;
export type ReviewSort = (typeof REVIEW_SORTS)[number];

export const RATING_MIN = 1;
export const RATING_MAX = 5;
export const RATING_VALUES = [1, 2, 3, 4, 5] as const;
export type Rating = (typeof RATING_VALUES)[number];

export const TITLE_MAX_LENGTH = 120;
export const BODY_MAX_LENGTH = 4000;
export const REPLY_MAX_LENGTH = 2000;
export const MAX_PHOTOS = 5;
/** Authors may edit for this many days after posting; every edit keeps the previous version. */
export const EDIT_WINDOW_DAYS = 30;
/** Bounds the history a single review can accumulate inside its edit window. */
export const MAX_EDITS = 10;
/** An invoice proves a purchase for this many days after it was issued. */
export const VERIFIED_PURCHASE_WINDOW_DAYS = 90;

export const DAY_MS = 86_400_000;

export type ReviewId = Id<'ReviewId'>;
export type InvoiceId = Id<'InvoiceId'>;
export type FileId = Id<'FileId'>;

export function isSubjectType(value: unknown): value is SubjectType {
  return typeof value === 'string' && (SUBJECT_TYPES as readonly string[]).includes(value);
}

export function isRating(value: unknown): value is Rating {
  return typeof value === 'number' && (RATING_VALUES as readonly number[]).includes(value);
}

/** A reviewable thing: the business itself or one of its products. */
export interface SubjectRef {
  readonly subjectType: SubjectType;
  readonly subjectId: string;
}

/** Map key for per-subject rows (aggregates, the in-memory unique index). */
export function subjectKey(subject: SubjectRef): string {
  return `${subject.subjectType}:${subject.subjectId.toLowerCase()}`;
}
