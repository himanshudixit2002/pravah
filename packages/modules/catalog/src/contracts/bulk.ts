import { z } from 'zod';
import { IMPORT_COLUMNS } from '../domain/import-spec';
import { CATALOG_LIMITS } from '../domain/types';
import { TaxPatchInputSchema } from './product';
import {
  DecimalStringSchema,
  EditableStatusSchema,
  ImportModeSchema,
  PriceFieldSchema,
  PriceRoundingSchema,
  ProductStatusSchema,
  ProductTypeSchema,
  SpreadsheetFormatSchema,
  TagsSchema,
} from './schemas';

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

/** Twenty-five MB of text is far above the row cap; the cap on rows is what matters. */
const MAX_CONTENT_LENGTH = 25 * 1024 * 1024;

export const ImportProductsInputSchema = z.object({
  /** The file content as text (CSV now; Excel once the xlsx codec lands). */
  content: z.string().max(MAX_CONTENT_LENGTH),
  format: SpreadsheetFormatSchema.default('csv'),
  mode: ImportModeSchema,
});
export type ImportProductsInput = z.input<typeof ImportProductsInputSchema>;

export const ImportIssueDtoSchema = z.object({
  rowNumber: z.number().int().positive(),
  column: z.string().nullable(),
  code: z.string(),
  message: z.string(),
});
export type ImportIssueDto = z.infer<typeof ImportIssueDtoSchema>;

export const ImportRowResultDtoSchema = z.object({
  rowNumber: z.number().int().positive(),
  sku: z.string().nullable(),
  action: z.enum(['create', 'update', 'error']),
  productId: z.uuid().nullable(),
  variantId: z.uuid().nullable(),
  issues: z.array(ImportIssueDtoSchema),
});
export type ImportRowResultDto = z.infer<typeof ImportRowResultDtoSchema>;

export const ImportColumnDtoSchema = z.object({
  key: z.enum(IMPORT_COLUMNS.map((c) => c.key)),
  required: z.boolean(),
  description: z.string(),
});

export const ImportPreviewDtoSchema = z.object({
  mode: ImportModeSchema,
  /** Data rows read from the file (the header row excluded). */
  totalRows: z.number().int().nonnegative(),
  creates: z.number().int().nonnegative(),
  updates: z.number().int().nonnegative(),
  errors: z.number().int().nonnegative(),
  /** True once a commit wrote the rows; always false for a preview. */
  committed: z.boolean(),
  rows: z.array(ImportRowResultDtoSchema),
  columns: z.array(ImportColumnDtoSchema),
});
export type ImportPreviewDto = z.infer<typeof ImportPreviewDtoSchema>;

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export const ProductFilterInputSchema = z.object({
  status: z.union([ProductStatusSchema, z.literal('all')]).optional(),
  type: ProductTypeSchema.optional(),
  categoryId: z.uuid().optional(),
  isPublished: z.boolean().optional(),
  isFeatured: z.boolean().optional(),
  tag: z.string().trim().min(1).max(CATALOG_LIMITS.maxTagLength).optional(),
  text: z.string().trim().min(1).max(200).optional(),
  collectionId: z.uuid().optional(),
});
export type ProductFilterInput = z.input<typeof ProductFilterInputSchema>;

export const ExportProductsInputSchema = z.object({
  format: SpreadsheetFormatSchema.default('csv'),
  filter: ProductFilterInputSchema.default({}),
});
export type ExportProductsInput = z.input<typeof ExportProductsInputSchema>;

export const ExportProductsOutputSchema = z.object({
  format: SpreadsheetFormatSchema,
  filename: z.string(),
  contentType: z.string(),
  content: z.string(),
  /** Variant rows written (one per variant). */
  rowCount: z.number().int().nonnegative(),
});
export type ExportProductsOutput = z.infer<typeof ExportProductsOutputSchema>;

// ---------------------------------------------------------------------------
// Bulk edit
// ---------------------------------------------------------------------------

export const BulkPricePatchSchema = z.object({
  field: PriceFieldSchema,
  /** Signed percentage as a number or decimal string: 10, "-5", "12.5". */
  percent: z.union([z.number().finite(), DecimalStringSchema]),
  rounding: PriceRoundingSchema.optional(),
});

export const BulkEditPatchSchema = z.object({
  price: BulkPricePatchSchema.optional(),
  tax: TaxPatchInputSchema.optional(),
  categoryId: z.uuid().nullable().optional(),
  addTags: TagsSchema.optional(),
  removeTags: TagsSchema.optional(),
  status: EditableStatusSchema.optional(),
});

export const BulkEditInputSchema = z.object({
  productIds: z.array(z.uuid()).min(1).max(CATALOG_LIMITS.maxBulkEditIds),
  patch: BulkEditPatchSchema,
});
export type BulkEditInput = z.input<typeof BulkEditInputSchema>;

export const BulkEditOutcomeDtoSchema = z.object({
  productId: z.uuid(),
  status: z.enum(['updated', 'skipped']),
  reason: z.string().nullable(),
});

export const BulkEditOutputSchema = z.object({
  updated: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  outcomes: z.array(BulkEditOutcomeDtoSchema),
});
export type BulkEditOutput = z.infer<typeof BulkEditOutputSchema>;
