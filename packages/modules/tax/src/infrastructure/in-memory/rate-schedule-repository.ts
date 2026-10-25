import { ok, systemClock, type AsyncResult, type Clock } from '@pravah/kernel';
import { rateScheduleSeed } from '../../domain/hsn-master-data';
import { toIsoDate } from '../../domain/iso-date';
import {
  type RateScheduleFilter,
  type RateScheduleRepository,
  type UpsertRateOptions,
} from '../../domain/ports';
import {
  applyRateUpsert,
  applyRateUpserts,
  compareRateEntries,
  findEffectiveRate,
  isEffectiveOn,
  type RateScheduleEntry,
} from '../../domain/rate-schedule';

export interface InMemoryRateScheduleOptions {
  readonly seed?: readonly RateScheduleEntry[] | undefined;
  readonly clock?: Clock | undefined;
  readonly timeZone?: string | undefined;
}

/** The effective-dated schedule in memory; the pure domain functions do the work. */
export class InMemoryRateScheduleRepository implements RateScheduleRepository {
  private entries: RateScheduleEntry[];
  private readonly clock: Clock;
  private readonly timeZone: string | undefined;

  constructor(options: InMemoryRateScheduleOptions = {}) {
    this.entries = [...(options.seed ?? rateScheduleSeed())];
    this.clock = options.clock ?? systemClock;
    this.timeZone = options.timeZone;
  }

  all(): readonly RateScheduleEntry[] {
    return this.entries;
  }

  rateFor(hsnSac: string, onDate: Date): AsyncResult<RateScheduleEntry | null> {
    return Promise.resolve(ok(findEffectiveRate(this.entries, hsnSac, onDate, this.timeZone)));
  }

  list(filter: RateScheduleFilter): AsyncResult<readonly RateScheduleEntry[]> {
    const prefix = filter.hsnSac?.replace(/\s+/g, '');
    const onDate = filter.onDate ? toIsoDate(filter.onDate, this.timeZone) : null;
    const today = toIsoDate(this.clock.now(), this.timeZone);
    const out = this.entries
      .filter((e) => prefix === undefined || e.hsnSac.startsWith(prefix))
      .filter((e) => onDate === null || isEffectiveOn(e, onDate))
      .filter(
        (e) =>
          filter.includeExpired === true ||
          e.effectiveTo === null ||
          e.effectiveTo >= (onDate ?? today),
      )
      .sort(compareRateEntries);
    return Promise.resolve(ok(out));
  }

  upsert(entry: RateScheduleEntry, options: UpsertRateOptions): AsyncResult<RateScheduleEntry> {
    const result = applyRateUpsert(this.entries, entry, options);
    if (!result.ok) return Promise.resolve(result);
    this.entries = result.value.entries;
    return Promise.resolve(ok(result.value.saved));
  }

  /** All or nothing: the batch is applied to a copy and committed only when every entry succeeded. */
  upsertMany(
    entries: readonly RateScheduleEntry[],
    options: UpsertRateOptions,
  ): AsyncResult<readonly RateScheduleEntry[]> {
    const result = applyRateUpserts(this.entries, entries, options);
    if (!result.ok) return Promise.resolve(result);
    this.entries = result.value.entries;
    return Promise.resolve(ok(result.value.saved));
  }
}
