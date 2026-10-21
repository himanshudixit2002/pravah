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

export const FilePurposeSchema = z.enum(FILE_PURPOSES);
export const FileVisibilitySchema = z.enum(FILE_VISIBILITIES);
export const FileStatusSchema = z.enum(FILE_STATUSES);
export const StorageBucketSchema = z.enum(STORAGE_BUCKETS);
export const StoragePathSchema = z.string().min(1).max(STORAGE_PATH_MAX_LENGTH);

export const OwnerRefSchema = z.object({
  ownerType: z.string().regex(OWNER_TYPE_PATTERN, 'lower snake case, 2 to 40 characters'),
  ownerId: z.string().trim().min(1).max(OWNER_ID_MAX_LENGTH),
});
export type OwnerRefInput = z.infer<typeof OwnerRefSchema>;

const dimension = z.number().int().positive().max(IMAGE_TRANSFORM_LIMITS.maxDimension);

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
export type ImageTransformInput = z.infer<typeof ImageTransformSchema>;
