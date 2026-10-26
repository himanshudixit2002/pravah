import { type AnyEventHandler } from '@pravah/events';
import { AdjustStockUseCase } from './adjust-stock';
import { CancelTransferUseCase } from './cancel-transfer';
import { CheckLowStockUseCase } from './check-low-stock';
import { CreateTransferUseCase } from './create-transfer';
import { type InventoryDeps } from './deps';
import { DispatchTransferUseCase } from './dispatch-transfer';
import { creditNoteIssuedHandler } from './handlers/credit-note-issued';
import { goodsReceivedHandler } from './handlers/goods-received';
import { invoiceIssuedHandler } from './handlers/invoice-issued';
import { invoiceVoidedHandler } from './handlers/invoice-voided';
import { orderPlacedHandler } from './handlers/order-placed';
import { orderStatusChangedHandler } from './handlers/order-status-changed';
import { prizeFulfilledHandler } from './handlers/prize-fulfilled';
import { IssueStockUseCase } from './issue-stock';
import { GetExpiringBatchesQuery } from './queries/get-expiring-batches';
import { GetMovementsQuery } from './queries/get-movements';
import { GetInventorySettingsQuery } from './queries/get-settings';
import { GetStockLevelsQuery } from './queries/get-stock-levels';
import { GetValuationReportQuery } from './queries/get-valuation-report';
import { ListLowStockQuery } from './queries/list-low-stock';
import { LookupSerialQuery } from './queries/lookup-serial';
import { GetPublicAvailabilityQuery } from './queries/public-availability';
import { GetTransferQuery, ListTransfersQuery } from './queries/transfers';
import { ReceiveStockUseCase } from './receive-stock';
import { ReceiveTransferUseCase } from './receive-transfer';
import { ReleaseReservationUseCase } from './release-reservation';
import { ReserveStockUseCase } from './reserve-stock';
import { ReturnStockUseCase } from './return-stock';
import { SetReorderLevelUseCase } from './set-reorder-level';
import { UpdateInventorySettingsUseCase } from './update-settings';

/** Every use case, query and handler of the context, wired to one set of dependencies. */
export interface InventoryModule {
  readonly useCases: {
    readonly receiveStock: ReceiveStockUseCase;
    readonly issueStock: IssueStockUseCase;
    readonly reserveStock: ReserveStockUseCase;
    readonly releaseReservation: ReleaseReservationUseCase;
    readonly adjustStock: AdjustStockUseCase;
    readonly returnStock: ReturnStockUseCase;
    readonly createTransfer: CreateTransferUseCase;
    readonly dispatchTransfer: DispatchTransferUseCase;
    readonly receiveTransfer: ReceiveTransferUseCase;
    readonly cancelTransfer: CancelTransferUseCase;
    readonly setReorderLevel: SetReorderLevelUseCase;
    readonly checkLowStock: CheckLowStockUseCase;
    readonly updateSettings: UpdateInventorySettingsUseCase;
  };
  readonly queries: {
    readonly getStockLevels: GetStockLevelsQuery;
    readonly getMovements: GetMovementsQuery;
    readonly getValuationReport: GetValuationReportQuery;
    readonly getExpiringBatches: GetExpiringBatchesQuery;
    readonly lookupSerial: LookupSerialQuery;
    readonly getTransfer: GetTransferQuery;
    readonly listTransfers: ListTransfersQuery;
    readonly listLowStock: ListLowStockQuery;
    readonly getSettings: GetInventorySettingsQuery;
    readonly getPublicAvailability: GetPublicAvailabilityQuery;
  };
  /** Subscribers to register with the event dispatcher (names `inventory.on<Event>`). */
  readonly handlers: readonly AnyEventHandler[];
}

export function createInventoryModule(deps: InventoryDeps): InventoryModule {
  return {
    useCases: {
      receiveStock: new ReceiveStockUseCase(deps),
      issueStock: new IssueStockUseCase(deps),
      reserveStock: new ReserveStockUseCase(deps),
      releaseReservation: new ReleaseReservationUseCase(deps),
      adjustStock: new AdjustStockUseCase(deps),
      returnStock: new ReturnStockUseCase(deps),
      createTransfer: new CreateTransferUseCase(deps),
      dispatchTransfer: new DispatchTransferUseCase(deps),
      receiveTransfer: new ReceiveTransferUseCase(deps),
      cancelTransfer: new CancelTransferUseCase(deps),
      setReorderLevel: new SetReorderLevelUseCase(deps),
      checkLowStock: new CheckLowStockUseCase(deps),
      updateSettings: new UpdateInventorySettingsUseCase(deps),
    },
    queries: {
      getStockLevels: new GetStockLevelsQuery(deps),
      getMovements: new GetMovementsQuery(deps),
      getValuationReport: new GetValuationReportQuery(deps),
      getExpiringBatches: new GetExpiringBatchesQuery(deps),
      lookupSerial: new LookupSerialQuery(deps),
      getTransfer: new GetTransferQuery(deps),
      listTransfers: new ListTransfersQuery(deps),
      listLowStock: new ListLowStockQuery(deps),
      getSettings: new GetInventorySettingsQuery(deps),
      getPublicAvailability: new GetPublicAvailabilityQuery(deps),
    },
    handlers: [
      goodsReceivedHandler(deps),
      invoiceIssuedHandler(deps),
      invoiceVoidedHandler(deps),
      creditNoteIssuedHandler(deps),
      orderPlacedHandler(deps),
      orderStatusChangedHandler(deps),
      prizeFulfilledHandler(deps),
    ],
  };
}
