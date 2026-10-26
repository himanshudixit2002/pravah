import { ok, type ActorContext, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type LiveOfferDto } from '../../contracts/catalog';
import { ListOffersInputSchema, type ListOffersInput } from '../../contracts/pages';
import { type MarketplaceDeps } from '../deps';
import { toLiveOfferDto } from '../dto';
import { parseInput } from '../validate';
import { businessesById, listedBusiness } from './business-lookup';

export const DEFAULT_OFFERS = 20;

/** Live "spend and win" campaigns (soonest ending first) or trending offers, everywhere or for one business. */
export class ListLiveOffersQuery {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'directoryRead' | 'liveOffers'>) {}

  async execute(input: ListOffersInput, ctx: ActorContext): AsyncResult<LiveOfferDto[]> {
    const parsed = parseInput(ListOffersInputSchema, input);
    if (!parsed.ok) return parsed;
    const now = ctx.clock.now();
    const limit = parsed.value.limit ?? DEFAULT_OFFERS;
    let organizationId: OrganizationId | undefined;
    if (parsed.value.slug !== undefined) {
      const business = await listedBusiness(this.deps.directoryRead, parsed.value.slug);
      if (!business.ok) return business;
      organizationId = business.value.organizationId;
    }
    const offers =
      parsed.value.trending === true && organizationId === undefined
        ? await this.deps.liveOffers.trending(now, limit)
        : await this.deps.liveOffers.listLive(now, { organizationId, limit });
    if (!offers.ok) return offers;
    const owners = await businessesById(
      this.deps.directoryRead,
      offers.value.map((o) => o.organizationId),
    );
    if (!owners.ok) return owners;
    return ok(
      offers.value.map((o) => toLiveOfferDto(o, owners.value.get(o.organizationId) ?? null, now)),
    );
  }
}
