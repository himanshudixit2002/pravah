'use client';

import { Money } from '@pravah/kernel';
import { KpiCard } from '@pravah/ui-web/components/stat-card';
import dynamic from 'next/dynamic';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { formatNumber } from '@/i18n/format';
import type { KpiView } from './kpi-view';

/** Recharts is heavy: sparklines load after the numbers are on screen. */
const Sparkline = dynamic(
  () => import('@pravah/ui-web/components/charts').then((charts) => charts.Sparkline),
  { ssr: false, loading: () => null },
);

function useKpiFormat(view: KpiView) {
  const locale = useLocale();
  return useCallback(
    (value: number) =>
      view.unit === 'money'
        ? Money.of(Math.round(value), view.currency).format({ locale, trimZeroFraction: true })
        : formatNumber(Math.round(value), { locale }),
    [locale, view.unit, view.currency],
  );
}

function DashboardKpiCard({ view }: { readonly view: KpiView }) {
  const t = useTranslations('dashboard.home.kpis');
  const locale = useLocale();
  const format = useKpiFormat(view);
  const label = t(`labels.${view.key}`);
  if (view.value === null) {
    return (
      <KpiCard
        label={label}
        value={<span className="text-muted-foreground">—</span>}
        hint={view.unavailableReason ? t(`unavailable.${view.unavailableReason}`) : undefined}
      />
    );
  }
  const percent = new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  });
  const delta =
    view.trend === 'new'
      ? { value: 1, label: t('new'), caption: t('vsPrevious'), invert: view.invert }
      : view.deltaPercent === null
        ? undefined
        : {
            value: view.deltaPercent,
            label: percent.format(view.deltaPercent / 100),
            caption: t('vsPrevious'),
            invert: view.invert,
          };
  return (
    <KpiCard
      label={label}
      value={view.value}
      format={format}
      delta={delta}
      sparkline={
        view.sparkline.length > 1 ? (
          <Sparkline data={view.sparkline} label={t('trend', { label })} />
        ) : undefined
      }
    />
  );
}

/**
 * The KPI row: animated counters with the change against the previous period of the same length
 * (green when it is good news, red when it is not, so a rise in expenses shows red).
 */
export function KpiCards({ views }: { readonly views: readonly KpiView[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {views.map((view) => (
        <DashboardKpiCard key={view.key} view={view} />
      ))}
    </div>
  );
}
