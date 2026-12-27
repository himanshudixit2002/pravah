import {
  MAX_REVIEW_PHOTOS,
  REVIEW_BODY_MAX,
  REVIEW_TITLE_MAX,
  type LocalPhoto,
  type PostReviewInput,
  type ReviewSubjectType,
} from '../data/reviews';

export interface ReviewDraft {
  readonly rating: number;
  readonly title: string;
  readonly body: string;
  readonly photos: readonly LocalPhoto[];
}

export type ReviewProblem = 'ratingRequired' | 'titleTooLong' | 'bodyTooLong' | 'tooManyPhotos';

/** Adds picked photos up to the limit, ignoring ones already chosen. */
export function addPhotos(current: readonly LocalPhoto[], picked: readonly LocalPhoto[]): LocalPhoto[] {
  const next = [...current];
  for (const photo of picked) {
    if (next.length >= MAX_REVIEW_PHOTOS) break;
    if (!next.some((existing) => existing.uri === photo.uri)) next.push(photo);
  }
  return next;
}

export interface ReviewSubjectRef {
  readonly subjectType: ReviewSubjectType;
  readonly subjectId: string;
  readonly organizationId: string;
}

/** The post input, or the first problem (a review needs stars; text is optional). */
export function toPostReview(
  subject: ReviewSubjectRef,
  draft: ReviewDraft,
  invoiceId: string | null,
): { readonly ok: true; readonly value: PostReviewInput } | { readonly ok: false; readonly problem: ReviewProblem } {
  if (!Number.isInteger(draft.rating) || draft.rating < 1 || draft.rating > 5) {
    return { ok: false, problem: 'ratingRequired' };
  }
  const title = draft.title.trim();
  const body = draft.body.trim();
  if (title.length > REVIEW_TITLE_MAX) return { ok: false, problem: 'titleTooLong' };
  if (body.length > REVIEW_BODY_MAX) return { ok: false, problem: 'bodyTooLong' };
  if (draft.photos.length > MAX_REVIEW_PHOTOS) return { ok: false, problem: 'tooManyPhotos' };
  return {
    ok: true,
    value: {
      ...subject,
      rating: draft.rating,
      title: title === '' ? null : title,
      body: body === '' ? null : body,
      photos: draft.photos,
      invoiceId,
    },
  };
}
