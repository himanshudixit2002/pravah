import { err, normalizePageRequest, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type PublicStorefrontDto } from '../../contracts/pages';
import { SlugInputSchema, type SlugInput } from '../../contracts/storefront';
import { MarketplaceErrors } from '../../domain/errors';
import { type MarketplaceDeps } from '../deps';
import {
  toBusinessDetailDto,
  toDeliveryDto,
  toLiveOfferDto,
  toPublicAnnouncementDto,
  toPublicProductDto,
} from '../dto';
import { parseInput } from '../validate';

type Deps = Pick<
  MarketplaceDeps,
  'storefronts' | 'products' | 'liveOffers' | 'announcements' | 'follows' | 'config'
>;

/**
 * The public storefront page in one call: business header with open-now (computed in the business's
 * time zone), storefront settings, rating histogram, showcased products (featured first), live
 * offers, the latest announcements and, for a signed-in visitor, whether they follow it.
 */
export class GetStorefrontPublicQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: SlugInput, ctx: ActorContext): AsyncResult<PublicStorefrontDto> {
    const parsed = parseInput(SlugInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.storefronts.findPublic(parsed.value.slug);
    if (!found.ok) return found;
    if (found.value === null)
      return err(MarketplaceErrors.BusinessNotFound({ slug: parsed.value.slug }));
    const { business, settings, rating } = found.value;
    const now = ctx.clock.now();
    const [products, offers, announcements, following] = await Promise.all([
      this.deps.products.listForBusiness(
        business.organizationId,
        normalizePageRequest({ limit: this.deps.config.storefrontProductCount }),
      ),
      this.deps.liveOffers.listLive(now, { organizationId: business.organizationId, limit: 20 }),
      this.deps.announcements.listPublic(
        business.organizationId,
        normalizePageRequest({ limit: this.deps.config.storefrontAnnouncementCount }),
      ),
      ctx.actorId === null
        ? Promise.resolve(ok(null))
        : this.deps.follows.isFollowing(ctx.actorId, business.organizationId),
    ]);
    if (!products.ok) return products;
    if (!offers.ok) return offers;
    if (!announcements.ok) return announcements;
    if (!following.ok) return following;
    return ok({
      business: toBusinessDetailDto(business, now),
      hero: { ...settings.hero },
      story: settings.story,
      galleryFileIds: [...settings.galleryFileIds],
      holidays: settings.holidays.map((h) => ({ ...h })),
      serviceAreas: settings.serviceAreas.map((a) => ({ ...a })),
      delivery: toDeliveryDto(settings.delivery),
      seo: { ...settings.seo, keywords: [...settings.seo.keywords] },
      ratingHistogram: { ...rating.histogram },
      products: products.value.items.map((p) => toPublicProductDto(p, business.slug)),
      offers: offers.value.map((o) => toLiveOfferDto(o, business, now)),
      announcements: announcements.value.items.map(toPublicAnnouncementDto),
      following: following.value,
    });
  }
}
