'use server';

import { FinalizeUploadInputSchema, RequestUploadInputSchema } from '@pravah/files';
import { z } from 'zod';
import { defineAction } from '../action';

/** Organization files need the organization in the URL; user files (avatars, claim uploads) do not. */
const OrgScope = z.object({ orgSlug: z.string().min(1).max(60).optional() });

/**
 * Step 1 of an upload: the files module validates purpose, type, size and quota, writes a pending
 * row (RLS) and returns a signed URL the browser PUTs the bytes to.
 */
export const requestUpload = defineAction(
  RequestUploadInputSchema.extend(OrgScope.shape),
  async ({ orgSlug, ...input }, { actor, orgActor, container }) => {
    const [{ ctx }, { files }] = await Promise.all([
      orgSlug ? orgActor(orgSlug) : actor(),
      container(),
    ]);
    return files.requestUpload.execute(input, ctx);
  },
  { name: 'requestUpload' },
);

/** Step 3: confirms the bytes with storage, re-checks size and type, and marks the file ready. */
export const finalizeUpload = defineAction(
  FinalizeUploadInputSchema.extend(OrgScope.shape),
  async ({ orgSlug, ...input }, { actor, orgActor, container }) => {
    const [{ ctx }, { files }] = await Promise.all([
      orgSlug ? orgActor(orgSlug) : actor(),
      container(),
    ]);
    return files.finalizeUpload.execute(input, ctx);
  },
  { name: 'finalizeUpload' },
);
