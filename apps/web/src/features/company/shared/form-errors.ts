'use client';

import type { ErrorTranslator as FormErrorTranslator } from '@pravah/ui-web/components/form';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import type { z } from 'zod';
import type { ErrorMessageKey, ErrorTranslator } from '@/i18n/errors';
import type { Messages } from '@/i18n/messages';

type ValidationKey = keyof Messages['dashboard']['company']['validation'];

/** The slice of the `dashboard.company.validation` translator this module needs. */
interface ValidationTranslator {
  (key: ValidationKey): string;
  has(key: string): boolean;
}

/**
 * Client-side form validation speaks in message keys, never in Zod's English defaults: rules with
 * a business meaning carry their own key (`GSTIN_INVALID`, under `dashboard.company.validation`),
 * everything else maps to the shared `FIELD_*` keys of the `errors` namespace. Pass
 * `KEYED_ERRORS` as the second argument of `zodResolver`.
 */
export function issueMessageKey(issue: z.core.$ZodRawIssue): string {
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

export const KEYED_ERRORS = { error: issueMessageKey } as const;

/**
 * The translator `FormMessage` (and `FormRootMessage` callers) use: surface-specific keys first,
 * then the shared field and error codes; unknown codes render as given.
 */
export function useFormErrorTranslator(): FormErrorTranslator {
  const tValidation: ValidationTranslator = useTranslations('dashboard.company.validation');
  const tErrors: ErrorTranslator = useTranslations('errors');
  return useCallback(
    (code: string) => {
      if (tValidation.has(code)) return tValidation(code as ValidationKey);
      if (tErrors.has(code)) return tErrors(code as ErrorMessageKey);
      return undefined;
    },
    [tValidation, tErrors],
  );
}
