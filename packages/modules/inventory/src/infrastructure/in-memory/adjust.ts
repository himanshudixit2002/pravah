import { CommonErrors, err, ok, type AsyncResult, type Result } from '@pravah/kernel';
import { InventoryErrors } from '../../domain/errors';
import { requireTracked } from '../../domain/lines';
import { type StockMovement } from '../../domain/movement';
import {
  type AdjustCommand,
  type AdjustLine,
  type AdjustOutcome,
  type OperationMeta,
} from '../../domain/operations';
import {
  validateCount,
  validateDelta,
  validateLineCount,
  validateReason,
} from '../../domain/quantity';
import { type VariantFacts } from '../../domain/read-models';
import { valueOf } from '../../domain/scaled';
import { normalizeSerials } from '../../domain/serial';
import { type BatchId, type LocationId } from '../../domain/types';
import { type InventorySettings } from '../../domain/settings';
import { fallbackUnitCost } from '../../domain/valuation';
import { type LocationRecord } from './database';
import { type InMemoryEngine, type MovementContext } from './engine';

/** The signed change a line asks for: the delta, or counted minus what is on hand. */
function deltaOf(line: AdjustLine, onHand: bigint) {
  if (line.delta !== null) return validateDelta(line.delta);
  const counted = validateCount(line.counted ?? -1n);
  return counted.ok ? ok(counted.value - onHand) : counted;
}

/** Outflows name an existing batch, by id or by number; they never create one. */
function existingBatch(engine: InMemoryEngine, facts: VariantFacts, line: AdjustLine) {
  if (line.batch === null) return engine.resolveBatch(facts, line.batchId, null, 0n, new Date(0));
  const number = line.batch.batchNumber.trim();
  const found = [...engine.db.batches.values()].find(
    (b) =>
      b.organizationId === facts.organizationId &&
      b.variantId === facts.variantId &&
      b.batchNumber === number,
  );
  return found === undefined
    ? err(InventoryErrors.BatchNotFound({ batchNumber: number }))
    : ok<BatchId | null>(found.id);
}

/**
 * `inventory_adjust` in memory: a reason is required, untracked items are refused, a line may
 * appear once per variant and batch, damage only removes stock, a counted line that matches the
 * stock moves nothing.
 */
export function adjustInMemory(
  engine: InMemoryEngine,
  command: AdjustCommand,
  meta: OperationMeta,
): AsyncResult<AdjustOutcome> {
  const db = engine.db;
  return db.atomically(async () => {
    const org = command.organizationId;
    const key = command.idempotencyKey === null ? null : `${org}|${command.idempotencyKey}`;
    const stored = key === null ? undefined : db.adjustments.get(key);
    if (stored !== undefined) return ok({ ...stored, replayed: true });
    const reason = validateReason(command.reason);
    if (!reason.ok) return reason;
    const count = validateLineCount(command.lines.length);
    if (!count.ok) return count;
    const location = engine.location(org, command.locationId);
    if (!location.ok) return location;
    const settings = engine.settingsOf(org);
    const adjustmentId = db.ids.next();
    const seen = new Set<string>();
    const movements: StockMovement[] = [];
    const touched: { facts: VariantFacts; locationId: LocationId }[] = [];
    for (const line of command.lines) {
      const resolved = await engine.resolve(org, line);
      if (!resolved.ok) return resolved;
      const facts = requireTracked(resolved.value);
      if (!facts.ok) return facts;
      // One line per variant: the ledger keeps one movement per reference, variant and batch.
      const lineKey = facts.value.variantId;
      if (seen.has(lineKey)) {
        return err(
          CommonErrors.ValidationFailed({
            field: 'lines',
            reason: 'duplicate',
            variantId: facts.value.variantId,
          }),
        );
      }
      seen.add(lineKey);
      const position = engine.positionOf(facts.value, location.value.id, meta.now);
      const delta = deltaOf(line, position.valuation.onHand);
      if (!delta.ok) return delta;
      if (line.kind === 'damage' && delta.value >= 0n) {
        return err(
          CommonErrors.ValidationFailed({ field: 'delta', reason: 'damage removes stock' }),
        );
      }
      if (delta.value === 0n) continue;
      const context: MovementContext = {
        type: line.kind,
        reference: { type: 'adjustment', id: adjustmentId },
        related: null,
        reason: reason.value,
        actorId: meta.actorId,
        now: meta.now,
      };
      const moved = applyLine(
        engine,
        facts.value,
        location.value,
        line,
        delta.value,
        context,
        settings,
      );
      if (!moved.ok) return moved;
      movements.push(...moved.value);
      touched.push({ facts: facts.value, locationId: location.value.id });
    }
    const outcome: AdjustOutcome = {
      organizationId: org,
      adjustmentId,
      locationId: location.value.id,
      replayed: false,
      reason: reason.value,
      movements,
      alerts: engine.alertsFor(touched, meta.now),
    };
    if (key !== null) db.adjustments.set(key, outcome);
    return ok(outcome);
  });
}

function applyLine(
  engine: InMemoryEngine,
  facts: VariantFacts,
  location: LocationRecord,
  line: AdjustLine,
  delta: bigint,
  context: MovementContext,
  settings: InventorySettings,
): Result<StockMovement[]> {
  const quantity = delta < 0n ? -delta : delta;
  const serials = normalizeSerials(line.serialNumbers, quantity);
  if (!serials.ok) return serials;
  if (delta < 0n) {
    const batchId = existingBatch(engine, facts, line);
    if (!batchId.ok) return batchId;
    const out = engine.outflow({
      facts,
      location,
      quantity,
      batchId: batchId.value,
      allowNegative: settings.allowNegativeStock,
      settings,
      serials: serials.value,
      serialAction: 'write_off',
      movement: context,
    });
    return out.ok ? ok(out.value.movements) : out;
  }
  const given = engine.costIn(facts.organizationId, line.unitCost);
  if (!given.ok) return given;
  const position = engine.positionOf(facts, location.id, context.now);
  const unitCost = given.value ?? fallbackUnitCost(position.valuation, facts.costPrice);
  const batchId = engine.resolveBatch(facts, line.batchId, line.batch, unitCost, context.now);
  if (!batchId.ok) return batchId;
  const movement = engine.inflow({
    facts,
    location,
    quantity,
    value: valueOf(unitCost, quantity),
    unitCost,
    batchId: batchId.value,
    settings,
    serials: serials.value,
    serialMode: 'register',
    receivedAt: context.now,
    movement: context,
  });
  return movement.ok ? ok([movement.value]) : movement;
}
