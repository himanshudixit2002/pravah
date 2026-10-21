import { z } from 'zod';
import { CustomerFiltersSchema } from './commands';
import { IsoDateTimeSchema, UuidSchema } from './schemas';

export const ImportCustomersInputSchema = z.object({
  /** The CSV text (the files module hands over the bytes; the import stays runtime-agnostic). */
  csv: z.string().min(1).max(20_000_000),
  mode: z.enum(['preview', 'commit']),
});
export type ImportCustomersInput = z.infer<typeof ImportCustomersInputSchema>;

export const ImportPreviewRowDtoSchema = z.object({
  rowNumber: z.number().int().positive(),
  action: z.enum(['create', 'update', 'invalid']),
  displayName: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  matchedCustomerId: UuidSchema.nullable(),
  errors: z.array(z.string()),
});
export type ImportPreviewRowDto = z.infer<typeof ImportPreviewRowDtoSchema>;

export const ImportPreviewDtoSchema = z.object({
  mode: z.literal('preview'),
  totalRows: z.number().int().nonnegative(),
  validRows: z.number().int().nonnegative(),
  invalidRows: z.number().int().nonnegative(),
  toCreate: z.number().int().nonnegative(),
  toUpdate: z.number().int().nonnegative(),
  rows: z.array(ImportPreviewRowDtoSchema),
});
export type ImportPreviewDto = z.infer<typeof ImportPreviewDtoSchema>;

export const ImportRowResultDtoSchema = z.object({
  rowNumber: z.number().int().positive(),
  action: z.enum(['created', 'updated', 'failed']),
  customerId: UuidSchema.nullable(),
  error: z.string().nullable(),
});

export const ImportCommitDtoSchema = z.object({
  mode: z.literal('commit'),
  created: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  rows: z.array(ImportRowResultDtoSchema),
});
export type ImportCommitDto = z.infer<typeof ImportCommitDtoSchema>;

export const ImportResultDtoSchema = z.discriminatedUnion('mode', [
  ImportPreviewDtoSchema,
  ImportCommitDtoSchema,
]);
export type ImportResultDto = z.infer<typeof ImportResultDtoSchema>;

export const ExportCustomersInputSchema = CustomerFiltersSchema;
export type ExportCustomersInput = z.infer<typeof ExportCustomersInputSchema>;

export const ExportDtoSchema = z.object({
  csv: z.string(),
  count: z.number().int().nonnegative(),
  generatedAt: IsoDateTimeSchema,
});
export type ExportDto = z.infer<typeof ExportDtoSchema>;
