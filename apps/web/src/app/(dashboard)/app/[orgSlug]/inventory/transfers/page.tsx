import { TRANSFER_STATUSES } from '@pravah/inventory';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { UpgradePrompt } from '@/components/dashboard/upgrade-prompt';
import { PageShell } from '@/components/page-shell';
import { readTransferParams } from '@/features/inventory/inventory-params';
import { loadTransfersPage } from '@/features/inventory/server/load';
import { InventoryNav } from '@/features/inventory/shared/inventory-nav';
import { TransfersView } from '@/features/inventory/transfers/transfers-view';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.inventory.nav');
  return { title: t('transfers') };
}

/** Transfers between locations: create, dispatch, receive (partly if needed), cancel. */
export default async function TransfersPage({ params, searchParams }: PageProps<'/app/[orgSlug]/inventory/transfers'>) {
  const [{ orgSlug }, query, t] = await Promise.all([params, searchParams, getTranslations('dashboard.inventory')]);
  const filters = readTransferParams(query);
  const data = await loadTransfersPage(orgSlug, filters);
  return (
    <PageShell title={t('title')} description={t('transfers.description')} toolbar={<InventoryNav orgSlug={orgSlug} active="transfers" />}>
      {data.frame.access.full ? (
        <TransfersView
          orgSlug={orgSlug}
          transfers={data.transfers}
          names={data.names}
          locations={data.frame.locations}
          statuses={TRANSFER_STATUSES}
          status={filters.status}
          canTransfer={data.frame.access.transfer}
          timeZone={data.frame.timeZone}
        />
      ) : (
        <UpgradePrompt orgSlug={orgSlug} target={{ kind: 'feature', feature: 'inventory.full' }} />
      )}
    </PageShell>
  );
}
