import { z } from 'zod';
import { IsoDateTimeSchema, UuidSchema } from './common';

export const DataExportStatusSchema = z.enum(['queued', 'running', 'done', 'failed']);

export const DataExportJobDtoSchema = z.object({
  id: UuidSchema,
  status: DataExportStatusSchema,
  fileId: UuidSchema.nullable(),
  requestedAt: IsoDateTimeSchema,
  startedAt: IsoDateTimeSchema.nullable(),
  completedAt: IsoDateTimeSchema.nullable(),
  error: z.string().nullable(),
});
export type DataExportJobDto = z.infer<typeof DataExportJobDtoSchema>;

export const GetDataExportJobInputSchema = z.object({ jobId: UuidSchema });
export type GetDataExportJobInput = z.infer<typeof GetDataExportJobInputSchema>;

export const ListDataExportJobsInputSchema = z.object({
  limit: z.number().int().min(1).max(50).default(10),
});
export type ListDataExportJobsInput = z.input<typeof ListDataExportJobsInputSchema>;

/** Platform admins may build an export for a support case; everyone else gets their own. */
export const BuildUserExportInputSchema = z.object({ userId: UuidSchema.optional() });
export type BuildUserExportInput = z.infer<typeof BuildUserExportInputSchema>;

export const UserDataExportDtoSchema = z.object({
  userId: UuidSchema,
  generatedAt: IsoDateTimeSchema,
  sections: z.record(z.string(), z.unknown()),
});
export type UserDataExportDto = z.infer<typeof UserDataExportDtoSchema>;

export const ProcessDataExportJobInputSchema = z.object({ jobId: UuidSchema });
export type ProcessDataExportJobInput = z.infer<typeof ProcessDataExportJobInputSchema>;
