import { z } from 'zod';
import { FilePurposeSchema, OwnerRefSchema, StorageBucketSchema } from './schemas';

/** Largest size a client may declare: the biggest cap of the matrix (50 MB). */
export const MAX_DECLARED_SIZE_BYTES = 50 * 1024 * 1024;
/** Longest display name accepted (the `file_name` check). */
export const MAX_FILE_NAME_LENGTH = 255;

/** Control characters have no place in a display name; the table check mirrors this. */
const CONTROL_CHARACTERS = /[\p{Cc}]/u;

/** What a client sends before uploading. The server validates the matrix and hands back a signed target. */
export const RequestUploadInputSchema = z.object({
  purpose: FilePurposeSchema,
  contentType: z.string().trim().min(3).max(255),
  sizeBytes: z.number().int().positive().max(MAX_DECLARED_SIZE_BYTES),
  /** Original file name, stored as `fileName` for display only; storage paths and types never use it. */
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(MAX_FILE_NAME_LENGTH)
    .refine((value) => !CONTROL_CHARACTERS.test(value), 'control characters are not allowed')
    .optional(),
  /** For user-owned uploads addressed to a business (claim uploads). Ignored for organization files. */
  organizationId: z.uuid().optional(),
  /** Attach immediately; otherwise the organization or user is the owner until `AttachFile`. */
  owner: OwnerRefSchema.optional(),
});
/** Input of `RequestUploadUseCase`. */
export type RequestUploadInput = z.infer<typeof RequestUploadInputSchema>;

/** The pending file id and the signed target the client PUTs the bytes to. */
export const RequestUploadOutputSchema = z.object({
  fileId: z.uuid(),
  uploadUrl: z.url(),
  token: z.string(),
  bucket: StorageBucketSchema,
  path: z.string(),
  contentType: z.string(),
  maxBytes: z.number().int().positive(),
  expiresAt: z.iso.datetime(),
});
/** Output of `RequestUploadUseCase`. */
export type RequestUploadOutput = z.infer<typeof RequestUploadOutputSchema>;
