import { ok, type AsyncResult, type OrganizationId, type Result } from '@pravah/kernel';
import { requireTracked } from '../../domain/lines';
import {
  type ItemRef,
  type OperationMeta,
  type ReleaseCommand,
  type ReservationLine,
  type ReservationOutcome,
  type ReserveCommand,
  type ReserveLine,
  type StageReservationCommand,
} from '../../domain/operations';
import { validateLineCount, validateQuantity } from '../../domain/quantity';
import { type VariantFacts } from '../../domain/read-models';
import { sameReference } from '../../domain/references';
import { effectiveAllowNegative } from '../../domain/settings';
import { reserve, unreserve } from '../../domain/stock-level';
import {
  type ReservationReferenceType,
  type StockReference,
  type VariantId,
} from '../../domain/types';
import { type ReservationRecord } from './database';
import { type InMemoryEngine } from './engine';

const toLine = (r: ReservationRecord): ReservationLine => ({
  variantId: r.variantId,
  productId: r.productId,
  locationId: r.locationId,
  unit: r.unit,
  quantity: r.quantity,
  status: r.status,
});

function rowsOf(
  engine: InMemoryEngine,
  org: OrganizationId,
  reference: StockReference<ReservationReferenceType>,
) {
  return engine.db.reservations.filter(
    (r) => r.organizationId === org && sameReference(r.reference, reference),
  );
}

function outcome(
  engine: InMemoryEngine,
  org: OrganizationId,
  reference: StockReference<ReservationReferenceType>,
  replayed: boolean,
): ReservationOutcome {
  return {
    organizationId: org,
    reference,
    replayed,
    lines: rowsOf(engine, org, reference).map(toLine),
  };
}

/** Tracked items only, one entry per variant (quantities add up), validated. */
async function resolveLines(
  engine: InMemoryEngine,
  org: OrganizationId,
  lines: readonly (ItemRef & ReserveLine)[],
): Promise<Result<{ facts: VariantFacts; quantity: bigint }[]>> {
  const count = validateLineCount(lines.length);
  if (!count.ok) return count;
  const merged = new Map<VariantId, { facts: VariantFacts; quantity: bigint }>();
  for (const line of lines) {
    const facts = await engine.resolve(org, line);
    if (!facts.ok) return facts;
    if (!requireTracked(facts.value).ok) continue;
    const prev = merged.get(facts.value.variantId);
    merged.set(facts.value.variantId, {
      facts: facts.value,
      quantity: (prev?.quantity ?? 0n) + line.quantity,
    });
  }
  const out = [...merged.values()].sort((a, b) => (a.facts.variantId < b.facts.variantId ? -1 : 1));
  for (const line of out) {
    const valid = validateQuantity(line.quantity);
    if (!valid.ok) return valid;
  }
  return ok(out);
}

/**
 * `inventory_reserve` in memory. With lines: holds them unless the reference already holds or held
 * stock (replay). Without lines: activates the staged lines. Either way the non-negative policy
 * applies to what becomes reserved.
 */
export function reserveInMemory(
  engine: InMemoryEngine,
  command: ReserveCommand,
  meta: OperationMeta,
): AsyncResult<ReservationOutcome> {
  const db = engine.db;
  return db.atomically(async () => {
    const org = command.organizationId;
    const allowNegative = effectiveAllowNegative(engine.settingsOf(org), command.allowNegative);
    const rows = rowsOf(engine, org, command.reference);
    if (command.lines === null) {
      const pending = rows.filter((r) => r.status === 'pending');
      if (pending.length === 0) return ok(outcome(engine, org, command.reference, rows.length > 0));
      for (const row of [...pending].sort((a, b) => (a.variantId < b.variantId ? -1 : 1))) {
        const facts = await engine.resolve(org, { variantId: row.variantId, productId: null });
        if (!facts.ok) return facts;
        const held = reserve(
          engine.positionOf(facts.value, row.locationId, meta.now),
          row.quantity,
          allowNegative,
          meta.now,
        );
        if (!held.ok) return held;
        engine.savePosition(held.value);
        db.reservations = db.reservations.map((r) =>
          r.id === row.id ? { ...r, status: 'active', updatedAt: meta.now } : r,
        );
      }
      return ok(outcome(engine, org, command.reference, false));
    }
    if (rows.some((r) => r.status !== 'pending'))
      return ok(outcome(engine, org, command.reference, true));
    const location = engine.location(org, command.locationId);
    if (!location.ok) return location;
    const lines = await resolveLines(engine, org, command.lines);
    if (!lines.ok) return lines;
    for (const { facts, quantity } of lines.value) {
      const held = reserve(
        engine.positionOf(facts, location.value.id, meta.now),
        quantity,
        allowNegative,
        meta.now,
      );
      if (!held.ok) return held;
      engine.savePosition(held.value);
      const staged = db.reservations.find(
        (r) =>
          r.organizationId === org &&
          sameReference(r.reference, command.reference) &&
          r.variantId === facts.variantId &&
          r.locationId === location.value.id,
      );
      if (staged === undefined) {
        db.reservations = [
          ...db.reservations,
          {
            id: db.ids.next<'StockReservationId'>(),
            organizationId: org,
            locationId: location.value.id,
            variantId: facts.variantId,
            productId: facts.productId,
            unit: facts.unit,
            reference: command.reference,
            quantity,
            status: 'active',
            updatedAt: meta.now,
          },
        ];
      } else {
        db.reservations = db.reservations.map((r) =>
          r.id === staged.id ? { ...r, quantity, status: 'active', updatedAt: meta.now } : r,
        );
      }
    }
    return ok(outcome(engine, org, command.reference, false));
  });
}

/** `inventory_stage_reservation` in memory: pending lines, nothing held; repeated lines are kept once. */
export function stageInMemory(
  engine: InMemoryEngine,
  command: StageReservationCommand,
  meta: OperationMeta,
): AsyncResult<ReservationOutcome> {
  const db = engine.db;
  return db.atomically(async () => {
    const org = command.organizationId;
    const location = engine.location(org, command.locationId);
    if (!location.ok) return location;
    const lines = await resolveLines(engine, org, command.lines);
    if (!lines.ok) return lines;
    let created = 0;
    for (const { facts, quantity } of lines.value) {
      const exists = rowsOf(engine, org, command.reference).some(
        (r) => r.variantId === facts.variantId && r.locationId === location.value.id,
      );
      if (exists) continue;
      created += 1;
      db.reservations = [
        ...db.reservations,
        {
          id: db.ids.next<'StockReservationId'>(),
          organizationId: org,
          locationId: location.value.id,
          variantId: facts.variantId,
          productId: facts.productId,
          unit: facts.unit,
          reference: command.reference,
          quantity,
          status: 'pending',
          updatedAt: meta.now,
        },
      ];
    }
    return ok(outcome(engine, org, command.reference, created === 0));
  });
}

/** `inventory_release` in memory: frees pending and active lines; releasing twice changes nothing. */
export function releaseInMemory(
  engine: InMemoryEngine,
  command: ReleaseCommand,
  meta: OperationMeta,
): AsyncResult<ReservationOutcome> {
  const db = engine.db;
  return db.atomically(async () => {
    const org = command.organizationId;
    const open = rowsOf(engine, org, command.reference).filter(
      (r) => r.status === 'pending' || r.status === 'active',
    );
    for (const row of open) {
      if (row.status === 'active') {
        const facts = await engine.resolve(org, { variantId: row.variantId, productId: null });
        if (!facts.ok) return facts;
        engine.savePosition(
          unreserve(
            engine.positionOf(facts.value, row.locationId, meta.now),
            row.quantity,
            meta.now,
          ),
        );
      }
      db.reservations = db.reservations.map((r) =>
        r.id === row.id ? { ...r, status: 'released', updatedAt: meta.now } : r,
      );
    }
    return ok(outcome(engine, org, command.reference, open.length === 0));
  });
}
