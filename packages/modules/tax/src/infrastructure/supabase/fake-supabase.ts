import { suggestHsn } from '../../domain/hsn';
import { type HsnEntry } from '../../domain/hsn';
import { previousDay } from '../../domain/iso-date';
import { type RateScheduleEntry } from '../../domain/rate-schedule';
import {
  FUNCTIONS,
  TABLES,
  type SupabaseFilter,
  type SupabaseLike,
  type SupabaseResponse,
  type SupabaseTable,
} from './client';

type Row = Record<string, unknown>;
type Predicate = (row: Row) => boolean;

function asString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint')
    return value.toString();
  return JSON.stringify(value);
}

function compare(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const sa = asString(a);
  const sb = asString(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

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
    return Promise.resolve({ data: out.map((r) => ({ ...r })), error: null });
  }
}

export interface FakeSupabaseOptions {
  /** Rows for `hsn_master`, as domain entries. */
  readonly hsn?: readonly HsnEntry[] | undefined;
  /** Rows for `gst_rate_schedule`, as domain entries. */
  readonly rates?: readonly RateScheduleEntry[] | undefined;
}

/**
 * In-memory stand-in for supabase-js over this module's tables and SQL functions. It reproduces the
 * query semantics the adapters rely on (filters, `or` with `is.null`, `like`, ordering) and the behaviour
 * of each `tax_*` function, so adapter tests exercise real argument mapping and row parsing without
 * Postgres. Not a general PostgREST emulator.
 */
export class FakeSupabase implements SupabaseLike {
  private readonly tables = new Map<string, Row[]>();
  private platformAdmin = false;
  private ledgerReadable = true;

  constructor(options: FakeSupabaseOptions = {}) {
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

  /** Simulates `app.is_platform_admin()` for the admin function. */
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
    try {
      return Promise.resolve({ data: this.call(fn, args), error: null });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      return Promise.resolve({ data: null, error: { message, code: 'P0001' } });
    }
  }

  private call(fn: string, a: Record<string, unknown>): unknown {
    switch (fn) {
      case FUNCTIONS.rateFor:
        return this.rateFor(asString(a.p_hsn_sac), asString(a.p_on));
      case FUNCTIONS.suggestHsn: {
        const entries = this.table(TABLES.hsnMaster).map(toHsnEntry);
        return suggestHsn(entries, asString(a.p_query), Number(a.p_limit)).map((e) =>
          this.table(TABLES.hsnMaster).find((r) => r.code === e.code),
        );
      }
      case FUNCTIONS.adminUpsertRate:
        return this.adminUpsertRate(a);
      case FUNCTIONS.ledgerUpsert:
        return this.ledgerUpsert(a.p_entry as Row);
      case FUNCTIONS.ledgerReverse: {
        const row = this.table(TABLES.ledger).find(
          (r) => r.document_type === a.p_document_type && r.document_id === a.p_document_id,
        );
        if (!row || row.organization_id !== a.p_organization_id || row.reversed_by != null)
          return false;
        row.reversed_by = a.p_reversed_by;
        return true;
      }
      case FUNCTIONS.counterpartyGstin: {
        const table = a.p_kind === 'customer' ? 'customers' : 'vendors';
        if (!this.tables.has(table)) return null;
        const row = this.table(table).find(
          (r) => r.id === a.p_id && r.organization_id === a.p_organization_id,
        );
        return row?.gstin ?? null;
      }
      default:
        throw new Error(`FakeSupabase: unknown function ${fn}`);
    }
  }

  private rateFor(code: string, on: string): Row | null {
    let best: Row | null = null;
    for (const row of this.table(TABLES.rateSchedule)) {
      const hsn = asString(row.hsn_sac);
      const from = asString(row.effective_from);
      const to = row.effective_to == null ? null : asString(row.effective_to);
      if (!code.startsWith(hsn) || from > on || (to !== null && to < on)) continue;
      if (
        best === null ||
        hsn.length > asString(best.hsn_sac).length ||
        (hsn.length === asString(best.hsn_sac).length && from > asString(best.effective_from))
      ) {
        best = row;
      }
    }
    return best ? { ...best } : null;
  }

  private adminUpsertRate(a: Record<string, unknown>): Row {
    if (!this.platformAdmin) throw new Error('FORBIDDEN: platform admin only');
    const rows = this.table(TABLES.rateSchedule).filter((r) => r.id !== a.p_id);
    const hsn = asString(a.p_hsn_sac);
    const from = asString(a.p_effective_from);
    const to = a.p_effective_to == null ? null : asString(a.p_effective_to);
    if (a.p_close_previous === true) {
      for (const r of rows) {
        if (r.hsn_sac === hsn && r.effective_to == null && asString(r.effective_from) < from) {
          r.effective_to = previousDay(from);
        }
      }
    }
    const clash = rows.find((r) => {
      if (r.hsn_sac !== hsn) return false;
      const rTo = r.effective_to == null ? '9999-12-31' : asString(r.effective_to);
      return asString(r.effective_from) <= (to ?? '9999-12-31') && from <= rTo;
    });
    if (clash) throw new Error(`TAX_RATE_OVERLAP: ${hsn} overlaps ${asString(clash.id)}`);
    const row: Row = {
      id: a.p_id,
      hsn_sac: hsn,
      rate_bp: Number(a.p_rate_bp),
      cess_bp: Number(a.p_cess_bp ?? 0),
      effective_from: from,
      effective_to: to,
      description: a.p_description ?? null,
      is_service: hsn.startsWith('99'),
    };
    rows.push(row);
    this.tables.set(TABLES.rateSchedule, rows);
    return { ...row };
  }

  private ledgerUpsert(entry: Row): Row {
    const rows = this.table(TABLES.ledger);
    const numeric = (v: unknown) => Number(v);
    const normalized: Row = {
      ...entry,
      taxable_minor: numeric(entry.taxable_minor),
      cgst_minor: numeric(entry.cgst_minor),
      sgst_minor: numeric(entry.sgst_minor),
      igst_minor: numeric(entry.igst_minor),
      cess_minor: numeric(entry.cess_minor),
      total_minor: numeric(entry.total_minor),
      rate_buckets: (entry.rate_buckets as Row[]).map((b) => ({
        ...b,
        rate_bp: numeric(b.rate_bp),
        taxable_minor: numeric(b.taxable_minor),
        cgst_minor: numeric(b.cgst_minor),
        sgst_minor: numeric(b.sgst_minor),
        igst_minor: numeric(b.igst_minor),
        cess_minor: numeric(b.cess_minor),
      })),
      hsn_lines: (entry.hsn_lines as Row[]).map((l) => ({
        ...l,
        quantity_scaled: l.quantity_scaled == null ? null : numeric(l.quantity_scaled),
        taxable_minor: numeric(l.taxable_minor),
        tax_minor: numeric(l.tax_minor),
      })),
    };
    const index = rows.findIndex(
      (r) => r.document_type === entry.document_type && r.document_id === entry.document_id,
    );
    if (index >= 0) {
      const existing = rows[index] ?? {};
      rows[index] = {
        ...normalized,
        id: existing.id,
        reversed_by: existing.reversed_by ?? normalized.reversed_by,
      };
      return { ...(rows[index] ?? normalized) };
    }
    rows.push(normalized);
    return { ...normalized };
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

function toHsnEntry(row: Row): HsnEntry {
  return {
    code: asString(row.code),
    description: asString(row.description),
    defaultRateBasisPoints: BigInt(asString(row.default_rate_bp)),
    defaultCessBasisPoints: BigInt(asString(row.default_cess_bp)),
    isService: row.is_service === true,
    chapter: asString(row.chapter),
  };
}
