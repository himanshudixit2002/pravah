import {
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type DomainError,
  type Result,
} from '@pravah/kernel';
import { OgImageInputSchema, type OgImageDto, type OgImageInput } from '../../contracts/seo';
import { type DirectoryEntry } from '../../domain/directory-entry';
import { MarketplaceErrors } from '../../domain/errors';
import {
  offerOgImage,
  productOgImage,
  storefrontOgImage,
  type OgBusiness,
} from '../../domain/og-image';
import { type CampaignId } from '../../domain/types';
import { type MarketplaceDeps } from '../deps';
import { toOgImageDto } from '../dto';
import { parseInput } from '../validate';
import { listedBusiness } from './business-lookup';

interface Urls {
  readonly imageUrl: string | null;
  readonly logoUrl: string | null;
}

function ogBusiness(entry: DirectoryEntry): OgBusiness {
  return {
    displayName: entry.displayName,
    tagline: entry.tagline,
    city: entry.city,
    isVerified: entry.isVerified,
    ratingAverage: entry.ratingAverage,
    ratingCount: entry.ratingCount,
    hasLiveOffers: entry.hasLiveOffers,
    themePreset: entry.themePreset,
    brandColor: entry.brandColor,
  };
}

/** Data for the dynamic Open Graph image of a storefront, product or offer page. */
export class GetOgImageDataQuery {
  constructor(
    private readonly deps: Pick<
      MarketplaceDeps,
      'directoryRead' | 'products' | 'liveOffers' | 'files'
    >,
  ) {}

  async execute(input: OgImageInput, _ctx: ActorContext): AsyncResult<OgImageDto> {
    const parsed = parseInput(OgImageInputSchema, input);
    if (!parsed.ok) return parsed;
    const request = parsed.value;
    switch (request.kind) {
      case 'storefront': {
        const business = await listedBusiness(this.deps.directoryRead, request.slug);
        if (!business.ok) return business;
        const urls = await this.urls(business.value.coverFileId, business.value.logoFileId);
        if (!urls.ok) return urls;
        return ok(toOgImageDto(storefrontOgImage(ogBusiness(business.value), urls.value)));
      }
      case 'product': {
        const found = await this.deps.products.findBySlug(request.slug, request.productSlug);
        if (!found.ok) return found;
        if (found.value === null) {
          return err(
            MarketplaceErrors.ProductNotFound({
              slug: request.slug,
              productSlug: request.productSlug,
            }),
          );
        }
        const { business, product } = found.value;
        const urls = await this.urls(product.primaryImageFileId, business.logoFileId);
        if (!urls.ok) return urls;
        return ok(toOgImageDto(productOgImage(ogBusiness(business), product, urls.value)));
      }
      case 'offer': {
        const business = await listedBusiness(this.deps.directoryRead, request.slug);
        if (!business.ok) return business;
        const offer = await this.deps.liveOffers.find(request.campaignId as CampaignId);
        if (!offer.ok) return offer;
        if (offer.value?.organizationId !== business.value.organizationId) {
          return err(MarketplaceErrors.OfferNotFound({ campaignId: request.campaignId }));
        }
        const urls = await this.urls(business.value.coverFileId, business.value.logoFileId);
        if (!urls.ok) return urls;
        return ok(toOgImageDto(offerOgImage(ogBusiness(business.value), offer.value, urls.value)));
      }
    }
  }

  private async urls(
    imageFileId: string | null,
    logoFileId: string | null,
  ): Promise<Result<Urls, DomainError>> {
    const ids = [imageFileId, logoFileId].filter((id): id is string => id !== null);
    if (ids.length === 0) return ok({ imageUrl: null, logoUrl: null });
    const resolved = await this.deps.files.resolve(ids);
    if (!resolved.ok) return resolved;
    return ok({
      imageUrl: imageFileId === null ? null : (resolved.value.get(imageFileId) ?? null),
      logoUrl: logoFileId === null ? null : (resolved.value.get(logoFileId) ?? null),
    });
  }
}
