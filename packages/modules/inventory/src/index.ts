/**
 * @pravah/inventory public API. Other modules import only from this file (contract suites ship
 * separately through `@pravah/inventory/testing`, for tests only).
 * Stock per location, movements ledger, reservations, transfers, batches (FEFO), serial numbers,
 * valuation (FIFO or weighted average) feeding cost of goods sold through `InventoryIssued`.
 */
export const MODULE_NAME = 'inventory' as const;

// Domain
export {
  addDays,
  daysBetween,
  isExpired,
  isIsoDate,
  isoDate,
  mergeBatch,
  validateBatchInput,
  type Batch,
  type BatchInput,
} from './domain/batch';
export { InventoryErrors, type InventoryErrorCode } from './domain/errors';
export {
  adjustEvents,
  inventoryIssuedEvent,
  issueEvents,
  returnEvents,
  stockLowEvents,
  transferEvents,
} from './domain/events';
export {
  allocate,
  fefoOrder,
  type Allocation,
  type AllocationRequest,
  type BatchBalance,
} from './domain/fefo';
export {
  inflowCost,
  mergeInflows,
  mergeOutflows,
  requireTracked,
  type ResolvedInflow,
  type ResolvedOutflow,
} from './domain/lines';
export {
  decideLowStock,
  effectiveReorderLevel,
  type LowStockAlert,
  type LowStockDecision,
} from './domain/low-stock';
export {
  INBOUND_TYPES,
  OUTBOUND_TYPES,
  isOutbound,
  signFits,
  valueDelta,
  type StockMovement,
} from './domain/movement';
export { fiscalYearOf, transferNumber } from './domain/numbering';
export type * from './domain/operations';
export {
  planOutflow,
  type CostedAllocation,
  type OutflowPlan,
  type OutflowRequest,
} from './domain/outflow';
export { pendingEvent, type PendingEvent } from './domain/pending-event';
export type {
  BatchRepository,
  CreditNoteReturnLine,
  CreditNoteReturnSource,
  InventorySettingsRepository,
  InventorySettingsSource,
  MovementRepository,
  SerialRepository,
  StockRepository,
  TransferRepository,
  VariantCatalog,
} from './domain/ports';
export {
  validateCount,
  validateDelta,
  validateLineCount,
  validateQuantity,
  validateReason,
  validateUnitCost,
} from './domain/quantity';
export type * from './domain/read-models';
export {
  RETURN_ORIGINAL,
  isIssueReferenceType,
  isReceiptReferenceType,
  isReservationReferenceType,
  isReturnReferenceType,
  issueMovementType,
  receiptMovementType,
  sameReference,
} from './domain/references';
export {
  planReturn,
  returnableSlices,
  type IssuedSlice,
  type ReturnedSlice,
  type ReturnSlice,
} from './domain/returns';
export {
  QUANTITY_FACTOR,
  isWholeUnits,
  shareOf,
  splitByQuantity,
  unitCostOf,
  valueOf,
} from './domain/scaled';
export {
  SERIAL_RULES,
  applySerialAction,
  canApplySerial,
  normalizeSerials,
  type SerialAction,
  type SerialChange,
  type SerialRecord,
} from './domain/serial';
export {
  DEFAULT_SETTINGS,
  applySettingsPatch,
  defaultSettings,
  effectiveAllowNegative,
  isValuationMethod,
  type InventorySettings,
  type SettingsPatch,
} from './domain/settings';
export {
  addIncoming,
  availableOf,
  checkAvailability,
  newPosition,
  onHandOf,
  putIn,
  reserve,
  takeOut,
  unreserve,
  type NewPositionInput,
  type StockLevel,
  type StockPosition,
} from './domain/stock-level';
export {
  Transfer,
  mergeTransferLines,
  type CreateTransferInput as CreateTransferProps,
  type LineMovement,
  type ReceiveRequest,
  type TransferLine,
  type TransferLineDraft,
  type TransferProps,
} from './domain/transfer';
export {
  TRANSFER_TRANSITIONS,
  canTransition,
  transition,
  type TransferAction,
} from './domain/transfer-state';
export * from './domain/types';
export {
  EMPTY_VALUATION,
  FifoValuation,
  WeightedAverageValuation,
  fallbackUnitCost,
  rebaseline,
  valuationPolicy,
  type CostLayer,
  type InflowInput,
  type InflowResult,
  type LayerConsumption,
  type LayerSeed,
  type OutflowResult,
  type ValuationPolicy,
  type ValuationState,
} from './domain/valuation';
export {
  BATCH_EARLY,
  BATCH_LATE,
  FIXTURE_ACTOR,
  FIXTURE_NOW,
  FIXTURE_ORG,
  FIXTURE_OTHER_ORG,
  LOCATION_MAIN,
  LOCATION_OTHER_ORG,
  LOCATION_WAREHOUSE,
  PRODUCT_PHONE,
  PRODUCT_RICE,
  PRODUCT_SERVICE,
  PRODUCT_TEA,
  VARIANT_PHONE,
  VARIANT_RICE,
  VARIANT_SERVICE,
  VARIANT_TEA,
  aFacts,
  aLayerSeed,
  aPosition,
  units,
} from './domain/testing/fixtures';

// Application
export {
  ISSUE_PERMISSIONS,
  PERMISSIONS,
  RECEIPT_PERMISSIONS,
  RESERVATION_PERMISSIONS,
  RETURN_PERMISSIONS,
  requireAny,
  requireAt,
} from './application/access';
export { AdjustStockUseCase } from './application/adjust-stock';
export { CancelTransferUseCase } from './application/cancel-transfer';
export { CheckLowStockUseCase } from './application/check-low-stock';
export { CreateTransferUseCase } from './application/create-transfer';
export { type InventoryDeps } from './application/deps';
export { DispatchTransferUseCase } from './application/dispatch-transfer';
export {
  decimalOf,
  moneyDto,
  toAdjustResultDto,
  toAvailabilityDto,
  toExpiringBatchDto,
  toIssueResultDto,
  toLowStockAlertDto,
  toMovementDto,
  toPageDto,
  toReceiveResultDto,
  toReservationResultDto,
  toReturnResultDto,
  toSerialDto,
  toSettingsDto,
  toStockLevelDto,
  toTransferDto,
  toValuationReportDto,
} from './application/dto';
export {
  ensureAdvancedIf,
  ensureBasic,
  ensureFull,
  usesBatchesOrSerials,
} from './application/entitlements';
export { publishPending } from './application/events';
export { creditNoteIssuedHandler } from './application/handlers/credit-note-issued';
export { goodsReceivedHandler } from './application/handlers/goods-received';
export { invoiceIssuedHandler } from './application/handlers/invoice-issued';
export { invoiceVoidedHandler } from './application/handlers/invoice-voided';
export { orderPlacedHandler } from './application/handlers/order-placed';
export { orderStatusChangedHandler } from './application/handlers/order-status-changed';
export { prizeFulfilledHandler } from './application/handlers/prize-fulfilled';
export { IssueStockUseCase } from './application/issue-stock';
export { scaledOf } from './application/mappers';
export { metaFromContext, metaFromEvent } from './application/meta';
export { createInventoryModule, type InventoryModule } from './application/module';
export { GetExpiringBatchesQuery } from './application/queries/get-expiring-batches';
export { GetMovementsQuery } from './application/queries/get-movements';
export { GetInventorySettingsQuery } from './application/queries/get-settings';
export { GetStockLevelsQuery } from './application/queries/get-stock-levels';
export { GetValuationReportQuery } from './application/queries/get-valuation-report';
export { ListLowStockQuery } from './application/queries/list-low-stock';
export { LookupSerialQuery } from './application/queries/lookup-serial';
export { GetPublicAvailabilityQuery } from './application/queries/public-availability';
export { GetTransferQuery, ListTransfersQuery } from './application/queries/transfers';
export { ReceiveStockUseCase } from './application/receive-stock';
export { ReceiveTransferUseCase } from './application/receive-transfer';
export { ReleaseReservationUseCase } from './application/release-reservation';
export { ReserveStockUseCase } from './application/reserve-stock';
export { ReturnStockUseCase } from './application/return-stock';
export { SetReorderLevelUseCase } from './application/set-reorder-level';
export {
  adjustStock,
  checkLowStock,
  issueStock,
  receiveStock,
  returnStock,
  setReorderLevel,
} from './application/stock-service';
export { UpdateInventorySettingsUseCase } from './application/update-settings';
export { parseInput } from './application/validate';

// Contracts
export * from './contracts';

// Infrastructure. The Vitest contract suites in `infrastructure/__contracts__` are not exported
// here: importing this entry point must never load Vitest (or any dev dependency) at runtime.
export {
  InMemoryCreditNoteReturnSource,
  SalesReturnsStockSynchronously,
} from './infrastructure/credit-note-returns';
export {
  createInMemoryInventory,
  createSupabaseInventory,
  createSupabaseInventoryDeps,
  type InMemoryInventory,
  type InMemoryInventoryOptions,
  type SupabaseInventoryOptions,
} from './infrastructure/factories';
export * from './infrastructure/in-memory';
export * from './infrastructure/supabase';
export {
  FakeEntitlementService,
  createInventoryTestKit,
  type InventoryTestKit,
} from './infrastructure/test-kit';
export { CatalogVariantCatalog, InMemoryVariantCatalog } from './infrastructure/variant-catalog';
