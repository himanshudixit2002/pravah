'use client';

import type { OpeningHours } from '@pravah/organizations';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Input } from '@pravah/ui-web/components/input';
import { Switch } from '@pravah/ui-web/components/switch';
import { Plus, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useMemo, useState } from 'react';
import { formatDate } from '@/i18n/format';
import {
  MAX_RANGES_PER_DAY,
  WEEK,
  addHoliday,
  addRange,
  copyToAllDays,
  hoursIssues,
  rangesOf,
  removeHoliday,
  removeRange,
  setDayOpen,
  updateRange,
  type Day,
} from './hours';

/** 2026-10-26 is a Monday: weekday names come from Intl for the viewer's language. */
const MONDAY = Date.UTC(2026, 9, 26);

export interface OpeningHoursEditorProps {
  readonly value: OpeningHours;
  readonly onChange: (next: OpeningHours) => void;
  readonly timeZone: string;
}

/**
 * Weekly hours (up to four ranges a day, so split shifts work) and holidays. Problems are shown
 * on the row they belong to; the parent form refuses to save while any remain.
 */
export function OpeningHoursEditor({ value, onChange, timeZone }: OpeningHoursEditorProps) {
  const t = useTranslations('dashboard.company.hours');
  const tValidation = useTranslations('dashboard.company.validation');
  const locale = useLocale();
  const holidayId = useId();
  const [holiday, setHoliday] = useState('');
  const dayNames = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
    return Object.fromEntries(
      WEEK.map((day, index) => [day, format.format(new Date(MONDAY + index * 86_400_000))]),
    ) as Record<Day, string>;
  }, [locale]);
  const issues = hoursIssues(value);
  const firstOpenDay = WEEK.find((day) => rangesOf(value, day).length > 0);

  return (
    <div className="grid gap-6">
      <ul className="grid gap-3">
        {WEEK.map((day) => {
          const ranges = rangesOf(value, day);
          const open = ranges.length > 0;
          return (
            <li
              key={day}
              className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-[10rem_1fr] sm:items-start"
            >
              <Switch
                checked={open}
                onCheckedChange={(checked) => onChange(setDayOpen(value, day, checked))}
                label={dayNames[day]}
                description={open ? undefined : t('closed')}
              />
              {open ? (
                <div className="grid gap-2">
                  {ranges.map((range, index) => {
                    const issue = issues.find((item) => item.day === day && item.index === index);
                    return (
                      <div key={index} className="grid gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            type="time"
                            value={range.open}
                            aria-label={t('opens', { day: dayNames[day] })}
                            invalid={issue !== undefined}
                            onChange={(event) =>
                              onChange(updateRange(value, day, index, { open: event.target.value }))
                            }
                            wrapperClassName="w-32"
                          />
                          <span className="text-muted-foreground" aria-hidden="true">
                            –
                          </span>
                          <Input
                            type="time"
                            value={range.close}
                            aria-label={t('closes', { day: dayNames[day] })}
                            invalid={issue !== undefined}
                            onChange={(event) =>
                              onChange(updateRange(value, day, index, { close: event.target.value }))
                            }
                            wrapperClassName="w-32"
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t('removeRange', { day: dayNames[day] })}
                            onClick={() => onChange(removeRange(value, day, index))}
                          >
                            <X aria-hidden="true" />
                          </Button>
                        </div>
                        {issue ? (
                          <p role="alert" className="text-xs text-destructive">
                            {tValidation(issue.code)}
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                  <div className="flex flex-wrap gap-2">
                    {ranges.length < MAX_RANGES_PER_DAY ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        leadingIcon={<Plus />}
                        onClick={() => onChange(addRange(value, day))}
                      >
                        {t('addRange')}
                      </Button>
                    ) : null}
                    {day === firstOpenDay ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onChange(copyToAllDays(value, day))}
                      >
                        {t('copyToAll')}
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="grid gap-3">
        <label htmlFor={holidayId} className="text-sm font-medium">
          {t('holidays')}
        </label>
        <div className="flex flex-wrap gap-2">
          <Input
            id={holidayId}
            type="date"
            value={holiday}
            onChange={(event) => setHoliday(event.target.value)}
            wrapperClassName="w-44"
          />
          <Button
            type="button"
            variant="outline"
            disabled={holiday === ''}
            onClick={() => {
              onChange(addHoliday(value, holiday));
              setHoliday('');
            }}
          >
            {t('addHoliday')}
          </Button>
        </div>
        {value.holidays.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noHolidays')}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {value.holidays.map((date) => (
              <li key={date}>
                <Badge variant="secondary" className="gap-1 pr-1">
                  {formatDate(`${date}T12:00:00Z`, { locale, timeZone })}
                  <button
                    type="button"
                    aria-label={t('removeHoliday', { date })}
                    className="rounded-full p-0.5 hover:bg-foreground/10"
                    onClick={() => onChange(removeHoliday(value, date))}
                  >
                    <X aria-hidden="true" className="size-3" />
                  </button>
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
