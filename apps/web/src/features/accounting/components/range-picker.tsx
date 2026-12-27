'use client';

import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { useTableUrl } from '@/components/data-table/data-table-shell';
import {
  isIsoDate,
  presetOf,
  presetRange,
  RANGE_PRESETS,
  type DateRange,
  type RangePreset,
} from '../shared/dates';

const CUSTOM = 'custom';

/**
 * A report period: presets (this month, last month, this quarter, this and last fiscal year) or
 * custom dates, written to the URL (`?from=&to=`) so the server renders the report for it and the
 * link can be shared.
 */
export function RangePicker({
  range,
  today,
  fiscalYearStartMonth,
  extraKeys = {},
}: {
  readonly range: DateRange;
  readonly today: string;
  readonly fiscalYearStartMonth: number;
  /** Other URL keys to reset when the range changes (a cursor, a page). */
  readonly extraKeys?: Readonly<Record<string, null>>;
}) {
  const t = useTranslations('dashboard.accounting.range');
  const id = useId();
  const { update, pending } = useTableUrl();
  const preset = presetOf(range, today, fiscalYearStartMonth) ?? CUSTOM;
  const apply = (next: DateRange) =>
    update({ filters: { from: next.from, to: next.to, ...extraKeys } });
  return (
    <div className="flex flex-wrap items-end gap-3" aria-busy={pending}>
      <div className="grid w-full gap-1.5 sm:w-48">
        <Label htmlFor={`${id}-preset`}>{t('period')}</Label>
        <SimpleSelect
          id={`${id}-preset`}
          value={preset}
          onValueChange={(value) => {
            if (value !== CUSTOM) {
              apply(presetRange(value as RangePreset, today, fiscalYearStartMonth));
            }
          }}
          options={[
            ...RANGE_PRESETS.map((value) => ({ value, label: t(`presets.${value}`) })),
            { value: CUSTOM, label: t('presets.custom') },
          ]}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-from`}>{t('from')}</Label>
        <Input
          id={`${id}-from`}
          type="date"
          value={range.from}
          max={range.to}
          onChange={(event) => {
            if (isIsoDate(event.target.value) && event.target.value <= range.to) {
              apply({ from: event.target.value, to: range.to });
            }
          }}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-to`}>{t('to')}</Label>
        <Input
          id={`${id}-to`}
          type="date"
          value={range.to}
          min={range.from}
          onChange={(event) => {
            if (isIsoDate(event.target.value) && event.target.value >= range.from) {
              apply({ from: range.from, to: event.target.value });
            }
          }}
        />
      </div>
    </div>
  );
}
