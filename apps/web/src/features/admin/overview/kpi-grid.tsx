import { type PlatformAnalyticsDto } from '@pravah/reporting';
import { StatCard } from '@pravah/ui-web/components/stat-card';
import { Building2, CreditCard, IndianRupee, Megaphone, Receipt, UserPlus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { MoneyText } from '@/components/money-text';
import { formatNumber } from '@/i18n/format';
import { campaignsActivated } from '../model/analytics';

/** The platform's headline numbers for the chosen period (MRR and active businesses are "now"). */
export function KpiGrid({ analytics }: { readonly analytics: PlatformAnalyticsDto }) {
  const t = useTranslations('admin.overview.kpis');
  const tOverview = useTranslations('admin.overview');
  const locale = useLocale();
  const { totals } = analytics;
  const count = (value: number) => formatNumber(value, { locale });
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label={tOverview('description')}>
      <li>
        <StatCard
          label={t('mrr')}
          icon={<IndianRupee />}
          tone="primary"
          value={<MoneyText value={analytics.currentMrr} trimZeroFraction />}
          hint={t('mrrHint', { count: analytics.payingSubscriptions })}
        />
      </li>
      <li>
        <StatCard
          label={t('activeBusinesses')}
          icon={<Building2 />}
          value={analytics.activeOrganizations}
          hint={t('activeBusinessesHint')}
        />
      </li>
      <li>
        <StatCard
          label={t('gmv')}
          icon={<Receipt />}
          value={<MoneyText value={totals.gmv} trimZeroFraction />}
          hint={t('gmvHint', { count: totals.invoices })}
        />
      </li>
      <li>
        <StatCard
          label={t('campaigns')}
          icon={<Megaphone />}
          value={campaignsActivated(analytics)}
          hint={t('campaignsHint', {
            redeemed: count(totals.vouchersRedeemed),
            issued: count(totals.vouchersIssued),
          })}
        />
      </li>
      <li>
        <StatCard
          label={t('signups')}
          icon={<UserPlus />}
          value={totals.signups}
          hint={t('signupsHint', { count: totals.newOrgs })}
        />
      </li>
      <li>
        <StatCard
          label={t('billingRevenue')}
          icon={<CreditCard />}
          value={<MoneyText value={totals.billingRevenue} trimZeroFraction />}
          hint={
            <span className="inline-flex flex-wrap gap-1">
              <span>{t('onlinePayments')}</span>
              <MoneyText value={totals.onlinePayments} trimZeroFraction />
            </span>
          }
        />
      </li>
    </ul>
  );
}
