import {
  CommonErrors,
  err,
  ok,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { CatalogErrors } from './errors';
import { slugify, validateSlug } from './slug';
import { CATALOG_LIMITS, type CategoryId, type FileId } from './types';

export const CATEGORY_PATH_SEPARATOR = '/';
export const CATEGORY_NAME_MAX_LENGTH = 120;
export const CATEGORY_NAME_PATH_SEPARATOR = ' > ';

/**
 * A node of the per-organization category tree. `path` is the materialised list of ids from the
 * root to the node ("rootId/childId/thisId"), so a subtree is one prefix match and depth is a count.
 */
export interface CategoryProps {
  readonly id: CategoryId;
  readonly organizationId: OrganizationId;
  readonly parentId: CategoryId | null;
  readonly name: string;
  readonly slug: string;
  readonly path: string;
  readonly depth: number;
  readonly sortOrder: number;
  readonly imageFileId: FileId | null;
  /** Key into the platform taxonomy (marketplace category landing pages); null for custom nodes. */
  readonly platformCategoryKey: string | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly createdBy: UserId | null;
  readonly updatedBy: UserId | null;
  readonly deletedAt: Date | null;
}

export interface CreateCategoryInput {
  readonly id: CategoryId;
  readonly organizationId: OrganizationId;
  readonly name: string;
  readonly slug: string | null;
  readonly parent: CategoryProps | null;
  readonly sortOrder: number;
  readonly imageFileId: FileId | null;
  readonly platformCategoryKey: string | null;
  readonly actorId: UserId | null;
  readonly now: Date;
}

export interface CategoryPatch {
  readonly name?: string | undefined;
  readonly slug?: string | undefined;
  readonly sortOrder?: number | undefined;
  readonly imageFileId?: FileId | null | undefined;
  readonly platformCategoryKey?: string | null | undefined;
}

export function childPath(parent: CategoryProps | null, id: CategoryId): string {
  return parent === null ? id : `${parent.path}${CATEGORY_PATH_SEPARATOR}${id}`;
}

export function depthOf(path: string): number {
  return path.split(CATEGORY_PATH_SEPARATOR).length;
}

/** True when `path` lies strictly below `ancestorPath`. */
export function isDescendantPath(path: string, ancestorPath: string): boolean {
  return path.startsWith(`${ancestorPath}${CATEGORY_PATH_SEPARATOR}`);
}

export function validateCategoryName(name: string): Result<string> {
  const value = name.trim().replace(/\s+/g, ' ');
  if (value.length === 0 || value.length > CATEGORY_NAME_MAX_LENGTH) {
    return err(CommonErrors.ValidationFailed({ field: 'name' }));
  }
  return ok(value);
}

export class Category {
  private props: CategoryProps;

  private constructor(props: CategoryProps) {
    this.props = props;
  }

  static create(input: CreateCategoryInput): Result<Category> {
    const name = validateCategoryName(input.name);
    if (!name.ok) return name;
    const slug = validateSlug(input.slug ?? slugify(name.value));
    if (!slug.ok) return slug;
    if (input.parent !== null && input.parent.organizationId !== input.organizationId) {
      return err(CatalogErrors.CategoryNotFound({ categoryId: input.parent.id }));
    }
    const depth = input.parent === null ? 1 : input.parent.depth + 1;
    if (depth > CATALOG_LIMITS.maxCategoryDepth) {
      return err(CatalogErrors.CategoryTooDeep({ depth, max: CATALOG_LIMITS.maxCategoryDepth }));
    }
    return ok(
      new Category({
        id: input.id,
        organizationId: input.organizationId,
        parentId: input.parent?.id ?? null,
        name: name.value,
        slug: slug.value,
        path: childPath(input.parent, input.id),
        depth,
        sortOrder: input.sortOrder,
        imageFileId: input.imageFileId,
        platformCategoryKey: input.platformCategoryKey,
        version: 1,
        createdAt: input.now,
        updatedAt: input.now,
        createdBy: input.actorId,
        updatedBy: input.actorId,
        deletedAt: null,
      }),
    );
  }

  static rehydrate(props: CategoryProps): Category {
    return new Category({ ...props });
  }

  get id(): CategoryId {
    return this.props.id;
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }

  get parentId(): CategoryId | null {
    return this.props.parentId;
  }

  get path(): string {
    return this.props.path;
  }

  get depth(): number {
    return this.props.depth;
  }

  get version(): number {
    return this.props.version;
  }

  snapshot(): CategoryProps {
    return { ...this.props };
  }

  update(patch: CategoryPatch, actorId: UserId | null, now: Date): Result<void> {
    let next = { ...this.props };
    if (patch.name !== undefined) {
      const name = validateCategoryName(patch.name);
      if (!name.ok) return name;
      next = { ...next, name: name.value };
    }
    if (patch.slug !== undefined) {
      const slug = validateSlug(patch.slug);
      if (!slug.ok) return slug;
      next = { ...next, slug: slug.value };
    }
    if (patch.sortOrder !== undefined) next = { ...next, sortOrder: patch.sortOrder };
    if (patch.imageFileId !== undefined) next = { ...next, imageFileId: patch.imageFileId };
    if (patch.platformCategoryKey !== undefined) {
      next = { ...next, platformCategoryKey: patch.platformCategoryKey };
    }
    this.props = { ...next, updatedAt: now, updatedBy: actorId };
    return ok();
  }

  /** Applies a move computed by `planMove`. */
  relocate(update: MoveUpdate, actorId: UserId | null, now: Date): void {
    this.props = {
      ...this.props,
      parentId: update.parentId,
      path: update.path,
      depth: update.depth,
      updatedAt: now,
      updatedBy: actorId,
    };
  }
}

export interface MoveUpdate {
  readonly id: CategoryId;
  readonly parentId: CategoryId | null;
  readonly path: string;
  readonly depth: number;
}

/**
 * Re-paths a category and its descendants under a new parent. Refuses cycles (moving under itself
 * or a descendant) and moves that would push any descendant below the maximum depth.
 */
export function planMove(
  category: CategoryProps,
  newParent: CategoryProps | null,
  descendants: readonly CategoryProps[],
): Result<MoveUpdate[]> {
  if (newParent !== null) {
    if (newParent.organizationId !== category.organizationId) {
      return err(CatalogErrors.CategoryNotFound({ categoryId: newParent.id }));
    }
    if (newParent.id === category.id || isDescendantPath(newParent.path, category.path)) {
      return err(CatalogErrors.CategoryCycle({ categoryId: category.id, parentId: newParent.id }));
    }
  }
  const newPath = childPath(newParent, category.id);
  const newDepth = depthOf(newPath);
  const deepest = descendants.reduce(
    (max, d) => Math.max(max, d.depth - category.depth + newDepth),
    newDepth,
  );
  if (deepest > CATALOG_LIMITS.maxCategoryDepth) {
    return err(
      CatalogErrors.CategoryTooDeep({ depth: deepest, max: CATALOG_LIMITS.maxCategoryDepth }),
    );
  }
  const updates: MoveUpdate[] = [
    { id: category.id, parentId: newParent?.id ?? null, path: newPath, depth: newDepth },
  ];
  for (const d of descendants) {
    const path = `${newPath}${d.path.slice(category.path.length)}`;
    updates.push({ id: d.id, parentId: d.parentId, path, depth: depthOf(path) });
  }
  return ok(updates);
}

/** "Food > Snacks > Chips" for a category id, or null when the id is unknown. */
export function categoryNamePath(
  categoryId: CategoryId | null,
  byId: ReadonlyMap<string, CategoryProps>,
): string | null {
  if (categoryId === null) return null;
  const leaf = byId.get(categoryId);
  if (leaf === undefined) return null;
  const names = leaf.path
    .split(CATEGORY_PATH_SEPARATOR)
    .map((id) => byId.get(id)?.name)
    .filter((name): name is string => name !== undefined);
  return names.join(CATEGORY_NAME_PATH_SEPARATOR);
}

export function descendantsOf(
  category: CategoryProps,
  all: readonly CategoryProps[],
): CategoryProps[] {
  return all.filter((c) => isDescendantPath(c.path, category.path));
}
