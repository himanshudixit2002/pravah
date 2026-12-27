import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { PageShell } from '@/components/page-shell';
import { PlanGate, requireFinancePage } from '@/features/accounting/server/page';
import { financePaths } from '@/features/accounting/shared/paths';
import { AssetDetailView, loadAssetName } from '@/features/accounting/views/planning-views';

type Props = PageProps<'/app/[orgSlug]/accounting/assets/[assetId]'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { orgSlug, assetId } = await params;
  if (!z.uuid().safeParse(assetId).success) return {};
  const context = await requireFinancePage(orgSlug);
  if (!context.features['accounting.advanced']) return {};
  return { title: await loadAssetName(context, assetId) };
}

/** `/accounting/assets/[assetId]`: one asset's depreciation schedule and disposal. */
export default async function AssetPage({ params }: Props) {
  const { orgSlug, assetId } = await params;
  if (!z.uuid().safeParse(assetId).success) notFound();
  const [context, t, tRoot] = await Promise.all([
    requireFinancePage(orgSlug),
    getTranslations('dashboard.accounting.assets'),
    getTranslations('dashboard.accounting'),
  ]);
  const paths = financePaths(orgSlug).accounting;
  if (!context.features['accounting.advanced']) {
    return (
      <PageShell title={t('title')}>
        <PlanGate context={context} feature="accounting.advanced">
          {null}
        </PlanGate>
      </PageShell>
    );
  }
  const name = await loadAssetName(context, assetId);
  return (
    <PageShell
      title={name}
      breadcrumbs={[
        { label: tRoot('title'), href: paths.overview() },
        { label: t('title'), href: paths.assets() },
        { label: name },
      ]}
    >
      <AssetDetailView context={context} assetId={assetId} />
    </PageShell>
  );
}
