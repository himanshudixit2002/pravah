import { type AnyEventHandler, type EventPublisher } from '@pravah/events';
import {
  CryptoIdGenerator,
  CryptoRandomnessSource,
  systemClock,
  type Clock,
  type IdGenerator,
  type RandomnessSource,
} from '@pravah/kernel';
import { AddAddressUseCase } from '../application/add-address';
import { AddNoteUseCase } from '../application/add-note';
import { ConfirmLinkVerificationUseCase } from '../application/confirm-link-verification';
import { CreateCustomerUseCase } from '../application/create-customer';
import { CreateSegmentUseCase } from '../application/create-segment';
import { DeleteCustomerUseCase } from '../application/delete-customer';
import {
  DEFAULT_CUSTOMERS_CONFIG,
  type CustomersConfig,
  type CustomersDeps,
} from '../application/deps';
import { ExportCustomersUseCase } from '../application/export-customers';
import { FindDuplicatesUseCase } from '../application/find-duplicates';
import { createSalesStatsHandlers } from '../application/handlers/sales-stats-handlers';
import { ImportCustomersUseCase } from '../application/import-customers';
import { LinkByInvoiceQrUseCase } from '../application/link-by-invoice-qr';
import { ListMyLinkedBusinessesUseCase } from '../application/list-my-linked-businesses';
import { CustomerFactsProvider, CustomerLookups } from '../application/lookups';
import { MergeCustomersUseCase } from '../application/merge-customers';
import { PreviewSegmentUseCase } from '../application/preview-segment';
import { GetCustomer360Query } from '../application/queries/get-customer-360';
import { ListCustomersQuery } from '../application/queries/list-customers';
import { ListSegmentsQuery } from '../application/queries/list-segments';
import { StartLinkVerificationUseCase } from '../application/start-link-verification';
import { TagCustomerUseCase } from '../application/tag-customer';
import { UpdateCustomerUseCase } from '../application/update-customer';
import { UpdateSegmentUseCase } from '../application/update-segment';
import { rfc4180Csv, type CsvCodec } from '../domain/csv';
import {
  type AddressRepository,
  type ContactVerificationSender,
  type CustomerFactsReader,
  type CustomerRepository,
  type CustomerStatsRepository,
  type LinkVerificationRepository,
  type OtpHasher,
  type SegmentRepository,
} from '../domain/ports';
import { InMemoryAddressRepository } from './in-memory/address-repository';
import { InMemoryCustomerRepository } from './in-memory/customer-repository';
import { InMemoryCustomerFactsReader } from './in-memory/facts-reader';
import { InMemoryLinkVerificationRepository } from './in-memory/link-verification-repository';
import { InMemorySegmentRepository } from './in-memory/segment-repository';
import { InMemoryCustomerStatsRepository } from './in-memory/stats-repository';
import { InMemoryCustomersStore } from './in-memory/store';
import { MockContactVerificationSender } from './mocks/contact-verification-sender';
import { WebCryptoOtpHasher } from './otp-hasher';
import { SupabaseAddressRepository } from './supabase/address-repository';
import { type SupabaseLike } from './supabase/client';
import { SupabaseCustomerRepository } from './supabase/customer-repository';
import { SupabaseCustomerFactsReader } from './supabase/facts-reader';
import { SupabaseLinkVerificationRepository } from './supabase/link-verification-repository';
import { SupabaseSegmentRepository } from './supabase/segment-repository';
import { SupabaseCustomerStatsRepository } from './supabase/stats-repository';

/** Everything the module needs; the composition root provides adapters, the module wires the rest. */
export interface CustomersModuleDeps {
  readonly customers: CustomerRepository;
  readonly addresses: AddressRepository;
  readonly segments: SegmentRepository;
  readonly stats: CustomerStatsRepository;
  readonly facts: CustomerFactsReader;
  readonly links: LinkVerificationRepository;
  readonly sender: ContactVerificationSender;
  readonly hasher: OtpHasher;
  readonly csv?: CsvCodec | undefined;
  readonly ids: IdGenerator;
  readonly random: RandomnessSource;
  readonly config?: Partial<CustomersConfig> | undefined;
}

export interface CustomersModule {
  readonly useCases: {
    readonly createCustomer: CreateCustomerUseCase;
    readonly updateCustomer: UpdateCustomerUseCase;
    readonly deleteCustomer: DeleteCustomerUseCase;
    readonly addAddress: AddAddressUseCase;
    readonly tagCustomer: TagCustomerUseCase;
    readonly addNote: AddNoteUseCase;
    readonly importCustomers: ImportCustomersUseCase;
    readonly exportCustomers: ExportCustomersUseCase;
    readonly findDuplicates: FindDuplicatesUseCase;
    readonly mergeCustomers: MergeCustomersUseCase;
    readonly createSegment: CreateSegmentUseCase;
    readonly updateSegment: UpdateSegmentUseCase;
    readonly previewSegment: PreviewSegmentUseCase;
    readonly startLinkVerification: StartLinkVerificationUseCase;
    readonly confirmLinkVerification: ConfirmLinkVerificationUseCase;
    readonly linkByInvoiceQr: LinkByInvoiceQrUseCase;
    readonly listMyLinkedBusinesses: ListMyLinkedBusinessesUseCase;
  };
  readonly queries: {
    readonly listCustomers: ListCustomersQuery;
    readonly getCustomer360: GetCustomer360Query;
    readonly listSegments: ListSegmentsQuery;
  };
  /** The sales event handlers that keep `customer_stats` current; register them with the dispatcher. */
  readonly handlers: readonly AnyEventHandler[];
  /** `getFactsForRewards(orgId, customerId)` for the rewards rule engine. */
  readonly facts: CustomerFactsProvider;
  /** `findUserIds` / `findSegmentUserIds` for notifications' lookup ports. */
  readonly lookups: CustomerLookups;
  readonly deps: CustomersDeps;
}

/** Wires use cases, queries, handlers and providers from a set of adapters. */
export function createCustomersModule(input: CustomersModuleDeps): CustomersModule {
  const deps: CustomersDeps = {
    customers: input.customers,
    addresses: input.addresses,
    segments: input.segments,
    stats: input.stats,
    facts: input.facts,
    links: input.links,
    sender: input.sender,
    hasher: input.hasher,
    csv: input.csv ?? rfc4180Csv,
    ids: input.ids,
    random: input.random,
    config: { ...DEFAULT_CUSTOMERS_CONFIG, ...input.config },
  };
  return {
    useCases: {
      createCustomer: new CreateCustomerUseCase(deps),
      updateCustomer: new UpdateCustomerUseCase(deps),
      deleteCustomer: new DeleteCustomerUseCase(deps),
      addAddress: new AddAddressUseCase(deps),
      tagCustomer: new TagCustomerUseCase(deps),
      addNote: new AddNoteUseCase(deps),
      importCustomers: new ImportCustomersUseCase(deps),
      exportCustomers: new ExportCustomersUseCase(deps),
      findDuplicates: new FindDuplicatesUseCase(deps),
      mergeCustomers: new MergeCustomersUseCase(deps),
      createSegment: new CreateSegmentUseCase(deps),
      updateSegment: new UpdateSegmentUseCase(deps),
      previewSegment: new PreviewSegmentUseCase(deps),
      startLinkVerification: new StartLinkVerificationUseCase(deps),
      confirmLinkVerification: new ConfirmLinkVerificationUseCase(deps),
      linkByInvoiceQr: new LinkByInvoiceQrUseCase(deps),
      listMyLinkedBusinesses: new ListMyLinkedBusinessesUseCase(deps),
    },
    queries: {
      listCustomers: new ListCustomersQuery(deps),
      getCustomer360: new GetCustomer360Query(deps),
      listSegments: new ListSegmentsQuery(deps),
    },
    handlers: createSalesStatsHandlers(deps.stats),
    facts: new CustomerFactsProvider(deps),
    lookups: new CustomerLookups(deps),
    deps,
  };
}

export interface InMemoryCustomersOptions {
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
  readonly random?: RandomnessSource;
  /** Receives `CustomerCreated`, `CustomerLinked` and `CustomerMerged`; tests pass the harness bus. */
  readonly publisher?: EventPublisher | null;
  readonly hasher?: OtpHasher;
  readonly csv?: CsvCodec;
  readonly config?: Partial<CustomersConfig>;
  /** Verification starts per user per rolling hour (defaults to the domain constant). */
  readonly linkStartsPerHour?: number;
}

export interface InMemoryCustomers extends CustomersModule {
  readonly fakes: {
    readonly store: InMemoryCustomersStore;
    readonly customers: InMemoryCustomerRepository;
    readonly addresses: InMemoryAddressRepository;
    readonly segments: InMemorySegmentRepository;
    readonly stats: InMemoryCustomerStatsRepository;
    readonly facts: InMemoryCustomerFactsReader;
    readonly links: InMemoryLinkVerificationRepository;
    readonly sender: MockContactVerificationSender;
    readonly hasher: OtpHasher;
  };
}

/** The whole module on fakes: tests, demos and other modules' tests. */
export function createInMemoryCustomers(options: InMemoryCustomersOptions = {}): InMemoryCustomers {
  const clock = options.clock ?? systemClock;
  const ids = options.ids ?? new CryptoIdGenerator();
  const random = options.random ?? new CryptoRandomnessSource();
  const hasher = options.hasher ?? new WebCryptoOtpHasher();
  const publisher = options.publisher ?? null;
  const store = new InMemoryCustomersStore();
  const shared = { publisher, ids, clock };
  const fakes = {
    store,
    customers: new InMemoryCustomerRepository(store, shared),
    addresses: new InMemoryAddressRepository(store),
    segments: new InMemorySegmentRepository(store, clock),
    stats: new InMemoryCustomerStatsRepository(store, clock),
    facts: new InMemoryCustomerFactsReader(store, clock),
    links: new InMemoryLinkVerificationRepository(store, {
      ...shared,
      hasher,
      startsPerHour: options.linkStartsPerHour,
    }),
    sender: new MockContactVerificationSender(),
    hasher,
  };
  const module = createCustomersModule({
    customers: fakes.customers,
    addresses: fakes.addresses,
    segments: fakes.segments,
    stats: fakes.stats,
    facts: fakes.facts,
    links: fakes.links,
    sender: fakes.sender,
    hasher,
    csv: options.csv,
    ids,
    random,
    config: options.config,
  });
  return { ...module, fakes };
}

export interface SupabaseCustomersOptions {
  /** The caller's client: a member's or customer's session in the apps (RLS applies), the service role in workers. */
  readonly client: SupabaseLike;
  /**
   * The service-role client, held server-side only. Storing a link code's hash and linking from an
   * invoice QR go through it with the user id the server authenticated (ADR-0074): a user who could
   * call those functions directly could choose the code for someone else's phone. Workers pass the
   * same client as `client`.
   */
  readonly serviceClient: SupabaseLike;
  /** SMS/email delivery of the one-time code; `MockContactVerificationSender` until a provider is wired. */
  readonly sender: ContactVerificationSender;
  readonly hasher?: OtpHasher;
  readonly csv?: CsvCodec;
  readonly ids?: IdGenerator;
  readonly random?: RandomnessSource;
  readonly config?: Partial<CustomersConfig>;
}

/**
 * Production wiring over supabase-js clients (`asSupabaseLike`). `client` carries the caller's trust: a
 * member's or customer's session in the apps (RLS applies to every read and write), the service role in
 * the event worker, whose stats handlers call `customers_record_sales_fact` (granted to the service role
 * only). `serviceClient` serves exactly the two writes whose inputs a user must not choose: storing a link
 * code's hash and linking from an invoice QR (ADR-0074). The Supabase adapters never publish events: the
 * SQL functions append them to the outbox (ADR-0051), so no publisher is wired here.
 */
export function createSupabaseCustomers(options: SupabaseCustomersOptions): CustomersModule {
  const db = options.client;
  return createCustomersModule({
    customers: new SupabaseCustomerRepository(db),
    addresses: new SupabaseAddressRepository(db),
    segments: new SupabaseSegmentRepository(db),
    stats: new SupabaseCustomerStatsRepository(db),
    facts: new SupabaseCustomerFactsReader(db),
    links: new SupabaseLinkVerificationRepository(db, options.serviceClient),
    sender: options.sender,
    hasher: options.hasher ?? new WebCryptoOtpHasher(),
    csv: options.csv,
    ids: options.ids ?? new CryptoIdGenerator(),
    random: options.random ?? new CryptoRandomnessSource(),
    config: options.config,
  });
}
