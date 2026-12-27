import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PublicPageBody, PublicPageHeader } from '@/features/public/components/public-page-header';
import { loadWinners } from '@/features/public/data/queries';
import { businessPath, businessWinnersPath, PUBLIC_PATHS } from '@/features/public/model/paths';
import { buildPageMetadata } from '@/features/public/model/seo';
import { loadStorefrontPage } from '@/features/public/storefront/load-storefront';
import { StorefrontTheme } from '@/features/public/storefront/storefront-theme';
import { WinnersWall } from '@/features/public/winners/winners-wall';

type BusinessWinnersPageProps = PageProps<'/b/[slug]/winners'>;

export async function generateMetadata({ params }: BusinessWinnersPageProps): Promise<Metadata> {
  const { slug } = await params;
  const [model, t] = await Promise.all([loadStorefrontPage(slug), getTranslations('public.winners')]);
  return buildPageMetadata({
    title: t('businessTitle', { business: model.name }),
    description: t('businessDescription', { business: model.name }),
    path: businessWinnersPath(model.slug),
  });
}

/** `/b/[slug]/winners`: one business's winners wall. */
export default async function BusinessWinnersPage({ params }: BusinessWinnersPageProps) {
  const { slug } = await params;
  const model = await loadStorefrontPage(slug);
  const [t, tCommon, winners] = await Promise.all([
    getTranslations('public.winners'),
    getTranslations('public.common'),
    loadWinners(model.slug),
  ]);
  return (
    <StorefrontTheme preset={model.themePreset}>
      <PublicPageHeader
        title={t('businessTitle', { business: model.name })}
        description={t('businessDescription', { business: model.name })}
        breadcrumbs={[
          { label: tCommon('home'), href: PUBLIC_PATHS.home },
          { label: model.name, href: businessPath(model.slug) },
          { label: t('title') },
        ]}
      />
      <PublicPageBody>
        <WinnersWall winners={winners} showBusiness={false} />
      </PublicPageBody>
    </StorefrontTheme>
  );
}
