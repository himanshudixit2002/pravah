import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type Money,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import {
  isoDate,
  mergeBatch,
  validateBatchInput,
  type Batch,
  type BatchInput,
} from '../../domain/batch';
import { InventoryErrors } from '../../domain/errors';
import { type BatchBalance } from '../../domain/fefo';
import { decideLowStock, effectiveReorderLevel, type LowStockAlert } from '../../domain/low-stock';
import { type StockMovement } from '../../domain/movement';
import { type ItemRef, type MovedAllocation } from '../../domain/operations';
import { planOutflow } from '../../domain/outflow';
import { type VariantFacts } from '../../domain/read-models';
import { unitCostOf } from '../../domain/scaled';
import { applySerialAction, type SerialAction, type SerialRecord } from '../../domain/serial';
import { defaultSettings, type InventorySettings } from '../../domain/settings';
import { newPosition, putIn, type StockPosition } from '../../domain/stock-level';
import {
  type BatchId,
  type LocationId,
  type MovementId,
  type MovementType,
  type StockReference,
} from '../../domain/types';
import { valuationPolicy, type LayerSeed } from '../../domain/valuation';
import { InMemoryInventoryDatabase, type LocationRecord } from './database';

/** Ledger fields every movement of one operation shares. */
export interface MovementContext {
  readonly type: MovementType;
  readonly reference: StockReference | null;
  readonly related: StockReference | null;
  readonly reason: string | null;
  readonly actorId: UserId | null;
  readonly now: Date;
}

export interface OutflowArgs {
  readonly facts: VariantFacts;
  readonly location: LocationRecord;
  readonly quantity: bigint;
  readonly batchId: BatchId | null;
  readonly allowNegative: boolean;
  readonly settings: InventorySettings;
  readonly serials: readonly string[];
  readonly serialAction: SerialAction;
  readonly movement: MovementContext;
  readonly picking?: 'fefo' | 'unbatched';
}

export interface InflowArgs {
  readonly facts: VariantFacts;
  readonly location: LocationRecord;
  readonly quantity: bigint;
  readonly value: bigint;
  readonly unitCost: bigint;
  readonly batchId: BatchId | null;
  readonly settings: InventorySettings;
  /** Serials that are new (receipts, found stock) or move through the status machine. */
  readonly serials: readonly string[];
  readonly serialMode: 'register' | SerialAction;
  readonly receivedAt: Date;
  readonly movement: MovementContext;
}

/**
 * The rules every in-memory stock operation shares, written to match the SQL helpers
 * (`app.inventory_outflow`, `app.inventory_inflow`, `app.inventory_low_stock`...) step for step.
 */
export class InMemoryEngine {
  constructor(readonly db: InMemoryInventoryDatabase) {}

  settingsOf(organizationId: OrganizationId): InventorySettings {
    return this.db.settings.get(organizationId) ?? defaultSettings(organizationId);
  }

  /** The named branch of the organization, or its default branch; inactive branches are refused. */
  location(organizationId: OrganizationId, id: LocationId | null): Result<LocationRecord> {
    const found =
      id === null
        ? [...this.db.locations.values()].find(
            (l) => l.organizationId === organizationId && l.isDefault,
          )
        : this.db.locations.get(id);
    if (found?.organizationId !== organizationId || !found.isActive) {
      return err(InventoryErrors.LocationNotFound({ locationId: id }));
    }
    return ok(found);
  }

  async resolve(organizationId: OrganizationId, item: ItemRef): AsyncResult<VariantFacts> {
    if (item.variantId !== null) {
      const found = await this.db.catalog.findVariants(organizationId, [item.variantId]);
      if (!found.ok) return found;
      const facts = found.value.find((f) => f.variantId === item.variantId);
      return facts === undefined
        ? err(InventoryErrors.VariantNotFound({ variantId: item.variantId }))
        : ok(facts);
    }
    if (item.productId === null) return err(InventoryErrors.VariantNotFound({}));
    const found = await this.db.catalog.defaultVariantOf(organizationId, item.productId);
    if (!found.ok) return found;
    return found.value === null
      ? err(InventoryErrors.VariantNotFound({ productId: item.productId }))
      : ok(found.value);
  }

  positionOf(facts: VariantFacts, locationId: LocationId, now: Date): StockPosition {
    return (
      this.db.positions.get(InMemoryInventoryDatabase.positionKey(facts.variantId, locationId)) ??
      newPosition({
        organizationId: facts.organizationId,
        variantId: facts.variantId,
        productId: facts.productId,
        locationId,
        unit: facts.unit,
        currency: this.db.currencyOf(facts.organizationId),
        at: now,
      })
    );
  }

  savePosition(position: StockPosition): void {
    this.db.positions.set(
      InMemoryInventoryDatabase.positionKey(position.variantId, position.locationId),
      position,
    );
  }

  /** Every batch of the variant with its stock at the location (zero when it has none there). */
  balancesOf(facts: VariantFacts, locationId: LocationId): BatchBalance[] {
    return [...this.db.batches.values()]
      .filter((b) => b.organizationId === facts.organizationId && b.variantId === facts.variantId)
      .map((b) => ({
        batchId: b.id,
        batchNumber: b.batchNumber,
        expiryDate: b.expiryDate,
        quantity:
          this.db.batchStock.get(InMemoryInventoryDatabase.batchStockKey(b.id, locationId)) ?? 0n,
      }));
  }

  addBatchStock(batchId: BatchId, locationId: LocationId, delta: bigint): void {
    const key = InMemoryInventoryDatabase.batchStockKey(batchId, locationId);
    this.db.batchStock.set(key, (this.db.batchStock.get(key) ?? 0n) + delta);
  }

  /** An existing batch of this variant, or the batch a receipt names (created on first use). */
  resolveBatch(
    facts: VariantFacts,
    batchId: BatchId | null,
    input: BatchInput | null,
    unitCost: bigint,
    now: Date,
  ): Result<BatchId | null> {
    if (batchId !== null) {
      const batch = this.db.batches.get(batchId);
      return batch?.organizationId === facts.organizationId && batch.variantId === facts.variantId
        ? ok(batchId)
        : err(InventoryErrors.BatchNotFound({ batchId }));
    }
    if (input === null) return ok(null);
    const valid = validateBatchInput(input);
    if (!valid.ok) return valid;
    const existing = [...this.db.batches.values()].find(
      (b) =>
        b.organizationId === facts.organizationId &&
        b.variantId === facts.variantId &&
        b.batchNumber === valid.value.batchNumber,
    );
    if (existing !== undefined) {
      const merged = mergeBatch(existing, valid.value);
      if (!merged.ok) return merged;
      this.db.batches.set(existing.id, merged.value);
      return ok(existing.id);
    }
    const batch: Batch = {
      id: this.db.ids.next<'BatchId'>(),
      organizationId: facts.organizationId,
      variantId: facts.variantId,
      ...valid.value,
      unitCost,
      createdAt: now,
    };
    this.db.batches.set(batch.id, batch);
    return ok(batch.id);
  }

  /** Unit costs must be in the organization's currency (no conversion happens anywhere). */
  costIn(organizationId: OrganizationId, cost: Money | null): Result<bigint | null> {
    if (cost === null) return ok(null);
    if (cost.currency.code !== this.db.currencyOf(organizationId) || cost.amount < 0n) {
      return err(
        CommonErrors.ValidationFailed({ field: 'unitCost', currency: cost.currency.code }),
      );
    }
    return ok(cost.amount);
  }

  layerSeed(movementId: MovementId, receivedAt: Date): LayerSeed {
    this.db.layerSequence += 1;
    return {
      id: this.db.ids.next<'CostLayerId'>(),
      receivedAt,
      sequence: this.db.layerSequence,
      movementId,
    };
  }

  record(
    facts: VariantFacts,
    locationId: LocationId,
    context: MovementContext,
    entry: {
      quantity: bigint;
      unitCost: bigint;
      totalCost: bigint;
      batchId: BatchId | null;
      serials: readonly string[];
    },
  ): StockMovement {
    const movement: StockMovement = {
      id: this.db.ids.next<'StockMovementId'>(),
      organizationId: facts.organizationId,
      locationId,
      variantId: facts.variantId,
      productId: facts.productId,
      type: context.type,
      quantity: entry.quantity,
      unit: facts.unit,
      unitCost: entry.unitCost,
      totalCost: entry.totalCost,
      currency: this.db.currencyOf(facts.organizationId),
      reason: context.reason,
      reference: context.reference,
      related: context.related,
      batchId: entry.batchId,
      serialNumbers: [...entry.serials],
      occurredAt: context.now,
      createdBy: context.actorId,
    };
    this.db.movements.push(movement);
    return movement;
  }

  /** Takes units out: availability, batch pick, cost, movements, serials. */
  outflow(
    args: OutflowArgs,
  ): Result<{ allocations: MovedAllocation[]; cost: bigint; movements: StockMovement[] }> {
    const { facts, location, movement } = args;
    const position = this.positionOf(facts, location.id, movement.now);
    const plan = planOutflow({
      position,
      quantity: args.quantity,
      batchId: args.batchId,
      balances: this.balancesOf(facts, location.id),
      today: isoDate(movement.now),
      allowNegative: args.allowNegative,
      policy: valuationPolicy(args.settings.valuationMethod),
      catalogCost: facts.costPrice,
      at: movement.now,
      picking: args.picking,
    });
    if (!plan.ok) return plan;
    const recorded = plan.value.allocations.map((allocation, index) => ({
      allocation,
      movement: this.record(facts, location.id, movement, {
        quantity: -allocation.quantity,
        unitCost: unitCostOf(allocation.cost, allocation.quantity),
        totalCost: allocation.cost,
        batchId: allocation.batchId,
        // Serial numbers cannot be told apart by batch: they ride on the line's first movement.
        serials: index === 0 ? args.serials : [],
      }),
    }));
    const first = recorded[0]?.movement.id ?? null;
    const serials = this.moveSerials(
      facts,
      location.id,
      args.serials,
      args.serialAction,
      first,
      movement.now,
    );
    if (!serials.ok) return serials;
    this.savePosition(plan.value.position);
    for (const balance of plan.value.balances) {
      this.db.batchStock.set(
        InMemoryInventoryDatabase.batchStockKey(balance.batchId, location.id),
        balance.quantity,
      );
    }
    return ok({
      allocations: recorded.map(({ allocation, movement: m }) => ({
        batchId: allocation.batchId,
        quantity: allocation.quantity,
        totalCost: allocation.cost,
        movementId: m.id,
      })),
      cost: plan.value.cost,
      movements: recorded.map((r) => r.movement),
    });
  }

  /** Puts units in at `value`: refills negative stock first, opens a FIFO layer, books serials. */
  inflow(args: InflowArgs): Result<StockMovement> {
    const { facts, location, movement } = args;
    const position = this.positionOf(facts, location.id, movement.now);
    const recorded = this.record(facts, location.id, movement, {
      quantity: args.quantity,
      unitCost: args.unitCost,
      totalCost: args.value,
      batchId: args.batchId,
      serials: args.serials,
    });
    const put = putIn(
      position,
      {
        quantity: args.quantity,
        value: args.value,
        unitCost: args.unitCost,
        layer: this.layerSeed(recorded.id, args.receivedAt),
      },
      valuationPolicy(args.settings.valuationMethod),
      movement.now,
    );
    const serials =
      args.serialMode === 'register'
        ? this.registerSerials(
            facts,
            location.id,
            args.serials,
            args.batchId,
            recorded.id,
            movement.now,
          )
        : this.moveSerials(
            facts,
            location.id,
            args.serials,
            args.serialMode,
            recorded.id,
            movement.now,
          );
    if (!serials.ok) return serials;
    this.savePosition(put.position);
    if (args.batchId !== null) this.addBatchStock(args.batchId, location.id, args.quantity);
    return ok(recorded);
  }

  registerSerials(
    facts: VariantFacts,
    locationId: LocationId,
    serials: readonly string[],
    batchId: BatchId | null,
    movementId: MovementId,
    now: Date,
  ): Result<void> {
    for (const serial of serials) {
      const key = InMemoryInventoryDatabase.serialKey(facts.organizationId, serial);
      if (this.db.serials.has(key)) return err(InventoryErrors.SerialExists({ serial }));
      this.db.serials.set(key, {
        id: this.db.ids.next<'SerialId'>(),
        organizationId: facts.organizationId,
        variantId: facts.variantId,
        serial,
        status: 'in_stock',
        locationId,
        batchId,
        movementId,
        updatedAt: now,
      });
    }
    return ok();
  }

  moveSerials(
    facts: VariantFacts,
    locationId: LocationId,
    serials: readonly string[],
    action: SerialAction,
    movementId: MovementId | null,
    now: Date,
  ): Result<void> {
    for (const serial of serials) {
      const key = InMemoryInventoryDatabase.serialKey(facts.organizationId, serial);
      const record: SerialRecord | undefined = this.db.serials.get(key);
      if (record === undefined) return err(InventoryErrors.SerialNotFound({ serial }));
      const moved = applySerialAction(record, action, {
        variantId: facts.variantId,
        locationId,
        movementId,
        at: now,
      });
      if (!moved.ok) return moved;
      this.db.serials.set(key, moved.value);
    }
    return ok();
  }

  /**
   * Opens an alert (returned, one `StockLow`) when the position is at or below its reorder level
   * and none is open; clears the open alert once stock is above it (or the level is gone).
   */
  lowStock(
    facts: VariantFacts,
    locationId: LocationId,
    now: Date,
    mayOpen = true,
  ): { opened: LowStockAlert | null; cleared: boolean } {
    const position = this.positionOf(facts, locationId, now);
    const level = facts.tracked
      ? effectiveReorderLevel(position.reorderLevel, facts.reorderLevel)
      : null;
    const index = this.db.alerts.findIndex(
      (a) => a.variantId === facts.variantId && a.locationId === locationId && a.clearedAt === null,
    );
    const decision = decideLowStock(position.valuation.onHand, level, index >= 0);
    if (decision === 'clear') {
      const open = this.db.alerts[index];
      if (open !== undefined) this.db.alerts[index] = { ...open, clearedAt: now };
      return { opened: null, cleared: true };
    }
    if (decision === 'none' || level === null || !mayOpen) return { opened: null, cleared: false };
    const alert: LowStockAlert = {
      id: this.db.ids.next<'LowStockAlertId'>(),
      organizationId: facts.organizationId,
      variantId: facts.variantId,
      productId: facts.productId,
      locationId,
      unit: facts.unit,
      onHandAtAlert: position.valuation.onHand,
      reorderLevelAtAlert: level,
      alertedAt: now,
      clearedAt: null,
    };
    this.db.alerts.push(alert);
    return { opened: alert, cleared: false };
  }

  /**
   * Re-evaluates every touched position and returns the alerts that opened. Inflows pass
   * `mayOpen = false`: they only clear alerts (receipts publish no `StockLow`; the job and the next
   * outflow alert a position that is still low after a receipt).
   */
  alertsFor(
    touched: readonly { facts: VariantFacts; locationId: LocationId }[],
    now: Date,
    mayOpen = true,
  ): LowStockAlert[] {
    const seen = new Set<string>();
    const opened: LowStockAlert[] = [];
    for (const { facts, locationId } of touched) {
      const key = InMemoryInventoryDatabase.positionKey(facts.variantId, locationId);
      if (seen.has(key)) continue;
      seen.add(key);
      const decision = this.lowStock(facts, locationId, now, mayOpen);
      if (decision.opened !== null) opened.push(decision.opened);
    }
    return opened;
  }
}
