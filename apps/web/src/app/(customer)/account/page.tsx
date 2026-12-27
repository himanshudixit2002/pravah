import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { ComingSoon } from '@/components/states/coming-soon';

/** Account overview: vouchers, points and draws at a glance arrive with the customer surface. */
export default async function AccountOverviewPage() {
  const [t, tNav] = await Promise.all([
    getTranslations('customer.layout'),
    getTranslations('nav.account.items'),
  ]);
  return (
    <PageShell title={t('title')} description={t('description')}>
      <ComingSoon page={tNav('overview')} />
    </PageShell>
  );
}
