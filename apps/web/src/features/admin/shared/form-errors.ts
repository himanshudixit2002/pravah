'use client';

import type { ErrorTranslator as FormErrorTranslator } from '@pravah/ui-web/components/form';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import type { z } from 'zod';
import type { ErrorMessageKey } from '@/i18n/errors';
import type { Messages } from '@/i18n/messages';

type ValidationKey = keyof Messages['admin']['validation'];
type AdminErrorKey = keyof Messages['admin']['errors'];

/**
 * Admin forms validate in message keys, never in Zod's English defaults: rules with a meaning of
 * their own carry an `admin.validation` key in the schema (`PLAN_CODE_INVALID`), everything else
 * maps to the shared `FIELD_*` keys of `errors`. Pass `KEYED_ERRORS` to `zodResolver`.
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
 * The translator `FormMessage` uses: admin validation keys first, then the admin error codes,
 * then the shared field and error codes; anything else renders as given (server messages arrive
 * translated already).
 */
export function useAdminFormErrors(): FormErrorTranslator {
  const tValidation = useTranslations('admin.validation');
  const tAdmin = useTranslations('admin.errors');
  const tErrors = useTranslations('errors');
  return useCallback(
    (code: string) => {
      if (tValidation.has(code as ValidationKey)) return tValidation(code as ValidationKey);
      if (tAdmin.has(code as AdminErrorKey)) return tAdmin(code as AdminErrorKey);
      if (tErrors.has(code as ErrorMessageKey)) return tErrors(code as ErrorMessageKey);
      return undefined;
    },
    [tValidation, tAdmin, tErrors],
  );
}
