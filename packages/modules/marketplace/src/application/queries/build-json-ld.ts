import {
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type DomainError,
  type Result,
} from '@pravah/kernel';
import { BuildJsonLdInputSchema, type BuildJsonLdInput } from '../../contracts/seo';
import { categoryTrail, findCategory, type CategoryNode } from '../../domain/category-taxonomy';
import { type DirectoryEntry } from '../../domain/directory-entry';
import { MarketplaceErrors } from '../../domain/errors';
import {
  absoluteUrl,
  breadcrumbListJsonLd,
  localBusinessJsonLd,
  offerJsonLd,
  productJsonLd,
  type BreadcrumbItem,
  type JsonLdObject,
} from '../../domain/json-ld';
import { documentPath } from '../../domain/search-document';
import { type CampaignId } from '../../domain/types';
import { type MarketplaceDeps } from '../deps';
import { parseInput } from '../validate';
import { listedBusiness } from './business-lookup';

type Deps = Pick<
  MarketplaceDeps,
  'storefronts' | 'products' | 'liveOffers' | 'directoryRead' | 'taxonomy' | 'files' | 'config'
>;

const DESCRIPTION_MAX = 300;

/**
 * JSON-LD for a public page (SPEC SEO: LocalBusiness, Product, Offer, Review, BreadcrumbList), with
 * absolute URLs from the configured site URL and public file URLs from the files module. Reviews
 * are rendered with `reviewJsonLd` by the page that lists them (the reviews module owns them).
 */
export class BuildJsonLdQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: BuildJsonLdInput, _ctx: ActorContext): AsyncResult<JsonLdObject[]> {
    const parsed = parseInput(BuildJsonLdInputSchema, input);
    if (!parsed.ok) return parsed;
    const nodes = await this.deps.taxonomy.list();
    if (!nodes.ok) return nodes;
    const page = parsed.value;
    switch (page.page) {
      case 'storefront':
        return this.storefront(page.slug, nodes.value);
      case 'product':
        return this.product(page.slug, page.productSlug);
      case 'offer':
        return this.offer(page.slug, page.campaignId as CampaignId);
      case 'category': {
        const node = findCategory(nodes.value, page.categoryKey);
        if (node === null)
          return err(MarketplaceErrors.CategoryNotFound({ categoryKey: page.categoryKey }));
        return ok([
          breadcrumbListJsonLd([this.home(), ...this.categoryCrumbs(nodes.value, node.key)]),
        ]);
      }
    }
  }

  private url(path: string): string {
    return absoluteUrl(this.deps.config.siteUrl, path);
  }

  private home(): BreadcrumbItem {
    return { name: 'Home', url: this.url('/') };
  }

  private categoryCrumbs(nodes: readonly CategoryNode[], key: string | null): BreadcrumbItem[] {
    if (key === null) return [];
    return categoryTrail(nodes, key).map((n) => ({
      name: n.name.en,
      url: this.url(`/c/${n.key}`),
    }));
  }

  private businessCrumb(business: DirectoryEntry): BreadcrumbItem {
    return {
      name: business.displayName,
      url: this.url(documentPath('business', business.slug, business.slug)),
    };
  }

  private async urls(ids: readonly (string | null)[]): Promise<Result<string[], DomainError>> {
    const wanted = ids.filter((id): id is string => id !== null);
    if (wanted.length === 0) return ok([]);
    const resolved = await this.deps.files.resolve(wanted);
    if (!resolved.ok) return resolved;
    return ok(wanted.flatMap((id) => resolved.value.get(id) ?? []));
  }

  private async storefront(
    slug: string,
    nodes: readonly CategoryNode[],
  ): AsyncResult<JsonLdObject[]> {
    const found = await this.deps.storefronts.findPublic(slug);
    if (!found.ok) return found;
    if (found.value === null) return err(MarketplaceErrors.BusinessNotFound({ slug }));
    const { business, settings } = found.value;
    const [logo, images] = await Promise.all([
      this.urls([business.logoFileId]),
      this.urls([business.coverFileId, ...settings.galleryFileIds]),
    ]);
    if (!logo.ok) return logo;
    if (!images.ok) return images;
    const primary = business.locations[0];
    const description = settings.seo.description ?? settings.story ?? business.tagline;
    const local = localBusinessJsonLd({
      name: business.displayName,
      url: this.url(documentPath('business', business.slug, business.slug)),
      description: description === null ? null : description.slice(0, DESCRIPTION_MAX),
      logoUrl: logo.value[0] ?? null,
      imageUrls: [...new Set(images.value)],
      telephone: business.contact.phone,
      email: business.contact.email,
      address:
        primary === undefined
          ? null
          : {
              streetAddress: [primary.line1, primary.line2].filter((l) => l).join(', ') || null,
              addressLocality: primary.city,
              addressRegion: primary.state,
              postalCode: primary.postalCode,
              addressCountry: 'IN',
            },
      geo: business.location,
      openingHours: business.hours,
      rating: { average: business.ratingAverage, count: business.ratingCount },
      sameAs: [
        ...Object.values(business.social),
        ...(business.contact.website ? [business.contact.website] : []),
      ],
      categoryKey: business.primaryCategory,
    });
    const crumbs = breadcrumbListJsonLd([
      this.home(),
      ...this.categoryCrumbs(nodes, business.primaryCategory),
      this.businessCrumb(business),
    ]);
    return ok([local, crumbs]);
  }

  private async product(slug: string, productSlug: string): AsyncResult<JsonLdObject[]> {
    const found = await this.deps.products.findBySlug(slug, productSlug);
    if (!found.ok) return found;
    if (found.value === null) return err(MarketplaceErrors.ProductNotFound({ slug, productSlug }));
    const { business, product } = found.value;
    const images = await this.urls([product.primaryImageFileId, ...product.imageFileIds]);
    if (!images.ok) return images;
    const url = this.url(documentPath('product', business.slug, product.slug));
    const doc = productJsonLd({
      name: product.name,
      url,
      description: product.description?.slice(0, DESCRIPTION_MAX) ?? null,
      imageUrls: [...new Set(images.value)],
      brandName: business.displayName,
      category: product.categoryKey,
      offer: {
        url,
        price: product.price,
        seller: { name: business.displayName, url: this.businessCrumb(business).url },
      },
      rating: { average: product.ratingAverage, count: product.ratingCount },
    });
    const crumbs = breadcrumbListJsonLd([
      this.home(),
      this.businessCrumb(business),
      { name: product.name, url },
    ]);
    return ok([doc, crumbs]);
  }

  private async offer(slug: string, campaignId: CampaignId): AsyncResult<JsonLdObject[]> {
    const business = await listedBusiness(this.deps.directoryRead, slug);
    if (!business.ok) return business;
    const offer = await this.deps.liveOffers.find(campaignId);
    if (!offer.ok) return offer;
    if (offer.value?.organizationId !== business.value.organizationId) {
      return err(MarketplaceErrors.OfferNotFound({ campaignId }));
    }
    const url = this.url(documentPath('offer', business.value.slug, campaignId));
    const doc = offerJsonLd({
      url,
      name: offer.value.title,
      description: offer.value.summary,
      validFrom: offer.value.startsAt,
      validThrough: offer.value.endsAt,
      seller: { name: business.value.displayName, url: this.businessCrumb(business.value).url },
    });
    const crumbs = breadcrumbListJsonLd([
      this.home(),
      this.businessCrumb(business.value),
      { name: offer.value.title, url },
    ]);
    return ok([doc, crumbs]);
  }
}
