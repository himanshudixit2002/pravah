import { CommonErrors, type DomainError, defineError, err, ok, type Result } from '@pravah/kernel';
import { type z } from 'zod';
import { AccountingErrors } from '../../domain/errors';

/** The part of a PostgREST / RPC error the adapters look at. */
export interface PostgrestErrorLike {
  readonly message: string;
  readonly code?: string | undefined;
  readonly details?: string | null | undefined;
  readonly hint?: string | null | undefined;
}

export interface QueryResponse {
  readonly data: unknown;
  readonly error: PostgrestErrorLike | null;
}

/**
 * supabase-js is used untyped; every builder is awaited through this helper so `any` never
 * reaches adapter code. Rows are then validated with Zod.
 */
export async function run(query: PromiseLike<unknown>): Promise<QueryResponse> {
  const response = (await query) as { data?: unknown; error?: PostgrestErrorLike | null };
  return { data: response.data ?? null, error: response.error ?? null };
}

const KNOWN_ERRORS = new Map<
  string,
  (details?: Readonly<Record<string, unknown>>, message?: string) => DomainError
>([...Object.values(CommonErrors), ...Object.values(AccountingErrors)].map((f) => [f.code, f]));

/** SQL functions `raise exception 'CODE: message'`; `CODE` alone (foundation style) also works. */
const LEADING_CODE = /^([A-Z][A-Z0-9_]+)(?::\s*(.*))?$/s;

/** Unique-constraint names mapped to the domain error a duplicate means. */
const UNIQUE_VIOLATIONS: readonly (readonly [string, () => DomainError])[] = [
  ['accounts_organization_id_code_key', () => AccountingErrors.AccountCodeExists()],
  [
    'journals_source_unique_idx',
    () => CommonErrors.DuplicateRequest({ reason: 'source already posted' }),
  ],
  [
    'bank_statement_lines_bank_account_id_fingerprint_key',
    () => CommonErrors.DuplicateRequest({ reason: 'statement line already imported' }),
  ],
  ['depreciation_entries_asset_id_period_id_key', () => AccountingErrors.DepreciationAlreadyRun()],
  [
    'bank_accounts_account_id_key',
    () => AccountingErrors.InvalidAccount({ field: 'accountId', reason: 'already linked' }),
  ],
];

export const RowShapeInvalid = defineError(
  'ROW_SHAPE_INVALID',
  'A database row did not match its schema',
);

/** Maps a PostgREST error to a domain error; unknown failures become `UNEXPECTED` with the message. */
export function mapSupabaseError(error: PostgrestErrorLike): DomainError {
  const match = LEADING_CODE.exec(error.message.trim());
  if (match) {
    const [, code, rest] = match;
    const factory = code === undefined ? undefined : KNOWN_ERRORS.get(code);
    if (factory) return factory({ detail: rest ?? null });
  }
  if (error.code === '23505') {
    const text = `${error.message} ${error.details ?? ''}`;
    const hit = UNIQUE_VIOLATIONS.find(([name]) => text.includes(name));
    if (hit) return hit[1]();
    return CommonErrors.Conflict({ message: error.message });
  }
  if (error.code === '23P01') return AccountingErrors.FiscalYearOverlap({ message: error.message });
  if (error.code === '42501') return CommonErrors.Forbidden({ message: error.message });
  if (error.code === '28000') return CommonErrors.Unauthenticated();
  return CommonErrors.Unexpected({ message: error.message, code: error.code ?? null });
}

/** Validates `data` with a row schema; a mismatch is a programming error surfaced as a Result. */
export function parseRow<S extends z.ZodType>(
  schema: S,
  data: unknown,
): Result<z.output<S>, DomainError> {
  const parsed = schema.safeParse(data);
  return parsed.success
    ? ok(parsed.data)
    : err(
        RowShapeInvalid({
          issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
        }),
      );
}

/** Runs a query and validates the (single or null) row. */
export async function one<S extends z.ZodType>(
  query: PromiseLike<unknown>,
  schema: S,
): Promise<Result<z.output<S> | null, DomainError>> {
  const { data, error } = await run(query);
  if (error) return err(mapSupabaseError(error));
  if (data === null || data === undefined) return ok(null);
  return parseRow(schema, data);
}

/** Runs a query (or RPC) that must return one row. */
export async function required<S extends z.ZodType>(
  query: PromiseLike<unknown>,
  schema: S,
  what: string,
): Promise<Result<z.output<S>, DomainError>> {
  const row = await one(query, schema);
  if (!row.ok) return row;
  if (row.value === null)
    return err(CommonErrors.Unexpected({ message: `${what} returned no row` }));
  return ok(row.value);
}

/** Runs a query and validates every row. */
export async function many<S extends z.ZodType>(
  query: PromiseLike<unknown>,
  schema: S,
): Promise<Result<z.output<S>[], DomainError>> {
  const { data, error } = await run(query);
  if (error) return err(mapSupabaseError(error));
  if (!Array.isArray(data)) return err(RowShapeInvalid({ reason: 'expected an array' }));
  const rows: z.output<S>[] = [];
  for (const row of data as unknown[]) {
    const parsed = parseRow(schema, row);
    if (!parsed.ok) return parsed;
    rows.push(parsed.value);
  }
  return ok(rows);
}

/** Runs a query that must affect exactly one row (optimistic concurrency) and returns it. */
export async function exactlyOne<S extends z.ZodType>(
  query: PromiseLike<unknown>,
  schema: S,
  conflict: Readonly<Record<string, unknown>>,
): Promise<Result<z.output<S>, DomainError>> {
  const row = await one(query, schema);
  if (!row.ok) return row;
  if (row.value === null) return err(CommonErrors.Conflict(conflict));
  return ok(row.value);
}
