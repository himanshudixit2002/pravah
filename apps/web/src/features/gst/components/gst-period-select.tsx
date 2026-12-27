'use client';

import { Label } from '@pravah/ui-web/components/label';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { useFormatter, useTranslations } from 'next-intl';
import { useId } from 'react';
import { useTableUrl } from '@/components/data-table/data-table-shell';

/** The return period (`?period=YYYY-MM`): the last thirteen months, newest first. */
export function GstPeriodSelect({
  value,
  choices,
}: {
  readonly value: string;
  readonly choices: readonly string[];
}) {
  const t = useTranslations('dashboard.gst');
  const format = useFormatter();
  const id = useId();
  const { update, pending } = useTableUrl();
  const label = (period: string) =>
    format.dateTime(new Date(`${period}-01T00:00:00Z`), {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  return (
    <div className="grid w-full gap-1.5 sm:w-56" aria-busy={pending}>
      <Label htmlFor={id}>{t('period')}</Label>
      <SimpleSelect
        id={id}
        value={value}
        onValueChange={(period) => update({ filters: { period } })}
        options={choices.map((period) => ({ value: period, label: label(period) }))}
      />
    </div>
  );
}
