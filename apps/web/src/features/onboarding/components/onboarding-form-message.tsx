'use client';

import { FormMessage, type FormMessageProps } from '@pravah/ui-web/components/form';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { type Messages } from '@/i18n/messages';

type ValidationKey = keyof Messages['onboarding']['validation'];

interface ValidationCatalog {
  (key: ValidationKey): string;
  has(key: string): boolean;
}

function isValidationKey(catalog: ValidationCatalog, code: string): code is ValidationKey {
  return catalog.has(code);
}

/** Translates the wizard schemas' message keys (`SLUG_TAKEN`, `PIN_INVALID`, ...). */
export function useOnboardingValidationTranslator() {
  const catalog: ValidationCatalog = useTranslations('onboarding.validation');
  return useCallback(
    (code: string): string | undefined =>
      isValidationKey(catalog, code) ? catalog(code) : undefined,
    [catalog],
  );
}

/** `FormMessage` that understands the `onboarding.validation` keys. */
export function OnboardingFormMessage(props: Omit<FormMessageProps, 't'>) {
  const translate = useOnboardingValidationTranslator();
  return <FormMessage {...props} t={translate} />;
}
