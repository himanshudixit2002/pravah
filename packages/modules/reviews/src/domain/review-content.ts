import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { BODY_MAX_LENGTH, MAX_PHOTOS, TITLE_MAX_LENGTH, isRating, type Rating } from './types';
import { invalid, optionalText, uuidList } from './validation';

/** What an author writes: the part of a review that edits replace and the history keeps. */
export interface ReviewContent {
  readonly rating: Rating;
  readonly title: string | null;
  readonly body: string | null;
  /** File ids of the photos, cover first. */
  readonly photoFileIds: readonly string[];
}

export interface ReviewContentInput {
  readonly rating: number;
  readonly title?: string | null | undefined;
  readonly body?: string | null | undefined;
  readonly photoFileIds?: readonly string[] | undefined;
}

/** An edit: only the fields present change. */
export interface ReviewContentPatch {
  readonly rating?: number | undefined;
  readonly title?: string | null | undefined;
  readonly body?: string | null | undefined;
  readonly photoFileIds?: readonly string[] | undefined;
}

export function validateRating(value: number): Result<Rating, DomainError> {
  return isRating(value) ? ok(value) : err(invalid('rating', 'must be a whole number from 1 to 5'));
}

/**
 * A review is at least a star rating; title (120), body (4000) and up to five distinct photos are
 * optional. Text is trimmed and blank text becomes `null`, so "edited to the same text" is a no-op.
 */
export function validateContent(input: ReviewContentInput): Result<ReviewContent, DomainError> {
  const rating = validateRating(input.rating);
  if (!rating.ok) return rating;
  const title = optionalText('title', input.title, TITLE_MAX_LENGTH);
  if (!title.ok) return title;
  const body = optionalText('body', input.body, BODY_MAX_LENGTH);
  if (!body.ok) return body;
  const photos = uuidList('photoFileIds', input.photoFileIds ?? [], MAX_PHOTOS);
  if (!photos.ok) return photos;
  return ok({
    rating: rating.value,
    title: title.value,
    body: body.value,
    photoFileIds: photos.value,
  });
}

/** Applies a patch over the current content and re-validates the result. */
export function applyContentPatch(
  current: ReviewContent,
  patch: ReviewContentPatch,
): Result<ReviewContent, DomainError> {
  return validateContent({
    rating: patch.rating ?? current.rating,
    title: patch.title === undefined ? current.title : patch.title,
    body: patch.body === undefined ? current.body : patch.body,
    photoFileIds: patch.photoFileIds ?? current.photoFileIds,
  });
}

export function sameContent(a: ReviewContent, b: ReviewContent): boolean {
  return (
    a.rating === b.rating &&
    a.title === b.title &&
    a.body === b.body &&
    a.photoFileIds.length === b.photoFileIds.length &&
    a.photoFileIds.every((id, i) => id === b.photoFileIds[i])
  );
}

/** Photos added by an edit (the ones a photo check must still verify). */
export function addedPhotos(before: ReviewContent, after: ReviewContent): readonly string[] {
  const known = new Set(before.photoFileIds);
  return after.photoFileIds.filter((id) => !known.has(id));
}
