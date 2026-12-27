import { InMemoryEventBus, type EventPublisher } from '@pravah/events';
import { CryptoIdGenerator, systemClock, type Clock, type IdGenerator } from '@pravah/kernel';
import { type ReviewsDeps } from '../application/deps';
import { createReviewsModule, type ReviewsModule } from '../application/module';
import {
  type CustomerLinkLookup,
  type ReviewReporter,
  type ReviewerInvoiceLookup,
} from '../domain/ports';
import {
  InMemoryCustomerLinkLookup,
  InMemoryHelpfulVoteRepository,
  InMemoryRatingAggregateRepository,
  InMemoryReplyRepository,
  InMemoryReviewPhotoVerifier,
  InMemoryReviewReadModel,
  InMemoryReviewReporter,
  InMemoryReviewRepository,
  InMemoryReviewSubjectDirectory,
  InMemoryReviewerInvoiceLookup,
  InMemoryReviewsStore,
} from './in-memory';
import { type SupabaseLike } from './supabase/client';
import {
  SupabaseHelpfulVoteRepository,
  SupabaseRatingAggregateRepository,
  SupabaseReplyRepository,
  SupabaseReviewPhotoVerifier,
  SupabaseReviewReadModel,
  SupabaseReviewRepository,
  SupabaseReviewSubjectDirectory,
} from './supabase';
import { outboxAppendedBySql } from './supabase/publisher';

export interface InMemoryReviewsOptions {
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
  readonly publisher?: EventPublisher;
  /** Replace a gateway, for example with `SalesReviewerInvoiceLookup` over an in-memory sales module. */
  readonly invoices?: ReviewerInvoiceLookup;
  readonly customerLinks?: CustomerLinkLookup;
  readonly reporter?: ReviewReporter;
}

export interface InMemoryReviews {
  readonly store: InMemoryReviewsStore;
  readonly deps: ReviewsDeps;
  readonly module: ReviewsModule;
}

/** Everything wired to in-memory adapters: tests, demos and other modules' test setups. */
export function createInMemoryReviews(options: InMemoryReviewsOptions = {}): InMemoryReviews {
  const clock = options.clock ?? systemClock;
  const ids = options.ids ?? new CryptoIdGenerator();
  const publisher = options.publisher ?? new InMemoryEventBus();
  const store = new InMemoryReviewsStore(ids, clock, publisher);
  const deps: ReviewsDeps = {
    reviews: new InMemoryReviewRepository(store),
    replies: new InMemoryReplyRepository(store),
    votes: new InMemoryHelpfulVoteRepository(store),
    aggregates: new InMemoryRatingAggregateRepository(store),
    readModel: new InMemoryReviewReadModel(store),
    subjects: new InMemoryReviewSubjectDirectory(store),
    invoices: options.invoices ?? new InMemoryReviewerInvoiceLookup(store),
    customerLinks: options.customerLinks ?? new InMemoryCustomerLinkLookup(store),
    photos: new InMemoryReviewPhotoVerifier(store),
    reporter: options.reporter ?? new InMemoryReviewReporter(store),
    publisher,
    ids,
  };
  return { store, deps, module: createReviewsModule(deps) };
}

export interface SupabaseReviewsOptions {
  /**
   * The caller's RLS-bound client (`asSupabaseLike(createClient(...))`); the event worker passes the
   * service-role client, which the worker-only functions require.
   */
  readonly client: SupabaseLike;
  /** Invoice ownership through the sales module (`SalesReviewerInvoiceLookup`). */
  readonly invoices: ReviewerInvoiceLookup;
  /** The reviewer's customer link through the customers module (`CustomersLinkLookup`). */
  readonly customerLinks: CustomerLinkLookup;
  /** Reports through platform-admin's `ReportContent` (`PlatformAdminReviewReporter`). */
  readonly reporter: ReviewReporter;
  readonly ids?: IdGenerator;
  /** Defaults to `outboxAppendedBySql`: the SQL functions and the trigger append the events. */
  readonly publisher?: EventPublisher;
}

/** Dependencies backed by Supabase plus the gateways to sales, customers and platform-admin. */
export function createSupabaseReviewsDeps(options: SupabaseReviewsOptions): ReviewsDeps {
  const { client } = options;
  return {
    reviews: new SupabaseReviewRepository(client),
    replies: new SupabaseReplyRepository(client),
    votes: new SupabaseHelpfulVoteRepository(client),
    aggregates: new SupabaseRatingAggregateRepository(client),
    readModel: new SupabaseReviewReadModel(client),
    subjects: new SupabaseReviewSubjectDirectory(client),
    invoices: options.invoices,
    customerLinks: options.customerLinks,
    photos: new SupabaseReviewPhotoVerifier(client),
    reporter: options.reporter,
    publisher: options.publisher ?? outboxAppendedBySql,
    ids: options.ids ?? new CryptoIdGenerator(),
  };
}

/** Supabase adapters plus the module in one call, for app and Edge Function composition roots. */
export function createSupabaseReviews(options: SupabaseReviewsOptions): {
  readonly deps: ReviewsDeps;
  readonly module: ReviewsModule;
} {
  const deps = createSupabaseReviewsDeps(options);
  return { deps, module: createReviewsModule(deps) };
}
