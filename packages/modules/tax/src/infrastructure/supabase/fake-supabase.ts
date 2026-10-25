import { type HsnEntry } from '../../domain/hsn';
import { type RateScheduleEntry } from '../../domain/rate-schedule';
import {
  TABLES,
  type SupabaseFilter,
  type SupabaseLike,
  type SupabaseResponse,
  type SupabaseTable,
} from './client';
import {
  asString,
  callTaxFunction,
  compare,
  type FakeTables,
  type Row,
} from './fake-tax-functions';

type Predicate = (row: Row) => boolean;

/** PostgREST's `max_rows` in supabase/config.toml: no response carries more rows than this. */
export const POSTGREST_MAX_ROWS = 1000;

/** Parses PostgREST's `or` syntax far enough for the adapters: `a.is.null,a.gte.X`. */
function parseOr(filters: string): Predicate {
  const terms = filters.split(',').map(parseTerm);
  return (row) => terms.some((t) => t(row));
}

function parseTerm(term: string): Predicate {
  const first = term.indexOf('.');
  const second = term.indexOf('.', first + 1);
  const column = term.slice(0, first);
  const op = term.slice(first + 1, second);
  const value = term.slice(second + 1);
  switch (op) {
    case 'is':
      return (row) => (value === 'null' ? row[column] == null : asString(row[column]) === value);
    case 'gte':
      return (row) => row[column] != null && compare(row[column], value) >= 0;
    default:
      throw new Error(`FakeSupabase: unsupported or() operator ${op}`);
  }
}

class FakeFilter implements SupabaseFilter {
  private readonly predicates: Predicate[] = [];
  private readonly orders: { column: string; ascending: boolean }[] = [];
  private limitCount: number | null = null;

  constructor(
    private readonly db: FakeSupabase,
    private readonly table: string,
  ) {}

  select(): SupabaseFilter {
    return this;
  }

  eq(column: string, value: unknown): SupabaseFilter {
    this.predicates.push((row) => asString(row[column]) === asString(value));
    return this;
  }

  in(column: string, values: readonly unknown[]): SupabaseFilter {
    const wanted = new Set(values.map(asString));
    this.predicates.push((row) => wanted.has(asString(row[column])));
    return this;
  }

  gt(column: string, value: unknown): SupabaseFilter {
    this.predicates.push((row) => row[column] != null && compare(row[column], value) > 0);
    return this;
  }

  lte(column: string, value: unknown): SupabaseFilter {
    this.predicates.push((row) => compare(row[column], value) <= 0);
    return this;
  }

  like(column: string, pattern: string): SupabaseFilter {
    const regex = new RegExp(
      `^${pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*')}$`,
    );
    this.predicates.push((row) => regex.test(asString(row[column])));
    return this;
  }

  or(filters: string): SupabaseFilter {
    this.predicates.push(parseOr(filters));
    return this;
  }

  order(column: string, options?: { ascending?: boolean }): SupabaseFilter {
    this.orders.push({ column, ascending: options?.ascending ?? true });
    return this;
  }

  limit(count: number): SupabaseFilter {
    this.limitCount = count;
    return this;
  }

  async maybeSingle(): Promise<SupabaseResponse> {
    const result = await this.execute();
    if (result.error) return result;
    const rows = Array.isArray(result.data) ? result.data : [];
    return { data: rows[0] ?? null, error: null };
  }

  then<R1 = SupabaseResponse, R2 = never>(
    onFulfilled?: ((value: SupabaseResponse) => R1 | PromiseLike<R1>) | null,
    onRejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    return this.execute().then(onFulfilled, onRejected);
  }

  private execute(): Promise<SupabaseResponse> {
    if (this.table === TABLES.ledger && !this.db.canReadLedger()) {
      return Promise.resolve({
        data: null,
        error: { message: 'permission denied for table gst_ledger', code: '42501' },
      });
    }
    let out = this.db.table(this.table).filter((row) => this.predicates.every((p) => p(row)));
    for (const order of [...this.orders].reverse()) {
      out = [...out].sort(
        (a, b) => compare(a[order.column], b[order.column]) * (order.ascending ? 1 : -1),
      );
    }
    // Like PostgREST: the requested limit, and never more than max_rows, without telling the caller.
    const cap = Math.min(this.limitCount ?? Number.POSITIVE_INFINITY, this.db.maxRows);
    return Promise.resolve({ data: out.slice(0, cap).map((r) => ({ ...r })), error: null });
  }
}

export interface FakeSupabaseOptions {
  /** Rows for `hsn_master`, as domain entries. */
  readonly hsn?: readonly HsnEntry[] | undefined;
  /** Rows for `gst_rate_schedule`, as domain entries. */
  readonly rates?: readonly RateScheduleEntry[] | undefined;
  /** The server's row cap per response; defaults to PostgREST's 1000. */
  readonly maxRows?: number | undefined;
}

/**
 * In-memory stand-in for supabase-js over this module's tables and SQL functions. It reproduces the
 * query semantics the adapters rely on (filters, `or` with `is.null`, `like`, ordering, `limit` and the
 * silent `max_rows` cap) and the behaviour of each `tax_*` function, so adapter tests exercise real
 * argument mapping and row parsing without Postgres. Not a general PostgREST emulator.
 */
export class FakeSupabase implements SupabaseLike {
  readonly maxRows: number;
  private readonly tables = new Map<string, Row[]>();
  private platformAdmin = false;
  private ledgerReadable = true;

  constructor(options: FakeSupabaseOptions = {}) {
    this.maxRows = options.maxRows ?? POSTGREST_MAX_ROWS;
    for (const e of options.hsn ?? []) {
      this.table(TABLES.hsnMaster).push({
        code: e.code,
        description: e.description,
        default_rate_bp: Number(e.defaultRateBasisPoints),
        default_cess_bp: Number(e.defaultCessBasisPoints),
        is_service: e.isService,
        chapter: e.chapter,
      });
    }
    for (const r of options.rates ?? []) this.table(TABLES.rateSchedule).push(rateRow(r));
  }

  /** Simulates `app.is_platform_admin()` for the admin functions. */
  setPlatformAdmin(flag: boolean): void {
    this.platformAdmin = flag;
  }

  /** Simulates RLS denying the ledger to a member without report permissions. */
  setLedgerReadable(flag: boolean): void {
    this.ledgerReadable = flag;
  }

  canReadLedger(): boolean {
    return this.ledgerReadable;
  }

  table(name: string): Row[] {
    let rows = this.tables.get(name);
    if (!rows) {
      rows = [];
      this.tables.set(name, rows);
    }
    return rows;
  }

  seed(name: string, rows: readonly Row[]): void {
    this.table(name).push(...rows.map((r) => ({ ...r })));
  }

  from(table: string): SupabaseTable {
    return { select: () => new FakeFilter(this, table) };
  }

  rpc(fn: string, args: Record<string, unknown> = {}): PromiseLike<SupabaseResponse> {
    const tables: FakeTables = {
      table: (name) => this.table(name),
      replace: (name, rows) => this.tables.set(name, rows),
      hasTable: (name) => this.tables.has(name),
      isPlatformAdmin: () => this.platformAdmin,
    };
    try {
      return Promise.resolve({ data: callTaxFunction(tables, fn, args), error: null });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      return Promise.resolve({ data: null, error: { message, code: 'P0001' } });
    }
  }
}

function rateRow(r: RateScheduleEntry): Row {
  return {
    id: r.id,
    hsn_sac: r.hsnSac,
    rate_bp: Number(r.rateBasisPoints),
    cess_bp: Number(r.cessBasisPoints),
    effective_from: r.effectiveFrom,
    effective_to: r.effectiveTo,
    description: r.description,
    is_service: r.isService,
  };
}
