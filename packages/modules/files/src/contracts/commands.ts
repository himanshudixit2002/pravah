import { z } from 'zod';
import { FilePurposeSchema, ImageTransformSchema, OwnerRefSchema } from './schemas';

export const MAX_SIGNED_URL_TTL_SECONDS = 7 * 24 * 60 * 60;

export const FinalizeUploadInputSchema = z.object({
  fileId: z.uuid(),
  /** Client-reported values; storage's own report wins when it has one. */
  sizeBytes: z.number().int().nonnegative().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  checksum: z.string().trim().min(1).max(128).optional(),
});
export type FinalizeUploadInput = z.infer<typeof FinalizeUploadInputSchema>;

export const GetFileUrlInputSchema = z.object({
  fileId: z.uuid(),
  expiresInSeconds: z.number().int().positive().max(MAX_SIGNED_URL_TTL_SECONDS).optional(),
  transform: ImageTransformSchema.optional(),
});
export type GetFileUrlInput = z.infer<typeof GetFileUrlInputSchema>;

export const GetFileInputSchema = z.object({ fileId: z.uuid() });
export type GetFileInput = z.infer<typeof GetFileInputSchema>;

export const DeleteFileInputSchema = z.object({ fileId: z.uuid() });
export type DeleteFileInput = z.infer<typeof DeleteFileInputSchema>;

export const AttachFileInputSchema = z.object({
  fileId: z.uuid(),
  owner: OwnerRefSchema,
});
export type AttachFileInput = z.infer<typeof AttachFileInputSchema>;

export const ListFilesForOwnerInputSchema = z.object({
  owner: OwnerRefSchema,
  purpose: FilePurposeSchema.optional(),
  includeDeleted: z.boolean().optional(),
  limit: z.number().int().positive().optional(),
  cursor: z.string().optional(),
});
export type ListFilesForOwnerInput = z.infer<typeof ListFilesForOwnerInputSchema>;

export const PurgeDeletedFilesInputSchema = z.object({
  /** Files deleted longer ago than this are purged. */
  graceSeconds: z.number().int().nonnegative().optional(),
  limit: z.number().int().positive().max(500).optional(),
});
export type PurgeDeletedFilesInput = z.infer<typeof PurgeDeletedFilesInputSchema>;

export const PurgeDeletedFilesOutputSchema = z.object({
  purged: z.number().int().nonnegative(),
  failed: z.array(z.uuid()),
});
export type PurgeDeletedFilesOutput = z.infer<typeof PurgeDeletedFilesOutputSchema>;

export const GetStorageUsageInputSchema = z.object({});
export type GetStorageUsageInput = z.infer<typeof GetStorageUsageInputSchema>;
