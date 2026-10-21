import { defineError } from '@pravah/kernel';

/**
 * Tax errors with stable codes. SQL functions raise `'<CODE>: message'` with the same codes, so the
 * Supabase adapters map database failures onto these factories (see infrastructure/supabase/errors.ts).
 */
export const TaxErrors = {
  InvalidStateCode: defineError('TAX_INVALID_STATE_CODE', 'Unknown GST state code'),
  InvalidRate: defineError('TAX_INVALID_RATE', 'Tax rate must be between 0% and 100%'),
  NegativeAmount: defineError('TAX_NEGATIVE_AMOUNT', 'Tax lines cannot carry negative amounts'),
  CurrencyMismatch: defineError('TAX_CURRENCY_MISMATCH', 'Every line must use the same currency'),
  DuplicateLine: defineError('TAX_DUPLICATE_LINE', 'Line ids must be unique'),
  RegimeNotRegistered: defineError('TAX_REGIME_NOT_REGISTERED', 'No tax regime for this country'),
  RegimeAlreadyRegistered: defineError(
    'TAX_REGIME_ALREADY_REGISTERED',
    'A tax regime for this country is already registered',
  ),
  HsnNotFound: defineError('TAX_HSN_NOT_FOUND', 'Unknown HSN/SAC code'),
  InvalidHsn: defineError('TAX_INVALID_HSN', 'HSN/SAC codes are 2 to 8 digits'),
  RateNotFound: defineError(
    'TAX_RATE_NOT_FOUND',
    'No GST rate is effective for this code and date',
  ),
  RateOverlap: defineError(
    'TAX_RATE_OVERLAP',
    'Rate schedule entries for the same code must not overlap in time',
  ),
  InvalidPeriod: defineError('TAX_INVALID_PERIOD', 'Return period must be YYYY-MM'),
  LedgerEntryNotFound: defineError(
    'TAX_LEDGER_ENTRY_NOT_FOUND',
    'No GST ledger entry for this document',
  ),
  AmountTooLarge: defineError(
    'TAX_AMOUNT_TOO_LARGE',
    'Amount is beyond what can be written in words',
  ),
} as const;

export type TaxErrorCode = (typeof TaxErrors)[keyof typeof TaxErrors]['code'];

/** Every code a SQL function may raise, for the adapter's `CODE: message` parser. */
export const TAX_ERROR_CODES: readonly TaxErrorCode[] = Object.values(TaxErrors).map(
  (factory) => factory.code,
);
