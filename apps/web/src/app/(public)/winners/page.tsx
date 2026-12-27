import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PublicPageBody, PublicPageHeader } from '@/features/public/components/public-page-header';
import { loadWinners } from '@/features/public/data/queries';
import { PUBLIC_PATHS } from '@/features/public/model/paths';
import { buildPageMetadata } from '@/features/public/model/seo';
import { WinnersWall } from '@/features/public/winners/winners-wall';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('public.winners');
  return buildPageMetadata({ title: t('title'), description: t('description'), path: PUBLIC_PATHS.winners });
}

/** `/winners`: the global winners feed across businesses. */
export default async function WinnersPage() {
  const [t, winners] = await Promise.all([getTranslations('public.winners'), loadWinners(null)]);
  return (
    <>
      <PublicPageHeader title={t('title')} description={t('description')} />
      <PublicPageBody>
        <WinnersWall winners={winners} showBusiness />
      </PublicPageBody>
    </>
  );
}
