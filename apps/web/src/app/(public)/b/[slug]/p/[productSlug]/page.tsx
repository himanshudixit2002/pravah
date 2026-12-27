import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { cache } from 'react';
import { JsonLd } from '@/features/public/components/json-ld';
import { NotConnectedState } from '@/features/public/components/not-connected-state';
import { PublicPageBody, PublicPageHeader } from '@/features/public/components/public-page-header';
import { isSignedIn } from '@/features/public/data/personal';
import { loadJsonLd, loadProductPage, loadProductReviews } from '@/features/public/data/queries';
import { valueOr } from '@/features/public/model/loaded';
import { businessPath, productPath, PUBLIC_PATHS } from '@/features/public/model/paths';
import { buildPageMetadata } from '@/features/public/model/seo';
import { ProductView } from '@/features/public/product/product-view';
import { loadStorefrontPage } from '@/features/public/storefront/load-storefront';

type ProductPageProps = PageProps<'/b/[slug]/p/[productSlug]'>;

const PRODUCT_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Shared by metadata and the page: 404 for unknown businesses, products or bad slugs. */
const read = cache(async (slug: string, productSlug: string) => {
  if (!PRODUCT_SLUG.test(productSlug) || productSlug.length > 120) notFound();
  const [storefront, page] = await Promise.all([loadStorefrontPage(slug), loadProductPage(slug, productSlug)]);
  if (page.status === 'ready' && page.value === null) notFound();
  return { storefront, page };
});

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { slug, productSlug } = await params;
  const [{ storefront, page }, t] = await Promise.all([read(slug, productSlug), getTranslations('public.product')]);
  if (page.status !== 'ready' || !page.value) {
    return buildPageMetadata({ title: storefront.name, path: businessPath(storefront.slug), noIndex: true });
  }
  const { product, business } = page.value;
  return buildPageMetadata({
    title: `${product.name} · ${business.name}`,
    description: product.description ?? t('metaDescription', { name: product.name, business: business.name }),
    path: productPath(business.slug, product.slug),
    image: product.image ? { url: product.image.src, alt: product.name } : null,
  });
}

/** `/b/[slug]/p/[productSlug]`: a showcased product. */
export default async function ProductPage({ params }: ProductPageProps) {
  const { slug, productSlug } = await params;
  const { storefront, page } = await read(slug, productSlug);
  if (page.status === 'not-connected' || !page.value) {
    const tCommon = await getTranslations('public.common');
    return (
      <>
        <PublicPageHeader
          title={storefront.name}
          breadcrumbs={[
            { label: tCommon('home'), href: PUBLIC_PATHS.home },
            { label: storefront.name, href: businessPath(storefront.slug) },
          ]}
        />
        <PublicPageBody>
          <NotConnectedState size="lg" />
        </PublicPageBody>
      </>
    );
  }
  const view = page.value;
  const [reviews, signedIn, jsonLd] = await Promise.all([
    loadProductReviews(view.product.id, null),
    isSignedIn(),
    loadJsonLd({ page: 'product', slug: view.business.slug, productSlug: view.product.slug }),
  ]);
  return (
    <>
      <JsonLd json={valueOr(jsonLd, null)} />
      <ProductView page={view} storefront={storefront} reviews={reviews} signedIn={signedIn} />
    </>
  );
}
