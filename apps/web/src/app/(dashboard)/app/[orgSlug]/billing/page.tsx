import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { BillingBanners } from '@/features/billing/components/billing-banners';
import { BillingInvoicesTable } from '@/features/billing/components/billing-invoices-table';
import { BillingView } from '@/features/billing/components/billing-view';
import { loadBillingPage } from '@/features/billing/server/load-billing';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.company.billing');
  return { title: t('title') };
}

/**
 * `/app/[orgSlug]/billing`: plan, usage meters, plan comparison with proration preview, trial and
 * dunning banners, and the platform invoices (`billing.manage`). `?plan=` preselects a plan.
 */
export default async function BillingPage({
  params,
  searchParams,
}: PageProps<'/app/[orgSlug]/billing'>) {
  const [{ orgSlug }, query] = await Promise.all([params, searchParams]);
  const requested = typeof query.plan === 'string' ? query.plan : null;
  const [{ invoices, ...data }, t] = await Promise.all([
    loadBillingPage(orgSlug),
    getTranslations('dashboard.company.billing'),
  ]);
  return (
    <PageShell title={t('title')} description={t('description')}>
      <div className="grid gap-8">
        {data.view ? <BillingBanners view={data.view} timeZone={data.timeZone} /> : null}
        <BillingView {...data} requestedPlan={requested} />
        <section aria-labelledby="billing-invoices" className="grid gap-3">
          <div>
            <h2 id="billing-invoices" className="font-display text-lg font-semibold">
              {t('invoices.title')}
            </h2>
            <p className="text-sm text-muted-foreground">{t('invoices.description')}</p>
          </div>
          <BillingInvoicesTable invoices={invoices} timeZone={data.timeZone} />
        </section>
      </div>
    </PageShell>
  );
}
