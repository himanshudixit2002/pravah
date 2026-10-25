import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { TaxErrors } from './errors';
import { isServiceCode, normalizeHsnCode } from './hsn';
import { isIsoDate, previousDay, toIsoDate } from './iso-date';
import { isValidRateBasisPoints } from './rates';

/**
 * One effective-dated row of the GST rate schedule. Codes may be a prefix (chapter '09', heading '0901')
 * or a full 8-digit code; lookups prefer the longest code that prefixes the product's code.
 */
export interface RateScheduleEntry {
  readonly id: string;
  readonly hsnSac: string;
  readonly rateBasisPoints: bigint;
  readonly cessBasisPoints: bigint;
  /** Inclusive ISO date. */
  readonly effectiveFrom: string;
  /** Inclusive ISO date, or null while the rate is current. */
  readonly effectiveTo: string | null;
  readonly description: string | null;
  readonly isService: boolean;
}

export interface RateScheduleEntryInput {
  readonly id: string;
  readonly hsnSac: string;
  readonly rateBasisPoints: bigint;
  readonly cessBasisPoints?: bigint | undefined;
  readonly effectiveFrom: string;
  readonly effectiveTo?: string | null | undefined;
  readonly description?: string | null | undefined;
}

export function createRateScheduleEntry(
  input: RateScheduleEntryInput,
): Result<RateScheduleEntry, DomainError> {
  const code = normalizeHsnCode(input.hsnSac);
  if (!code.ok) return code;
  if (!isValidRateBasisPoints(input.rateBasisPoints)) {
    return err(TaxErrors.InvalidRate({ field: 'rateBasisPoints' }));
  }
  const cess = input.cessBasisPoints ?? 0n;
  if (!isValidRateBasisPoints(cess))
    return err(TaxErrors.InvalidRate({ field: 'cessBasisPoints' }));
  if (!isIsoDate(input.effectiveFrom)) {
    return err(
      TaxErrors.InvalidPeriod({ field: 'effectiveFrom' }, 'Effective dates must be YYYY-MM-DD'),
    );
  }
  const effectiveTo = input.effectiveTo ?? null;
  if (effectiveTo !== null && !isIsoDate(effectiveTo)) {
    return err(
      TaxErrors.InvalidPeriod({ field: 'effectiveTo' }, 'Effective dates must be YYYY-MM-DD'),
    );
  }
  if (effectiveTo !== null && effectiveTo < input.effectiveFrom) {
    return err(
      TaxErrors.InvalidPeriod({ field: 'effectiveTo' }, 'Effective end must not precede the start'),
    );
  }
  return ok({
    id: input.id,
    hsnSac: code.value,
    rateBasisPoints: input.rateBasisPoints,
    cessBasisPoints: cess,
    effectiveFrom: input.effectiveFrom,
    effectiveTo,
    description: input.description ?? null,
    isService: isServiceCode(code.value),
  });
}

/** Listing order: code, then start date, then id as the unique tiebreaker. */
export function compareRateEntries(a: RateScheduleEntry, b: RateScheduleEntry): number {
  return (
    a.hsnSac.localeCompare(b.hsnSac) ||
    a.effectiveFrom.localeCompare(b.effectiveFrom) ||
    a.id.localeCompare(b.id)
  );
}

/** Inclusive on both ends; a null end means "still current". */
export function isEffectiveOn(entry: RateScheduleEntry, isoDate: string): boolean {
  return (
    entry.effectiveFrom <= isoDate && (entry.effectiveTo === null || isoDate <= entry.effectiveTo)
  );
}

export function rangesOverlap(a: RateScheduleEntry, b: RateScheduleEntry): boolean {
  if (a.hsnSac !== b.hsnSac) return false;
  const aEnd = a.effectiveTo ?? '9999-12-31';
  const bEnd = b.effectiveTo ?? '9999-12-31';
  return a.effectiveFrom <= bEnd && b.effectiveFrom <= aEnd;
}

/**
 * The entry for a product code on a date: among entries effective that day whose code is a prefix of
 * (or equal to) the product's code, the longest code wins. Ties on length prefer the later start.
 */
export function findEffectiveRate(
  entries: readonly RateScheduleEntry[],
  hsnSac: string,
  onDate: Date | string,
  timeZone?: string,
): RateScheduleEntry | null {
  const isoDate = typeof onDate === 'string' ? onDate : toIsoDate(onDate, timeZone);
  const code = hsnSac.replace(/\s+/g, '');
  let best: RateScheduleEntry | null = null;
  for (const entry of entries) {
    if (!code.startsWith(entry.hsnSac) || !isEffectiveOn(entry, isoDate)) continue;
    if (
      best === null ||
      entry.hsnSac.length > best.hsnSac.length ||
      (entry.hsnSac.length === best.hsnSac.length && entry.effectiveFrom > best.effectiveFrom)
    ) {
      best = entry;
    }
  }
  return best;
}

export interface UpsertOutcome {
  readonly entries: RateScheduleEntry[];
  readonly saved: RateScheduleEntry;
}

/**
 * Pure upsert used by the in-memory adapter and mirrored by the SQL function: replaces the entry with the
 * same id, optionally closes the open entry for the same code the day before the new one starts, and
 * refuses overlapping ranges for one code.
 */
export function applyRateUpsert(
  existing: readonly RateScheduleEntry[],
  entry: RateScheduleEntry,
  options: { closePrevious: boolean },
): Result<UpsertOutcome, DomainError> {
  let entries = existing.filter((e) => e.id !== entry.id);
  if (options.closePrevious) {
    entries = entries.map((e) =>
      e.hsnSac === entry.hsnSac && e.effectiveTo === null && e.effectiveFrom < entry.effectiveFrom
        ? { ...e, effectiveTo: previousDay(entry.effectiveFrom) }
        : e,
    );
  }
  const clash = entries.find((e) => rangesOverlap(e, entry));
  if (clash) {
    return err(
      TaxErrors.RateOverlap({
        hsnSac: entry.hsnSac,
        conflictingId: clash.id,
        from: clash.effectiveFrom,
      }),
    );
  }
  entries.push(entry);
  entries.sort(compareRateEntries);
  return ok({ entries, saved: entry });
}

export interface BatchUpsertOutcome {
  readonly entries: RateScheduleEntry[];
  readonly saved: RateScheduleEntry[];
}

/**
 * Applies a batch in order on a copy: the first failure aborts the whole batch, so the caller commits
 * all of it or nothing (mirrors `tax_admin_upsert_rates`, which runs in one transaction).
 */
export function applyRateUpserts(
  existing: readonly RateScheduleEntry[],
  batch: readonly RateScheduleEntry[],
  options: { closePrevious: boolean },
): Result<BatchUpsertOutcome, DomainError> {
  let entries = [...existing];
  const saved: RateScheduleEntry[] = [];
  for (const entry of batch) {
    const step = applyRateUpsert(entries, entry, options);
    if (!step.ok) return step;
    entries = step.value.entries;
    saved.push(step.value.saved);
  }
  return ok({ entries, saved });
}
