import { CommonErrors, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { PlatformAdminErrors } from './errors';
import { invalid } from './validation';

export const CATEGORY_KEY_PATTERN = /^[a-z][a-z0-9_]{1,39}$/;
export const CATEGORY_ICON_PATTERN = /^[a-z0-9-]{1,40}$/;
export const CATEGORY_NAME_MAX = 80;
/** Root, sub-category and one more level; the launch taxonomy uses two. */
export const CATEGORY_MAX_DEPTH = 3;

/**
 * One node of the platform category taxonomy. Keys are stable identifiers that organizations and
 * the catalog store (`organizations.category_keys`), so a key never changes once created.
 */
export interface PlatformCategory {
  readonly key: string;
  readonly parentKey: string | null;
  readonly nameEn: string;
  readonly nameHi: string;
  readonly icon: string | null;
  readonly sortOrder: number;
  readonly isActive: boolean;
  readonly version: number;
}

export interface CategoryDraft {
  readonly key: string;
  readonly parentKey: string | null;
  readonly nameEn: string;
  readonly nameHi: string;
  readonly icon: string | null;
  readonly sortOrder: number;
  readonly isActive: boolean;
  /** `null` creates; a number updates under optimistic concurrency. */
  readonly expectedVersion: number | null;
}

export interface CategoryNode extends PlatformCategory {
  readonly children: readonly CategoryNode[];
}

function requireName(field: string, raw: string): Result<string, DomainError> {
  const name = raw.trim();
  if (name.length === 0 || name.length > CATEGORY_NAME_MAX) {
    return err(invalid(field, `1-${CATEGORY_NAME_MAX} characters`));
  }
  return ok(name);
}

/** Depth of `key` when placed under `parentKey` (roots are depth 1). */
function depthUnder(all: ReadonlyMap<string, PlatformCategory>, parentKey: string | null): number {
  let depth = 1;
  let cursor = parentKey;
  while (cursor !== null) {
    depth += 1;
    cursor = all.get(cursor)?.parentKey ?? null;
  }
  return depth;
}

/** Height of the subtree rooted at `key` (a leaf is 1). */
function subtreeHeight(all: readonly PlatformCategory[], key: string): number {
  const children = all.filter((c) => c.parentKey === key);
  return 1 + Math.max(0, ...children.map((c) => subtreeHeight(all, c.key)));
}

/**
 * Validates a create or update against the current taxonomy: key and icon formats, names, an
 * existing parent, no cycle (a node under itself or its own descendant) and the depth limit for
 * the node together with its existing subtree. Returns the normalised category to store.
 */
export function validateCategoryDraft(
  draft: CategoryDraft,
  existing: readonly PlatformCategory[],
): Result<PlatformCategory, DomainError> {
  if (!CATEGORY_KEY_PATTERN.test(draft.key)) return err(invalid('key', 'lowercase a-z, 0-9, _'));
  if (draft.icon !== null && !CATEGORY_ICON_PATTERN.test(draft.icon)) {
    return err(invalid('icon', 'lowercase icon name'));
  }
  if (!Number.isInteger(draft.sortOrder) || draft.sortOrder < 0) {
    return err(invalid('sortOrder', 'a non-negative integer'));
  }
  const nameEn = requireName('nameEn', draft.nameEn);
  if (!nameEn.ok) return nameEn;
  const nameHi = requireName('nameHi', draft.nameHi);
  if (!nameHi.ok) return nameHi;
  const byKey = new Map(existing.map((c) => [c.key, c]));
  const current = byKey.get(draft.key);
  if (draft.expectedVersion === null && current !== undefined) {
    return err(PlatformAdminErrors.CategoryExists({ key: draft.key }));
  }
  if (draft.expectedVersion !== null) {
    if (current === undefined) return err(PlatformAdminErrors.CategoryNotFound({ key: draft.key }));
    if (current.version !== draft.expectedVersion) {
      return err(
        CommonErrors.Conflict({
          key: draft.key,
          actual: current.version,
          expected: draft.expectedVersion,
        }),
      );
    }
  }
  if (draft.parentKey !== null) {
    if (draft.parentKey === draft.key)
      return err(PlatformAdminErrors.CategoryCycle({ key: draft.key }));
    if (!byKey.has(draft.parentKey)) {
      return err(PlatformAdminErrors.CategoryNotFound({ key: draft.parentKey }));
    }
    let cursor: string | null = draft.parentKey;
    while (cursor !== null) {
      if (cursor === draft.key) return err(PlatformAdminErrors.CategoryCycle({ key: draft.key }));
      cursor = byKey.get(cursor)?.parentKey ?? null;
    }
  }
  const height = current === undefined ? 1 : subtreeHeight(existing, draft.key);
  if (depthUnder(byKey, draft.parentKey) + height - 1 > CATEGORY_MAX_DEPTH) {
    return err(PlatformAdminErrors.CategoryTooDeep({ key: draft.key, max: CATEGORY_MAX_DEPTH }));
  }
  return ok({
    key: draft.key,
    parentKey: draft.parentKey,
    nameEn: nameEn.value,
    nameHi: nameHi.value,
    icon: draft.icon,
    sortOrder: draft.sortOrder,
    isActive: draft.isActive,
    version: current === undefined ? 1 : current.version + 1,
  });
}

/**
 * New sort orders for one sibling group: `orderedKeys` must name every child of `parentKey`
 * exactly once. Positions become `sortOrder` 0, 1, 2, ...
 */
export function planReorder(
  existing: readonly PlatformCategory[],
  parentKey: string | null,
  orderedKeys: readonly string[],
): Result<readonly { key: string; sortOrder: number }[], DomainError> {
  if (parentKey !== null && !existing.some((c) => c.key === parentKey)) {
    return err(PlatformAdminErrors.CategoryNotFound({ key: parentKey }));
  }
  const siblings = existing.filter((c) => c.parentKey === parentKey).map((c) => c.key);
  const unique = new Set(orderedKeys);
  const sameSet =
    unique.size === orderedKeys.length &&
    unique.size === siblings.length &&
    siblings.every((k) => unique.has(k));
  if (!sameSet) {
    return err(PlatformAdminErrors.CategoryOrderMismatch({ parentKey, expected: siblings.sort() }));
  }
  return ok(orderedKeys.map((key, index) => ({ key, sortOrder: index })));
}

function compareSiblings(a: PlatformCategory, b: PlatformCategory): number {
  return a.sortOrder - b.sortOrder || a.key.localeCompare(b.key);
}

/**
 * Builds the tree in display order. With `activeOnly` (the public view) an inactive node hides its
 * whole subtree, so a deactivated parent never leaves orphans on the marketplace.
 */
export function buildCategoryTree(
  categories: readonly PlatformCategory[],
  options: { readonly activeOnly: boolean },
): readonly CategoryNode[] {
  const visible = options.activeOnly ? categories.filter((c) => c.isActive) : categories;
  const build = (parentKey: string | null): CategoryNode[] =>
    visible
      .filter((c) => c.parentKey === parentKey)
      .sort(compareSiblings)
      .map((c) => ({ ...c, children: build(c.key) }));
  return build(null);
}

/** Every key in the tree, depth first; handy for validating stored category keys elsewhere. */
export function flattenCategoryKeys(nodes: readonly CategoryNode[]): string[] {
  return nodes.flatMap((n) => [n.key, ...flattenCategoryKeys(n.children)]);
}
