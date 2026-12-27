'use client';

import { FormMessage, type FormMessageProps } from '@pravah/ui-web/components/form';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { type Messages } from '@/i18n/messages';

type ValidationKey = keyof Messages['auth']['validation'];

/** The slice of a next-intl translator this hook needs, with `has` accepting any string. */
interface ValidationCatalog {
  (key: ValidationKey): string;
  has(key: string): boolean;
}

function isValidationKey(catalog: ValidationCatalog, code: string): code is ValidationKey {
  return catalog.has(code);
}

/**
 * Translates the stable keys our form schemas use as messages (`EMAIL_INVALID`, ...). Messages
 * that are not keys (already translated by a Server Action) are shown as they are.
 */
export function useAuthValidationTranslator() {
  const catalog: ValidationCatalog = useTranslations('auth.validation');
  return useCallback(
    (code: string): string | undefined =>
      isValidationKey(catalog, code) ? catalog(code) : undefined,
    [catalog],
  );
}

/** `FormMessage` that understands the `auth.validation` keys. */
export function AuthFormMessage(props: Omit<FormMessageProps, 't'>) {
  const translate = useAuthValidationTranslator();
  return <FormMessage {...props} t={translate} />;
}
