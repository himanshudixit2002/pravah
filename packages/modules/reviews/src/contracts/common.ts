import { MAX_PAGE_SIZE } from '@pravah/kernel';
import { z } from 'zod';
import { REVIEW_SORTS, REVIEW_STATUSES, REMOVED_REASONS, SUBJECT_TYPES } from '../domain/types';

export const UuidSchema = z.uuid();
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
export const VersionSchema = z.number().int().positive();
export const SubjectTypeSchema = z.enum(SUBJECT_TYPES);
export const ReviewStatusSchema = z.enum(REVIEW_STATUSES);
export const ReviewSortSchema = z.enum(REVIEW_SORTS);
export const RemovedReasonSchema = z.enum(REMOVED_REASONS);
export const RatingSchema = z.number().int().min(1).max(5);

/**
 * Free text at the boundary: a generous ceiling against oversized payloads. The domain trims and
 * applies the exact limit in characters (code points), which a UTF-16 `max` here could not.
 */
export function boundedText(maxCharacters: number) {
  return z.string().max(maxCharacters * 4);
}

/** Keyset paging: an opaque cursor from the previous page and a page size (1-100, default 25). */
export const PageInputShape = {
  cursor: z.string().min(1).max(512).nullable().optional(),
  limit: z.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
};

export function pageDtoSchema<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}
