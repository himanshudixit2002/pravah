import { Quantity, type CurrencyCode, type Page } from '@pravah/kernel';
import { type StockMovement } from '../domain/movement';
import {
  type AdjustOutcome,
  type IssueOutcome,
  type MovedAllocation,
  type ReceiveOutcome,
  type ReservationOutcome,
  type ReturnOutcome,
} from '../domain/operations';
import {
  type AvailabilityView,
  type ExpiringBatchView,
  type LowStockAlertView,
  type SerialView,
  type StockLevelView,
  type ValuationReport,
} from '../domain/read-models';
import { type InventorySettings } from '../domain/settings';
import { Transfer } from '../domain/transfer';
import { type PageDto } from '../contracts/common';
import {
  type AdjustResultDto,
  type AvailabilityDto,
  type ExpiringBatchDto,
  type InventorySettingsDto,
  type IssueResultDto,
  type LowStockAlertDto,
  type MovementDto,
  type ReceiveResultDto,
  type ReservationResultDto,
  type ReturnResultDto,
  type SerialDto,
  type StockLevelDto,
  type ValuationReportDto,
} from '../contracts/dtos';
import { type TransferDto } from '../contracts/transfer';

/** 2500n → "2.5"; the unit travels next to it. */
export function decimalOf(scaled: bigint): string {
  return Quantity.fromScaled(scaled, 'pcs').toDecimalString();
}

const decimalOrNull = (scaled: bigint | null) => (scaled === null ? null : decimalOf(scaled));

export function moneyDto(minor: bigint, currency: CurrencyCode) {
  return { amount: minor.toString(), currency };
}

export function toStockLevelDto(view: StockLevelView): StockLevelDto {
  return {
    variantId: view.variantId,
    productId: view.productId,
    locationId: view.locationId,
    productName: view.productName,
    variantName: view.variantName,
    sku: view.sku,
    barcode: view.barcode,
    unit: view.unit,
    onHand: decimalOf(view.onHand),
    reserved: decimalOf(view.reserved),
    available: decimalOf(view.available),
    incoming: decimalOf(view.incoming),
    value: moneyDto(view.value, view.currency),
    averageCost: moneyDto(view.averageCost, view.currency),
    reorderLevel: decimalOrNull(view.reorderLevel),
    reorderLevelOverride: decimalOrNull(view.reorderLevelOverride),
    isLow: view.isLow,
    updatedAt: view.updatedAt.toISOString(),
  };
}

export function toMovementDto(movement: StockMovement): MovementDto {
  return {
    id: movement.id,
    locationId: movement.locationId,
    variantId: movement.variantId,
    productId: movement.productId,
    type: movement.type,
    quantity: decimalOf(movement.quantity),
    unit: movement.unit,
    unitCost: moneyDto(movement.unitCost, movement.currency),
    totalCost: moneyDto(movement.totalCost, movement.currency),
    reason: movement.reason,
    reference: movement.reference,
    related: movement.related,
    batchId: movement.batchId,
    serialNumbers: [...movement.serialNumbers],
    occurredAt: movement.occurredAt.toISOString(),
    createdBy: movement.createdBy,
  };
}

const allocationDto = (a: MovedAllocation, currency: CurrencyCode) => ({
  batchId: a.batchId,
  quantity: decimalOf(a.quantity),
  totalCost: moneyDto(a.totalCost, currency),
  movementId: a.movementId,
});

export function toIssueResultDto(outcome: IssueOutcome): IssueResultDto {
  return {
    reference: outcome.reference,
    locationId: outcome.locationId,
    replayed: outcome.replayed,
    lines: outcome.lines.map((line) => ({
      variantId: line.variantId,
      productId: line.productId,
      unit: line.unit,
      quantity: decimalOf(line.quantity),
      tracked: line.tracked,
      unitCost: moneyDto(line.unitCost, outcome.currency),
      totalCost: moneyDto(line.totalCost, outcome.currency),
      allocations: line.allocations.map((a) => allocationDto(a, outcome.currency)),
    })),
    totalCost: moneyDto(outcome.totalCost, outcome.currency),
  };
}

export function toReceiveResultDto(outcome: ReceiveOutcome): ReceiveResultDto {
  return {
    reference: outcome.reference,
    locationId: outcome.locationId,
    replayed: outcome.replayed,
    lines: outcome.lines.map((line) => ({
      variantId: line.variantId,
      productId: line.productId,
      unit: line.unit,
      quantity: decimalOf(line.quantity),
      tracked: line.tracked,
      unitCost: moneyDto(line.unitCost, outcome.currency),
      totalCost: moneyDto(line.totalCost, outcome.currency),
      batchId: line.batchId,
      movementId: line.movementId,
    })),
    totalCost: moneyDto(outcome.totalCost, outcome.currency),
  };
}

export function toAdjustResultDto(outcome: AdjustOutcome): AdjustResultDto {
  return {
    adjustmentId: outcome.adjustmentId,
    locationId: outcome.locationId,
    replayed: outcome.replayed,
    reason: outcome.reason,
    movements: outcome.movements.map(toMovementDto),
  };
}

export function toReservationResultDto(outcome: ReservationOutcome): ReservationResultDto {
  return {
    reference: outcome.reference,
    replayed: outcome.replayed,
    lines: outcome.lines.map((line) => ({
      variantId: line.variantId,
      productId: line.productId,
      locationId: line.locationId,
      unit: line.unit,
      quantity: decimalOf(line.quantity),
      status: line.status,
    })),
  };
}

export function toReturnResultDto(outcome: ReturnOutcome): ReturnResultDto {
  return {
    reference: outcome.reference,
    original: outcome.original,
    replayed: outcome.replayed,
    lines: outcome.lines.map((line) => ({
      variantId: line.variantId,
      productId: line.productId,
      locationId: line.locationId,
      unit: line.unit,
      quantity: decimalOf(line.quantity),
      unitCost: moneyDto(line.unitCost, outcome.currency),
      totalCost: moneyDto(line.totalCost, outcome.currency),
      allocations: line.allocations.map((a) => allocationDto(a, outcome.currency)),
    })),
    totalCost: moneyDto(outcome.totalCost, outcome.currency),
  };
}

export function toTransferDto(transfer: Transfer): TransferDto {
  const p = transfer.props;
  return {
    id: p.id,
    number: p.number,
    fromLocationId: p.fromLocationId,
    toLocationId: p.toLocationId,
    status: p.status,
    isPartiallyReceived: transfer.isPartiallyReceived,
    notes: p.notes,
    lines: p.lines.map((line) => ({
      id: line.id,
      lineNo: line.lineNo,
      variantId: line.variantId,
      productId: line.productId,
      unit: line.unit,
      quantity: decimalOf(line.quantity),
      received: decimalOf(line.received),
      outstanding: decimalOf(Transfer.outstandingOf(line)),
      batchId: line.batchId,
      serialNumbers: [...line.serialNumbers],
      receivedSerials: [...line.receivedSerials],
      unitCost: line.unitCost === null ? null : moneyDto(line.unitCost, p.currency),
      value: moneyDto(line.value, p.currency),
      valueReceived: moneyDto(line.valueReceived, p.currency),
    })),
    dispatchedAt: p.dispatchedAt?.toISOString() ?? null,
    dispatchedBy: p.dispatchedBy,
    receivedAt: p.receivedAt?.toISOString() ?? null,
    cancelledAt: p.cancelledAt?.toISOString() ?? null,
    cancelReason: p.cancelReason,
    version: p.version,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export function toValuationReportDto(report: ValuationReport): ValuationReportDto {
  return {
    method: report.method,
    locationId: report.locationId,
    rows: report.rows.map((row) => ({
      variantId: row.variantId,
      productId: row.productId,
      locationId: row.locationId,
      productName: row.productName,
      variantName: row.variantName,
      sku: row.sku,
      unit: row.unit,
      onHand: decimalOf(row.onHand),
      value: moneyDto(row.value, report.currency),
      averageCost: moneyDto(row.averageCost, report.currency),
    })),
    totalValue: moneyDto(report.totalValue, report.currency),
  };
}

export function toExpiringBatchDto(view: ExpiringBatchView): ExpiringBatchDto {
  return {
    batchId: view.batchId,
    batchNumber: view.batchNumber,
    variantId: view.variantId,
    productId: view.productId,
    productName: view.productName,
    variantName: view.variantName,
    locationId: view.locationId,
    unit: view.unit,
    quantity: decimalOf(view.quantity),
    expiryDate: view.expiryDate,
    daysToExpiry: view.daysToExpiry,
    isExpired: view.daysToExpiry < 0,
  };
}

export function toSerialDto(view: SerialView): SerialDto {
  return {
    id: view.id,
    serial: view.serial,
    variantId: view.variantId,
    productId: view.productId,
    productName: view.productName,
    variantName: view.variantName,
    status: view.status,
    locationId: view.locationId,
    batchId: view.batchId,
    movementId: view.movementId,
    updatedAt: view.updatedAt.toISOString(),
  };
}

export function toLowStockAlertDto(view: LowStockAlertView): LowStockAlertDto {
  return {
    id: view.id,
    variantId: view.variantId,
    productId: view.productId,
    locationId: view.locationId,
    productName: view.productName,
    variantName: view.variantName,
    sku: view.sku,
    unit: view.unit,
    onHand: decimalOf(view.onHand),
    reorderLevel: decimalOrNull(view.reorderLevel),
    onHandAtAlert: decimalOf(view.onHandAtAlert),
    reorderLevelAtAlert: decimalOf(view.reorderLevelAtAlert),
    alertedAt: view.alertedAt.toISOString(),
  };
}

export function toSettingsDto(settings: InventorySettings): InventorySettingsDto {
  return {
    valuationMethod: settings.valuationMethod,
    allowNegativeStock: settings.allowNegativeStock,
    expiryAlertDays: settings.expiryAlertDays,
    version: settings.version,
  };
}

export function toAvailabilityDto(view: AvailabilityView): AvailabilityDto {
  return { variantId: view.variantId, inStock: view.inStock };
}

export function toPageDto<T, D>(page: Page<T>, map: (item: T) => D): PageDto<D> {
  return { items: page.items.map(map), nextCursor: page.nextCursor };
}
