import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { CategoryPageInputSchema, type CategoryPageInput } from '../../contracts/directory';
import { type CategoryPageDto } from '../../contracts/pages';
import {
  categoryTrail,
  childrenOf,
  expandCategory,
  findCategory,
} from '../../domain/category-taxonomy';
import { resolveSort } from '../../domain/directory-query';
import { MarketplaceErrors } from '../../domain/errors';
import { type MarketplaceDeps } from '../deps';
import { toBusinessCardDto, toCategoryDto, toPublicProductDto } from '../dto';
import { filtersFromInput, pageFromInput } from '../mappers';
import { parseInput } from '../validate';
import { businessesById } from './business-lookup';

export const CATEGORY_PAGE_PRODUCTS = 12;

/** A category landing page: the node, its trail and children, its businesses and products. */
export class GetCategoryPageQuery {
  constructor(
    private readonly deps: Pick<MarketplaceDeps, 'directoryRead' | 'products' | 'taxonomy'>,
  ) {}

  async execute(input: CategoryPageInput, ctx: ActorContext): AsyncResult<CategoryPageDto> {
    const parsed = parseInput(CategoryPageInputSchema, input);
    if (!parsed.ok) return parsed;
    const nodes = await this.deps.taxonomy.list();
    if (!nodes.ok) return nodes;
    const category = findCategory(nodes.value, parsed.value.categoryKey);
    if (category === null)
      return err(MarketplaceErrors.CategoryNotFound({ categoryKey: parsed.value.categoryKey }));
    const filters = filtersFromInput({ ...parsed.value, category: category.key }, nodes.value);
    if (!filters.ok) return filters;
    const sort = resolveSort(parsed.value.sort ?? null, false, filters.value.near);
    if (!sort.ok) return sort;
    const keys = expandCategory(nodes.value, category.key);
    const trail = categoryTrail(nodes.value, category.key);
    const children = childrenOf(nodes.value, category.key);
    const groups = new Map(
      [category, ...trail, ...children].map((n) => [n.key, expandCategory(nodes.value, n.key)]),
    );
    const [businesses, products, counts] = await Promise.all([
      this.deps.directoryRead.list({
        filters: filters.value,
        sort: sort.value,
        page: pageFromInput(parsed.value),
      }),
      this.deps.products.listByCategory(keys, CATEGORY_PAGE_PRODUCTS),
      this.deps.directoryRead.categoryCounts(groups),
    ]);
    if (!businesses.ok) return businesses;
    if (!products.ok) return products;
    if (!counts.ok) return counts;
    const owners = await businessesById(
      this.deps.directoryRead,
      products.value.map((p) => p.organizationId),
    );
    if (!owners.ok) return owners;
    const now = ctx.clock.now();
    return ok({
      category: toCategoryDto(category, counts.value),
      trail: trail.map((n) => toCategoryDto(n, counts.value)),
      children: children.map((n) => toCategoryDto(n, counts.value)),
      businesses: {
        items: businesses.value.items.map((hit) =>
          toBusinessCardDto(hit.entry, now, hit.distanceKm),
        ),
        nextCursor: businesses.value.nextCursor,
      },
      products: products.value.flatMap((p) => {
        const owner = owners.value.get(p.organizationId);
        return owner === undefined ? [] : [toPublicProductDto(p, owner.slug)];
      }),
    });
  }
}
