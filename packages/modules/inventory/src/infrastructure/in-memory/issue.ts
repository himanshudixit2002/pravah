import { err, ok, type AsyncResult, type CurrencyCode } from '@pravah/kernel';
import { InventoryErrors } from '../../domain/errors';
import { mergeOutflows, type ResolvedOutflow } from '../../domain/lines';
import { type StockMovement } from '../../domain/movement';
import {
  type IssueCommand,
  type IssuedLine,
  type IssueOutcome,
  type OperationMeta,
  type OutflowLine,
} from '../../domain/operations';
import { validateLineCount } from '../../domain/quantity';
import { type VariantFacts } from '../../domain/read-models';
import { issueMovementType, sameReference } from '../../domain/references';
import { sumOf, unitCostOf } from '../../domain/scaled';
import { effectiveAllowNegative } from '../../domain/settings';
import { unreserve } from '../../domain/stock-level';
import { type LocationId } from '../../domain/types';
import { type InMemoryEngine } from './engine';

const byVariant = (a: IssuedLine, b: IssuedLine) =>
  a.variantId < b.variantId ? -1 : a.variantId > b.variantId ? 1 : 0;

/** The first outcome again, rebuilt from the ledger (one line per variant). */
export function replayIssue(
  command: IssueCommand,
  locationId: LocationId,
  prior: readonly StockMovement[],
  currency: CurrencyCode,
): IssueOutcome {
  const groups = new Map<string, { first: StockMovement; movements: StockMovement[] }>();
  for (const m of prior) {
    const group = groups.get(m.variantId) ?? { first: m, movements: [] };
    group.movements.push(m);
    groups.set(m.variantId, group);
  }
  const lines = [...groups.values()].map(({ first, movements }): IssuedLine => {
    const quantity = sumOf(movements.map((m) => -m.quantity));
    const totalCost = sumOf(movements.map((m) => m.totalCost));
    return {
      variantId: first.variantId,
      productId: first.productId,
      unit: first.unit,
      quantity,
      tracked: true,
      unitCost: unitCostOf(totalCost, quantity),
      totalCost,
      allocations: movements.map((m) => ({
        batchId: m.batchId,
        quantity: -m.quantity,
        totalCost: m.totalCost,
        movementId: m.id,
      })),
    };
  });
  return {
    organizationId: command.organizationId,
    reference: command.reference,
    locationId,
    replayed: true,
    currency,
    lines: lines.sort(byVariant),
    totalCost: sumOf(lines.map((l) => l.totalCost)),
    alerts: [],
  };
}

/**
 * `inventory_issue` in memory. An order's own reservation is consumed before the availability
 * check, so the stock held for the order is the stock it ships.
 */
export function issueInMemory(
  engine: InMemoryEngine,
  command: IssueCommand,
  meta: OperationMeta,
): AsyncResult<IssueOutcome> {
  const db = engine.db;
  return db.atomically(async () => {
    const org = command.organizationId;
    const type = issueMovementType(command.reference.type);
    const prior = db.movements.filter(
      (m) =>
        m.organizationId === org &&
        m.type === type &&
        sameReference(m.reference, command.reference),
    );
    const [head] = prior;
    if (head !== undefined)
      return ok(replayIssue(command, head.locationId, prior, db.currencyOf(org)));
    let requested: readonly OutflowLine[] | null = command.lines;
    let locationId = command.locationId;
    if (requested === null) {
      if (command.reference.type !== 'order') {
        return err(InventoryErrors.ReferenceInvalid({ reason: 'lines are required' }));
      }
      const held = db.reservations.filter(
        (r) =>
          r.organizationId === org &&
          sameReference(r.reference, command.reference) &&
          (r.status === 'active' || r.status === 'pending'),
      );
      requested = held.map((r) => ({
        variantId: r.variantId,
        productId: null,
        quantity: r.quantity,
        batchId: null,
        serialNumbers: [],
      }));
      locationId = locationId ?? held[0]?.locationId ?? null;
    }
    const location = engine.location(org, locationId);
    if (!location.ok) return location;
    const base = {
      organizationId: org,
      reference: command.reference,
      locationId: location.value.id,
      replayed: false,
      currency: db.currencyOf(org),
    };
    if (requested.length === 0) return ok({ ...base, lines: [], totalCost: 0n, alerts: [] });
    const count = validateLineCount(requested.length);
    if (!count.ok) return count;
    const tracked: ResolvedOutflow[] = [];
    const untracked = new Map<string, { facts: VariantFacts; quantity: bigint }>();
    for (const line of requested) {
      const facts = await engine.resolve(org, line);
      if (!facts.ok) return facts;
      if (facts.value.tracked) {
        tracked.push({
          facts: facts.value,
          quantity: line.quantity,
          batchId: line.batchId,
          serialNumbers: line.serialNumbers,
        });
      } else {
        const prev = untracked.get(facts.value.variantId);
        untracked.set(facts.value.variantId, {
          facts: facts.value,
          quantity: (prev?.quantity ?? 0n) + line.quantity,
        });
      }
    }
    const merged = mergeOutflows(tracked);
    if (!merged.ok) return merged;
    const settings = engine.settingsOf(org);
    const allowNegative = effectiveAllowNegative(settings, command.allowNegative);
    const lines: IssuedLine[] = [];
    for (const line of merged.value) {
      if (command.reference.type === 'order')
        consumeReservation(engine, command, line.facts, location.value.id, meta.now);
      const out = engine.outflow({
        facts: line.facts,
        location: location.value,
        quantity: line.quantity,
        batchId: line.batchId,
        allowNegative,
        settings,
        serials: line.serialNumbers,
        serialAction: 'issue',
        movement: {
          type,
          reference: command.reference,
          related: null,
          reason: null,
          actorId: meta.actorId,
          now: meta.now,
        },
      });
      if (!out.ok) return out;
      lines.push({
        variantId: line.facts.variantId,
        productId: line.facts.productId,
        unit: line.facts.unit,
        quantity: line.quantity,
        tracked: true,
        unitCost: unitCostOf(out.value.cost, line.quantity),
        totalCost: out.value.cost,
        allocations: out.value.allocations,
      });
    }
    for (const { facts, quantity } of untracked.values()) {
      lines.push({
        variantId: facts.variantId,
        productId: facts.productId,
        unit: facts.unit,
        quantity,
        tracked: false,
        unitCost: 0n,
        totalCost: 0n,
        allocations: [],
      });
    }
    const alerts = engine.alertsFor(
      merged.value.map((l) => ({ facts: l.facts, locationId: location.value.id })),
      meta.now,
    );
    return ok({
      ...base,
      lines: lines.sort(byVariant),
      totalCost: sumOf(lines.map((l) => l.totalCost)),
      alerts,
    });
  });
}

/** The order's reservation of this variant is used up by the issue (fully, whatever was issued). */
function consumeReservation(
  engine: InMemoryEngine,
  command: IssueCommand,
  facts: VariantFacts,
  locationId: LocationId,
  now: Date,
): void {
  const db = engine.db;
  db.reservations = db.reservations.map((r) => {
    if (
      r.organizationId !== command.organizationId ||
      !sameReference(r.reference, command.reference) ||
      r.variantId !== facts.variantId ||
      r.locationId !== locationId ||
      (r.status !== 'active' && r.status !== 'pending')
    ) {
      return r;
    }
    if (r.status === 'active') {
      engine.savePosition(unreserve(engine.positionOf(facts, locationId, now), r.quantity, now));
    }
    return { ...r, status: 'consumed', updatedAt: now };
  });
}
