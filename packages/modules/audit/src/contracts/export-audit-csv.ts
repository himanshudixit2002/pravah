import { z } from 'zod';
import { AuditFilterInputSchema } from './audit-filter';

/** Hard ceiling on one export; larger ranges are split by date in the UI. */
export const EXPORT_MAX_ROWS = 100_000;
export const EXPORT_DEFAULT_MAX_ROWS = 10_000;

export const ExportAuditCsvInputSchema = AuditFilterInputSchema.omit({
  limit: true,
  cursor: true,
}).extend({
  maxRows: z.number().int().min(1).max(EXPORT_MAX_ROWS).default(EXPORT_DEFAULT_MAX_ROWS),
});
export type ExportAuditCsvInput = z.input<typeof ExportAuditCsvInputSchema>;

export const ExportAuditCsvOutputSchema = z.object({
  csv: z.string(),
  /** Data rows, header excluded. */
  rowCount: z.number().int().nonnegative(),
  /** True when more rows matched than `maxRows`; the CSV holds the newest `maxRows`. */
  truncated: z.boolean(),
  generatedAt: z.iso.datetime(),
  fileName: z.string(),
});
export type ExportAuditCsvOutput = z.infer<typeof ExportAuditCsvOutputSchema>;

/** Column order of the export; stable so downstream spreadsheets can rely on it. */
export const AUDIT_CSV_COLUMNS = [
  'id',
  'occurredAt',
  'organizationId',
  'actorId',
  'actorType',
  'action',
  'subjectType',
  'subjectId',
  'before',
  'after',
  'diff',
  'ip',
  'device',
  'correlationId',
  'eventId',
] as const;
