import { isLocale, type Locale } from '@pravah/identity-access';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_LOCALE, storeLocale } from '../lib/i18n';
import { useContainer } from '../providers/ContainerProvider';

/** The active language and a setter that switches strings immediately and remembers the choice. */
export function useLanguage(): {
  readonly locale: Locale;
  readonly setLocale: (locale: Locale) => Promise<void>;
} {
  const { i18n } = useTranslation();
  const { storage } = useContainer();
  const locale = isLocale(i18n.language) ? i18n.language : DEFAULT_LOCALE;
  const setLocale = useCallback(
    async (next: Locale) => {
      await i18n.changeLanguage(next);
      await storeLocale(storage, next);
    },
    [i18n, storage],
  );
  return { locale, setLocale };
}
