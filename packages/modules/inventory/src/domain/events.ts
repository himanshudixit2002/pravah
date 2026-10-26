import { type CurrencyCode, type UnitCode } from '@pravah/kernel';
import { type LowStockAlert } from './low-stock';
import {
  type AdjustOutcome,
  type IssueOutcome,
  type ReturnOutcome,
  type TransferOutcome,
} from './operations';
import { pendingEvent, type PendingEvent } from './pending-event';

/**
 * Builders for the events stock operations publish. The SQL functions append the same payloads in
 * the same transaction as the write; the in-memory adapters return outcomes the application layer
 * turns into events with these functions (the Supabase composition publishes them to the no-op
 * `outboxAppendedBySql`). A replayed operation publishes nothing.
 */
const quantityJson = (scaled: bigint, unit: UnitCode) => ({ scaled: scaled.toString(), unit });
const moneyJson = (minor: bigint, currency: CurrencyCode) => ({
  amount: minor.toString(),
  currency,
});

export function stockLowEvents(alerts: readonly LowStockAlert[]): PendingEvent<'StockLow'>[] {
  return alerts.map((alert) =>
    pendingEvent('StockLow', {
      organizationId: alert.organizationId,
      locationId: alert.locationId,
      productId: alert.productId,
      variantId: alert.variantId,
      quantityOnHand: quantityJson(alert.onHandAtAlert, alert.unit),
      reorderLevel: quantityJson(alert.reorderLevelAtAlert, alert.unit),
    }),
  );
}

/** `InventoryIssued` covers the tracked lines only; nothing moved for the others. */
export function inventoryIssuedEvent(
  outcome: IssueOutcome,
): PendingEvent<'InventoryIssued'> | null {
  const tracked = outcome.lines.filter((l) => l.tracked);
  if (outcome.replayed || tracked.length === 0) return null;
  return pendingEvent('InventoryIssued', {
    organizationId: outcome.organizationId,
    sourceType: outcome.reference.type,
    sourceId: outcome.reference.id,
    lines: tracked.map((line) => ({
      productId: line.productId,
      variantId: line.variantId,
      quantity: quantityJson(line.quantity, line.unit),
      unitCost: moneyJson(line.unitCost, outcome.currency),
      totalCost: moneyJson(line.totalCost, outcome.currency),
    })),
    totalCost: moneyJson(outcome.totalCost, outcome.currency),
  });
}

export function issueEvents(outcome: IssueOutcome): PendingEvent[] {
  if (outcome.replayed) return [];
  const issued = inventoryIssuedEvent(outcome);
  return [...(issued === null ? [] : [issued]), ...stockLowEvents(outcome.alerts)];
}

/** One `StockAdjusted` per movement (a negative line split across batches gives several). */
export function adjustEvents(outcome: AdjustOutcome): PendingEvent[] {
  if (outcome.replayed) return [];
  return [
    ...outcome.movements.map((m) =>
      pendingEvent('StockAdjusted', {
        organizationId: m.organizationId,
        locationId: m.locationId,
        productId: m.productId,
        variantId: m.variantId,
        movementId: m.id,
        delta: quantityJson(m.quantity, m.unit),
        reason: outcome.reason,
      }),
    ),
    ...stockLowEvents(outcome.alerts),
  ];
}

export function returnEvents(outcome: ReturnOutcome): PendingEvent[] {
  if (outcome.replayed || outcome.lines.length === 0) return [];
  return [
    pendingEvent('InventoryReturned', {
      organizationId: outcome.organizationId,
      sourceType: outcome.reference.type,
      sourceId: outcome.reference.id,
      originalSourceType: outcome.original.type,
      originalSourceId: outcome.original.id,
      lines: outcome.lines.map((line) => ({
        productId: line.productId,
        variantId: line.variantId,
        locationId: line.locationId,
        quantity: quantityJson(line.quantity, line.unit),
        unitCost: moneyJson(line.unitCost, outcome.currency),
        totalCost: moneyJson(line.totalCost, outcome.currency),
      })),
      totalCost: moneyJson(outcome.totalCost, outcome.currency),
    }),
  ];
}

export function transferEvents(outcome: TransferOutcome): PendingEvent[] {
  return outcome.replayed ? [] : stockLowEvents(outcome.alerts);
}
