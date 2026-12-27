import { type MoneyJson } from '@pravah/kernel';
import { formatRelativeTime, type RelativeTimeStrings } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import {
  formatCalendarDate,
  formatDate,
  formatDateTime,
  formatDistance,
  formatMoney,
  formatTimeOfDay,
} from './format';
import { useNow } from './use-now';

export interface Formatters {
  readonly locale: string;
  readonly date: (iso: string, timeZone?: string) => string;
  readonly dateTime: (iso: string, timeZone?: string) => string;
  readonly calendarDate: (date: string) => string;
  readonly timeOfDay: (time: string) => string;
  readonly money: (value: MoneyJson) => string;
  readonly distance: (km: number) => string;
}

/** Formatters bound to the app language (dates and money in the locale, catalog units). */
export function useFormatters(): Formatters {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  return {
    locale,
    date: (iso, timeZone) => formatDate(iso, locale, timeZone),
    dateTime: (iso, timeZone) => formatDateTime(iso, locale, timeZone),
    calendarDate: (date) => formatCalendarDate(date, locale),
    timeOfDay: (time) => formatTimeOfDay(time, locale),
    money: (value) => formatMoney(value, locale),
    distance: (km) => formatDistance(km, { km: t('customer.units.km'), m: t('customer.units.m') }),
  };
}

/** "5 min ago", "in 2 d": refreshed every minute from the container clock. */
export function useRelativeTime(): (iso: string) => string {
  const { t } = useTranslation();
  const now = useNow(60_000);
  const strings: RelativeTimeStrings = {
    justNow: t('customer.time.justNow'),
    seconds: (n) => t('customer.time.seconds', { n }),
    minutes: (n) => t('customer.time.minutes', { n }),
    hours: (n) => t('customer.time.hours', { n }),
    days: (n) => t('customer.time.days', { n }),
    weeks: (n) => t('customer.time.weeks', { n }),
    months: (n) => t('customer.time.months', { n }),
    years: (n) => t('customer.time.years', { n }),
    past: (label) => t('customer.time.past', { label }),
    future: (label) => t('customer.time.future', { label }),
  };
  return (iso) => formatRelativeTime(iso, now, { strings });
}
