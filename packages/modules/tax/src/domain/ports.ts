import {
  type AsyncResult,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type DocumentRef, type GstLedgerEntry } from './gst-ledger';
import { type HsnEntry } from './hsn';
import { type RateScheduleEntry } from './rate-schedule';
import { type TaxPeriod } from './tax-period';
import { type TaxInput, type TaxResult } from './tax-types';

/**
 * Port: turns document lines into tax components, breakup and totals for one tax regime. Pure and
 * synchronous: every rate the calculation needs is already on the input.
 */
export interface TaxCalculator {
  /** ISO 3166-1 alpha-2 country the regime applies to. */
  readonly countryCode: string;
  calculate(input: TaxInput): Result<TaxResult, DomainError>;
}

/** Port: HSN (goods) and SAC (services) master with default rates. Readable by everyone. */
export interface HsnRepository {
  findByCode(code: string): AsyncResult<HsnEntry | null>;
  findByCodes(codes: readonly string[]): AsyncResult<readonly HsnEntry[]>;
  /** Ranked matches on code prefix or description words, best first. */
  suggest(query: string, limit: number): AsyncResult<readonly HsnEntry[]>;
}

export interface RateScheduleFilter {
  /** Exact code or a prefix such as '09'. */
  readonly hsnSac?: string | undefined;
  /** Only entries effective on this date. */
  readonly onDate?: Date | undefined;
  readonly includeExpired?: boolean | undefined;
}

export interface UpsertRateOptions {
  /** Close the entry currently open for the same code the day before this one starts. */
  readonly closePrevious: boolean;
}

/** Port: the effective-dated GST rate schedule (data, not code). Platform admins write it. */
export interface RateScheduleRepository {
  /** The most specific entry (longest matching code prefix) effective on the date, or null. */
  rateFor(hsnSac: string, onDate: Date): AsyncResult<RateScheduleEntry | null>;
  list(filter: RateScheduleFilter): AsyncResult<readonly RateScheduleEntry[]>;
  upsert(entry: RateScheduleEntry, options: UpsertRateOptions): AsyncResult<RateScheduleEntry>;
}

/** Port: the per-document GST ledger the event handlers maintain and the return builders read. */
export interface GstLedgerRepository {
  /** Insert or replace the row for `(documentType, documentId)`; replays are idempotent. */
  upsert(entry: GstLedgerEntry): AsyncResult<GstLedgerEntry>;
  /** Marks a document reversed (voided). Returns false when no row exists or it was already reversed. */
  reverse(
    organizationId: OrganizationId,
    ref: DocumentRef,
    reversedBy: string,
  ): AsyncResult<boolean>;
  findByDocument(
    organizationId: OrganizationId,
    ref: DocumentRef,
  ): AsyncResult<GstLedgerEntry | null>;
  listByPeriod(
    organizationId: OrganizationId,
    period: TaxPeriod,
  ): AsyncResult<readonly GstLedgerEntry[]>;
}

/**
 * Port: the GSTIN of the other party, which the sales and purchasing events do not carry. Customers and
 * purchasing own the data; adapters read it when those tables exist and answer null otherwise.
 */
export interface CounterpartyGstinLookup {
  customerGstin(organizationId: OrganizationId, customerId: string): AsyncResult<string | null>;
  vendorGstin(organizationId: OrganizationId, vendorId: string): AsyncResult<string | null>;
}
