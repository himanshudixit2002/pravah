import { type Logger } from '@pravah/kernel';
import { type CounterpartyGstinLookup, type GstLedgerRepository } from '../../domain/ports';

/** What the ledger handlers need. They run worker-side with the service role; no actor checks. */
export interface HandlerDeps {
  readonly ledger: GstLedgerRepository;
  readonly gstins: CounterpartyGstinLookup;
  /** Business time zone for period assignment; defaults to IST. */
  readonly timeZone?: string | undefined;
  readonly logger?: Logger | undefined;
}

export const HANDLER_PREFIX = 'tax';
