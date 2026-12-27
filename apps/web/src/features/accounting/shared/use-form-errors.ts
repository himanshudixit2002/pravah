'use client';

import { type ErrorTranslator } from '@pravah/ui-web/components/form';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { type z } from 'zod';
import { type Messages } from '@/i18n/messages';

type ValidationKey = keyof Messages['dashboard']['accounting']['validation'];
type ErrorKey = keyof Messages['errors'];

/**
 * Client-side validation speaks in message keys: rules with a finance meaning carry their own key
 * (`UNBALANCED`, under `dashboard.accounting.validation`), every other Zod issue maps to the
 * shared `FIELD_*` keys of the `errors` namespace. Pass `KEYED_ISSUES` as `zodResolver`'s second
 * argument so English defaults never reach the screen.
 */
export function issueMessageKey(issue: z.core.$ZodRawIssue): string {
  if (issue.code === 'custom' && typeof issue.message === 'string') return issue.message;
  switch (issue.code) {
    case 'invalid_type':
      return issue.input === undefined || issue.input === null ? 'FIELD_REQUIRED' : 'FIELD_INVALID';
    case 'too_small':
      if (issue.origin === 'string' && issue.minimum === 1) return 'FIELD_REQUIRED';
      return issue.origin === 'string' || issue.origin === 'array'
        ? 'FIELD_TOO_SHORT'
        : 'FIELD_TOO_SMALL';
    case 'too_big':
      return issue.origin === 'string' || issue.origin === 'array'
        ? 'FIELD_TOO_LONG'
        : 'FIELD_TOO_LARGE';
    default:
      return 'FIELD_INVALID';
  }
}

export const KEYED_ISSUES = { error: issueMessageKey } as const;

/** What `FormMessage` uses: finance keys first, then the shared field and error codes. */
export function useFinanceErrorTranslator(): ErrorTranslator {
  const tValidation = useTranslations('dashboard.accounting.validation');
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
