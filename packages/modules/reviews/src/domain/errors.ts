import { defineError } from '@pravah/kernel';

/**
 * Stable error codes of the reviews context. SQL functions raise `'<CODE>: detail'` and the Supabase
 * adapters map the leading code back to these factories, so one list serves both sides.
 */
export const ReviewErrors = {
  ReviewNotFound: defineError('REVIEW_NOT_FOUND', 'Review not found'),
  SubjectNotFound: defineError(
    'REVIEW_SUBJECT_NOT_FOUND',
    'This business or product cannot be reviewed',
  ),
  AlreadyReviewed: defineError(
    'REVIEW_ALREADY_EXISTS',
    'You have already reviewed this; edit your review instead',
  ),
  SelfReview: defineError(
    'REVIEW_SELF_REVIEW',
    'Members of a business cannot review it or its products',
  ),
  InvoiceNotEligible: defineError(
    'REVIEW_INVOICE_NOT_ELIGIBLE',
    'This invoice cannot verify the purchase',
  ),
  PhotosNotUsable: defineError(
    'REVIEW_PHOTOS_NOT_USABLE',
    'Upload the photos yourself as public images before attaching them',
  ),
  EditWindowClosed: defineError(
    'REVIEW_EDIT_WINDOW_CLOSED',
    'Reviews can be edited only within 30 days of posting',
  ),
  EditLimitReached: defineError(
    'REVIEW_EDIT_LIMIT_REACHED',
    'This review has been edited too many times',
  ),
  NotEditable: defineError('REVIEW_NOT_EDITABLE', 'Only a published review can be edited'),
  NotVisible: defineError('REVIEW_NOT_VISIBLE', 'This review is not published'),
  OwnReviewVote: defineError('REVIEW_OWN_VOTE', 'You cannot vote on your own review'),
  OwnReviewReport: defineError('REVIEW_OWN_REPORT', 'You cannot report your own review'),
  ReviewRemoved: defineError('REVIEW_REMOVED', 'This review has been removed'),
  CursorInvalid: defineError('REVIEW_CURSOR_INVALID', 'This page link is no longer valid'),
} as const;

export type ReviewErrorCode = (typeof ReviewErrors)[keyof typeof ReviewErrors]['code'];

/** Why an invoice did not verify a purchase (`details.reason` of `REVIEW_INVOICE_NOT_ELIGIBLE`). */
export const INVOICE_REJECTION_REASONS = [
  'not_found',
  'not_issued',
  'too_old',
  'product_not_on_invoice',
] as const;
export type InvoiceRejectionReason = (typeof INVOICE_REJECTION_REASONS)[number];
