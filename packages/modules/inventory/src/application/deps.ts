import { type EventPublisher } from '@pravah/events';
import { type Clock, type EntitlementService, type IdGenerator } from '@pravah/kernel';
import {
  type BatchRepository,
  type CreditNoteReturnSource,
  type InventorySettingsRepository,
  type MovementRepository,
  type SerialRepository,
  type StockRepository,
  type TransferRepository,
} from '../domain/ports';

/**
 * Everything the use cases, queries and handlers of this context need. Composition roots build it
 * once with the in-memory or the Supabase adapters; each use case declares its subset with `Pick`.
 *
 * `publisher`: every stock write is a SQL function that appends its events to the outbox inside
 * its own transaction, so the Supabase composition injects `outboxAppendedBySql` (a documented
 * no-op). Tests and demos inject the `InMemoryEventBus`, which receives the events the use cases
 * build from the operation outcomes (`domain/events.ts`).
 */
export interface InventoryDeps {
  readonly stock: StockRepository;
  readonly movements: MovementRepository;
  readonly transfers: TransferRepository;
  readonly batches: BatchRepository;
  readonly serials: SerialRepository;
  readonly settings: InventorySettingsRepository;
  readonly creditNoteReturns: CreditNoteReturnSource;
  readonly publisher: EventPublisher;
  readonly entitlements: EntitlementService;
  readonly ids: IdGenerator;
  /** Time for event handlers, which have no actor context. */
  readonly clock: Clock;
}
