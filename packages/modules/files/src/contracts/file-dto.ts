import { z } from 'zod';
import {
  FilePurposeSchema,
  FileStatusSchema,
  FileVisibilitySchema,
  StorageBucketSchema,
} from './schemas';

/** The file row as the UI and other modules see it. Dates are ISO strings. */
export const FileDtoSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid().nullable(),
  ownerUserId: z.uuid().nullable(),
  bucket: StorageBucketSchema,
  path: z.string(),
  contentType: z.string(),
  /** Display name supplied at upload time, when the client sent one. */
  fileName: z.string().nullable(),
  sizeBytes: z.number().int().nonnegative(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  visibility: FileVisibilitySchema,
  purpose: FilePurposeSchema,
  status: FileStatusSchema,
  ownerType: z.string(),
  ownerId: z.string(),
  checksum: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  deletedAt: z.iso.datetime().nullable(),
});
/** A file row as other modules and the UI see it. */
export type FileDto = z.infer<typeof FileDtoSchema>;

/** `GetFileUrl` result: a public URL (no expiry) or a signed, expiring one. */
export const FileUrlDtoSchema = z.object({
  fileId: z.uuid(),
  url: z.url(),
  visibility: FileVisibilitySchema,
  /** `null` for public URLs, which never expire. */
  expiresAt: z.iso.datetime().nullable(),
});
/** Output of `GetFileUrlUseCase`. */
export type FileUrlDto = z.infer<typeof FileUrlDtoSchema>;

/** Quota headroom of the organization the session is bound to. */
export const StorageUsageDtoSchema = z.object({
  organizationId: z.uuid(),
  usedBytes: z.number().int().nonnegative(),
  /** `null` means unlimited. */
  limitBytes: z.number().int().nonnegative().nullable(),
  remainingBytes: z.number().int().nonnegative().nullable(),
});
/** Output of `GetStorageUsageQuery`. */
export type StorageUsageDto = z.infer<typeof StorageUsageDtoSchema>;
