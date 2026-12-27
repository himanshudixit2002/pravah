'use client';

import { Money } from '@pravah/kernel';
import { AreaChart, BarChart } from '@pravah/ui-web/components/charts';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { formatNumber } from '@/i18n/format';
import { type AnalyticsSeries } from '../model/analytics';

/**
 * The overview's charts (loaded lazily: recharts stays out of the first load). Each chart carries
 * a visually hidden data table, so the numbers reach screen readers too. Money series are whole
 * rupees for the axes; the cards above show exact amounts.
 */
export default function AnalyticsCharts({ series }: { readonly series: AnalyticsSeries }) {
  const t = useTranslations('admin.overview.charts');
  const format = useFormatter();
  const locale = useLocale();
  const dayLabel = (value: string | number) =>
    format.dateTime(new Date(`${String(value)}T00:00:00+05:30`), {
      day: 'numeric',
      month: 'short',
    });
  const count = (value: number) => formatNumber(value, { locale });
  // Plotted values are whole rupees; the label goes back to paise for the kernel's formatter.
  const rupees = (value: number) =>
    Money.of(BigInt(Math.round(value)) * 100n, 'INR').format({ locale, trimZeroFraction: true });
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">{t('growthTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <BarChart
            data={series.growth}
            xKey="day"
            height={260}
            series={[
              { key: 'signups', label: t('signups') },
              { key: 'newOrgs', label: t('newOrgs') },
            ]}
            formatValue={count}
            formatCategory={dayLabel}
            labels={{ caption: t('growthTitle'), category: t('day') }}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('moneyTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <AreaChart
            data={series.money}
            xKey="day"
            series={[
              { key: 'gmv', label: t('gmv') },
              { key: 'mrr', label: t('mrr') },
            ]}
            formatValue={rupees}
            formatCategory={dayLabel}
            labels={{ caption: t('moneyTitle'), category: t('day') }}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('campaignsTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <AreaChart
            data={series.campaigns}
            xKey="day"
            series={[
              { key: 'vouchersIssued', label: t('vouchersIssued') },
              { key: 'vouchersRedeemed', label: t('vouchersRedeemed') },
              { key: 'campaignsActive', label: t('campaignsActive') },
            ]}
            formatValue={count}
            formatCategory={dayLabel}
            labels={{ caption: t('campaignsTitle'), category: t('day') }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
