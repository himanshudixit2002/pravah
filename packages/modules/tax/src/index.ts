/**
 * @pravah/tax public API. Other modules import only from this file.
 *
 * The `TaxCalculator` port with `IndianGstCalculator` (CGST/SGST/IGST, cess, composition, exempt and
 * nil-rated supplies, reverse charge, inclusive pricing, line or invoice rounding, rupee round-off,
 * amount in words in English and Hindi), a `TaxRegimeRegistry` for other countries, the HSN/SAC master
 * and effective-dated rate schedule, the GST ledger fed by sales and purchasing events, and GSTR-1,
 * GSTR-3B and HSN summaries with the GSTN offline-tool export.
 */
export const MODULE_NAME = 'tax' as const;

// Domain: value objects, calculators, ledger, returns, errors and ports.
export { allocateByWeights } from './domain/allocation';
export {
  MAX_WORDS_MAJOR_UNITS,
  amountInWords,
  amountInWordsEnglish,
  amountInWordsHindi,
  parseAmountInWordsEnglish,
} from './domain/amount-in-words';
export { TAX_ERROR_CODES, TaxErrors, type TaxErrorCode } from './domain/errors';
export {
  B2CL_THRESHOLD_MINOR,
  BUCKET_KINDS,
  DOCUMENT_TYPES,
  SUPPLY_CATEGORIES,
  classifySupply,
  documentRef,
  isBucketKind,
  isDocumentType,
  isInterStateBreakup,
  isReversed,
  isSupplyCategory,
  rateBucketsFromBreakup,
  rateBucketsFromLines,
  reverseEntry,
  sumBuckets,
  zeroRatedAsTaxable,
  type BreakupRow,
  type BucketKind,
  type ClassifyInput,
  type DocumentRef,
  type DocumentType,
  type GstLedgerEntry,
  type HsnLine,
  type RateBucket,
  type SupplyCategory,
} from './domain/gst-ledger';
export { Gstin, gstinCheckDigit } from './domain/gstin';
export {
  settleGstLiability,
  type HeadSettlement,
  type Settlement,
  type SettlementHeads,
  type SettlementInput,
} from './domain/gst-set-off';
export { LEDGER_CURRENCY, requireLedgerCurrency } from './domain/ledger-currency';
export { compareLedgerEntries } from './domain/ledger-order';
export { reversalPlaceholder, type LedgerReversal } from './domain/ledger-reversal';
export {
  ledgerEntryFromCreditNoteIssued,
  ledgerEntryFromInvoiceIssued,
  ledgerEntryFromVendorBillRecorded,
  type CreditNoteContext,
  type EventContext,
} from './domain/ledger-from-events';
export {
  NIL_SUPPLY_TYPES,
  buildGstr1Summary,
  type Gstr1B2bGroup,
  type Gstr1B2clGroup,
  type Gstr1B2csRow,
  type Gstr1Document,
  type Gstr1NilRow,
  type Gstr1Summary,
  type Gstr1Totals,
  type NilSupplyType,
} from './domain/gstr1';
export {
  GSTN_HASH_PLACEHOLDER,
  GSTN_JSON_VERSION,
  exportGstr1Json,
  type Gstr1ExportJson,
  type Gstr1ExportOptions,
} from './domain/gstr1-export';
export {
  buildGstr3bSummary,
  taxOf,
  type Gstr3bHeadPayable,
  type Gstr3bItc,
  type Gstr3bOutward,
  type Gstr3bPayable,
  type Gstr3bSummary,
} from './domain/gstr3b';
export {
  DEFAULT_HSN_SUGGESTIONS,
  MAX_HSN_SUGGESTIONS,
  SERVICE_CHAPTER,
  chapterOf,
  createHsnEntry,
  isServiceCode,
  isValidHsnCode,
  normalizeHsnCode,
  scoreHsnMatch,
  suggestHsn,
  type HsnEntry,
} from './domain/hsn';
export {
  HSN_MASTER_SEED,
  hsnMasterEntries,
  rateScheduleSeed,
  seedUuid,
} from './domain/hsn-master-data';
export {
  GST_1_LAST_DATE,
  GST_2_START_DATE,
  GST_START_DATE,
  type HsnSeed,
  type PriorRate,
} from './domain/hsn-seed-types';
export {
  SERVICE_UQC,
  UQC_BY_UNIT,
  buildHsnSummary,
  splitLineTax,
  uqcFor,
  type HsnSummary,
  type HsnSummaryOptions,
  type HsnSummaryRow,
  type HsnSummaryTotals,
} from './domain/hsn-summary';
export {
  INDIA_COUNTRY_CODE,
  IndianGstCalculator,
  buildBreakup,
  type IndianGstCalculatorOptions,
} from './domain/indian-gst-calculator';
export { isIsoDate, nextDay, previousDay, toGstnDate, toIsoDate } from './domain/iso-date';
export { NoTaxCalculator } from './domain/no-tax-calculator';
export type {
  CounterpartyGstinLookup,
  GstLedgerRepository,
  HsnRepository,
  RateScheduleFilter,
  RateScheduleRepository,
  TaxCalculator,
  UpsertRateOptions,
} from './domain/ports';
export {
  applyRateUpsert,
  applyRateUpserts,
  compareRateEntries,
  createRateScheduleEntry,
  findEffectiveRate,
  isEffectiveOn,
  rangesOverlap,
  type BatchUpsertOutcome,
  type RateScheduleEntry,
  type RateScheduleEntryInput,
  type UpsertOutcome,
} from './domain/rate-schedule';
export {
  applyHeadRate,
  basisPointsToPercent,
  headRate,
  impliedRateBasisPoints,
  isStandardGstRate,
  isValidRateBasisPoints,
  nearestStandardGstRate,
  rateInBasisPoints,
  ratePercentString,
  type HeadRate,
} from './domain/rates';
export {
  FOREIGN_COUNTRY_CODE,
  INDIAN_STATE_CODES,
  OTHER_TERRITORY_CODE,
  isExportPlaceOfSupply,
  isIndianStateCode,
  isInterStateSupply,
  isPlaceOfSupplyCode,
  stateName,
} from './domain/state-codes';
export {
  addHeads,
  headsOf,
  subtractHeads,
  sumHeads,
  zeroHeads,
  type TaxHeads,
} from './domain/tax-heads';
export { TaxPeriod } from './domain/tax-period';
export {
  TaxRegimeRegistry,
  normalizeCountryCode,
  type TaxCalculatorFactory,
} from './domain/tax-regime-registry';
export {
  DOCUMENT_KINDS,
  MAX_RATE_BASIS_POINTS,
  ROUNDING_POLICIES,
  STANDARD_GST_RATES_BP,
  SUPPLY_TYPES,
  TAX_LOCALES,
  TAX_TYPES,
  compareTaxTypes,
  isSupplyType,
  isTaxType,
  type DocumentKind,
  type RoundingPolicy,
  type SupplyType,
  type TaxBreakupLine,
  type TaxComponent,
  type TaxInput,
  type TaxLineInput,
  type TaxLineResult,
  type TaxLocale,
  type TaxResult,
  type TaxType,
  type WithholdingResult,
} from './domain/tax-types';
export { validateTaxInput } from './domain/validate-input';
export {
  NoOpWithholdingCalculator,
  type WithholdingCalculator,
  type WithholdingInput,
} from './domain/withholding';

// Contracts: Zod schemas and DTOs that cross process boundaries.
export * from './contracts';

// Application: use cases, queries and event handlers.
export {
  AdminUpdateRateScheduleUseCase,
  type AdminUpdateRateScheduleDeps,
} from './application/admin-update-rate-schedule';
export {
  CalculateTaxPreviewUseCase,
  type CalculateTaxPreviewDeps,
} from './application/calculate-tax-preview';
export { ExportGstr1JsonUseCase, type ExportGstr1JsonDeps } from './application/export-gstr1-json';
export { GetGstr1Query, type GstReportDeps } from './application/get-gstr1';
export { GetGstr3bQuery } from './application/get-gstr3b';
export { GetHsnSummaryQuery } from './application/get-hsn-summary';
export * from './application/handlers';
export { ListTaxRatesQuery, type ListTaxRatesDeps } from './application/list-tax-rates';
export { SuggestHsnQuery, type SuggestHsnDeps } from './application/suggest-hsn';
export {
  GST_EXPORT_PERMISSION,
  GST_REPORT_PERMISSIONS,
  parseInput,
  requireAnyPermission,
  requireReportAccess,
} from './application/support';

// Infrastructure: in-memory and Supabase adapters and the composition helpers. The contract suites
// (`taxCalculatorContract` and the repository suites) import Vitest, so they stay out of this runtime
// entry (wave-1 rule) and are published for test code as `@pravah/tax/testing`.
export {
  createDefaultTaxRegimeRegistry,
  createInMemoryTax,
  createSeededFakeSupabase,
  createSupabaseTax,
  createTaxModule,
  type InMemoryTax,
  type InMemoryTaxOptions,
  type RegistryOptions,
  type SupabaseTaxOptions,
  type TaxModule,
  type TaxModuleDeps,
} from './infrastructure/factories';
export { InMemoryGstLedgerRepository } from './infrastructure/in-memory/gst-ledger-repository';
export { InMemoryCounterpartyGstinLookup } from './infrastructure/in-memory/gstin-lookup';
export { InMemoryHsnRepository } from './infrastructure/in-memory/hsn-repository';
export {
  InMemoryRateScheduleRepository,
  type InMemoryRateScheduleOptions,
} from './infrastructure/in-memory/rate-schedule-repository';
export {
  FUNCTIONS as TAX_SQL_FUNCTIONS,
  TABLES as TAX_TABLES,
  asSupabaseLike,
  type SupabaseLike,
  type SupabaseResponse,
} from './infrastructure/supabase/client';
export { mapSupabaseError } from './infrastructure/supabase/errors';
export {
  FakeSupabase,
  POSTGREST_MAX_ROWS,
  type FakeSupabaseOptions,
} from './infrastructure/supabase/fake-supabase';
export { SupabaseGstLedgerRepository } from './infrastructure/supabase/gst-ledger-repository';
export { SupabaseCounterpartyGstinLookup } from './infrastructure/supabase/gstin-lookup';
export { SupabaseHsnRepository } from './infrastructure/supabase/hsn-repository';
export {
  SupabaseRateScheduleRepository,
  type SupabaseRateScheduleOptions,
} from './infrastructure/supabase/rate-schedule-repository';
export {
  HsnRowSchema,
  LedgerRowSchema,
  RateRowSchema,
  toHsnEntry,
  toLedgerEntry,
  toLedgerJson,
  toRateEntry,
} from './infrastructure/supabase/rows';
