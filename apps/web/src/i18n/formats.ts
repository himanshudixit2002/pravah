import { type Formats } from 'next-intl';

/**
 * Named formats shared by `useFormatter` / `getFormatter` and `src/i18n/format.ts`. Times are shown
 * in the request time zone (Asia/Kolkata unless the organization or user chose another).
 */
export const intlFormats = {
  dateTime: {
    short: { day: 'numeric', month: 'short', year: 'numeric' },
    long: { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' },
    dateTime: {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    },
    time: { hour: 'numeric', minute: '2-digit' },
  },
  number: {
    integer: { maximumFractionDigits: 0 },
    percent: { style: 'percent', maximumFractionDigits: 1 },
  },
} satisfies Formats;
