import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { cache } from 'react';
import { JsonLd } from '@/features/public/components/json-ld';
import { NotConnectedState } from '@/features/public/components/not-connected-state';
import { PublicPageBody, PublicPageHeader } from '@/features/public/components/public-page-header';
import { loadJsonLd, loadOfferPage, loadOfferTerms } from '@/features/public/data/queries';
import { valueOr } from '@/features/public/model/loaded';
import { businessPath, offerPath, PUBLIC_PATHS } from '@/features/public/model/paths';
import { buildPageMetadata } from '@/features/public/model/seo';
import { offerTiming } from '@/features/public/model/offer-timing';
import { OfferView } from '@/features/public/offers/offer-view';
import { loadStorefrontPage } from '@/features/public/storefront/load-storefront';
import { requestNow } from '@/server/request-time';

type OfferPageProps = PageProps<'/b/[slug]/offers/[campaignId]'>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const read = cache(async (slug: string, campaignId: string) => {
  if (!UUID.test(campaignId)) notFound();
  const [storefront, page] = await Promise.all([loadStorefrontPage(slug), loadOfferPage(slug, campaignId)]);
  if (page.status === 'ready' && page.value === null) notFound();
  return { storefront, page };
});

export async function generateMetadata({ params }: OfferPageProps): Promise<Metadata> {
  const { slug, campaignId } = await params;
  const [{ storefront, page }, t] = await Promise.all([read(slug, campaignId), getTranslations('public.offer')]);
  if (page.status !== 'ready' || !page.value) {
    return buildPageMetadata({ title: storefront.name, path: businessPath(storefront.slug), noIndex: true });
  }
  const { offer, business } = page.value;
  return buildPageMetadata({
    title: `${offer.title} · ${business.name}`,
    description: offer.summary ?? t('metaDescription', { title: offer.title, business: business.name }),
    path: offerPath(business.slug, offer.campaignId),
    ogSubtitle: business.name,
  });
}

/** `/b/[slug]/offers/[campaignId]`: a live or upcoming campaign of a business. */
export default async function OfferPage({ params }: OfferPageProps) {
  const { slug, campaignId } = await params;
  const { storefront, page } = await read(slug, campaignId);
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
  const [terms, jsonLd, now] = await Promise.all([
    loadOfferTerms(view.offer.campaignId),
    loadJsonLd({ page: 'offer', slug: view.business.slug, campaignId: view.offer.campaignId }),
    requestNow(),
  ]);
  return (
    <>
      <JsonLd json={valueOr(jsonLd, null)} />
      <OfferView page={view} terms={terms} timing={offerTiming(view.offer, now)} themePreset={storefront.themePreset} />
    </>
  );
}
