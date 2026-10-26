import { z } from 'zod';
import { ANNOUNCEMENT_STATUSES } from '../domain/announcement';
import { AUDIENCES, MARKETPLACE_LIMITS } from '../domain/types';
import {
  IsoDateTimeSchema,
  PageInputSchema,
  UuidSchema,
  VersionSchema,
  pageSchema,
} from './common';

export const AudienceSchema = z.enum(AUDIENCES);
export const AnnouncementStatusSchema = z.enum(ANNOUNCEMENT_STATUSES);

const TitleSchema = z.string().trim().min(1).max(MARKETPLACE_LIMITS.announcementTitleMax);
const BodySchema = z.string().trim().min(1).max(MARKETPLACE_LIMITS.announcementBodyMax);
const MediaSchema = z.array(UuidSchema).max(MARKETPLACE_LIMITS.announcementMediaMax);

export const CreateAnnouncementInputSchema = z.object({
  title: TitleSchema,
  body: BodySchema,
  mediaFileIds: MediaSchema.optional(),
  audience: AudienceSchema,
  segmentId: UuidSchema.nullable().optional(),
});
export type CreateAnnouncementInput = z.input<typeof CreateAnnouncementInputSchema>;

export const UpdateAnnouncementInputSchema = z.object({
  announcementId: UuidSchema,
  expectedVersion: VersionSchema,
  title: TitleSchema.optional(),
  body: BodySchema.optional(),
  mediaFileIds: MediaSchema.optional(),
  audience: AudienceSchema.optional(),
  segmentId: UuidSchema.nullable().optional(),
});
export type UpdateAnnouncementInput = z.input<typeof UpdateAnnouncementInputSchema>;

export const ScheduleAnnouncementInputSchema = z.object({
  announcementId: UuidSchema,
  expectedVersion: VersionSchema,
  scheduledFor: IsoDateTimeSchema,
});
export type ScheduleAnnouncementInput = z.input<typeof ScheduleAnnouncementInputSchema>;

/** Unschedule and publish name the announcement and the version the caller saw. */
export const AnnouncementActionInputSchema = z.object({
  announcementId: UuidSchema,
  expectedVersion: VersionSchema,
});
export type AnnouncementActionInput = z.input<typeof AnnouncementActionInputSchema>;

export const SendTargetedMessageInputSchema = z.object({
  segmentId: UuidSchema,
  title: TitleSchema,
  body: BodySchema,
  mediaFileIds: MediaSchema.optional(),
});
export type SendTargetedMessageInput = z.input<typeof SendTargetedMessageInputSchema>;

export const ListAnnouncementsInputSchema = PageInputSchema.extend({
  status: AnnouncementStatusSchema.optional(),
});
export type ListAnnouncementsInput = z.input<typeof ListAnnouncementsInputSchema>;

export const PublicAnnouncementsInputSchema = PageInputSchema.extend({
  slug: z.string().trim().min(1).max(60),
});
export type PublicAnnouncementsInput = z.input<typeof PublicAnnouncementsInputSchema>;

export const DeliverySummaryDtoSchema = z.object({
  candidates: z.number().int().nonnegative(),
  recipients: z.number().int().nonnegative(),
  skippedNoConsent: z.number().int().nonnegative(),
  skippedNotLinked: z.number().int().nonnegative(),
  skippedCapped: z.number().int().nonnegative(),
});
export type DeliverySummaryDto = z.infer<typeof DeliverySummaryDtoSchema>;

/** The business's own view of an announcement. */
export const AnnouncementDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  title: z.string(),
  body: z.string(),
  mediaFileIds: z.array(UuidSchema),
  audience: AudienceSchema,
  segmentId: UuidSchema.nullable(),
  status: AnnouncementStatusSchema,
  scheduledFor: IsoDateTimeSchema.nullable(),
  publishedAt: IsoDateTimeSchema.nullable(),
  delivery: DeliverySummaryDtoSchema.nullable(),
  version: VersionSchema,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type AnnouncementDto = z.infer<typeof AnnouncementDtoSchema>;

export const AnnouncementPageDtoSchema = pageSchema(AnnouncementDtoSchema);
export type AnnouncementPageDto = z.infer<typeof AnnouncementPageDtoSchema>;

/** Storefront feed and followers' feed: public fields only, never the audience or the segment. */
export const PublicAnnouncementDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  businessSlug: z.string(),
  businessName: z.string(),
  businessLogoFileId: UuidSchema.nullable(),
  title: z.string(),
  body: z.string(),
  mediaFileIds: z.array(UuidSchema),
  publishedAt: IsoDateTimeSchema,
  path: z.string(),
});
export type PublicAnnouncementDto = z.infer<typeof PublicAnnouncementDtoSchema>;

export const PublicAnnouncementPageDtoSchema = pageSchema(PublicAnnouncementDtoSchema);
export type PublicAnnouncementPageDto = z.infer<typeof PublicAnnouncementPageDtoSchema>;

export const PublishDueReportDtoSchema = z.object({
  published: z.array(UuidSchema),
  failed: z.array(z.object({ announcementId: UuidSchema, code: z.string() })),
});
export type PublishDueReportDto = z.infer<typeof PublishDueReportDtoSchema>;
