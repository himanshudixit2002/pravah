'use client';

import type { Period } from '@pravah/reporting';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import type { Route } from 'next';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useTransition } from 'react';

/** Reporting's periods (`PERIODS`), listed here so the picker imports no module runtime. */
const PERIOD_OPTIONS: readonly Period[] = ['today', '7d', '30d', 'mtd', 'qtd', 'ytd'];

/** The comparison period of the KPIs, trend and rankings, kept in `?period=`. */
export function PeriodPicker({ period }: { readonly period: Period }) {
  const t = useTranslations('dashboard.home.periods');
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const select = (next: string) =>
    startTransition(() => {
      const params = new URLSearchParams(searchParams.toString());
      params.set('period', next);
      router.replace(`${pathname}?${params.toString()}` as Route, { scroll: false });
    });
  return (
    <SimpleSelect
      aria-label={t('label')}
      aria-busy={pending}
      value={period}
      onValueChange={select}
      size="sm"
      className="w-44"
      options={PERIOD_OPTIONS.map((value) => ({ value, label: t(value) }))}
    />
  );
}
