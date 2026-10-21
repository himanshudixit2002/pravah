import { z } from 'zod';
import { SEGMENT_NAME_MAX_LENGTH } from '../domain/segment';
import { CustomerDtoSchema } from './customer-dto';
import { IsoDateTimeSchema, SegmentConditionsSchema, UuidSchema } from './schemas';

export const SegmentDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  key: z.string(),
  name: z.string(),
  conditions: z.unknown(),
  isSystem: z.boolean(),
  version: z.number().int().positive(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type SegmentDto = z.infer<typeof SegmentDtoSchema>;

export const CreateSegmentInputSchema = z.object({
  name: z.string().trim().min(1).max(SEGMENT_NAME_MAX_LENGTH),
  conditions: SegmentConditionsSchema,
});
export type CreateSegmentInput = z.input<typeof CreateSegmentInputSchema>;

export const UpdateSegmentInputSchema = z.object({
  segmentId: UuidSchema,
  version: z.number().int().positive(),
  name: z.string().trim().min(1).max(SEGMENT_NAME_MAX_LENGTH).optional(),
  conditions: SegmentConditionsSchema.optional(),
});
export type UpdateSegmentInput = z.input<typeof UpdateSegmentInputSchema>;

export const PreviewSegmentInputSchema = z.object({
  conditions: SegmentConditionsSchema,
  sampleSize: z.number().int().min(1).max(50).optional(),
});
export type PreviewSegmentInput = z.input<typeof PreviewSegmentInputSchema>;

export const SegmentPreviewDtoSchema = z.object({
  count: z.number().int().nonnegative(),
  sample: z.array(CustomerDtoSchema),
});
export type SegmentPreviewDto = z.infer<typeof SegmentPreviewDtoSchema>;
