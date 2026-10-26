import { InMemoryEventBus, type EventPublisher } from '@pravah/events';
import {
  CryptoIdGenerator,
  systemClock,
  unlimitedEntitlements,
  type Clock,
  type EntitlementService,
  type IdGenerator,
} from '@pravah/kernel';
import { CsvSpreadsheetCodec } from './csv-codec';
import { AcceptAllFileLookup } from './file-lookup';
import {
  InMemoryCatalogDatabase,
  InMemoryCategoryRepository,
  InMemoryCollectionRepository,
  InMemoryProductRepository,
  InMemoryProductSearch,
} from './in-memory';
import {
  SupabaseCategoryRepository,
  SupabaseCollectionRepository,
  SupabaseProductRepository,
  SupabaseProductSearch,
  type CatalogClient,
} from './supabase';
import { type CatalogDeps } from '../application/deps';
import { createCatalogModule, type CatalogModule } from '../application/module';
import { type FileLookup, type SpreadsheetCodec } from '../domain/ports';

export { createCatalogModule, type CatalogModule } from '../application/module';

export interface InMemoryCatalogOptions {
  readonly clock?: Clock | undefined;
  readonly ids?: IdGenerator | undefined;
  /** Receives the events the repositories append with their writes (tests pass the harness bus). */
  readonly publisher?: EventPublisher | undefined;
  readonly entitlements?: EntitlementService | undefined;
  readonly files?: FileLookup | undefined;
  readonly codec?: SpreadsheetCodec | undefined;
}

export interface InMemoryCatalog extends CatalogModule {
  readonly db: InMemoryCatalogDatabase;
  readonly clock: Clock;
  readonly ids: IdGenerator;
}

/** Everything in memory: tests, demos and other modules' tests that need products to exist. */
export function createInMemoryCatalog(options: InMemoryCatalogOptions = {}): InMemoryCatalog {
  const clock = options.clock ?? systemClock;
  const ids = options.ids ?? new CryptoIdGenerator();
  const db = new InMemoryCatalogDatabase(clock);
  const publisher = options.publisher ?? new InMemoryEventBus();
  const search = new InMemoryProductSearch(db);
  const deps: CatalogDeps = {
    products: new InMemoryProductRepository(db, ids, publisher),
    categories: new InMemoryCategoryRepository(db),
    collections: new InMemoryCollectionRepository(db),
    search,
    barcodes: search,
    codec: options.codec ?? new CsvSpreadsheetCodec(),
    files: options.files ?? new AcceptAllFileLookup(),
    entitlements: options.entitlements ?? unlimitedEntitlements,
    ids,
  };
  return { ...createCatalogModule(deps), db, clock, ids };
}

export interface SupabaseCatalogOptions {
  /** A supabase-js client (the RLS client of the signed-in member) or any `CatalogClientLike`. */
  readonly client: CatalogClient;
  readonly ids: IdGenerator;
  readonly entitlements: EntitlementService;
  /** The files module's adapter once wired; defaults to trusting ids. */
  readonly files?: FileLookup | undefined;
  readonly codec?: SpreadsheetCodec | undefined;
}

/** Production wiring over one supabase-js client (RLS client of the signed-in member). */
export function createSupabaseCatalog(options: SupabaseCatalogOptions): CatalogModule {
  const search = new SupabaseProductSearch(options.client);
  return createCatalogModule({
    products: new SupabaseProductRepository(options.client),
    categories: new SupabaseCategoryRepository(options.client),
    collections: new SupabaseCollectionRepository(options.client),
    search,
    barcodes: search,
    codec: options.codec ?? new CsvSpreadsheetCodec(),
    files: options.files ?? new AcceptAllFileLookup(),
    entitlements: options.entitlements,
    ids: options.ids,
  });
}
