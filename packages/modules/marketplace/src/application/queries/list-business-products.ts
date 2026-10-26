import { ok, type ActorContext, type AsyncResult, type Page } from '@pravah/kernel';
import { type PublicProductDto } from '../../contracts/catalog';
import { BusinessProductsInputSchema, type BusinessProductsInput } from '../../contracts/pages';
import { type MarketplaceDeps } from '../deps';
import { toPublicProductDto } from '../dto';
import { pageFromInput } from '../mappers';
import { parseInput } from '../validate';
import { listedBusiness } from './business-lookup';

/** Every published product of a listed business, featured first, then newest. */
export class ListBusinessProductsQuery {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'directoryRead' | 'products'>) {}

  async execute(
    input: BusinessProductsInput,
    _ctx: ActorContext,
  ): AsyncResult<Page<PublicProductDto>> {
    const parsed = parseInput(BusinessProductsInputSchema, input);
    if (!parsed.ok) return parsed;
    const business = await listedBusiness(this.deps.directoryRead, parsed.value.slug);
    if (!business.ok) return business;
    const page = await this.deps.products.listForBusiness(
      business.value.organizationId,
      pageFromInput(parsed.value),
    );
    if (!page.ok) return page;
    return ok({
      items: page.value.items.map((p) => toPublicProductDto(p, business.value.slug)),
      nextCursor: page.value.nextCursor,
    });
  }
}
