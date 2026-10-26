import { CommonErrors, defineError, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { type z } from 'zod';
import { PurchasingErrors } from '../../domain/errors';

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

/*
 * The slice of supabase-js the adapters touch, as structural types (the identity-access pattern):
 * adapters are unit-tested with plain objects and no query-builder generic is instantiated, which
 * is what triggers TS2589 when supabase-js types are wrapped.
 */
export interface PurchasingFilterBuilder extends PromiseLike<unknown> {
  select(columns?: string): PurchasingFilterBuilder;
  eq(column: string, value: unknown): PurchasingFilterBuilder;
  in(column: string, values: readonly unknown[]): PurchasingFilterBuilder;
  is(column: string, value: boolean | null): PurchasingFilterBuilder;
  gte(column: string, value: unknown): PurchasingFilterBuilder;
  lt(column: string, value: unknown): PurchasingFilterBuilder;
  or(filters: string): PurchasingFilterBuilder;
  order(column: string, options?: { ascending?: boolean }): PurchasingFilterBuilder;
  limit(count: number): PurchasingFilterBuilder;
  maybeSingle(): PromiseLike<unknown>;
}

export interface PurchasingQueryBuilder {
  select(columns?: string): PurchasingFilterBuilder;
  insert(values: Record<string, unknown>): PurchasingFilterBuilder;
  update(values: Record<string, unknown>): PurchasingFilterBuilder;
}

/** What the adapters call: tables through `from`, SQL functions through `rpc`. */
export interface PurchasingClientLike {
  from(table: string): PurchasingQueryBuilder;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<unknown>;
}

/**
 * What the adapters and `createSupabasePurchasing` accept: a real `SupabaseClient` or a
 * `PurchasingClientLike`. The parameter types are `never` on purpose, so a real client is assignable
 * without TypeScript comparing its query-builder generics structurally (TS2589).
 */
export interface PurchasingClient {
  from(relation: never): unknown;
  rpc(fn: never, args?: never): unknown;
}

/** Narrows by assertion; `adapters.test.ts` proves a real supabase-js client has every step used. */
export function asPurchasingClientLike(client: PurchasingClient): PurchasingClientLike {
  return client as PurchasingClientLike;
}

/** Every builder is awaited through this helper so an untyped response never reaches adapter code. */
export async function run(query: PromiseLike<unknown>): Promise<QueryResponse> {
  const response = (await query) as { data?: unknown; error?: PostgrestErrorLike | null };
  return { data: response.data ?? null, error: response.error ?? null };
}

const KNOWN_ERRORS = new Map<
  string,
  (details?: Readonly<Record<string, unknown>>, message?: string) => DomainError
>([...Object.values(CommonErrors), ...Object.values(PurchasingErrors)].map((f) => [f.code, f]));

/** SQL functions `raise exception 'CODE: message'`; `CODE` alone (foundation style) also works. */
const LEADING_CODE = /^([A-Z][A-Z0-9_]+)(?::\s*(.*))?$/s;

/** Unique and check constraints mapped to the domain error a violation means. */
const CONSTRAINTS: readonly (readonly [string, () => DomainError])[] = [
  ['vendors_organization_id_gstin_idx', () => PurchasingErrors.VendorGstinTaken()],
  ['vendor_bills_vendor_invoice_idx', () => PurchasingErrors.DuplicateVendorInvoice()],
  ['expense_categories_organization_id_key_key', () => PurchasingErrors.CategoryKeyTaken()],
  ['goods_receipt_lines_billed_within', () => PurchasingErrors.OverBilled()],
  ['purchase_order_lines_received_within', () => PurchasingErrors.OverReceipt()],
  ['vendor_bills_settled_within', () => PurchasingErrors.Overpayment()],
  ['vendors_registered_gstin', () => PurchasingErrors.InvalidGstin()],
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
  const text = `${error.message} ${error.details ?? ''}`;
  const known = CONSTRAINTS.find(([name]) => text.includes(name));
  if (known && (error.code === '23505' || error.code === '23514')) return known[1]();
  if (error.code === '23505') return CommonErrors.Conflict({ message: error.message });
  if (error.code === '42501') return CommonErrors.Forbidden({ message: error.message });
  if (error.code === '28000') return CommonErrors.Unauthenticated();
  if (
    error.code === '23514' ||
    error.code === '23502' ||
    error.code === '23503' ||
    error.code === '22P02'
  ) {
    return CommonErrors.ValidationFailed({ message: error.message, code: error.code });
  }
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

/** Runs a query and validates the single row (null when there is none). */
export async function one<S extends z.ZodType>(
  query: PromiseLike<unknown>,
  schema: S,
): Promise<Result<z.output<S> | null, DomainError>> {
  const { data, error } = await run(query);
  if (error) return err(mapSupabaseError(error));
  if (data === null || data === undefined) return ok(null);
  return parseRow(schema, data);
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

/** Calls a SQL function and validates its jsonb result. */
export async function call<S extends z.ZodType>(
  client: PurchasingClientLike,
  fn: string,
  args: Record<string, unknown>,
  schema: S,
): Promise<Result<z.output<S>, DomainError>> {
  const { data, error } = await run(client.rpc(fn, args));
  if (error) return err(mapSupabaseError(error));
  return parseRow(schema, data);
}

/** A value inside a PostgREST `or=(...)` filter, quoted so commas and parentheses stay literal. */
export function filterValue(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** The keyset condition "strictly after (key, id)" for a descending or ascending sort. */
export function afterCursor(
  column: string,
  key: string,
  id: string,
  order: 'asc' | 'desc',
): string {
  const op = order === 'asc' ? 'gt' : 'lt';
  return `${column}.${op}.${filterValue(key)},and(${column}.eq.${filterValue(key)},id.${op}.${filterValue(id)})`;
}
