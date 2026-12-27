import { MOVEMENT_TYPES } from '@pravah/inventory';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { UpgradePrompt } from '@/components/dashboard/upgrade-prompt';
import { PageShell } from '@/components/page-shell';
import { queryStringOf, readMovementParams } from '@/features/inventory/inventory-params';
import { MovementsView } from '@/features/inventory/movements/movements-view';
import { loadMovementsPage } from '@/features/inventory/server/load';
import { InventoryNav } from '@/features/inventory/shared/inventory-nav';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.inventory.nav');
  return { title: t('movements') };
}

/** The movements ledger (full inventory plans; others see the upgrade prompt). */
export default async function MovementsPage({ params, searchParams }: PageProps<'/app/[orgSlug]/inventory/movements'>) {
  const [{ orgSlug }, query, t] = await Promise.all([params, searchParams, getTranslations('dashboard.inventory')]);
  const filters = readMovementParams(query);
  const data = await loadMovementsPage(orgSlug, filters);
  const queryString = queryStringOf({ location: filters.locationId, type: filters.type, from: filters.from, to: filters.to });
  return (
    <PageShell title={t('title')} description={t('movements.description')} toolbar={<InventoryNav orgSlug={orgSlug} active="movements" />}>
      {data.frame.access.full ? (
        <MovementsView
          key={queryString}
          orgSlug={orgSlug}
          locations={data.frame.locations}
          types={MOVEMENT_TYPES}
          movements={data.movements}
          names={data.names}
          nextCursor={data.nextCursor}
          query={queryString}
          filters={filters}
          timeZone={data.frame.timeZone}
        />
      ) : (
        <UpgradePrompt orgSlug={orgSlug} target={{ kind: 'feature', feature: 'inventory.full' }} />
      )}
    </PageShell>
  );
}
