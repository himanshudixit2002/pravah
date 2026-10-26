import { ok, type DomainError, type Result } from '@pravah/kernel';
import { type CategoryDto } from '../../contracts/directory';
import { childrenOf, expandCategory, type CategoryNode } from '../../domain/category-taxonomy';
import { type DirectoryReadModel } from '../../domain/ports';
import { toCategoryDto } from '../dto';

/** Taxonomy nodes in tree order: each root followed by its children. */
export function treeOrder(nodes: readonly CategoryNode[]): CategoryNode[] {
  return childrenOf(nodes, null).flatMap((root) => [root, ...childrenOf(nodes, root.key)]);
}

/** Every node with the number of listed businesses in it or any sub-category. */
export async function categoriesWithCounts(
  directory: DirectoryReadModel,
  nodes: readonly CategoryNode[],
): Promise<Result<CategoryDto[], DomainError>> {
  const groups = new Map(nodes.map((n) => [n.key, expandCategory(nodes, n.key)]));
  const counts = await directory.categoryCounts(groups);
  if (!counts.ok) return counts;
  return ok(treeOrder(nodes).map((n) => toCategoryDto(n, counts.value)));
}
