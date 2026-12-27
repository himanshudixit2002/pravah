'use client';

import { useTranslations } from 'next-intl';
import type { ErrorMessageKey } from '@/i18n/errors';
import type { Messages } from '@/i18n/messages';
import type { ActionError } from '@/lib/actions/action-result';

type PurchasingErrorKey = keyof Messages['dashboard']['purchasing']['errors'];

interface Lookup<TKey extends string> {
  (key: TKey): string;
  has(key: string): boolean;
}

/**
 * Friendly text for a purchasing failure: its `PURCHASING_*` codes are not in the shared `errors`
 * catalog yet (SHELL_REQUESTS catalog #2), so they are looked up in
 * `dashboard.purchasing.errors` first.
 */
export function usePurchasingErrors(): {
  readonly text: (code: string) => string | undefined;
  readonly message: (error: ActionError) => string;
} {
  const errors: Lookup<ErrorMessageKey> = useTranslations('errors');
  const purchasing: Lookup<PurchasingErrorKey> = useTranslations('dashboard.purchasing.errors');
  const text = (code: string): string | undefined => {
    if (purchasing.has(code)) return purchasing(code as PurchasingErrorKey);
    if (errors.has(code)) return errors(code as ErrorMessageKey);
    return undefined;
  };
  return {
    text,
    message: (error) => (purchasing.has(error.code) ? (text(error.code) ?? error.message) : error.message),
  };
}
