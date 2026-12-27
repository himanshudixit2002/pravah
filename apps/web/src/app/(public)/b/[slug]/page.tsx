import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { JsonLd } from '@/features/public/components/json-ld';
import { isSignedIn } from '@/features/public/data/personal';
import { loadBusinessReviews, loadJsonLd } from '@/features/public/data/queries';
import { isoDateIn } from '@/features/public/model/claim-schemas';
import { weekdayIn } from '@/features/public/model/hours';
import { valueOr } from '@/features/public/model/loaded';
import { businessPath } from '@/features/public/model/paths';
import { buildPageMetadata } from '@/features/public/model/seo';
import { loadStorefrontPage } from '@/features/public/storefront/load-storefront';
import { StorefrontView } from '@/features/public/storefront/storefront-view';
import { requestNow } from '@/server/request-time';

type StorefrontPageProps = PageProps<'/b/[slug]'>;

export async function generateMetadata({ params }: StorefrontPageProps): Promise<Metadata> {
  const { slug } = await params;
  const [model, t] = await Promise.all([loadStorefrontPage(slug), getTranslations('public.storefront')]);
  const seo = model.showcase.status === 'ready' ? model.showcase.value.seo : null;
  return buildPageMetadata({
    title: seo?.title ?? model.name,
    description: seo?.description ?? model.tagline ?? model.story ?? t('metaDescription', { name: model.name }),
    path: businessPath(model.slug),
    type: 'profile',
    keywords: seo?.keywords ?? [],
    ogSubtitle: model.city,
    image: model.cover ? { url: model.cover.src, alt: model.name } : null,
  });
}

/** `/b/[slug]`: a business's public storefront. */
export default async function StorefrontPage({ params }: StorefrontPageProps) {
  const { slug } = await params;
  const model = await loadStorefrontPage(slug);
  const [reviews, signedIn, jsonLd, now] = await Promise.all([
    loadBusinessReviews(model.id, null),
    isSignedIn(),
    loadJsonLd({ page: 'storefront', slug: model.slug }),
    requestNow(),
  ]);
  return (
    <>
      <JsonLd json={valueOr(jsonLd, null)} />
      <StorefrontView
        model={model}
        reviews={reviews}
        signedIn={signedIn}
        today={weekdayIn(now, model.timezone)}
        todayIso={isoDateIn(now, model.timezone)}
      />
    </>
  );
}
