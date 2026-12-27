'use client';

import { type ErrorTranslator } from '@pravah/ui-web/components/form';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { type Messages } from '@/i18n/messages';

type ValidationKey = keyof Messages['dashboard']['growth']['validation'];
type ErrorKey = keyof Messages['errors'];

/**
 * What `FormMessage` uses on the growth forms: the forms' own keys (`dashboard.growth.validation`,
 * written as Zod messages) first, then the shell's shared `FIELD_*` and error codes.
 */
export function useGrowthFormErrors(): ErrorTranslator {
  const tValidation = useTranslations('dashboard.growth.validation');
  const tErrors = useTranslations('errors');
  return useCallback(
    (code: string) => {
      if (tValidation.has(code as ValidationKey)) return tValidation(code as ValidationKey);
      if (tErrors.has(code as ErrorKey)) return tErrors(code as ErrorKey);
      return undefined;
    },
    [tValidation, tErrors],
  );
}
