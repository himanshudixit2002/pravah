import { z } from 'zod';
import { CATEGORY_NAME_MAX_LENGTH } from '../domain/category';
import { ExpectedVersionSchema, IsoDateTimeSchema, SlugSchema } from './schemas';

const CategoryNameSchema = z.string().trim().min(1).max(CATEGORY_NAME_MAX_LENGTH);
const PlatformKeySchema = z.string().trim().min(1).max(80).nullable();

export const CreateCategoryInputSchema = z.object({
  name: CategoryNameSchema,
  slug: SlugSchema.optional(),
  parentId: z.uuid().nullable().default(null),
  sortOrder: z.number().int().default(0),
  imageFileId: z.uuid().nullable().default(null),
  platformCategoryKey: PlatformKeySchema.default(null),
});
export type CreateCategoryInput = z.input<typeof CreateCategoryInputSchema>;

export const UpdateCategoryInputSchema = z.object({
  categoryId: z.uuid(),
  expectedVersion: ExpectedVersionSchema,
  name: CategoryNameSchema.optional(),
  slug: SlugSchema.optional(),
  sortOrder: z.number().int().optional(),
  imageFileId: z.uuid().nullable().optional(),
  platformCategoryKey: PlatformKeySchema.optional(),
});
export type UpdateCategoryInput = z.input<typeof UpdateCategoryInputSchema>;

export const MoveCategoryInputSchema = z.object({
  categoryId: z.uuid(),
  /** `null` moves the category to the root. */
  newParentId: z.uuid().nullable(),
});
export type MoveCategoryInput = z.input<typeof MoveCategoryInputSchema>;

export const DeleteCategoryInputSchema = z.object({
  categoryId: z.uuid(),
  /** Products of the deleted subtree move here; `null` leaves them uncategorised. */
  reassignTo: z.uuid().nullable().default(null),
});
export type DeleteCategoryInput = z.input<typeof DeleteCategoryInputSchema>;

export const CategoryDtoSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  parentId: z.uuid().nullable(),
  name: z.string(),
  slug: z.string(),
  /** Ids from the root to this node joined by "/". */
  path: z.string(),
  depth: z.number().int().positive(),
  sortOrder: z.number().int(),
  imageFileId: z.uuid().nullable(),
  platformCategoryKey: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type CategoryDto = z.infer<typeof CategoryDtoSchema>;

export const CategoryRemovalDtoSchema = z.object({
  deletedCategories: z.number().int().nonnegative(),
  reassignedProducts: z.number().int().nonnegative(),
});
export type CategoryRemovalDto = z.infer<typeof CategoryRemovalDtoSchema>;
