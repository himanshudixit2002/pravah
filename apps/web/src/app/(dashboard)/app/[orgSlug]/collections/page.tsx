import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { UpgradePrompt } from '@/components/dashboard/upgrade-prompt';
import { PageShell } from '@/components/page-shell';
import { CollectionsManager } from '@/features/catalog/collections/collections-manager';
import { loadCollectionsPage } from '@/features/catalog/server/load';
import { getPlatform } from '@/server/platform';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.catalog.collections');
  return { title: t('title') };
}

/**
 * Curated collections with scheduled visibility. Collections are part of the showcase feature:
 * plans without it see the upgrade prompt rather than a page they cannot use.
 */
export default async function CollectionsPage({ params }: PageProps<'/app/[orgSlug]/collections'>) {
  const { orgSlug } = await params;
  const [data, t] = await Promise.all([
    loadCollectionsPage(orgSlug),
    getTranslations('dashboard.catalog.collections'),
  ]);
  if (!data.showcase) {
    return (
      <PageShell title={t('title')}>
        <UpgradePrompt orgSlug={orgSlug} target={{ kind: 'feature', feature: 'marketplace.showcase' }} />
      </PageShell>
    );
  }
  return (
    <PageShell title={t('title')} description={t('description')}>
      <CollectionsManager
        orgSlug={orgSlug}
        collections={data.collections}
        canManage={data.permissions.manage}
        timeZone={data.timeZone}
        now={getPlatform().clock.now().toISOString()}
      />
    </PageShell>
  );
}
