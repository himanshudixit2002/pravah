import { InMemoryEventBus, type EventPublisher } from '@pravah/events';
import {
  CryptoIdGenerator,
  systemClock,
  unlimitedEntitlements,
  type Clock,
  type EntitlementService,
  type IdGenerator,
} from '@pravah/kernel';
import { type InventoryDeps } from '../application/deps';
import { createInventoryModule, type InventoryModule } from '../application/module';
import { type CreditNoteReturnSource, type VariantCatalog } from '../domain/ports';
import {
  InMemoryCreditNoteReturnSource,
  SalesReturnsStockSynchronously,
} from './credit-note-returns';
import {
  InMemoryBatchRepository,
  InMemoryInventoryDatabase,
  InMemoryMovementRepository,
  InMemorySerialRepository,
  InMemorySettingsRepository,
  InMemoryStockRepository,
  InMemoryTransferRepository,
} from './in-memory';
import {
  SupabaseBatchRepository,
  SupabaseMovementRepository,
  SupabaseSerialRepository,
  SupabaseSettingsRepository,
  SupabaseStockRepository,
  SupabaseTransferRepository,
  asClientLike,
  outboxAppendedBySql,
  type InventoryClient,
} from './supabase';
import { InMemoryVariantCatalog } from './variant-catalog';

export { createInventoryModule, type InventoryModule } from '../application/module';

export interface InMemoryInventoryOptions {
  readonly clock?: Clock | undefined;
  readonly ids?: IdGenerator | undefined;
  /** Receives the events the use cases build from operation outcomes (tests pass their bus). */
  readonly publisher?: EventPublisher | undefined;
  readonly entitlements?: EntitlementService | undefined;
  /** Defaults to a fresh `InMemoryVariantCatalog`; pass `CatalogVariantCatalog` to share products. */
  readonly catalog?: VariantCatalog | undefined;
  readonly creditNoteReturns?: CreditNoteReturnSource | undefined;
}

export interface InMemoryInventory {
  readonly db: InMemoryInventoryDatabase;
  readonly deps: InventoryDeps;
  readonly module: InventoryModule;
}

/** Everything in memory: tests, demos and the tests of modules that move stock. */
export function createInMemoryInventory(options: InMemoryInventoryOptions = {}): InMemoryInventory {
  const clock = options.clock ?? systemClock;
  const ids = options.ids ?? new CryptoIdGenerator();
  const db = new InMemoryInventoryDatabase(
    ids,
    clock,
    options.catalog ?? new InMemoryVariantCatalog(),
  );
  const deps: InventoryDeps = {
    stock: new InMemoryStockRepository(db),
    movements: new InMemoryMovementRepository(db),
    transfers: new InMemoryTransferRepository(db),
    batches: new InMemoryBatchRepository(db),
    serials: new InMemorySerialRepository(db),
    settings: new InMemorySettingsRepository(db),
    creditNoteReturns: options.creditNoteReturns ?? new InMemoryCreditNoteReturnSource(),
    publisher: options.publisher ?? new InMemoryEventBus(),
    entitlements: options.entitlements ?? unlimitedEntitlements,
    ids,
    clock,
  };
  return { db, deps, module: createInventoryModule(deps) };
}

export interface SupabaseInventoryOptions {
  /** RLS client of the signed-in member for apps; the service-role client for the worker. */
  readonly client: InventoryClient;
  readonly entitlements: EntitlementService;
  readonly ids?: IdGenerator | undefined;
  readonly clock?: Clock | undefined;
  /** Defaults to `outboxAppendedBySql`: the SQL functions already appended the events. */
  readonly publisher?: EventPublisher | undefined;
  readonly creditNoteReturns?: CreditNoteReturnSource | undefined;
}

export function createSupabaseInventoryDeps(options: SupabaseInventoryOptions): InventoryDeps {
  const client = asClientLike(options.client);
  return {
    stock: new SupabaseStockRepository(client),
    movements: new SupabaseMovementRepository(client),
    transfers: new SupabaseTransferRepository(client),
    batches: new SupabaseBatchRepository(client),
    serials: new SupabaseSerialRepository(client),
    settings: new SupabaseSettingsRepository(client),
    creditNoteReturns: options.creditNoteReturns ?? new SalesReturnsStockSynchronously(),
    publisher: options.publisher ?? outboxAppendedBySql,
    entitlements: options.entitlements,
    ids: options.ids ?? new CryptoIdGenerator(),
    clock: options.clock ?? systemClock,
  };
}

/** Supabase adapters plus the module in one call, for app composition roots and the worker. */
export function createSupabaseInventory(options: SupabaseInventoryOptions): {
  readonly deps: InventoryDeps;
  readonly module: InventoryModule;
} {
  const deps = createSupabaseInventoryDeps(options);
  return { deps, module: createInventoryModule(deps) };
}
