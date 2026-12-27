import 'server-only';
import { getLocale } from 'next-intl/server';
import { cache } from 'react';
import { DEFAULT_TIME_ZONE } from '@/i18n/config';
import {
  formatDate,
  formatDateTime,
  formatLongDate,
  formatRelative,
  formatTime,
  type DateInput,
} from '@/i18n/format';
import { getRequestActor } from '@/server/actor';
import { getContainer } from '@/server/container';
import { requestNow } from '@/server/request-time';

/**
 * Dates on account pages, in the customer's own time zone (profile preference, Asia/Kolkata until
 * they choose another) and the request's language. Built once per request.
 */
export interface AccountFormat {
  readonly locale: string;
  readonly timeZone: string;
  readonly now: Date;
  date(value: DateInput): string;
  longDate(value: DateInput): string;
  dateTime(value: DateInput): string;
  time(value: DateInput): string;
  relative(value: DateInput): string;
}

/** The signed-in customer's preferred zone; the default when signed out or unreadable. */
export const getAccountTimeZone = cache(async (): Promise<string> => {
  const [{ identity }, actor] = await Promise.all([getContainer(), getRequestActor()]);
  if (!actor.session) return DEFAULT_TIME_ZONE;
  const preferences = await identity.module.getPreferences.execute({}, actor.ctx);
  return preferences.ok ? preferences.value.timezone : DEFAULT_TIME_ZONE;
});

export function createAccountFormat(locale: string, timeZone: string, now: Date): AccountFormat {
  const options = { locale, timeZone };
  return {
    locale,
    timeZone,
    now,
    date: (value) => formatDate(value, options),
    longDate: (value) => formatLongDate(value, options),
    dateTime: (value) => formatDateTime(value, options),
    time: (value) => formatTime(value, options),
    relative: (value) => formatRelative(value, { locale, now }),
  };
}

export const getAccountFormat = cache(async (): Promise<AccountFormat> => {
  const [locale, timeZone, now] = await Promise.all([
    getLocale(),
    getAccountTimeZone(),
    requestNow(),
  ]);
  return createAccountFormat(locale, timeZone, now);
});
