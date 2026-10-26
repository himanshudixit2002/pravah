import { CommonErrors, err, ok, type Result } from '@pravah/kernel';
import { InventoryErrors } from './errors';
import { validateQuantity } from './quantity';
import { type VariantFacts } from './read-models';
import { sumOf, unitCostOf, valueOf } from './scaled';
import { normalizeSerials } from './serial';
import { type BatchId } from './types';

/** An outflow line once its item is resolved to a variant. */
export interface ResolvedOutflow {
  readonly facts: VariantFacts;
  readonly quantity: bigint;
  readonly batchId: BatchId | null;
  readonly serialNumbers: readonly string[];
}

/** An inflow line once its item, batch and unit cost are resolved. */
export interface ResolvedInflow {
  readonly facts: VariantFacts;
  readonly quantity: bigint;
  readonly unitCost: bigint;
  /** Total value of the line: unit cost x quantity, HALF_UP. */
  readonly value: bigint;
  readonly batchId: BatchId | null;
  readonly serialNumbers: readonly string[];
}

const keyOf = (line: { facts: VariantFacts; batchId: BatchId | null }) =>
  `${line.facts.variantId}|${line.batchId ?? ''}`;

/** Variant then batch (unbatched first): the order positions are locked in, in TS and SQL. */
function lockOrder(
  a: { facts: VariantFacts; batchId: BatchId | null },
  b: { facts: VariantFacts; batchId: BatchId | null },
): number {
  if (a.facts.variantId !== b.facts.variantId)
    return a.facts.variantId < b.facts.variantId ? -1 : 1;
  if (a.batchId === b.batchId) return 0;
  if (a.batchId === null) return -1;
  if (b.batchId === null) return 1;
  return a.batchId < b.batchId ? -1 : 1;
}

/**
 * Two lines for the same variant and batch are one movement (the ledger is unique per reference,
 * variant, type and batch): quantities add up and serial numbers concatenate. Quantities and
 * serials are validated after merging.
 */
export function mergeOutflows(lines: readonly ResolvedOutflow[]): Result<ResolvedOutflow[]> {
  const merged = new Map<string, ResolvedOutflow>();
  for (const line of lines) {
    const each = validateQuantity(line.quantity);
    if (!each.ok) return each;
    const prior = merged.get(keyOf(line));
    merged.set(
      keyOf(line),
      prior === undefined
        ? line
        : {
            ...prior,
            quantity: prior.quantity + line.quantity,
            serialNumbers: [...prior.serialNumbers, ...line.serialNumbers],
          },
    );
  }
  const out: ResolvedOutflow[] = [];
  for (const line of merged.values()) {
    const quantity = validateQuantity(line.quantity);
    if (!quantity.ok) return quantity;
    const serials = normalizeSerials(line.serialNumbers, line.quantity);
    if (!serials.ok) return serials;
    out.push({ ...line, serialNumbers: serials.value });
  }
  // Automatic (FEFO) picking may take any batch, so a variant that also names a batch in the same
  // operation could produce two movements for one batch; the ledger allows one per reference.
  const picked = new Set(out.filter((l) => l.batchId === null).map((l) => l.facts.variantId));
  const clash = out.find((l) => l.batchId !== null && picked.has(l.facts.variantId));
  if (clash !== undefined) {
    return err(
      CommonErrors.ValidationFailed({
        field: 'lines',
        reason: 'a variant cannot mix a named batch with automatic picking',
        variantId: clash.facts.variantId,
      }),
    );
  }
  return ok(out.sort(lockOrder));
}

/** Like `mergeOutflows`; merged values add up and the unit cost is re-derived from the total. */
export function mergeInflows(lines: readonly ResolvedInflow[]): Result<ResolvedInflow[]> {
  const groups = new Map<string, ResolvedInflow[]>();
  for (const line of lines) {
    const each = validateQuantity(line.quantity);
    if (!each.ok) return each;
    groups.set(keyOf(line), [...(groups.get(keyOf(line)) ?? []), line]);
  }
  const out: ResolvedInflow[] = [];
  for (const group of groups.values()) {
    const [first] = group;
    if (first === undefined) continue;
    const quantity = sumOf(group.map((l) => l.quantity));
    const valid = validateQuantity(quantity);
    if (!valid.ok) return valid;
    const value = sumOf(group.map((l) => l.value));
    const serials = normalizeSerials(
      group.flatMap((l) => l.serialNumbers),
      quantity,
    );
    if (!serials.ok) return serials;
    out.push({
      ...first,
      quantity,
      value,
      unitCost: group.length === 1 ? first.unitCost : unitCostOf(value, quantity),
      serialNumbers: serials.value,
    });
  }
  return ok(out.sort(lockOrder));
}

/** Resolves the unit cost of an inflow line: given, else the catalog cost price, else zero. */
export function inflowCost(
  facts: VariantFacts,
  quantity: bigint,
  unitCost: bigint | null,
): { unitCost: bigint; value: bigint } {
  const cost = unitCost ?? facts.costPrice ?? 0n;
  return { unitCost: cost, value: valueOf(cost, quantity) };
}

/** Adjustments and transfers are explicit about the item: untracked items are refused. */
export function requireTracked(facts: VariantFacts): Result<VariantFacts> {
  return facts.tracked
    ? ok(facts)
    : err(InventoryErrors.NotTracked({ variantId: facts.variantId }));
}
