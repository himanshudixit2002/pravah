import { type IsoDate } from './dates';

/**
 * TODO(later-multi-currency): the rate table is modelled (base, quote, rate to 8 decimals, as-of
 * date) so journals can later carry a transaction currency alongside the ledger currency. The
 * ledger itself stays single-currency until the feature is built.
 */
export interface ExchangeRate {
  readonly base: string;
  readonly quote: string;
  /** Decimal string with up to 8 fractional digits, e.g. "83.12345678". */
  readonly rate: string;
  readonly asOf: IsoDate;
}

export const EXCHANGE_RATE_PATTERN = /^\d{1,10}(\.\d{1,8})?$/;

export function isValidExchangeRate(rate: string): boolean {
  return EXCHANGE_RATE_PATTERN.test(rate) && Number(rate) > 0;
}
