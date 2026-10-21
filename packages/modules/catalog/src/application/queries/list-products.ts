import { normalizePageRequest, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireMember } from '../access';
import { PERMISSIONS, type CatalogDeps } from '../deps';
import { toProductDto } from '../dto';
import { toFilter } from '../export-products';
import { parseInput } from '../validate';
import { type ProductPageDto } from '../../contracts/product';
import { ListProductsInputSchema, type ListProductsInput } from '../../contracts/queries';

/** Keyset-paged product list for the dashboard with status, category (subtree), tag, text and showcase filters. */
export class ListProductsQuery {
  constructor(private readonly deps: Pick<CatalogDeps, 'products'>) {}

  async execute(input: ListProductsInput, ctx: ActorContext): AsyncResult<ProductPageDto> {
    const member = requireMember(ctx, PERMISSIONS.view);
    if (!member.ok) return member;
    const parsed = parseInput(ListProductsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.products.list({
      organizationId: member.value,
      filter: toFilter(parsed.value.filter),
      sort: parsed.value.sort,
      page: normalizePageRequest({ limit: parsed.value.limit, cursor: parsed.value.cursor }),
    });
    if (!page.ok) return page;
    return ok({
      items: page.value.items.map(toProductDto),
      nextCursor: page.value.nextCursor,
      ...(page.value.total === undefined ? {} : { total: page.value.total }),
    });
  }
}
