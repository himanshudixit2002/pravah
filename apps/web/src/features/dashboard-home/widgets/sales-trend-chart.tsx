'use client';

import { Money } from '@pravah/kernel';
import type { SalesTrendDto } from '@pravah/reporting';
import { Skeleton } from '@pravah/ui-web/components/skeleton';
import dynamic from 'next/dynamic';
import { useLocale, useTranslations } from 'next-intl';
import { formatDate } from '@/i18n/format';

/** Recharts loads on demand; the skeleton keeps the widget's height meanwhile. */
const AreaChart = dynamic(
  () => import('@pravah/ui-web/components/charts').then((charts) => charts.AreaChart),
  { ssr: false, loading: () => <Skeleton className="h-60 w-full" /> },
);

/** Net sales and collections per day, week or month, with an accessible data table. */
export function SalesTrendChart({ trend, timeZone }: { readonly trend: SalesTrendDto; readonly timeZone: string }) {
  const t = useTranslations('dashboard.home.trend');
  const locale = useLocale();
  const data = trend.points.map((point) => ({
    day: formatDate(`${point.start}T12:00:00Z`, { locale, timeZone }),
    netSales: Number(point.netSales.amount),
    collected: Number(point.collected.amount),
  }));
  return (
    <AreaChart
      data={data}
      xKey="day"
      height={240}
      series={[
        { key: 'netSales', label: t('netSales') },
        { key: 'collected', label: t('collected') },
      ]}
      formatValue={(value) =>
        Money.of(Math.round(value), trend.currency).format({ locale, trimZeroFraction: true })
      }
      labels={{ caption: t('caption'), category: t('day') }}
    />
  );
}
