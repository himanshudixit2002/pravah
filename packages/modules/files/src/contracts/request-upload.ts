import { z } from 'zod';
import { FilePurposeSchema, OwnerRefSchema, StorageBucketSchema } from './schemas';

export const MAX_DECLARED_SIZE_BYTES = 50 * 1024 * 1024;

/** What a client sends before uploading. The server validates the matrix and hands back a signed target. */
export const RequestUploadInputSchema = z.object({
  purpose: FilePurposeSchema,
  contentType: z.string().trim().min(3).max(255),
  sizeBytes: z.number().int().positive().max(MAX_DECLARED_SIZE_BYTES),
  /** Original file name, kept for display only; storage paths never use it. */
  fileName: z.string().trim().max(255).optional(),
  /** For user-owned uploads addressed to a business (claim uploads). Ignored for organization files. */
  organizationId: z.uuid().optional(),
  /** Attach immediately; otherwise the organization or user is the owner until `AttachFile`. */
  owner: OwnerRefSchema.optional(),
});
export type RequestUploadInput = z.infer<typeof RequestUploadInputSchema>;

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
export type RequestUploadOutput = z.infer<typeof RequestUploadOutputSchema>;
