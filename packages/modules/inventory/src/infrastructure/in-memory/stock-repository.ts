import { ok, type AsyncResult, type OrganizationId, type Page } from '@pravah/kernel';
import { requireTracked } from '../../domain/lines';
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
import { validateCount } from '../../domain/quantity';
import {
  type AvailabilityView,
  type LowStockAlertView,
  type StockLevelQuery,
  type StockLevelView,
  type ValuationReport,
  type VariantFacts,
} from '../../domain/read-models';
import { availableOf } from '../../domain/stock-level';
import { type LocationId, type VariantId } from '../../domain/types';
import { sumOf } from '../../domain/scaled';
import { adjustInMemory } from './adjust';
import { InMemoryInventoryDatabase } from './database';
import { InMemoryEngine } from './engine';
import { issueInMemory } from './issue';
import { receiveInMemory } from './receive';
import { releaseInMemory, reserveInMemory, stageInMemory } from './reservations';
import { returnInMemory } from './returns';
import { alertView, inScope, keysetPage, levelView } from './views';

/** Map-backed `StockRepository`: the same rules as the SQL functions, in one process. */
export class InMemoryStockRepository implements StockRepository {
  private readonly engine: InMemoryEngine;

  constructor(private readonly db: InMemoryInventoryDatabase) {
    this.engine = new InMemoryEngine(db);
  }

  issue(command: IssueCommand, meta: OperationMeta): AsyncResult<IssueOutcome> {
    return issueInMemory(this.engine, command, meta);
  }

  receive(command: ReceiveCommand, meta: OperationMeta): AsyncResult<ReceiveOutcome> {
    return receiveInMemory(this.engine, command, meta);
  }

  adjust(command: AdjustCommand, meta: OperationMeta): AsyncResult<AdjustOutcome> {
    return adjustInMemory(this.engine, command, meta);
  }

  reserve(command: ReserveCommand, meta: OperationMeta): AsyncResult<ReservationOutcome> {
    return reserveInMemory(this.engine, command, meta);
  }

  stageReservation(
    command: StageReservationCommand,
    meta: OperationMeta,
  ): AsyncResult<ReservationOutcome> {
    return stageInMemory(this.engine, command, meta);
  }

  release(command: ReleaseCommand, meta: OperationMeta): AsyncResult<ReservationOutcome> {
    return releaseInMemory(this.engine, command, meta);
  }

  returnStock(command: ReturnCommand, meta: OperationMeta): AsyncResult<ReturnOutcome> {
    return returnInMemory(this.engine, command, meta);
  }

  setReorderLevel(
    command: SetReorderLevelCommand,
    meta: OperationMeta,
  ): AsyncResult<{ level: StockLevelView; alerts: LowStockAlertView[] }> {
    return this.db.atomically(async () => {
      const org = command.organizationId;
      if (command.reorderLevel !== null) {
        const valid = validateCount(command.reorderLevel);
        if (!valid.ok) return valid;
      }
      const location = this.engine.location(org, command.locationId);
      if (!location.ok) return location;
      const resolved = await this.engine.resolve(org, {
        variantId: command.variantId,
        productId: null,
      });
      if (!resolved.ok) return resolved;
      const facts = requireTracked(resolved.value);
      if (!facts.ok) return facts;
      const position = this.engine.positionOf(facts.value, location.value.id, meta.now);
      this.engine.savePosition({
        ...position,
        reorderLevel: command.reorderLevel,
        updatedAt: meta.now,
      });
      const decision = this.engine.lowStock(facts.value, location.value.id, meta.now);
      const saved = this.engine.positionOf(facts.value, location.value.id, meta.now);
      return ok({
        level: levelView(saved, facts.value),
        alerts: decision.opened === null ? [] : [alertView(decision.opened, facts.value, saved)],
      });
    });
  }

  async checkLowStock(
    organizationId: OrganizationId | null,
    meta: OperationMeta,
  ): AsyncResult<LowStockCheckOutcome> {
    const positions = [...this.db.positions.values()].filter(
      (p) => organizationId === null || p.organizationId === organizationId,
    );
    const facts = await this.factsOf(
      positions.map((p) => [p.organizationId, p.variantId] as const),
    );
    const opened = [];
    let cleared = 0;
    for (const position of positions) {
      const f = facts.get(position.variantId);
      if (f === undefined) continue;
      const decision = this.engine.lowStock(f, position.locationId, meta.now);
      if (decision.opened !== null) opened.push(decision.opened);
      if (decision.cleared) cleared += 1;
    }
    return ok({ opened, cleared });
  }

  async findLevel(
    organizationId: OrganizationId,
    variantId: VariantId,
    locationId: LocationId,
  ): AsyncResult<StockLevelView | null> {
    const position = this.db.positions.get(
      InMemoryInventoryDatabase.positionKey(variantId, locationId),
    );
    if (position?.organizationId !== organizationId) return ok(null);
    const facts = await this.factsOf([[organizationId, variantId]]);
    const f = facts.get(variantId);
    return ok(f === undefined ? null : levelView(position, f));
  }

  async listLevels(query: StockLevelQuery): AsyncResult<Page<StockLevelView>> {
    const positions = [...this.db.positions.values()].filter(
      (p) =>
        p.organizationId === query.organizationId &&
        (query.locationId === null || p.locationId === query.locationId) &&
        inScope(query.branchIds, p.locationId) &&
        (query.variantIds === null || query.variantIds.includes(p.variantId)),
    );
    const facts = await this.factsOf(
      positions.map((p) => [p.organizationId, p.variantId] as const),
    );
    const needle = query.search?.toLowerCase() ?? null;
    const views = positions
      .flatMap((p) => {
        const f = facts.get(p.variantId);
        return f === undefined ? [] : [levelView(p, f)];
      })
      .filter((v) => !query.lowOnly || v.isLow)
      .filter(
        (v) =>
          needle === null ||
          [v.productName, v.variantName, v.sku, v.barcode].some(
            (s) => s?.toLowerCase().includes(needle) ?? false,
          ),
      );
    const keyOf = (v: StockLevelView) => [
      v.productName.toLowerCase(),
      (v.variantName ?? '').toLowerCase(),
      v.variantId,
      v.locationId,
    ];
    views.sort((a, b) => {
      const ka = keyOf(a);
      const kb = keyOf(b);
      for (let i = 0; i < ka.length; i += 1)
        if (ka[i] !== kb[i]) return (ka[i] ?? '') < (kb[i] ?? '') ? -1 : 1;
      return 0;
    });
    return ok(keysetPage(views, query.page, keyOf));
  }

  async valuation(
    organizationId: OrganizationId,
    locationId: LocationId | null,
    branchIds: readonly LocationId[] | null,
  ): AsyncResult<ValuationReport> {
    const positions = [...this.db.positions.values()].filter(
      (p) =>
        p.organizationId === organizationId &&
        p.valuation.onHand !== 0n &&
        (locationId === null || p.locationId === locationId) &&
        inScope(branchIds, p.locationId),
    );
    const facts = await this.factsOf(
      positions.map((p) => [p.organizationId, p.variantId] as const),
    );
    const rows = positions
      .flatMap((p) => {
        const f = facts.get(p.variantId);
        return f === undefined
          ? []
          : [
              {
                variantId: p.variantId,
                productId: p.productId,
                locationId: p.locationId,
                productName: f.productName,
                variantName: f.variantName,
                sku: f.sku,
                unit: p.unit,
                onHand: p.valuation.onHand,
                value: p.valuation.value,
                averageCost: p.valuation.averageCost,
              },
            ];
      })
      .sort((a, b) =>
        a.productName.toLowerCase() !== b.productName.toLowerCase()
          ? a.productName.toLowerCase() < b.productName.toLowerCase()
            ? -1
            : 1
          : `${a.variantId}|${a.locationId}` < `${b.variantId}|${b.locationId}`
            ? -1
            : 1,
      );
    return ok({
      organizationId,
      method: this.engine.settingsOf(organizationId).valuationMethod,
      currency: this.db.currencyOf(organizationId),
      locationId,
      rows,
      totalValue: sumOf(rows.map((r) => r.value)),
    });
  }

  async listLowStock(
    organizationId: OrganizationId,
    locationId: LocationId | null,
    branchIds: readonly LocationId[] | null,
  ): AsyncResult<LowStockAlertView[]> {
    const open = this.db.alerts.filter(
      (a) =>
        a.organizationId === organizationId &&
        a.clearedAt === null &&
        (locationId === null || a.locationId === locationId) &&
        inScope(branchIds, a.locationId),
    );
    const facts = await this.factsOf(open.map((a) => [a.organizationId, a.variantId] as const));
    return ok(
      open
        .flatMap((a) => {
          const f = facts.get(a.variantId);
          const position = this.db.positions.get(
            InMemoryInventoryDatabase.positionKey(a.variantId, a.locationId),
          );
          return f === undefined ? [] : [alertView(a, f, position)];
        })
        .sort((a, b) => a.alertedAt.getTime() - b.alertedAt.getTime() || (a.id < b.id ? -1 : 1)),
    );
  }

  async publicAvailability(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<AvailabilityView[]> {
    const facts = await this.factsOf(variantIds.map((id) => [organizationId, id] as const));
    const active = new Set(
      [...this.db.locations.values()]
        .filter((l) => l.organizationId === organizationId && l.isActive)
        .map((l) => l.id),
    );
    const out: AvailabilityView[] = [];
    for (const variantId of variantIds) {
      const f = facts.get(variantId);
      if (f?.isPublished !== true || !f.isActive) continue;
      const available = sumOf(
        [...this.db.positions.values()]
          .filter((p) => p.variantId === variantId && active.has(p.locationId))
          .map(availableOf),
      );
      out.push({ variantId, inStock: !f.tracked || available > 0n });
    }
    return ok(out);
  }

  private async factsOf(
    pairs: readonly (readonly [OrganizationId, VariantId])[],
  ): Promise<Map<VariantId, VariantFacts>> {
    const byOrg = new Map<OrganizationId, VariantId[]>();
    for (const [org, id] of pairs) byOrg.set(org, [...(byOrg.get(org) ?? []), id]);
    const out = new Map<VariantId, VariantFacts>();
    for (const [org, ids] of byOrg) {
      const found = await this.db.catalog.findVariants(org, [...new Set(ids)]);
      if (found.ok) for (const f of found.value) out.set(f.variantId, f);
    }
    return out;
  }
}
