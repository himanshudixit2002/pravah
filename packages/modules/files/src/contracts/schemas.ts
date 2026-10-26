import { z } from 'zod';
import { IMAGE_TRANSFORM_LIMITS, RESIZE_MODES } from '../domain/image-transform';
import { STORAGE_PATH_MAX_LENGTH } from '../domain/storage-path';
import {
  FILE_PURPOSES,
  FILE_STATUSES,
  FILE_VISIBILITIES,
  OWNER_ID_MAX_LENGTH,
  OWNER_TYPE_PATTERN,
  STORAGE_BUCKETS,
} from '../domain/types';

/** One of `FILE_PURPOSES`. */
export const FilePurposeSchema = z.enum(FILE_PURPOSES);
/** `public` or `private`. */
export const FileVisibilitySchema = z.enum(FILE_VISIBILITIES);
/** `pending`, `ready` or `deleted`. */
export const FileStatusSchema = z.enum(FILE_STATUSES);
/** `public-media` or `private-docs`. */
export const StorageBucketSchema = z.enum(STORAGE_BUCKETS);
/** An object key: non-empty, at most 512 characters (the domain checks its segments). */
export const StoragePathSchema = z.string().min(1).max(STORAGE_PATH_MAX_LENGTH);

/** `(ownerType, ownerId)`: a lower snake case type and an id of 1 to 128 characters. */
export const OwnerRefSchema = z.object({
  ownerType: z.string().regex(OWNER_TYPE_PATTERN, 'lower snake case, 2 to 40 characters'),
  ownerId: z.string().trim().min(1).max(OWNER_ID_MAX_LENGTH),
});
/** A parsed `OwnerRefSchema`. */
export type OwnerRefInput = z.infer<typeof OwnerRefSchema>;

const dimension = z.number().int().positive().max(IMAGE_TRANSFORM_LIMITS.maxDimension);

/**
 * Image transform: width and height up to 5000, quality 20 to 100, a resize mode, `format:
 * 'origin'`.
 */
export const ImageTransformSchema = z.object({
  width: dimension.optional(),
  height: dimension.optional(),
  quality: z
    .number()
    .int()
    .min(IMAGE_TRANSFORM_LIMITS.minQuality)
    .max(IMAGE_TRANSFORM_LIMITS.maxQuality)
    .optional(),
  resize: z.enum(RESIZE_MODES).optional(),
  format: z.literal('origin').optional(),
});
/** A parsed `ImageTransformSchema`. */
export type ImageTransformInput = z.infer<typeof ImageTransformSchema>;
