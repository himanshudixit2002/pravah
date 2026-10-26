import { z } from 'zod';
import { CATEGORY_ICON_PATTERN, CATEGORY_KEY_PATTERN, CATEGORY_NAME_MAX } from '../domain/category';
import { VersionSchema } from './common';

export const CategoryKeySchema = z.string().regex(CATEGORY_KEY_PATTERN);

export const CategoryDtoSchema = z.object({
  key: CategoryKeySchema,
  parentKey: CategoryKeySchema.nullable(),
  nameEn: z.string(),
  nameHi: z.string(),
  icon: z.string().nullable(),
  sortOrder: z.number().int().nonnegative(),
  isActive: z.boolean(),
  version: VersionSchema,
});
export type CategoryDto = z.infer<typeof CategoryDtoSchema>;

export interface CategoryNodeDto extends CategoryDto {
  readonly children: readonly CategoryNodeDto[];
}

/** A taxonomy node with its children in display order (recursive). */
export const CategoryNodeDtoSchema: z.ZodType<CategoryNodeDto> = z.lazy(() =>
  CategoryDtoSchema.extend({ children: z.array(CategoryNodeDtoSchema) }),
);

export const ListCategoryTaxonomyInputSchema = z.object({
  /** Platform admins may include inactive categories; the public view never does. */
  includeInactive: z.boolean().default(false),
});
export type ListCategoryTaxonomyInput = z.input<typeof ListCategoryTaxonomyInputSchema>;

export const CategoryTaxonomyDtoSchema = z.object({
  nodes: z.array(CategoryNodeDtoSchema),
  /** Every key in display order (depth first), for pickers and validation. */
  keys: z.array(CategoryKeySchema),
});
export type CategoryTaxonomyDto = z.infer<typeof CategoryTaxonomyDtoSchema>;

export const UpsertCategoryInputSchema = z.object({
  key: CategoryKeySchema,
  parentKey: CategoryKeySchema.nullable().default(null),
  nameEn: z.string().trim().min(1).max(CATEGORY_NAME_MAX),
  nameHi: z.string().trim().min(1).max(CATEGORY_NAME_MAX),
  icon: z.string().regex(CATEGORY_ICON_PATTERN).nullable().default(null),
  sortOrder: z.number().int().nonnegative().default(0),
  isActive: z.boolean().default(true),
  /** `null` creates the category; the loaded version updates it. */
  expectedVersion: VersionSchema.nullable().default(null),
});
export type UpsertCategoryInput = z.input<typeof UpsertCategoryInputSchema>;

export const ReorderCategoriesInputSchema = z.object({
  parentKey: CategoryKeySchema.nullable().default(null),
  orderedKeys: z.array(CategoryKeySchema).max(200),
});
export type ReorderCategoriesInput = z.input<typeof ReorderCategoriesInputSchema>;
