import { z } from 'zod';
import { COLUMN_TYPES } from '../domain/report-table';
import { EXPORT_STATUSES } from '../domain/report-export';
import { MAX_RECIPIENTS, REPORT_CADENCES, REPORT_FORMATS, RUN_STATUSES } from '../domain/schedule';
import { IsoInstantSchema, MoneyDtoSchema, QuantityDtoSchema } from './common';

export const REPORT_CATEGORIES = [
  'accounting',
  'sales',
  'inventory',
  'tax',
  'customers',
  'campaigns',
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

/** `<category>.<name>` in lower kebab case: `sales.daily-summary`, `accounting.trial-balance`. */
export const ReportIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/, 'use category.name');

/** Report parameters travel as a JSON object; each report validates them with its own schema. */
export const ReportParamsSchema = z.record(z.string(), z.unknown());

export const ListReportsInputSchema = z.object({ category: z.enum(REPORT_CATEGORIES).optional() });
export type ListReportsInput = z.input<typeof ListReportsInputSchema>;

export const ReportDescriptorDtoSchema = z.object({
  id: ReportIdSchema,
  category: z.enum(REPORT_CATEGORIES),
  title: z.string(),
  description: z.string().nullable(),
  /** JSON Schema of the parameters (from the report's Zod schema): drives the form in the UI. */
  parameters: z.record(z.string(), z.unknown()),
  requiredPermission: z.string().nullable(),
});
export type ReportDescriptorDto = z.infer<typeof ReportDescriptorDtoSchema>;

export const RunReportInputSchema = z.object({
  reportId: ReportIdSchema,
  params: ReportParamsSchema.default({}),
});
export type RunReportInput = z.input<typeof RunReportInputSchema>;

export const ReportCellDtoSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  MoneyDtoSchema,
  QuantityDtoSchema,
]);
export type ReportCellDto = z.infer<typeof ReportCellDtoSchema>;

export const ReportResultDtoSchema = z.object({
  reportId: ReportIdSchema,
  title: z.string(),
  columns: z.array(z.object({ key: z.string(), label: z.string(), type: z.enum(COLUMN_TYPES) })),
  rows: z.array(z.record(z.string(), ReportCellDtoSchema)),
  totals: z.record(z.string(), ReportCellDtoSchema).nullable(),
  generatedAt: IsoInstantSchema,
});
export type ReportResultDto = z.infer<typeof ReportResultDtoSchema>;

// ----------------------------------------------------------------------------- saved filters

export const SaveReportFilterInputSchema = z.object({
  reportId: ReportIdSchema,
  name: z.string().min(1).max(200),
  params: ReportParamsSchema,
});
export type SaveReportFilterInput = z.input<typeof SaveReportFilterInputSchema>;

export const ListSavedFiltersInputSchema = z.object({ reportId: ReportIdSchema.optional() });
export type ListSavedFiltersInput = z.input<typeof ListSavedFiltersInputSchema>;

export const DeleteReportFilterInputSchema = z.object({ filterId: z.uuid() });
export type DeleteReportFilterInput = z.input<typeof DeleteReportFilterInputSchema>;

export const SavedFilterDtoSchema = z.object({
  id: z.uuid(),
  reportId: ReportIdSchema,
  name: z.string(),
  params: ReportParamsSchema,
  createdAt: IsoInstantSchema,
});
export type SavedFilterDto = z.infer<typeof SavedFilterDtoSchema>;

// ----------------------------------------------------------------------------- schedules

export const ScheduleReportInputSchema = z.object({
  reportId: ReportIdSchema,
  name: z.string().min(1).max(200),
  params: ReportParamsSchema.default({}),
  format: z.enum(REPORT_FORMATS).default('csv'),
  cadence: z.enum(REPORT_CADENCES),
  hour: z.number().int().min(0).max(23),
  minute: z.number().int().min(0).max(59).default(0),
  dayOfWeek: z.number().int().min(0).max(6).nullish(),
  dayOfMonth: z.number().int().min(1).max(31).nullish(),
  /** Defaults to the reporting calendar's timezone. */
  timeZone: z.string().min(1).max(64).optional(),
  recipients: z.array(z.string().max(254)).min(1).max(MAX_RECIPIENTS),
});
export type ScheduleReportInput = z.input<typeof ScheduleReportInputSchema>;

export const SetReportScheduleActiveInputSchema = z.object({
  scheduleId: z.uuid(),
  active: z.boolean(),
  expectedVersion: z.number().int().min(1),
});
export type SetReportScheduleActiveInput = z.input<typeof SetReportScheduleActiveInputSchema>;

export const DeleteReportScheduleInputSchema = z.object({ scheduleId: z.uuid() });
export type DeleteReportScheduleInput = z.input<typeof DeleteReportScheduleInputSchema>;

export const ReportScheduleDtoSchema = z.object({
  id: z.uuid(),
  reportId: ReportIdSchema,
  name: z.string(),
  params: ReportParamsSchema,
  format: z.enum(REPORT_FORMATS),
  cadence: z.enum(REPORT_CADENCES),
  hour: z.number().int(),
  minute: z.number().int(),
  dayOfWeek: z.number().int().nullable(),
  dayOfMonth: z.number().int().nullable(),
  timeZone: z.string(),
  recipients: z.array(z.string()),
  nextRunAt: IsoInstantSchema,
  lastRunAt: IsoInstantSchema.nullable(),
  lastStatus: z.enum(RUN_STATUSES).nullable(),
  lastError: z.string().nullable(),
  isActive: z.boolean(),
  version: z.number().int(),
});
export type ReportScheduleDto = z.infer<typeof ReportScheduleDtoSchema>;

export const RunScheduledReportsInputSchema = z.object({
  limit: z.number().int().min(1).max(100).default(20),
});
export type RunScheduledReportsInput = z.input<typeof RunScheduledReportsInputSchema>;

export const RunScheduledReportsOutputSchema = z.object({
  claimed: z.number().int(),
  delivered: z.number().int(),
  failed: z.array(z.object({ scheduleId: z.uuid(), code: z.string() })),
});
export type RunScheduledReportsOutput = z.infer<typeof RunScheduledReportsOutputSchema>;

// ----------------------------------------------------------------------------- exports

export const ExportReportInputSchema = z.object({
  reportId: ReportIdSchema,
  params: ReportParamsSchema.default({}),
  format: z.enum(REPORT_FORMATS).default('csv'),
});
export type ExportReportInput = z.input<typeof ExportReportInputSchema>;

export const ListReportExportsInputSchema = z.object({
  limit: z.number().int().min(1).max(100).default(20),
});
export type ListReportExportsInput = z.input<typeof ListReportExportsInputSchema>;

export const GetReportExportInputSchema = z.object({ exportId: z.uuid() });
export type GetReportExportInput = z.input<typeof GetReportExportInputSchema>;

export const ReportExportDtoSchema = z.object({
  id: z.uuid(),
  reportId: ReportIdSchema,
  params: ReportParamsSchema,
  format: z.enum(REPORT_FORMATS),
  status: z.enum(EXPORT_STATUSES),
  fileId: z.uuid().nullable(),
  rowCount: z.number().int().nullable(),
  error: z.string().nullable(),
  createdAt: IsoInstantSchema,
  completedAt: IsoInstantSchema.nullable(),
});
export type ReportExportDto = z.infer<typeof ReportExportDtoSchema>;
