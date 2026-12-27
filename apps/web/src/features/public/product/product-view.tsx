import { Breadcrumbs } from '@pravah/ui-web/components/breadcrumb';
import type { Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { PageSection } from '../components/page-section';
import { RatingSummary } from '../components/rating-summary';
import { ShareButton } from '../components/share-button';
import { type Loaded } from '../model/loaded';
import { businessPath, productPath, PUBLIC_PATHS } from '../model/paths';
import { type ProductPageView, type ReviewsView } from '../model/types';
import { ReviewsSection } from '../storefront/reviews-section';
import { type StorefrontPageModel } from '../storefront/storefront-model';
import { StorefrontTheme } from '../storefront/storefront-theme';
import { CartDrawer } from './cart-drawer';
import { ProductGallery } from './product-gallery';
import { PurchasePanel } from './purchase-panel';

/**
 * `/b/[slug]/p/[productSlug]`: gallery, price with MRP, variants, and the business's ordering mode
 * (enquire, or add to cart → checkout), in the business's theme.
 */
export async function ProductView({
  page,
  storefront,
  reviews,
  signedIn,
}: {
  readonly page: ProductPageView;
  readonly storefront: StorefrontPageModel;
  readonly reviews: Loaded<ReviewsView>;
  readonly signedIn: boolean;
}) {
  const [t, tCommon] = await Promise.all([getTranslations('public.product'), getTranslations('public.common')]);
  const { product, business } = page;
  const path = productPath(business.slug, product.slug);
  const delivery = storefront.showcase.status === 'ready' ? storefront.showcase.value.delivery : null;
  const primaryPhone =
    storefront.contact.phone ?? storefront.locations.find((location) => location.isPrimary)?.phone ?? null;
  const images = product.images.length > 0 ? product.images : product.image ? [product.image] : [];
  return (
    <StorefrontTheme preset={storefront.themePreset}>
      <div className="mx-auto w-full max-w-screen-xl space-y-10 px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Breadcrumbs
            label={tCommon('breadcrumb')}
            items={[
              { label: tCommon('home'), href: PUBLIC_PATHS.home },
              { label: business.name, href: businessPath(business.slug) },
              { label: product.name },
            ]}
          />
          {storefront.orderingMode !== 'enquiry' ? (
            <CartDrawer
              businessSlug={business.slug}
              businessName={business.name}
              orderingMode={storefront.orderingMode}
              fulfilment={{ pickup: delivery?.pickup ?? true, delivery: delivery?.homeDelivery ?? false }}
              signedIn={signedIn}
              returnPath={path}
            />
          ) : null}
        </div>
        <div className="grid gap-8 lg:grid-cols-2 lg:gap-12">
          <ProductGallery productId={product.id} name={product.name} images={images} />
          <div className="space-y-6">
            <div className="space-y-2">
              <Link
                href={businessPath(business.slug) as Route}
                className="inline-flex rounded-sm text-sm font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {business.name}
              </Link>
              <h1 className="font-display text-3xl font-extrabold tracking-tight text-balance text-foreground sm:text-4xl">{product.name}</h1>
              {product.rating.count > 0 ? <RatingSummary rating={product.rating} size="md" /> : null}
            </div>
            <PurchasePanel
              product={product}
              business={{ slug: business.slug, name: business.name, phone: primaryPhone, whatsapp: storefront.contact.whatsapp }}
              orderingMode={storefront.orderingMode}
            />
            <ShareButton payload={{ title: product.name, text: `${product.name} · ${business.name}`, path }} variant="ghost" />
            {product.description ? (
              <section aria-labelledby="product-description" className="space-y-2 border-t border-border pt-6">
                <h2 id="product-description" className="font-display text-lg font-semibold">
                  {t('description')}
                </h2>
                <p className="text-sm leading-relaxed whitespace-pre-line text-foreground/90">{product.description}</p>
              </section>
            ) : null}
          </div>
        </div>
        <PageSection id="reviews" title={t('reviews')}>
          <ReviewsSection
            reviews={reviews}
            organizationId={business.id}
            productId={product.id}
            slug={business.slug}
            businessName={business.name}
            subjectName={product.name}
            returnPath={`${path}#reviews`}
            signedIn={signedIn}
          />
        </PageSection>
      </div>
    </StorefrontTheme>
  );
}
