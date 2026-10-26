import {
  decodeCursor,
  encodeCursor,
  ok,
  type AsyncResult,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import { z } from 'zod';
import {
  type AdjustCommand,
  type AdjustOutcome,
  type IssueCommand,
  type IssueOutcome,
  type LowStockCheckOutcome,
  type OperationMeta,
  type ReceiveCommand,
  type ReceiveOutcome,
  type ReleaseCommand,
  type ReservationOutcome,
  type ReserveCommand,
  type ReturnCommand,
  type ReturnOutcome,
  type SetReorderLevelCommand,
  type StageReservationCommand,
} from '../../domain/operations';
import { type StockRepository } from '../../domain/ports';
import {
  type AvailabilityView,
  type LowStockAlertView,
  type StockLevelQuery,
  type StockLevelView,
  type ValuationReport,
} from '../../domain/read-models';
import { VALUATION_METHODS, type LocationId, type VariantId } from '../../domain/types';
import { call, type InventoryClientLike } from './client';
import {
  adjustLinesJson,
  inflowLinesJson,
  outflowLinesJson,
  reserveLinesJson,
  returnLinesJson,
} from './params';
import {
  AdjustJson,
  AlertJson,
  AlertViewJson,
  Big,
  Currency,
  IssueJson,
  ReceiveJson,
  ReservationJson,
  ReturnJson,
  StockLevelJson,
  Unit,
  Uuid,
  ids,
  pageJson,
  toAlert,
  toAlertView,
  toAllocation,
  toMovement,
  toStockLevel,
} from './results';

const ValuationJson = z.object({
  organizationId: Uuid,
  method: z.enum(VALUATION_METHODS),
  currency: Currency,
  locationId: Uuid.nullable(),
  rows: z.array(
    z.object({
      variantId: Uuid,
      productId: Uuid,
      locationId: Uuid,
      productName: z.string(),
      variantName: z.string().nullable(),
      sku: z.string().nullable(),
      unit: Unit,
      onHandScaled: Big,
      valueMinor: Big,
      averageCostMinor: Big,
    }),
  ),
  totalValueMinor: Big,
});

function toReservation(r: z.output<typeof ReservationJson>): ReservationOutcome {
  return {
    organizationId: ids.org(r.organizationId),
    reference: { type: r.referenceType, id: r.referenceId },
    replayed: r.replayed,
    lines: r.lines.map((l) => ({
      variantId: ids.variant(l.variantId),
      productId: ids.product(l.productId),
      locationId: ids.location(l.locationId),
      unit: l.unit,
      quantity: l.quantityScaled,
      status: l.status,
    })),
  };
}

/** `StockRepository` over the inventory SQL functions (each one transaction, events appended). */
export class SupabaseStockRepository implements StockRepository {
  constructor(private readonly client: InventoryClientLike) {}

  async issue(command: IssueCommand, meta: OperationMeta): AsyncResult<IssueOutcome> {
    const result = await call(
      this.client,
      'inventory_issue',
      {
        p_org: command.organizationId,
        p_location: command.locationId,
        p_reference_type: command.reference.type,
        p_reference_id: command.reference.id,
        p_lines: command.lines === null ? null : outflowLinesJson(command.lines),
        p_allow_negative: command.allowNegative,
        p_correlation_id: meta.correlationId,
      },
      IssueJson,
    );
    if (!result.ok) return result;
    const r = result.value;
    return ok({
      organizationId: ids.org(r.organizationId),
      reference: { type: r.referenceType, id: r.referenceId },
      locationId: ids.location(r.locationId),
      replayed: r.replayed,
      currency: r.currency,
      lines: r.lines.map((l) => ({
        variantId: ids.variant(l.variantId),
        productId: ids.product(l.productId),
        unit: l.unit,
        quantity: l.quantityScaled,
        tracked: l.tracked,
        unitCost: l.unitCostMinor,
        totalCost: l.totalCostMinor,
        allocations: l.allocations.map(toAllocation),
      })),
      totalCost: r.totalCostMinor,
      alerts: r.alerts.map(toAlert),
    });
  }

  async receive(command: ReceiveCommand, _meta: OperationMeta): AsyncResult<ReceiveOutcome> {
    const result = await call(
      this.client,
      'inventory_receive',
      {
        p_org: command.organizationId,
        p_location: command.locationId,
        p_reference_type: command.reference.type,
        p_reference_id: command.reference.id,
        p_lines: inflowLinesJson(command.lines),
        p_received_at: command.receivedAt?.toISOString() ?? null,
      },
      ReceiveJson,
    );
    if (!result.ok) return result;
    const r = result.value;
    return ok({
      organizationId: ids.org(r.organizationId),
      reference: { type: r.referenceType, id: r.referenceId },
      locationId: ids.location(r.locationId),
      replayed: r.replayed,
      currency: r.currency,
      lines: r.lines.map((l) => ({
        variantId: ids.variant(l.variantId),
        productId: ids.product(l.productId),
        unit: l.unit,
        quantity: l.quantityScaled,
        tracked: l.tracked,
        unitCost: l.unitCostMinor,
        totalCost: l.totalCostMinor,
        batchId: ids.batch(l.batchId),
        movementId: l.movementId === null ? null : ids.movement(l.movementId),
      })),
      totalCost: r.totalCostMinor,
    });
  }

  async adjust(command: AdjustCommand, meta: OperationMeta): AsyncResult<AdjustOutcome> {
    const result = await call(
      this.client,
      'inventory_adjust',
      {
        p_org: command.organizationId,
        p_location: command.locationId,
        p_lines: adjustLinesJson(command.lines),
        p_reason: command.reason,
        p_idempotency_key: command.idempotencyKey,
        p_correlation_id: meta.correlationId,
      },
      AdjustJson,
    );
    if (!result.ok) return result;
    const r = result.value;
    return ok({
      organizationId: ids.org(r.organizationId),
      adjustmentId: r.adjustmentId,
      locationId: ids.location(r.locationId),
      replayed: r.replayed,
      reason: r.reason,
      movements: r.movements.map(toMovement),
      alerts: r.alerts.map(toAlert),
    });
  }

  async reserve(command: ReserveCommand, _meta: OperationMeta): AsyncResult<ReservationOutcome> {
    const result = await call(
      this.client,
      'inventory_reserve',
      {
        p_org: command.organizationId,
        p_location: command.locationId,
        p_reference_type: command.reference.type,
        p_reference_id: command.reference.id,
        p_lines: command.lines === null ? null : reserveLinesJson(command.lines),
        p_allow_negative: command.allowNegative,
      },
      ReservationJson,
    );
    return result.ok ? ok(toReservation(result.value)) : result;
  }

  async stageReservation(
    command: StageReservationCommand,
    _meta: OperationMeta,
  ): AsyncResult<ReservationOutcome> {
    const result = await call(
      this.client,
      'inventory_stage_reservation',
      {
        p_org: command.organizationId,
        p_location: command.locationId,
        p_reference_type: command.reference.type,
        p_reference_id: command.reference.id,
        p_lines: reserveLinesJson(command.lines),
      },
      ReservationJson,
    );
    return result.ok ? ok(toReservation(result.value)) : result;
  }

  async release(command: ReleaseCommand, _meta: OperationMeta): AsyncResult<ReservationOutcome> {
    const result = await call(
      this.client,
      'inventory_release',
      {
        p_org: command.organizationId,
        p_reference_type: command.reference.type,
        p_reference_id: command.reference.id,
      },
      ReservationJson,
    );
    return result.ok ? ok(toReservation(result.value)) : result;
  }

  async returnStock(command: ReturnCommand, meta: OperationMeta): AsyncResult<ReturnOutcome> {
    const result = await call(
      this.client,
      'inventory_return',
      {
        p_org: command.organizationId,
        p_location: command.locationId,
        p_reference_type: command.reference.type,
        p_reference_id: command.reference.id,
        p_original_type: command.original.type,
        p_original_id: command.original.id,
        p_lines: command.lines === null ? null : returnLinesJson(command.lines),
        p_correlation_id: meta.correlationId,
      },
      ReturnJson,
    );
    if (!result.ok) return result;
    const r = result.value;
    return ok({
      organizationId: ids.org(r.organizationId),
      reference: { type: r.referenceType, id: r.referenceId },
      original: { type: r.originalType, id: r.originalId },
      replayed: r.replayed,
      currency: r.currency,
      lines: r.lines.map((l) => ({
        variantId: ids.variant(l.variantId),
        productId: ids.product(l.productId),
        unit: l.unit,
        locationId: ids.location(l.locationId),
        quantity: l.quantityScaled,
        unitCost: l.unitCostMinor,
        totalCost: l.totalCostMinor,
        allocations: l.allocations.map(toAllocation),
      })),
      totalCost: r.totalCostMinor,
    });
  }

  async setReorderLevel(
    command: SetReorderLevelCommand,
    meta: OperationMeta,
  ): AsyncResult<{ level: StockLevelView; alerts: LowStockAlertView[] }> {
    const result = await call(
      this.client,
      'inventory_set_reorder_level',
      {
        p_org: command.organizationId,
        p_variant_id: command.variantId,
        p_location: command.locationId,
        p_reorder_level_scaled: command.reorderLevel?.toString() ?? null,
        p_correlation_id: meta.correlationId,
      },
      z.object({ level: StockLevelJson, alerts: z.array(AlertViewJson) }),
    );
    if (!result.ok) return result;
    return ok({
      level: toStockLevel(result.value.level),
      alerts: result.value.alerts.map(toAlertView),
    });
  }

  async checkLowStock(
    organizationId: OrganizationId | null,
    meta: OperationMeta,
  ): AsyncResult<LowStockCheckOutcome> {
    const result = await call(
      this.client,
      'inventory_check_low_stock',
      {
        p_org: organizationId,
        p_correlation_id: meta.correlationId,
      },
      z.object({ opened: z.array(AlertJson), cleared: z.number().int() }),
    );
    return result.ok
      ? ok({ opened: result.value.opened.map(toAlert), cleared: result.value.cleared })
      : result;
  }

  async findLevel(
    organizationId: OrganizationId,
    variantId: VariantId,
    locationId: LocationId,
  ): AsyncResult<StockLevelView | null> {
    const page = await this.listLevels({
      organizationId,
      locationId,
      search: null,
      lowOnly: false,
      variantIds: [variantId],
      branchIds: null,
      page: { limit: 1 },
    });
    return page.ok ? ok(page.value.items[0] ?? null) : page;
  }

  async listLevels(query: StockLevelQuery): AsyncResult<Page<StockLevelView>> {
    const result = await call(
      this.client,
      'inventory_list_stock',
      {
        p_org: query.organizationId,
        p_location: query.locationId,
        p_search: query.search,
        p_low_only: query.lowOnly,
        p_variant_ids: query.variantIds,
        p_limit: query.page.limit,
        p_cursor: query.page.cursor === undefined ? null : decodeCursor(query.page.cursor),
      },
      pageJson(StockLevelJson),
    );
    if (!result.ok) return result;
    return ok({
      items: result.value.items.map(toStockLevel),
      nextCursor: result.value.nextCursor === null ? null : encodeCursor(result.value.nextCursor),
    });
  }

  async valuation(
    organizationId: OrganizationId,
    locationId: LocationId | null,
    _branchIds: readonly LocationId[] | null,
  ): AsyncResult<ValuationReport> {
    const result = await call(
      this.client,
      'inventory_valuation',
      { p_org: organizationId, p_location: locationId },
      ValuationJson,
    );
    if (!result.ok) return result;
    const r = result.value;
    return ok({
      organizationId: ids.org(r.organizationId),
      method: r.method,
      currency: r.currency,
      locationId: r.locationId === null ? null : ids.location(r.locationId),
      rows: r.rows.map((row) => ({
        variantId: ids.variant(row.variantId),
        productId: ids.product(row.productId),
        locationId: ids.location(row.locationId),
        productName: row.productName,
        variantName: row.variantName,
        sku: row.sku,
        unit: row.unit,
        onHand: row.onHandScaled,
        value: row.valueMinor,
        averageCost: row.averageCostMinor,
      })),
      totalValue: r.totalValueMinor,
    });
  }

  async listLowStock(
    organizationId: OrganizationId,
    locationId: LocationId | null,
    _branchIds: readonly LocationId[] | null,
  ): AsyncResult<LowStockAlertView[]> {
    const result = await call(
      this.client,
      'inventory_list_low_stock',
      { p_org: organizationId, p_location: locationId },
      z.array(AlertViewJson),
    );
    return result.ok ? ok(result.value.map(toAlertView)) : result;
  }

  async publicAvailability(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<AvailabilityView[]> {
    const result = await call(
      this.client,
      'inventory_public_availability',
      { p_org: organizationId, p_variant_ids: variantIds },
      z.array(z.object({ variantId: Uuid, inStock: z.boolean() })),
    );
    return result.ok
      ? ok(result.value.map((a) => ({ variantId: ids.variant(a.variantId), inStock: a.inStock })))
      : result;
  }
}
