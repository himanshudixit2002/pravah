/**
 * @pravah/customers public API. Other modules import only from this file.
 *
 * CRM per organization: customer profiles with addresses, tags, notes and consent; purchase stats kept
 * current from sales events; rule-based segments evaluated in TypeScript and in SQL; CSV import with a
 * validation preview and export; duplicate detection and merge; and customer linking, where a platform
 * user sees a business's documents only after verifying the phone or email the business recorded.
 */
export const MODULE_NAME = 'customers' as const;

// Domain: types and constants
export {
  CONTACT_TYPES,
  CUSTOMER_SOURCES,
  CUSTOMER_STATUSES,
  DEFAULT_CONSENT,
  DEFAULT_COUNTRY,
  DEFAULT_CURRENCY,
  DISPLAY_NAME_MAX_LENGTH,
  GSTIN_PATTERN,
  LINK_VIAS,
  MAX_TAGS,
  NOTES_MAX_LENGTH,
  NOTE_MAX_LENGTH,
  PINCODE_PATTERN,
  TAG_MAX_LENGTH,
  type AddressId,
  type Consent,
  type ConsentPatch,
  type ContactType,
  type CustomerSource,
  type CustomerStatus,
  type InvoiceId,
  type LinkVerificationId,
  type LinkVia,
  type SegmentId,
} from './domain/types';
export { CustomerErrors } from './domain/errors';
export { canTransition, transition, type CustomerTransitionEvent } from './domain/state-machine';

// Domain: aggregates, value objects and pure rules
export {
  emailContact,
  maskContact,
  normalizeEmail,
  normalizePhone,
  parseContact,
  phoneContact,
  sameContact,
  type Contact,
} from './domain/contact';
export {
  mergeConsent,
  normalizeTags,
  validateBirthday,
  validateGstin,
  validateProfile,
  type CustomerProfileInput,
  type CustomerProfilePatch,
  type NormalizedProfile,
} from './domain/profile';
export {
  Customer,
  type CreateCustomerInput as CreateCustomerAggregateInput,
  type CustomerProps,
  type LinkMeta,
} from './domain/customer';
export {
  createAddress,
  type AddressInput,
  type AddressProps,
  type CreateAddressInput,
} from './domain/address';
export {
  SEGMENT_NAME_MAX_LENGTH,
  Segment,
  slugifySegmentKey,
  type CreateSegmentInput as CreateSegmentAggregateInput,
  type SegmentProps,
} from './domain/segment';
export {
  BOOLEAN_OPS,
  MAX_SEGMENT_DEPTH,
  MAX_SEGMENT_LEAVES,
  NUMBER_OPS,
  SEGMENT_FACTS,
  STRING_OPS,
  TAG_OPS,
  daysAgo,
  evaluateSegment,
  isSegmentGroup,
  segmentToSql,
  sqlLiteral,
  validateSegmentConditions,
  type SegmentCondition,
  type SegmentConditions,
  type SegmentFactName,
  type SegmentFacts,
  type SegmentGroup,
  type SegmentLeaf,
  type SegmentOp,
  type SegmentValue,
} from './domain/segment-dsl';
export { SEGMENT_FIXTURES, type SegmentFixture } from './domain/segment-fixtures';
export {
  DUPLICATE_NAME_THRESHOLD,
  duplicatePairs,
  findDuplicateGroups,
  groupDuplicatePairs,
  trigramSimilarity,
  trigrams,
  type DuplicateGroup,
  type DuplicatePair,
} from './domain/duplicates';
export { MAX_MERGE_LOSERS, planMerge, type MergePlan } from './domain/merge';
export {
  creditedMinor,
  emptyStats,
  isCounted,
  openBalance,
  outstandingMinor,
  paidMinor,
  recordCreditNote,
  recordIssued,
  recordPaid,
  recordPayment,
  recordVoided,
  summarizeBalances,
  type BalanceRef,
  type CountedBalance,
  type CustomerStats,
  type InvoiceBalance,
  type IssuedInput,
} from './domain/stats';
export {
  buildCustomerFacts,
  segmentFactsOf,
  segmentsMatching,
  type CustomerFacts,
} from './domain/facts';
export {
  EXPORT_COLUMNS,
  IMPORT_COLUMNS,
  IMPORT_MAX_ROWS,
  applyImportUpdate,
  customerToExportRow,
  fromSpreadsheetSafe,
  parseImportTable,
  spreadsheetSafe,
  type ImportColumn,
  type ImportParse,
  type ImportRow,
} from './domain/import';
export { csvField, parseCsv, rfc4180Csv, type CsvCodec, type CsvTable } from './domain/csv';
export {
  LINK_RATE_WINDOW_MS,
  LINK_STARTS_PER_HOUR,
  MAX_OTP_ATTEMPTS,
  OTP_LENGTH,
  OTP_TTL_SECONDS,
  capVerification,
  checkOtp,
  createLinkVerification,
  generateOtp,
  isRateLimited,
  otpHashInput,
  toLinkVerificationView,
  type CreateLinkVerificationInput,
  type LinkVerificationProps,
  type LinkVerificationView,
  type OtpCheck,
} from './domain/link-verification';
export { renderOtpMessage, type RenderedOtpMessage } from './domain/otp-message';

// Domain: ports
export {
  LINK_REJECTION_CODES,
  isLinkRejectionCode,
  type AddressRepository,
  type ContactVerificationSender,
  type CreditNoteFact,
  type CustomerFactsReader,
  type CustomerListQuery,
  type CustomerRepository,
  type CustomerStatsRepository,
  type ImportRowResult,
  type ImportUpsertRow,
  type InvoiceIssuedFact,
  type InvoicePaymentFact,
  type InvoiceRefFact,
  type LinkConfirmOutcome,
  type LinkRejectionCode,
  type LinkVerificationRepository,
  type LinkedBusiness,
  type LinkedRef,
  type OtpHasher,
  type OtpMessage,
  type QrLinkOutcome,
  type SegmentPreview,
  type SegmentRepository,
  type UnitOfWorkMeta,
} from './domain/ports';

// Contracts
export * from './contracts';

// Application
export { requireCustomerAccess } from './application/access';
export {
  DEFAULT_CUSTOMERS_CONFIG,
  PERMISSION_CUSTOMER_EXPORT,
  PERMISSION_CUSTOMER_MANAGE,
  PERMISSION_CUSTOMER_VIEW,
  type CustomersConfig,
  type CustomersDeps,
} from './application/deps';
export {
  moneyJson,
  toAddressDto,
  toCustomerDto,
  toCustomerFactsDto,
  toLinkVerificationDto,
  toLinkedBusinessDto,
  toSegmentDto,
  toSegmentRefDto,
  toStatsDto,
} from './application/dto';
export { loadCustomer } from './application/load-customer';
export { CustomerFactsProvider, CustomerLookups } from './application/lookups';
export { CreateCustomerUseCase, type CreateCustomerOutput } from './application/create-customer';
export { UpdateCustomerUseCase } from './application/update-customer';
export { DeleteCustomerUseCase } from './application/delete-customer';
export { AddAddressUseCase } from './application/add-address';
export { TagCustomerUseCase } from './application/tag-customer';
export { AddNoteUseCase } from './application/add-note';
export { ImportCustomersUseCase, buildPreview } from './application/import-customers';
export { ExportCustomersUseCase } from './application/export-customers';
export { FindDuplicatesUseCase } from './application/find-duplicates';
export { MergeCustomersUseCase } from './application/merge-customers';
export { CreateSegmentUseCase } from './application/create-segment';
export { UpdateSegmentUseCase } from './application/update-segment';
export { PreviewSegmentUseCase } from './application/preview-segment';
export { StartLinkVerificationUseCase } from './application/start-link-verification';
export { ConfirmLinkVerificationUseCase } from './application/confirm-link-verification';
export { LinkByInvoiceQrUseCase } from './application/link-by-invoice-qr';
export { ListMyLinkedBusinessesUseCase } from './application/list-my-linked-businesses';
export { ListCustomersQuery } from './application/queries/list-customers';
export { GetCustomer360Query } from './application/queries/get-customer-360';
export { ListSegmentsQuery } from './application/queries/list-segments';
export { createSalesStatsHandlers } from './application/handlers/sales-stats-handlers';

// Infrastructure. The Vitest contract suites in `infrastructure/__contracts__` are not exported here:
// importing this entry point must never load Vitest at runtime (wave-1 rule). Test code elsewhere gets
// them from the test-only entry `@pravah/customers/testing` (the ADR-0085 pattern).
export {
  createCustomersModule,
  createInMemoryCustomers,
  createSupabaseCustomers,
  type CustomersModule,
  type CustomersModuleDeps,
  type InMemoryCustomers,
  type InMemoryCustomersOptions,
  type SupabaseCustomersOptions,
} from './infrastructure/factories';
export {
  customerCursorOf,
  isAfterCursor,
  parseCustomerCursor,
  type CustomerCursor,
} from './infrastructure/cursor';
export { WebCryptoOtpHasher, utf8Bytes } from './infrastructure/otp-hasher';
export {
  MockContactVerificationSender,
  type SentOtp,
} from './infrastructure/mocks/contact-verification-sender';
export {
  InMemoryCustomersStore,
  holdsContact,
  isLiveCustomer,
  type OrganizationRef,
  type VerifiedContact,
} from './infrastructure/in-memory/store';
export {
  InMemoryCustomerRepository,
  SEARCH_SIMILARITY,
  matchesSearch,
  type InMemoryCustomerRepositoryDeps,
} from './infrastructure/in-memory/customer-repository';
export { InMemoryAddressRepository } from './infrastructure/in-memory/address-repository';
export { InMemorySegmentRepository } from './infrastructure/in-memory/segment-repository';
export { InMemoryCustomerStatsRepository } from './infrastructure/in-memory/stats-repository';
export { InMemoryCustomerFactsReader } from './infrastructure/in-memory/facts-reader';
export {
  InMemoryLinkVerificationRepository,
  type InMemoryLinkVerificationDeps,
} from './infrastructure/in-memory/link-verification-repository';
export {
  FUNCTIONS as CUSTOMER_SQL_FUNCTIONS,
  TABLES as CUSTOMER_TABLES,
  asSupabaseLike,
  type SupabaseClientInput,
  type SupabaseLike,
  type SupabaseResponse,
} from './infrastructure/supabase/client';
export { mapSupabaseError, type MapErrorOptions } from './infrastructure/supabase/errors';
export { SupabaseCustomerRepository } from './infrastructure/supabase/customer-repository';
export { SupabaseAddressRepository } from './infrastructure/supabase/address-repository';
export { SupabaseSegmentRepository } from './infrastructure/supabase/segment-repository';
export {
  SupabaseCustomerStatsRepository,
  type SalesFactKind,
} from './infrastructure/supabase/stats-repository';
export { SupabaseCustomerFactsReader } from './infrastructure/supabase/facts-reader';
export { SupabaseLinkVerificationRepository } from './infrastructure/supabase/link-verification-repository';
export { FakeSupabase, type FakeSupabaseOptions } from './infrastructure/supabase/fake-supabase';
