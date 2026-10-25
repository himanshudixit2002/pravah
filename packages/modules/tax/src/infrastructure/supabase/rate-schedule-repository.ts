import { ok, systemClock, type AsyncResult, type Clock } from '@pravah/kernel';
import { toIsoDate } from '../../domain/iso-date';
import {
  type RateScheduleFilter,
  type RateScheduleRepository,
  type UpsertRateOptions,
} from '../../domain/ports';
import { compareRateEntries, type RateScheduleEntry } from '../../domain/rate-schedule';
import { FUNCTIONS, TABLES, type SupabaseLike } from './client';
import { failed } from './errors';
import { readAllPages } from './paging';
import { RateRowSchema, parseRow, parseRows, toRateEntry } from './rows';

const COLUMNS =
  'id, hsn_sac, rate_bp, cess_bp, effective_from, effective_to, description, is_service';

export interface SupabaseRateScheduleOptions {
  readonly clock?: Clock | undefined;
  readonly timeZone?: string | undefined;
}

/** Reads go through PostgREST (public rows); the lookup and the admin upsert are SQL functions. */
export class SupabaseRateScheduleRepository implements RateScheduleRepository {
  private readonly clock: Clock;
  private readonly timeZone: string | undefined;

  constructor(
    private readonly db: SupabaseLike,
    options: SupabaseRateScheduleOptions = {},
  ) {
    this.clock = options.clock ?? systemClock;
    this.timeZone = options.timeZone;
  }

  async rateFor(hsnSac: string, onDate: Date): AsyncResult<RateScheduleEntry | null> {
    const { data, error } = await this.db.rpc(FUNCTIONS.rateFor, {
      p_hsn_sac: hsnSac.replace(/\s+/g, ''),
      p_on: toIsoDate(onDate, this.timeZone),
    });
    if (error) return failed(error);
    if (data === null) return ok(null);
    const row = parseRow(RateRowSchema, data);
    return row.ok ? ok(toRateEntry(row.value)) : row;
  }

  /** Pages through the whole schedule (it outgrows PostgREST's `max_rows` as admins add codes). */
  async list(filter: RateScheduleFilter): AsyncResult<readonly RateScheduleEntry[]> {
    const onDate = filter.onDate ? toIsoDate(filter.onDate, this.timeZone) : null;
    const floor = onDate ?? toIsoDate(this.clock.now(), this.timeZone);
    const rows = await readAllPages(
      () => {
        let query = this.db.from(TABLES.rateSchedule).select(COLUMNS);
        if (filter.hsnSac !== undefined)
          query = query.like('hsn_sac', `${filter.hsnSac.replace(/\s+/g, '')}%`);
        if (onDate !== null) query = query.lte('effective_from', onDate);
        if (onDate !== null || filter.includeExpired !== true) {
          query = query.or(`effective_to.is.null,effective_to.gte.${floor}`);
        }
        return query;
      },
      (data) => parseRows(RateRowSchema, data),
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map(toRateEntry).sort(compareRateEntries));
  }

  async upsert(
    entry: RateScheduleEntry,
    options: UpsertRateOptions,
  ): AsyncResult<RateScheduleEntry> {
    const { data, error } = await this.db.rpc(FUNCTIONS.adminUpsertRate, {
      p_id: entry.id,
      p_hsn_sac: entry.hsnSac,
      p_rate_bp: Number(entry.rateBasisPoints),
      p_cess_bp: Number(entry.cessBasisPoints),
      p_effective_from: entry.effectiveFrom,
      p_effective_to: entry.effectiveTo,
      p_description: entry.description,
      p_close_previous: options.closePrevious,
    });
    if (error) return failed(error);
    const row = parseRow(RateRowSchema, data);
    return row.ok ? ok(toRateEntry(row.value)) : row;
  }

  /** One `tax_admin_upsert_rates` call: the whole batch commits in one transaction or not at all. */
  async upsertMany(
    entries: readonly RateScheduleEntry[],
    options: UpsertRateOptions,
  ): AsyncResult<readonly RateScheduleEntry[]> {
    if (entries.length === 0) return ok([]);
    const { data, error } = await this.db.rpc(FUNCTIONS.adminUpsertRates, {
      p_entries: entries.map((entry) => ({
        id: entry.id,
        hsn_sac: entry.hsnSac,
        rate_bp: Number(entry.rateBasisPoints),
        cess_bp: Number(entry.cessBasisPoints),
        effective_from: entry.effectiveFrom,
        effective_to: entry.effectiveTo,
        description: entry.description,
      })),
      p_close_previous: options.closePrevious,
    });
    if (error) return failed(error);
    const rows = parseRows(RateRowSchema, data);
    return rows.ok ? ok(rows.value.map(toRateEntry)) : rows;
  }
}
