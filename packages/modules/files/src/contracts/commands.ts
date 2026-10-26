import { z } from 'zod';
import { FilePurposeSchema, ImageTransformSchema, OwnerRefSchema } from './schemas';

/**
 * Longest signed URL a caller may ask for (7 days); the use case also applies the configured cap.
 */
export const MAX_SIGNED_URL_TTL_SECONDS = 7 * 24 * 60 * 60;

/** `FinalizeUpload`: the file id plus what the client knows about the bytes (storage wins). */
export const FinalizeUploadInputSchema = z.object({
  fileId: z.uuid(),
  /** Client-reported values; storage's own report wins when it has one. Empty objects are refused. */
  sizeBytes: z.number().int().positive().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  checksum: z.string().trim().min(1).max(128).optional(),
});
/** Input of `FinalizeUploadUseCase`. */
export type FinalizeUploadInput = z.infer<typeof FinalizeUploadInputSchema>;

/** `GetFileUrl`: an optional lifetime for private files and an optional image transform. */
export const GetFileUrlInputSchema = z.object({
  fileId: z.uuid(),
  expiresInSeconds: z.number().int().positive().max(MAX_SIGNED_URL_TTL_SECONDS).optional(),
  transform: ImageTransformSchema.optional(),
});
/** Input of `GetFileUrlUseCase`. */
export type GetFileUrlInput = z.infer<typeof GetFileUrlInputSchema>;

/** `GetFileQuery`: one file by id. */
export const GetFileInputSchema = z.object({ fileId: z.uuid() });
/** Input of `GetFileQuery`. */
export type GetFileInput = z.infer<typeof GetFileInputSchema>;

/** `DeleteFile`: soft-deletes one file. */
export const DeleteFileInputSchema = z.object({ fileId: z.uuid() });
/** Input of `DeleteFileUseCase`. */
export type DeleteFileInput = z.infer<typeof DeleteFileInputSchema>;

/** `AttachFile`: points a file at the entity that uses it. */
export const AttachFileInputSchema = z.object({
  fileId: z.uuid(),
  owner: OwnerRefSchema,
});
/** Input of `AttachFileUseCase`. */
export type AttachFileInput = z.infer<typeof AttachFileInputSchema>;

/** `ListFilesForOwner`: one owner, an optional purpose, a page size and a keyset cursor. */
export const ListFilesForOwnerInputSchema = z.object({
  owner: OwnerRefSchema,
  purpose: FilePurposeSchema.optional(),
  includeDeleted: z.boolean().optional(),
  limit: z.number().int().positive().optional(),
  cursor: z.string().optional(),
});
/** Input of `ListFilesForOwnerUseCase`. */
export type ListFilesForOwnerInput = z.infer<typeof ListFilesForOwnerInputSchema>;

/** `PurgeDeletedFiles` (service role): grace period override and batch size. */
export const PurgeDeletedFilesInputSchema = z.object({
  /** Files deleted longer ago than this are purged. */
  graceSeconds: z.number().int().nonnegative().optional(),
  limit: z.number().int().positive().max(500).optional(),
});
/** Input of `PurgeDeletedFilesUseCase`. */
export type PurgeDeletedFilesInput = z.infer<typeof PurgeDeletedFilesInputSchema>;

/** What one purge run removed and what it could not. */
export const PurgeDeletedFilesOutputSchema = z.object({
  /** Soft-deleted files whose bytes and rows are gone. */
  purged: z.number().int().nonnegative(),
  /** Abandoned upload intents (still `pending` past their TTL) whose bytes and rows are gone. */
  expiredIntents: z.number().int().nonnegative(),
  /** Files of either kind whose bytes could not be removed; their rows stay for the next run. */
  failed: z.array(z.uuid()),
});
/** Output of `PurgeDeletedFilesUseCase`. */
export type PurgeDeletedFilesOutput = z.infer<typeof PurgeDeletedFilesOutputSchema>;

/** `GetStorageUsage`: no input; the organization comes from the session. */
export const GetStorageUsageInputSchema = z.object({});
/** Input of `GetStorageUsageQuery`. */
export type GetStorageUsageInput = z.infer<typeof GetStorageUsageInputSchema>;
