import { z } from 'zod';
import { defineEvent } from '../envelope';
import { UuidSchema } from '../schemas';

export const FileUploaded = defineEvent(
  'FileUploaded',
  1,
  z.object({
    organizationId: UuidSchema.nullable(),
    fileId: UuidSchema,
    ownerType: z.string(),
    ownerId: z.string().nullable(),
    contentType: z.string(),
    sizeBytes: z.number().int().nonnegative(),
    visibility: z.enum(['public', 'private']),
  }),
);

export const fileEvents = { FileUploaded } as const;
