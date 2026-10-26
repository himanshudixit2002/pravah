import { type AsyncResult, type OrganizationId, type Page } from '@pravah/kernel';
import { type Batch } from './batch';
import { type StockMovement } from './movement';
import {
  type AdjustCommand,
  type AdjustOutcome,
  type CancelTransferCommand,
  type CreateTransferCommand,
  type DispatchTransferCommand,
  type IssueCommand,
  type IssueOutcome,
  type LowStockCheckOutcome,
  type OperationMeta,
  type ReceiveCommand,
  type ReceiveOutcome,
  type ReceiveTransferCommand,
  type ReleaseCommand,
  type ReservationOutcome,
  type ReserveCommand,
  type ReturnCommand,
  type ReturnOutcome,
  type SetReorderLevelCommand,
  type StageReservationCommand,
  type TransferOutcome,
} from './operations';
import {
  type AvailabilityView,
  type ExpiringBatchQuery,
  type ExpiringBatchView,
  type LowStockAlertView,
  type MovementQuery,
  type SerialView,
  type StockLevelQuery,
  type StockLevelView,
  type TransferQuery,
  type ValuationReport,
  type VariantFacts,
} from './read-models';
import { type InventorySettings } from './settings';
import { type Transfer } from './transfer';
import {
  type BatchId,
  type LocationId,
  type ProductId,
  type SerialId,
  type TransferId,
  type VariantId,
} from './types';

/**
 * Stock positions and the operations that change them. Every write is one unit of work: the
 * Supabase adapter calls the SQL function that row-locks the positions, writes movements, layers,
 * batches, serials and alerts, and appends the events in the same transaction (ADR-0005); the
 * in-memory adapter applies the same rules to its maps. Writes are idempotent by reference: a
 * repeated reference returns the first outcome with `replayed: true`.
 */
export interface StockRepository {
  /** `inventory_issue`: sale, order delivery or prize. Events: `InventoryIssued`, `StockLow`. */
  issue(command: IssueCommand, meta: OperationMeta): AsyncResult<IssueOutcome>;
  /** `inventory_receive`: purchase receipt or opening stock (batches, serials optional). */
  receive(command: ReceiveCommand, meta: OperationMeta): AsyncResult<ReceiveOutcome>;
  /** `inventory_adjust`: signed or counted adjustments with a reason. Events: `StockAdjusted`, `StockLow`. */
  adjust(command: AdjustCommand, meta: OperationMeta): AsyncResult<AdjustOutcome>;
  /** `inventory_reserve`: holds stock for an order (or activates its staged lines). */
  reserve(command: ReserveCommand, meta: OperationMeta): AsyncResult<ReservationOutcome>;
  /** `inventory_stage_reservation` (worker): remembers an order's lines until it is confirmed. */
  stageReservation(
    command: StageReservationCommand,
    meta: OperationMeta,
  ): AsyncResult<ReservationOutcome>;
  /** `inventory_release`: frees every pending or active reservation of the reference. */
  release(command: ReleaseCommand, meta: OperationMeta): AsyncResult<ReservationOutcome>;
  /** `inventory_return`: brings issued stock back at its original cost. Event: `InventoryReturned`. */
  returnStock(command: ReturnCommand, meta: OperationMeta): AsyncResult<ReturnOutcome>;
  /** `inventory_set_reorder_level`: location override; re-evaluates the low-stock alert. */
  setReorderLevel(
    command: SetReorderLevelCommand,
    meta: OperationMeta,
  ): AsyncResult<{ level: StockLevelView; alerts: LowStockAlertView[] }>;
  /** `inventory_check_low_stock`: the job. Null scans every organization (worker only). */
  checkLowStock(
    organizationId: OrganizationId | null,
    meta: OperationMeta,
  ): AsyncResult<LowStockCheckOutcome>;
  findLevel(
    organizationId: OrganizationId,
    variantId: VariantId,
    locationId: LocationId,
  ): AsyncResult<StockLevelView | null>;
  listLevels(query: StockLevelQuery): AsyncResult<Page<StockLevelView>>;
  valuation(
    organizationId: OrganizationId,
    locationId: LocationId | null,
    branchIds: readonly LocationId[] | null,
  ): AsyncResult<ValuationReport>;
  listLowStock(
    organizationId: OrganizationId,
    locationId: LocationId | null,
    branchIds: readonly LocationId[] | null,
  ): AsyncResult<LowStockAlertView[]>;
  /** For anyone (marketplace): in stock or not, for listed variants of an active business. */
  publicAvailability(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<AvailabilityView[]>;
}

/** The ledger, read side. Pages by `(occurredAt desc, id desc)`. */
export interface MovementRepository {
  list(query: MovementQuery): AsyncResult<Page<StockMovement>>;
}

/** Transfers between locations; dispatch, receive and cancel move stock atomically. */
export interface TransferRepository {
  /** `inventory_transfer_create`: numbers the draft (series TRF); idempotent by transfer id. */
  create(command: CreateTransferCommand, meta: OperationMeta): AsyncResult<Transfer>;
  findById(organizationId: OrganizationId, id: TransferId): AsyncResult<Transfer | null>;
  list(query: TransferQuery): AsyncResult<Page<Transfer>>;
  dispatch(command: DispatchTransferCommand, meta: OperationMeta): AsyncResult<TransferOutcome>;
  receive(command: ReceiveTransferCommand, meta: OperationMeta): AsyncResult<TransferOutcome>;
  cancel(command: CancelTransferCommand, meta: OperationMeta): AsyncResult<TransferOutcome>;
}

export interface BatchRepository {
  findById(organizationId: OrganizationId, id: BatchId): AsyncResult<Batch | null>;
  listForVariant(organizationId: OrganizationId, variantId: VariantId): AsyncResult<Batch[]>;
  expiring(query: ExpiringBatchQuery): AsyncResult<ExpiringBatchView[]>;
}

export interface SerialRepository {
  lookup(organizationId: OrganizationId, serial: string): AsyncResult<SerialView | null>;
  findById(organizationId: OrganizationId, id: SerialId): AsyncResult<SerialView | null>;
}

/** The organization's valuation method and negative-stock policy (defaults without a row). */
export interface InventorySettingsSource {
  get(organizationId: OrganizationId): AsyncResult<InventorySettings>;
}

export interface InventorySettingsRepository extends InventorySettingsSource {
  /**
   * `inventory_update_settings`: optimistic concurrency on `version` (0 = no row yet). Switching the
   * valuation method re-expresses every position under the new method in the same transaction.
   */
  save(settings: InventorySettings, expectedVersion: number): AsyncResult<InventorySettings>;
}

/** The catalog seen from inventory (in-memory adapters; SQL joins the catalog tables itself). */
export interface VariantCatalog {
  findVariants(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<VariantFacts[]>;
  /** The active default variant of a product, for lines that name only the product. */
  defaultVariantOf(
    organizationId: OrganizationId,
    productId: ProductId,
  ): AsyncResult<VariantFacts | null>;
}

/** One unit count a credit note sends back to stock. */
export interface CreditNoteReturnLine {
  readonly variantId: VariantId | null;
  readonly productId: ProductId | null;
  readonly quantity: bigint;
}

/**
 * Lines a credit note returns to stock. `CreditNoteIssued` carries no lines, so the worker asks
 * this port; sales returns stock synchronously through `inventory_return` instead (see the LLD).
 */
export interface CreditNoteReturnSource {
  returnedLines(
    organizationId: OrganizationId,
    creditNoteId: string,
  ): AsyncResult<CreditNoteReturnLine[]>;
}
