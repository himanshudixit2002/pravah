import { MAX_PAGE_SIZE } from '@pravah/kernel';
import { z } from 'zod';
import { CATALOG_LIMITS } from '../domain/types';
import { ProductFilterInputSchema } from './bulk';
import { ProductSortSchema } from './schemas';

export const ListProductsInputSchema = z.object({
  filter: ProductFilterInputSchema.default({}),
  sort: ProductSortSchema.default('newest'),
  limit: z.number().int().positive().max(MAX_PAGE_SIZE).optional(),
  cursor: z.string().optional(),
});
export type ListProductsInput = z.input<typeof ListProductsInputSchema>;

export const GetProductInputSchema = z.object({ productId: z.uuid() });
export type GetProductInput = z.input<typeof GetProductInputSchema>;

export const SearchProductsInputSchema = z.object({
  query: z.string().trim().min(1).max(200),
  limit: z.number().int().positive().max(CATALOG_LIMITS.maxSearchResults).default(20),
  includeDraft: z.boolean().default(false),
});
export type SearchProductsInput = z.input<typeof SearchProductsInputSchema>;

export const LookupByBarcodeInputSchema = z.object({
  code: z.string().trim().min(1).max(CATALOG_LIMITS.maxBarcodeLength),
});
export type LookupByBarcodeInput = z.input<typeof LookupByBarcodeInputSchema>;

export const GetSnapshotsInputSchema = z.object({
  variantIds: z.array(z.uuid()).min(1).max(CATALOG_LIMITS.maxSnapshotIds),
});
export type GetSnapshotsInput = z.input<typeof GetSnapshotsInputSchema>;

export const ListCategoriesInputSchema = z.object({});
export type ListCategoriesInput = z.input<typeof ListCategoriesInputSchema>;

export const GetCollectionInputSchema = z.object({ collectionId: z.uuid() });
export type GetCollectionInput = z.input<typeof GetCollectionInputSchema>;

export const ListCollectionsInputSchema = z.object({
  /** Only collections whose visibility window contains now. */
  visibleOnly: z.boolean().default(false),
});
export type ListCollectionsInput = z.input<typeof ListCollectionsInputSchema>;
