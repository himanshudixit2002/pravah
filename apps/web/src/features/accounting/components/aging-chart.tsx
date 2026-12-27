'use client';

import { BarChart } from '@pravah/ui-web/components/charts';
import { useLocale, useTranslations } from 'next-intl';
import { formatMinor } from '../shared/money';

export interface AgingChartProps {
  readonly currency: string;
  /** One row per bucket, amounts in minor units. */
  readonly rows: readonly {
    readonly bucket: string;
    readonly label: string;
    readonly receivables: string;
    readonly payables: string;
  }[];
}

/** Receivables against payables per age bucket (loaded lazily: recharts stays out of first load). */
export default function AgingChart({ currency, rows }: AgingChartProps) {
  const t = useTranslations('dashboard.accounting.overview');
  const locale = useLocale();
  // Charts plot numbers; amounts become rupees only here, for the axis, never for arithmetic.
  const data = rows.map((row) => ({
    bucket: row.label,
    receivables: Number(BigInt(row.receivables) / 100n),
    payables: Number(BigInt(row.payables) / 100n),
  }));
  return (
    <BarChart
      data={data}
      xKey="bucket"
      height={220}
      series={[
        { key: 'receivables', label: t('agingReceivables') },
        { key: 'payables', label: t('agingPayables') },
      ]}
      formatValue={(value) => formatMinor(String(Math.round(value) * 100), currency, locale)}
      labels={{ caption: t('agingTitle'), category: t('agingBucket') }}
    />
  );
}
