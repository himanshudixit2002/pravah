import { err, ok, type AsyncResult } from '@pravah/kernel';
import { InventoryErrors } from '../../domain/errors';
import { type StockMovement } from '../../domain/movement';
import {
  type MovedAllocation,
  type OperationMeta,
  type ReturnCommand,
  type ReturnedLine,
  type ReturnOutcome,
} from '../../domain/operations';
import { validateLineCount, validateQuantity } from '../../domain/quantity';
import { type VariantFacts } from '../../domain/read-models';
import { RETURN_ORIGINAL, sameReference } from '../../domain/references';
import { planReturn, type IssuedSlice, type ReturnedSlice } from '../../domain/returns';
import { sumOf, unitCostOf } from '../../domain/scaled';
import { normalizeSerials } from '../../domain/serial';
import { type VariantId } from '../../domain/types';
import { type InMemoryEngine } from './engine';

const ISSUE_TYPES = new Set(['sale', 'prize']);

function replayReturn(
  command: ReturnCommand,
  prior: readonly StockMovement[],
  currency: ReturnOutcome['currency'],
): ReturnOutcome {
  const groups = new Map<string, StockMovement[]>();
  for (const m of prior) groups.set(m.variantId, [...(groups.get(m.variantId) ?? []), m]);
  const lines: ReturnedLine[] = [];
  for (const movements of groups.values()) {
    const [first] = movements;
    if (first === undefined) continue;
    const quantity = sumOf(movements.map((m) => m.quantity));
    const totalCost = sumOf(movements.map((m) => m.totalCost));
    lines.push({
      variantId: first.variantId,
      productId: first.productId,
      unit: first.unit,
      locationId: first.locationId,
      quantity,
      unitCost: unitCostOf(totalCost, quantity),
      totalCost,
      allocations: movements.map((m) => ({
        batchId: m.batchId,
        quantity: m.quantity,
        totalCost: m.totalCost,
        movementId: m.id,
      })),
    });
  }
  return {
    organizationId: command.organizationId,
    reference: command.reference,
    original: command.original,
    replayed: true,
    currency,
    lines,
    totalCost: sumOf(lines.map((l) => l.totalCost)),
  };
}

/**
 * `inventory_return` in memory: each returned unit goes back into the batch it left from, at the
 * cost it left with, never more than the issue sent out across all returns of that issue.
 */
export function returnInMemory(
  engine: InMemoryEngine,
  command: ReturnCommand,
  meta: OperationMeta,
): AsyncResult<ReturnOutcome> {
  const db = engine.db;
  return db.atomically(async () => {
    const org = command.organizationId;
    if (RETURN_ORIGINAL[command.reference.type] !== command.original.type) {
      return err(
        InventoryErrors.ReferenceInvalid({
          reference: command.reference.type,
          original: command.original.type,
        }),
      );
    }
    const currency = db.currencyOf(org);
    const ofOrg = db.movements.filter((m) => m.organizationId === org);
    const prior = ofOrg.filter(
      (m) => m.type === 'return' && sameReference(m.reference, command.reference),
    );
    if (prior.length > 0) return ok(replayReturn(command, prior, currency));
    const target = command.locationId === null ? null : engine.location(org, command.locationId);
    if (target !== null && !target.ok) return target;
    const issued = ofOrg.filter(
      (m) => ISSUE_TYPES.has(m.type) && sameReference(m.reference, command.original),
    );
    const returned = ofOrg.filter(
      (m) => m.type === 'return' && sameReference(m.related, command.original),
    );
    const wanted = new Map<
      VariantId,
      { facts: VariantFacts | null; quantity: bigint | null; serials: string[] }
    >();
    if (command.lines === null) {
      for (const m of issued) wanted.set(m.variantId, { facts: null, quantity: null, serials: [] });
    } else {
      const count = validateLineCount(command.lines.length);
      if (!count.ok) return count;
      for (const line of command.lines) {
        const facts = await engine.resolve(org, line);
        if (!facts.ok) return facts;
        const prev = wanted.get(facts.value.variantId);
        wanted.set(facts.value.variantId, {
          facts: facts.value,
          quantity: (prev?.quantity ?? 0n) + line.quantity,
          serials: [...(prev?.serials ?? []), ...line.serialNumbers],
        });
      }
    }
    const settings = engine.settingsOf(org);
    const lines: ReturnedLine[] = [];
    const touched: { facts: VariantFacts; locationId: ReturnedLine['locationId'] }[] = [];
    for (const variantId of [...wanted.keys()].sort()) {
      const want = wanted.get(variantId);
      if (want === undefined) continue;
      if (want.quantity !== null) {
        const valid = validateQuantity(want.quantity);
        if (!valid.ok) return valid;
      }
      const slices = planReturn(
        variantId,
        sliceIssued(issued, variantId),
        sliceReturned(returned, variantId),
        want.quantity,
      );
      if (!slices.ok) return slices;
      if (slices.value.length === 0) continue;
      const resolved =
        want.facts === null
          ? await engine.resolve(org, { variantId, productId: null })
          : ok(want.facts);
      if (!resolved.ok) return resolved;
      const total = sumOf(slices.value.map((s) => s.quantity));
      const serials = normalizeSerials(want.serials, total);
      if (!serials.ok) return serials;
      const allocations: MovedAllocation[] = [];
      let lineLocation = slices.value[0]?.locationId ?? null;
      for (const [index, slice] of slices.value.entries()) {
        const location = target ?? engine.location(org, slice.locationId);
        if (!location.ok) return location;
        lineLocation = location.value.id;
        const movement = engine.inflow({
          facts: resolved.value,
          location: location.value,
          quantity: slice.quantity,
          value: slice.cost,
          unitCost: unitCostOf(slice.cost, slice.quantity),
          batchId: slice.batchId,
          settings,
          serials: index === 0 ? serials.value : [],
          serialMode: 'return',
          receivedAt: meta.now,
          movement: {
            type: 'return',
            reference: command.reference,
            related: command.original,
            reason: null,
            actorId: meta.actorId,
            now: meta.now,
          },
        });
        if (!movement.ok) return movement;
        allocations.push({
          batchId: slice.batchId,
          quantity: slice.quantity,
          totalCost: slice.cost,
          movementId: movement.value.id,
        });
        touched.push({ facts: resolved.value, locationId: location.value.id });
      }
      const totalCost = sumOf(allocations.map((a) => a.totalCost));
      if (lineLocation === null) continue;
      lines.push({
        variantId,
        productId: resolved.value.productId,
        unit: resolved.value.unit,
        locationId: lineLocation,
        quantity: total,
        unitCost: unitCostOf(totalCost, total),
        totalCost,
        allocations,
      });
    }
    engine.alertsFor(touched, meta.now, false);
    return ok({
      organizationId: org,
      reference: command.reference,
      original: command.original,
      replayed: false,
      currency,
      lines,
      totalCost: sumOf(lines.map((l) => l.totalCost)),
    });
  });
}

function sliceIssued(issued: readonly StockMovement[], variantId: VariantId): IssuedSlice[] {
  return issued
    .filter((m) => m.variantId === variantId)
    .map((m) => ({
      batchId: m.batchId,
      locationId: m.locationId,
      quantity: -m.quantity,
      cost: m.totalCost,
    }));
}

function sliceReturned(returned: readonly StockMovement[], variantId: VariantId): ReturnedSlice[] {
  return returned
    .filter((m) => m.variantId === variantId)
    .map((m) => ({ batchId: m.batchId, quantity: m.quantity, cost: m.totalCost }));
}
