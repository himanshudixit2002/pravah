import { CATEGORY_MAX_DEPTH, type CategoryNodeDto } from '@pravah/platform-admin';

/**
 * Helpers for the taxonomy editor: the tree as rows with their depth and siblings, where a node may
 * move, and the new sibling order after moving one up or down. The module validates every write
 * again (cycles, depth, sibling lists); these keep the editor from offering impossible moves.
 */
export interface CategoryRow {
  readonly node: CategoryNodeDto;
  /** 1 for top-level categories. */
  readonly depth: number;
  readonly parentKey: string | null;
  readonly index: number;
  readonly siblingKeys: readonly string[];
}

/** Depth-first rows in display order (the module returns children already sorted). */
export function categoryRows(nodes: readonly CategoryNodeDto[]): CategoryRow[] {
  const rows: CategoryRow[] = [];
  const walk = (level: readonly CategoryNodeDto[], depth: number, parentKey: string | null) => {
    const siblingKeys = level.map((node) => node.key);
    level.forEach((node, index) => {
      rows.push({ node, depth, parentKey, index, siblingKeys });
      walk(node.children, depth + 1, node.key);
    });
  };
  walk(nodes, 1, null);
  return rows;
}

export function findNode(
  nodes: readonly CategoryNodeDto[],
  key: string,
): CategoryNodeDto | undefined {
  for (const node of nodes) {
    if (node.key === key) return node;
    const found = findNode(node.children, key);
    if (found) return found;
  }
  return undefined;
}

/** Height of a subtree: a leaf is 1. */
export function subtreeHeight(node: CategoryNodeDto): number {
  return 1 + Math.max(0, ...node.children.map(subtreeHeight));
}

export function descendantKeys(node: CategoryNodeDto): Set<string> {
  const keys = new Set<string>();
  const walk = (children: readonly CategoryNodeDto[]) => {
    for (const child of children) {
      keys.add(child.key);
      walk(child.children);
    }
  };
  walk(node.children);
  return keys;
}

/** A node at this depth may receive children (the tree nests at most three levels). */
export function canHaveChildren(depth: number): boolean {
  return depth < CATEGORY_MAX_DEPTH;
}

/**
 * Parents a category may be placed under: not itself, not one of its descendants, and deep enough
 * room for its own subtree. `null` (top level) is always allowed. For a new category pass
 * `editingKey` null.
 */
export function parentChoices(
  nodes: readonly CategoryNodeDto[],
  editingKey: string | null,
): CategoryRow[] {
  const editing = editingKey === null ? undefined : findNode(nodes, editingKey);
  const height = editing ? subtreeHeight(editing) : 1;
  const excluded = editing ? new Set([editing.key, ...descendantKeys(editing)]) : new Set<string>();
  return categoryRows(nodes).filter(
    (row) => !excluded.has(row.node.key) && row.depth + height <= CATEGORY_MAX_DEPTH,
  );
}

export type MoveDirection = 'up' | 'down';

/** The sibling order after moving `key` one place, or null when it cannot move that way. */
export function moveSibling(
  siblingKeys: readonly string[],
  key: string,
  direction: MoveDirection,
): string[] | null {
  const index = siblingKeys.indexOf(key);
  const target = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= siblingKeys.length) return null;
  const next = [...siblingKeys];
  const moved = next[index];
  const swapped = next[target];
  if (moved === undefined || swapped === undefined) return null;
  next[target] = moved;
  next[index] = swapped;
  return next;
}

/** The tree with one sibling group reordered (for the optimistic view while the save runs). */
export function reorderTree(
  nodes: readonly CategoryNodeDto[],
  parentKey: string | null,
  orderedKeys: readonly string[],
): CategoryNodeDto[] {
  const sortLevel = (level: readonly CategoryNodeDto[]) =>
    [...level].sort((a, b) => orderedKeys.indexOf(a.key) - orderedKeys.indexOf(b.key));
  if (parentKey === null) return sortLevel(nodes);
  return nodes.map((node) =>
    node.key === parentKey
      ? { ...node, children: sortLevel(node.children) }
      : { ...node, children: reorderTree(node.children, parentKey, orderedKeys) },
  );
}
