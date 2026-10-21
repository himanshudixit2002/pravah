import { z } from 'zod';
import { defineEvent } from '../envelope';
import { IsoDateTimeSchema, UuidSchema } from '../schemas';

export const BusinessFollowed = defineEvent(
  'BusinessFollowed',
  1,
  z.object({ organizationId: UuidSchema, userId: UuidSchema }),
);
export const BusinessUnfollowed = defineEvent(
  'BusinessUnfollowed',
  1,
  z.object({ organizationId: UuidSchema, userId: UuidSchema }),
);
export const AnnouncementPublished = defineEvent(
  'AnnouncementPublished',
  1,
  z.object({
    organizationId: UuidSchema,
    announcementId: UuidSchema,
    title: z.string(),
    publishedAt: IsoDateTimeSchema,
    audience: z.enum(['followers', 'segment']),
    segmentId: UuidSchema.nullable(),
  }),
);

export const marketplaceEvents = {
  BusinessFollowed,
  BusinessUnfollowed,
  AnnouncementPublished,
} as const;
