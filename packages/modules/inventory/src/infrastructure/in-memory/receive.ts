import { ok, type AsyncResult } from '@pravah/kernel';
import { inflowCost, mergeInflows, type ResolvedInflow } from '../../domain/lines';
import {
  type OperationMeta,
  type ReceiveCommand,
  type ReceivedLine,
  type ReceiveOutcome,
} from '../../domain/operations';
import { validateLineCount } from '../../domain/quantity';
import { receiptMovementType, sameReference } from '../../domain/references';
import { sumOf } from '../../domain/scaled';
import { type InMemoryEngine } from './engine';

/** `inventory_receive` in memory: purchase receipts and opening stock, batches and serials. */
export function receiveInMemory(
  engine: InMemoryEngine,
  command: ReceiveCommand,
  meta: OperationMeta,
): AsyncResult<ReceiveOutcome> {
  const db = engine.db;
  return db.atomically(async () => {
    const org = command.organizationId;
    const location = engine.location(org, command.locationId);
    if (!location.ok) return location;
    const type = receiptMovementType(command.reference.type);
    const base = {
      organizationId: org,
      reference: command.reference,
      locationId: location.value.id,
      currency: db.currencyOf(org),
    };
    const prior = db.movements.filter(
      (m) =>
        m.organizationId === org &&
        m.type === type &&
        sameReference(m.reference, command.reference),
    );
    if (prior.length > 0) {
      const lines = prior.map((m): ReceivedLine => ({
        variantId: m.variantId,
        productId: m.productId,
        unit: m.unit,
        quantity: m.quantity,
        tracked: true,
        unitCost: m.unitCost,
        totalCost: m.totalCost,
        batchId: m.batchId,
        movementId: m.id,
      }));
      return ok({
        ...base,
        locationId: prior[0]?.locationId ?? location.value.id,
        replayed: true,
        lines,
        totalCost: sumOf(lines.map((l) => l.totalCost)),
      });
    }
    const count = validateLineCount(command.lines.length);
    if (!count.ok) return count;
    const resolved: ResolvedInflow[] = [];
    const untrackedLines: ReceivedLine[] = [];
    for (const line of command.lines) {
      const facts = await engine.resolve(org, line);
      if (!facts.ok) return facts;
      if (!facts.value.tracked) {
        untrackedLines.push({
          variantId: facts.value.variantId,
          productId: facts.value.productId,
          unit: facts.value.unit,
          quantity: line.quantity,
          tracked: false,
          unitCost: 0n,
          totalCost: 0n,
          batchId: null,
          movementId: null,
        });
        continue;
      }
      const given = engine.costIn(org, line.unitCost);
      if (!given.ok) return given;
      const cost = inflowCost(facts.value, line.quantity, given.value);
      const batchId = engine.resolveBatch(
        facts.value,
        line.batchId,
        line.batch,
        cost.unitCost,
        meta.now,
      );
      if (!batchId.ok) return batchId;
      resolved.push({
        facts: facts.value,
        quantity: line.quantity,
        ...cost,
        batchId: batchId.value,
        serialNumbers: line.serialNumbers,
      });
    }
    const merged = mergeInflows(resolved);
    if (!merged.ok) return merged;
    const settings = engine.settingsOf(org);
    const lines: ReceivedLine[] = [];
    for (const line of merged.value) {
      const movement = engine.inflow({
        facts: line.facts,
        location: location.value,
        quantity: line.quantity,
        value: line.value,
        unitCost: line.unitCost,
        batchId: line.batchId,
        settings,
        serials: line.serialNumbers,
        serialMode: 'register',
        receivedAt: command.receivedAt ?? meta.now,
        movement: {
          type,
          reference: command.reference,
          related: null,
          reason: null,
          actorId: meta.actorId,
          now: meta.now,
        },
      });
      if (!movement.ok) return movement;
      lines.push({
        variantId: line.facts.variantId,
        productId: line.facts.productId,
        unit: line.facts.unit,
        quantity: line.quantity,
        tracked: true,
        unitCost: line.unitCost,
        totalCost: line.value,
        batchId: line.batchId,
        movementId: movement.value.id,
      });
    }
    engine.alertsFor(
      merged.value.map((l) => ({ facts: l.facts, locationId: location.value.id })),
      meta.now,
      false,
    );
    const all = [...lines, ...untrackedLines];
    return ok({
      ...base,
      replayed: false,
      lines: all,
      totalCost: sumOf(lines.map((l) => l.totalCost)),
    });
  });
}
