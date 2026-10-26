import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { errorCodeOf, errorMessageKey } from '../lib/errors';

export interface UserFacingError {
  readonly message: string;
  /** Stable code (`IDENTITY_OTP_INVALID`, `NETWORK`) shown small for support. */
  readonly code: string;
}

/** Translates any failure (DomainError, DomainFailure, network TypeError) into catalog text. */
export function useErrorMessage(): (error: unknown) => UserFacingError {
  const { t } = useTranslation();
  return useCallback(
    (error: unknown) => ({
      message: t(`errors.${errorMessageKey(error)}`),
      code: errorCodeOf(error),
    }),
    [t],
  );
}
