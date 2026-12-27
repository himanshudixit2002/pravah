import { CATEGORY_TRAIL_SEPARATOR } from '../products/product-row';
import type { CategoryOption } from './category-tree';

/**
 * The tree after moving `categoryId` under `newParentId` (`null` = the root), computed on the
 * client for an optimistic update: the subtree's paths and depths follow the new parent, exactly as
 * `catalog_move_category` re-paths them on the server.
 */
export function moveLocally(
  categories: readonly CategoryOption[],
  categoryId: string,
  newParentId: string | null,
): CategoryOption[] {
  const moved = categories.find((category) => category.id === categoryId);
  if (!moved) return [...categories];
  const parent = newParentId === null ? null : categories.find((c) => c.id === newParentId);
  if (newParentId !== null && !parent) return [...categories];
  const basePath = parent ? `${parent.path}/${moved.id}` : moved.id;
  const baseDepth = parent ? parent.depth + 1 : 1;
  const byId = new Map(categories.map((category) => [category.id, category]));
  const next = categories.map((category) => {
    if (category.id !== moved.id && !category.path.startsWith(`${moved.path}/`)) return category;
    const suffix = category.path.slice(moved.path.length);
    return {
      ...category,
      parentId: category.id === moved.id ? newParentId : category.parentId,
      path: `${basePath}${suffix}`,
      depth: baseDepth + (category.depth - moved.depth),
    };
  });
  const names = new Map(next.map((category) => [category.id, category.name]));
  return next.map((category) => ({
    ...category,
    trail: category.path
      .split('/')
      .map((id) => names.get(id) ?? byId.get(id)?.name ?? '')
      .filter((name) => name !== '')
      .join(CATEGORY_TRAIL_SEPARATOR),
  }));
}
