import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { readStockParams } from '@/features/inventory/inventory-params';
import { loadValuationPage } from '@/features/inventory/server/load';
import { InventoryNav } from '@/features/inventory/shared/inventory-nav';
import { ValuationView } from '@/features/inventory/valuation/valuation-view';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.inventory.nav');
  return { title: t('valuation') };
}

/** The stock valuation report (the value that feeds cost of goods sold). */
export default async function ValuationPage({ params, searchParams }: PageProps<'/app/[orgSlug]/inventory/valuation'>) {
  const [{ orgSlug }, query, t] = await Promise.all([params, searchParams, getTranslations('dashboard.inventory')]);
  const data = await loadValuationPage(orgSlug, readStockParams(query).locationId);
  return (
    <PageShell title={t('title')} description={t('valuation.description')} toolbar={<InventoryNav orgSlug={orgSlug} active="valuation" />}>
      <ValuationView report={data.report} locations={data.frame.locations} />
    </PageShell>
  );
}
