'use server';

import type { CategoryDto, CategoryRemovalDto } from '@pravah/catalog';
import {
  CreateCategoryInputSchema,
  DeleteCategoryInputSchema,
  MoveCategoryInputSchema,
  UpdateCategoryInputSchema,
} from '@pravah/catalog';
import { ok, type AsyncResult } from '@pravah/kernel';
import { refresh } from 'next/cache';
import { defineAction } from '@/server/action';
import { OrgScope } from '../shared/org-slug';

/** Adds a category at the root or under a parent (at most four levels deep). */
export const createCategoryAction = defineAction(
  OrgScope.extend(CreateCategoryInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor, container }): AsyncResult<CategoryDto> => {
    const [actor, { catalog }] = await Promise.all([orgActor(orgSlug), container()]);
    const result = await catalog.createCategory.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'catalog.createCategory' },
);

/** Renames a category or changes its order among its siblings. */
export const updateCategoryAction = defineAction(
  OrgScope.extend(UpdateCategoryInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor, container }): AsyncResult<CategoryDto> => {
    const [actor, { catalog }] = await Promise.all([orgActor(orgSlug), container()]);
    const result = await catalog.updateCategory.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'catalog.updateCategory' },
);

/** Moves a category (and its subtree) under another parent, or to the root. */
export const moveCategoryAction = defineAction(
  OrgScope.extend(MoveCategoryInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor, container }): AsyncResult<{ categoryId: string }> => {
    const [actor, { catalog }] = await Promise.all([orgActor(orgSlug), container()]);
    const result = await catalog.moveCategory.execute(input, actor.ctx);
    if (!result.ok) return result;
    refresh();
    return ok({ categoryId: input.categoryId });
  },
  { name: 'catalog.moveCategory' },
);

/** Deletes a category subtree; its products move to `reassignTo` (or become uncategorised). */
export const deleteCategoryAction = defineAction(
  OrgScope.extend(DeleteCategoryInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor, container }): AsyncResult<CategoryRemovalDto> => {
    const [actor, { catalog }] = await Promise.all([orgActor(orgSlug), container()]);
    const result = await catalog.deleteCategory.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'catalog.deleteCategory' },
);
