import { LOCALES, isLocale, type Locale } from '@pravah/identity-access';
import { createInstance, type i18n as I18n } from 'i18next';
import { initReactI18next } from 'react-i18next';
import enIN from '../locales/en-IN.json';
import hiIN from '../locales/hi-IN.json';
import { type KeyValueStorage } from './key-value-storage';
import { STORAGE_KEYS } from './storage-keys';

/** The product's languages come from identity-access (`LOCALES`), so profile and app agree. */
export const SUPPORTED_LOCALES: readonly Locale[] = LOCALES;
export const DEFAULT_LOCALE: Locale = 'en-IN';

/** One `translation` namespace per locale; `src/types/i18next.d.ts` types keys from en-IN. */
export const resources = {
  'en-IN': { translation: enIN },
  'hi-IN': { translation: hiIN },
} as const satisfies Record<Locale, { translation: typeof enIN }>;

/** The shape expo-localization's `getLocales()` returns, narrowed to what detection reads. */
export interface DeviceLocale {
  readonly languageTag: string;
  readonly languageCode: string | null;
}

/**
 * Picks the first device language the app ships: an exact tag (`hi-IN`) wins, then a language
 * match (`hi` in any region, `en-GB`), then English (India).
 */
export function detectLocale(deviceLocales: readonly DeviceLocale[]): Locale {
  for (const device of deviceLocales) {
    if (isLocale(device.languageTag)) return device.languageTag;
    const byLanguage = SUPPORTED_LOCALES.find((locale) =>
      locale.startsWith(`${device.languageCode ?? ''}-`),
    );
    if (byLanguage) return byLanguage;
  }
  return DEFAULT_LOCALE;
}

/** A saved choice from settings, or null to follow the device. */
export async function readStoredLocale(storage: KeyValueStorage): Promise<Locale | null> {
  const stored = await storage.getItem(STORAGE_KEYS.locale);
  return isLocale(stored) ? stored : null;
}

export function storeLocale(storage: KeyValueStorage, locale: Locale): Promise<void> {
  return storage.setItem(STORAGE_KEYS.locale, locale);
}

/**
 * A fresh i18next instance (tests get isolated ones). Bundled catalogs mean `init` resolves
 * immediately; React reads strings through `react-i18next` without Suspense.
 */
export async function createI18n(locale: Locale): Promise<I18n> {
  const instance = createInstance();
  await instance.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: DEFAULT_LOCALE,
    supportedLngs: [...SUPPORTED_LOCALES],
    defaultNS: 'translation',
    interpolation: { escapeValue: false },
    returnNull: false,
    react: { useSuspense: false },
  });
  return instance;
}
