/**
 * The category tree on the client: the catalog stores a materialised path ("rootId/childId") and a
 * depth per category (at most four levels). These helpers build the nested tree, flatten it for
 * rendering and decide which moves are allowed before the server is asked (the server re-checks).
 */
export interface CategoryOption {
  readonly id: string;
  readonly parentId: string | null;
  readonly name: string;
  /** "Food › Tea › Green". */
  readonly trail: string;
  readonly depth: number;
  /** Ids from the root to this category, joined by "/". */
  readonly path: string;
  readonly sortOrder: number;
  readonly version: number;
}

export interface CategoryNode extends CategoryOption {
  readonly children: readonly CategoryNode[];
}

export const MAX_CATEGORY_DEPTH = 4;

function byOrder(a: CategoryOption, b: CategoryOption): number {
  return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
}

export function buildCategoryTree(categories: readonly CategoryOption[]): CategoryNode[] {
  const children = new Map<string | null, CategoryOption[]>();
  const ids = new Set(categories.map((category) => category.id));
  for (const category of categories) {
    // an orphan (parent filtered out) is shown at the root rather than lost
    const parent = category.parentId !== null && ids.has(category.parentId) ? category.parentId : null;
    const list = children.get(parent) ?? [];
    list.push(category);
    children.set(parent, list);
  }
  const build = (parent: string | null): CategoryNode[] =>
    [...(children.get(parent) ?? [])]
      .sort(byOrder)
      .map((category) => ({ ...category, children: build(category.id) }));
  return build(null);
}

export interface FlatCategory {
  readonly node: CategoryNode;
  readonly level: number;
  readonly hasChildren: boolean;
}

/** Depth-first rows for rendering; children of collapsed categories are skipped. */
export function flattenTree(
  nodes: readonly CategoryNode[],
  collapsed: ReadonlySet<string> = new Set(),
  level = 1,
): FlatCategory[] {
  return nodes.flatMap((node) => [
    { node, level, hasChildren: node.children.length > 0 },
    ...(collapsed.has(node.id) ? [] : flattenTree(node.children, collapsed, level + 1)),
  ]);
}

/** Levels below and including a category: 1 for a leaf. */
export function subtreeHeight(categoryId: string, categories: readonly CategoryOption[]): number {
  const self = categories.find((category) => category.id === categoryId);
  if (!self) return 0;
  let height = 1;
  for (const category of categories) {
    if (category.path.startsWith(`${self.path}/`)) {
      height = Math.max(height, category.depth - self.depth + 1);
    }
  }
  return height;
}

export type MoveCheck = 'ok' | 'unchanged' | 'cycle' | 'too-deep' | 'missing';

/**
 * Whether `categoryId` may move under `newParentId` (`null` = the root): never into itself or its
 * own subtree, and never so deep that a descendant would pass level four.
 */
export function checkMove(
  categories: readonly CategoryOption[],
  categoryId: string,
  newParentId: string | null,
  maxDepth: number = MAX_CATEGORY_DEPTH,
): MoveCheck {
  const category = categories.find((candidate) => candidate.id === categoryId);
  if (!category) return 'missing';
  if (category.parentId === newParentId) return 'unchanged';
  if (newParentId === null) return 'ok';
  const parent = categories.find((candidate) => candidate.id === newParentId);
  if (!parent) return 'missing';
  if (parent.id === category.id || parent.path.startsWith(`${category.path}/`)) return 'cycle';
  return parent.depth + subtreeHeight(categoryId, categories) > maxDepth ? 'too-deep' : 'ok';
}

/** Ids of a category and all of its descendants. */
export function subtreeIds(categories: readonly CategoryOption[], categoryId: string): Set<string> {
  const self = categories.find((category) => category.id === categoryId);
  if (!self) return new Set();
  return new Set(
    categories
      .filter((category) => category.id === categoryId || category.path.startsWith(`${self.path}/`))
      .map((category) => category.id),
  );
}
