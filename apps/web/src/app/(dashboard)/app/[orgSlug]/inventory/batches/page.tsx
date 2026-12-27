import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { UpgradePrompt } from '@/components/dashboard/upgrade-prompt';
import { PageShell } from '@/components/page-shell';
import { BatchesView } from '@/features/inventory/batches/batches-view';
import { readDays, readStockParams } from '@/features/inventory/inventory-params';
import { loadBatchesPage } from '@/features/inventory/server/load';
import { InventoryNav } from '@/features/inventory/shared/inventory-nav';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.inventory.nav');
  return { title: t('batches') };
}

/** Lots expiring soon and the serial number lookup (advanced inventory plans). */
export default async function BatchesPage({ params, searchParams }: PageProps<'/app/[orgSlug]/inventory/batches'>) {
  const [{ orgSlug }, query, t] = await Promise.all([params, searchParams, getTranslations('dashboard.inventory')]);
  const days = readDays(query);
  const data = await loadBatchesPage(orgSlug, days, readStockParams(query).locationId);
  return (
    <PageShell title={t('title')} description={t('batches.description')} toolbar={<InventoryNav orgSlug={orgSlug} active="batches" />}>
      {data.frame.access.advanced ? (
        <BatchesView
          orgSlug={orgSlug}
          batches={data.batches}
          locations={data.frame.locations}
          days={days}
          timeZone={data.frame.timeZone}
        />
      ) : (
        <UpgradePrompt orgSlug={orgSlug} target={{ kind: 'feature', feature: 'inventory.advanced' }} />
      )}
    </PageShell>
  );
}
