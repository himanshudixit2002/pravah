import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type OfferPageDto } from '../../contracts/pages';
import { OfferPageInputSchema, type OfferPageInput } from '../../contracts/storefront';
import { MarketplaceErrors } from '../../domain/errors';
import { type CampaignId } from '../../domain/types';
import { type MarketplaceDeps } from '../deps';
import { toBusinessCardDto, toLiveOfferDto } from '../dto';
import { parseInput } from '../validate';
import { listedBusiness } from './business-lookup';

/** A campaign of a listed business; ended campaigns stay readable with `isLive: false`. */
export class GetOfferPublicQuery {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'directoryRead' | 'liveOffers'>) {}

  async execute(input: OfferPageInput, ctx: ActorContext): AsyncResult<OfferPageDto> {
    const parsed = parseInput(OfferPageInputSchema, input);
    if (!parsed.ok) return parsed;
    const business = await listedBusiness(this.deps.directoryRead, parsed.value.slug);
    if (!business.ok) return business;
    const offer = await this.deps.liveOffers.find(parsed.value.campaignId as CampaignId);
    if (!offer.ok) return offer;
    if (offer.value?.organizationId !== business.value.organizationId) {
      return err(MarketplaceErrors.OfferNotFound({ campaignId: parsed.value.campaignId }));
    }
    const now = ctx.clock.now();
    return ok({
      business: toBusinessCardDto(business.value, now),
      offer: toLiveOfferDto(offer.value, business.value, now),
    });
  }
}
