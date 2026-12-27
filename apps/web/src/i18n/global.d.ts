import type { AppLocale } from './config';
import type { intlFormats } from './formats';
import type { Messages } from './messages';

/** Makes `useTranslations('nav')('dashboard.items.home')` and friends type-checked against en-IN. */
declare module 'next-intl' {
  interface AppConfig {
    Locale: AppLocale;
    Messages: Messages;
    Formats: typeof intlFormats;
  }
}
