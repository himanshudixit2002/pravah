import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PublicPageBody, PublicPageHeader } from '@/features/public/components/public-page-header';
import { loadPricingTable } from '@/features/public/data/plans';
import { PUBLIC_PATHS } from '@/features/public/model/paths';
import { buildPageMetadata } from '@/features/public/model/seo';
import { PricingView } from '@/features/public/pricing/pricing-view';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('public.pricing');
  return buildPageMetadata({ title: t('title'), description: t('description'), path: PUBLIC_PATHS.pricing });
}

/** `/pricing`: the plans comparison from billing-plans (plans are data, cached and tagged `plans`). */
export default async function PricingPage() {
  const [t, table] = await Promise.all([getTranslations('public.pricing'), loadPricingTable()]);
  return (
    <>
      <PublicPageHeader title={t('title')} description={t('description')} />
      <PublicPageBody>
        <PricingView table={table} />
      </PublicPageBody>
    </>
  );
}
