'use server';

import { type AsyncResult } from '@pravah/kernel';
import {
  ReorderCategoriesInputSchema,
  UpsertCategoryInputSchema,
  type CategoryDto,
} from '@pravah/platform-admin';
import { refresh } from 'next/cache';
import { defineAction } from '@/server/action';
import { adminActionScope } from '../action-scope';

/** Creates a category (`expectedVersion` null) or edits one at the version the editor loaded. */
export const upsertCategory = defineAction(
  UpsertCategoryInputSchema,
  async (input, context): AsyncResult<CategoryDto> => {
    const { platformAdmin, ctx } = await adminActionScope(context);
    const result = await platformAdmin.useCases.upsertCategory.execute(input, ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'admin.upsertCategory' },
);

/** Saves a sibling group's order (every sibling exactly once). */
export const reorderCategories = defineAction(
  ReorderCategoriesInputSchema,
  async (input, context): AsyncResult<readonly CategoryDto[]> => {
    const { platformAdmin, ctx } = await adminActionScope(context);
    const result = await platformAdmin.useCases.reorderCategories.execute(input, ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'admin.reorderCategories' },
);
