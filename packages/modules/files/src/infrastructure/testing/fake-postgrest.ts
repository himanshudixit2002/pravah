import { type Clock } from '@pravah/kernel';
import { type PostgrestResult, type SupabaseErrorLike } from '../supabase-errors';

/**
 * A small in-process stand-in for the slice of PostgREST this module uses: one table with filters,
 * ordering and limits, plus trigger-like audit columns. It exists so the Supabase adapters run the same
 * contract suites as the in-memory adapters without a database.
 */
export type Row = Record<string, unknown>;

export type RpcHandler = (args: Record<string, unknown>) => PostgrestResult;

interface Filter {
  readonly column: string;
  readonly op: 'eq' | 'neq' | 'lte' | 'lt' | 'in' | 'is';
  readonly value: unknown;
}

type Predicate = (row: Row) => boolean;

const TIMESTAMP = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Microseconds since the epoch for an ISO timestamp, as Postgres compares `timestamptz`: a value with
 * microseconds must not collapse onto its millisecond (the bug keyset cursors are tested against).
 */
export function timestampMicros(value: unknown): bigint | null {
  if (typeof value !== 'string') return null;
  const match = TIMESTAMP.exec(value);
  if (match === null) return null;
  const wholeSecondMs = Date.parse(`${match[1] ?? ''}${match[3] ?? ''}`);
  if (Number.isNaN(wholeSecondMs)) return null;
  const fraction = BigInt((match[2] ?? '').padEnd(6, '0'));
  return BigInt(wholeSecondMs) * 1000n + fraction;
}

function compare(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const ta = timestampMicros(a);
  const tb = timestampMicros(b);
  if (ta !== null && tb !== null) return ta < tb ? -1 : ta > tb ? 1 : 0;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

/** Equality as Postgres sees it: timestamps by instant, everything else by its text form. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  const ta = timestampMicros(a);
  const tb = timestampMicros(b);
  if (ta !== null && tb !== null) return ta === tb;
  return (typeof a === 'string' || typeof a === 'number') && String(a) === String(b);
}

function evaluate(filter: Filter, row: Row): boolean {
  const actual = row[filter.column];
  switch (filter.op) {
    case 'eq':
      return same(actual, filter.value);
    case 'neq':
      return !same(actual, filter.value);
    case 'lte':
      return actual !== null && actual !== undefined && compare(actual, filter.value) <= 0;
    case 'lt':
      return actual !== null && actual !== undefined && compare(actual, filter.value) < 0;
    case 'in':
      return Array.isArray(filter.value) && (filter.value as unknown[]).includes(actual);
    case 'is':
      return actual === filter.value;
  }
}

/** Splits `a,b,and(c,d)` at top-level commas only. */
function splitTopLevel(expression: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of expression) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else current += ch;
  }
  if (current.length > 0) parts.push(current);
  return parts;
}

/** Parses the PostgREST `or`/`and` mini-language far enough for keyset pagination. */
function parseLogic(expression: string, mode: 'or' | 'and'): Predicate {
  const terms = splitTopLevel(expression).map((term): Predicate => {
    const group = /^(and|or)\((.*)\)$/s.exec(term);
    if (group !== null) return parseLogic(group[2] ?? '', group[1] === 'and' ? 'and' : 'or');
    const match = /^([a-z_]+)\.(eq|neq|lte|lt|in|is)\.(.*)$/s.exec(term);
    if (match === null) throw new Error(`unsupported filter term: ${term}`);
    const filter: Filter = {
      column: match[1] ?? '',
      op: match[2] as Filter['op'],
      value: match[3] ?? '',
    };
    return (row) => evaluate(filter, row);
  });
  return mode === 'and' ? (row) => terms.every((t) => t(row)) : (row) => terms.some((t) => t(row));
}

type Action =
  | { kind: 'select' }
  | { kind: 'insert'; row: Row }
  | { kind: 'update'; patch: Row }
  | { kind: 'delete' };

export class FakeQuery implements PromiseLike<PostgrestResult> {
  private readonly predicates: Predicate[] = [];
  private readonly orders: { column: string; ascending: boolean }[] = [];
  private limitCount: number | null = null;
  private single = false;
  private action: Action = { kind: 'select' };
  private returning = false;

  constructor(private readonly table: FakeTable) {}

  select(_columns = '*'): this {
    if (this.action.kind !== 'select') this.returning = true;
    return this;
  }

  insert(row: Row): this {
    this.action = { kind: 'insert', row };
    return this;
  }

  update(patch: Row): this {
    this.action = { kind: 'update', patch };
    return this;
  }

  delete(): this {
    this.action = { kind: 'delete' };
    return this;
  }

  eq(column: string, value: unknown): this {
    return this.where({ column, op: 'eq', value });
  }

  neq(column: string, value: unknown): this {
    return this.where({ column, op: 'neq', value });
  }

  lte(column: string, value: unknown): this {
    return this.where({ column, op: 'lte', value });
  }

  lt(column: string, value: unknown): this {
    return this.where({ column, op: 'lt', value });
  }

  in(column: string, value: unknown[]): this {
    return this.where({ column, op: 'in', value });
  }

  is(column: string, value: unknown): this {
    return this.where({ column, op: 'is', value });
  }

  or(expression: string): this {
    this.predicates.push(parseLogic(expression, 'or'));
    return this;
  }

  order(column: string, options: { ascending?: boolean } = {}): this {
    this.orders.push({ column, ascending: options.ascending ?? true });
    return this;
  }

  limit(count: number): this {
    this.limitCount = count;
    return this;
  }

  maybeSingle(): this {
    this.single = true;
    return this;
  }

  then<R1 = PostgrestResult, R2 = never>(
    onFulfilled?: ((value: PostgrestResult) => R1 | PromiseLike<R1>) | null,
    onRejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    return Promise.resolve(this.run()).then(onFulfilled, onRejected);
  }

  private where(filter: Filter): this {
    this.predicates.push((row) => evaluate(filter, row));
    return this;
  }

  private matching(): Row[] {
    const rows = this.table.rows.filter((row) => this.predicates.every((p) => p(row)));
    for (const order of [...this.orders].reverse()) {
      rows.sort((a, b) => (order.ascending ? 1 : -1) * compare(a[order.column], b[order.column]));
    }
    return this.limitCount === null ? rows : rows.slice(0, this.limitCount);
  }

  private run(): PostgrestResult {
    const action = this.action;
    switch (action.kind) {
      case 'select':
        return this.finish(this.matching());
      case 'insert': {
        const error = this.table.insert(action.row);
        return error === null ? this.finish([action.row]) : { data: null, error };
      }
      case 'update': {
        const rows = this.matching();
        // One statement: if the write trigger refuses any row, no row changes.
        for (const row of rows) {
          const refused = this.table.refusesApiUpdate(row, action.patch);
          if (refused !== null) return { data: null, error: refused };
        }
        return this.finish(rows.map((row) => this.table.update(row, action.patch)));
      }
      case 'delete': {
        const rows = this.matching();
        this.table.remove(rows);
        return this.finish(rows);
      }
    }
  }

  private finish(rows: Row[]): PostgrestResult {
    if (this.single) {
      if (rows.length > 1)
        return { data: null, error: { message: 'multiple rows returned', code: 'PGRST116' } };
      return { data: rows[0] ?? null, error: null };
    }
    if (this.action.kind !== 'select' && !this.returning) return { data: null, error: null };
    return { data: rows, error: null };
  }
}

export interface FakeTableOptions {
  /** Columns with a unique constraint; a duplicate insert fails with SQLSTATE 23505. */
  readonly unique?: readonly string[];
  /** Column defaults Postgres would apply when the insert omits them. */
  readonly defaults?: Row;
  /** A check constraint: return an error to reject the row. */
  readonly check?: (row: Row) => SupabaseErrorLike | null;
  /**
   * A write trigger on updates that arrive through the API (`FakeQuery`): return an error to refuse the
   * change. RPC stand-ins call `update` directly, as a security definer function writes as its owner.
   */
  readonly guardUpdate?: (before: Row, after: Row) => SupabaseErrorLike | null;
}

/** One table with the triggers the foundation attaches: audit timestamps and version bumps. */
export class FakeTable {
  readonly rows: Row[] = [];
  private readonly uniqueColumns: readonly string[];
  private readonly defaults: Row;
  private readonly check: (row: Row) => SupabaseErrorLike | null;
  private readonly guardUpdate: (before: Row, after: Row) => SupabaseErrorLike | null;

  constructor(
    private readonly clock: Clock,
    options: FakeTableOptions = {},
  ) {
    this.uniqueColumns = options.unique ?? ['id'];
    this.defaults = options.defaults ?? {};
    this.check = options.check ?? (() => null);
    this.guardUpdate = options.guardUpdate ?? (() => null);
  }

  /** What the write trigger says about `patch` applied to `row` by an API caller; `null` allows it. */
  refusesApiUpdate(row: Row, patch: Row): SupabaseErrorLike | null {
    return this.guardUpdate(row, { ...row, ...patch });
  }

  insert(row: Row): SupabaseErrorLike | null {
    for (const column of this.uniqueColumns) {
      if (this.rows.some((existing) => existing[column] === row[column])) {
        return {
          message: `duplicate key value violates unique constraint "${column}"`,
          code: '23505',
        };
      }
    }
    const violation = this.check(row);
    if (violation !== null) return violation;
    const now = this.clock.now().toISOString();
    this.rows.push({ ...this.defaults, version: 1, created_at: now, updated_at: now, ...row });
    return null;
  }

  update(row: Row, patch: Row): Row {
    const index = this.rows.indexOf(row);
    const next: Row = {
      ...row,
      ...patch,
      version: (typeof row.version === 'number' ? row.version : 0) + 1,
      updated_at: this.clock.now().toISOString(),
    };
    this.rows[index] = next;
    return next;
  }

  remove(rows: Row[]): void {
    for (const row of rows) {
      const index = this.rows.indexOf(row);
      if (index >= 0) this.rows.splice(index, 1);
    }
  }
}
