import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireMember } from '../access';
import { PERMISSIONS, type CatalogDeps } from '../deps';
import { toSearchHitDto } from '../dto';
import { parseInput } from '../validate';
import { type ProductSearchHitDto } from '../../contracts/product';
import { SearchProductsInputSchema, type SearchProductsInput } from '../../contracts/queries';

/** POS and dashboard quick search: trigram match on name, SKU and barcode of live products. */
export class SearchProductsQuery {
  constructor(private readonly deps: Pick<CatalogDeps, 'search'>) {}

  async execute(input: SearchProductsInput, ctx: ActorContext): AsyncResult<ProductSearchHitDto[]> {
    const member = requireMember(ctx, PERMISSIONS.view);
    if (!member.ok) return member;
    const parsed = parseInput(SearchProductsInputSchema, input);
    if (!parsed.ok) return parsed;
    const hits = await this.deps.search.search(member.value, parsed.value.query, {
      limit: parsed.value.limit,
      includeDraft: parsed.value.includeDraft,
    });
    if (!hits.ok) return hits;
    return ok(hits.value.map(toSearchHitDto));
  }
}
