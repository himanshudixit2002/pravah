'use client';

import { useTranslations } from 'next-intl';
import type { ErrorMessageKey } from '@/i18n/errors';
import type { Messages } from '@/i18n/messages';

type ValidationKey = keyof Messages['dashboard']['catalog']['validation'];

interface Lookup<TKey extends string> {
  (key: TKey): string;
  has(key: string): boolean;
}

/**
 * Translates a stable code to friendly text: shared codes from `errors` (`FIELD_REQUIRED`,
 * `CATALOG_SKU_TAKEN`, ...) first, then the editor's own rules from
 * `dashboard.catalog.validation`. Unknown codes return `undefined` so callers can fall back.
 * Plugs into ui-web's `FormMessage t={...}`.
 */
export function useErrorText(): (code: string) => string | undefined {
  const errors: Lookup<ErrorMessageKey> = useTranslations('errors');
  const validation: Lookup<ValidationKey> = useTranslations('dashboard.catalog.validation');
  return (code) => {
    if (errors.has(code)) return errors(code as ErrorMessageKey);
    if (validation.has(code)) return validation(code as ValidationKey);
    return undefined;
  };
}
