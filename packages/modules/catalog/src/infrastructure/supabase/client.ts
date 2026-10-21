import { CommonErrors, type DomainError, defineError, err, ok, type Result } from '@pravah/kernel';
import { type z } from 'zod';
import { CatalogErrors } from '../../domain/errors';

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
>([...Object.values(CommonErrors), ...Object.values(CatalogErrors)].map((f) => [f.code, f]));

/** SQL functions `raise exception 'CODE: message'`; `CODE` alone (foundation style) also works. */
const LEADING_CODE = /^([A-Z][A-Z0-9_]+)(?::\s*(.*))?$/s;

/** Unique-constraint names mapped to the domain error a duplicate means. */
const UNIQUE_VIOLATIONS: readonly (readonly [string, () => DomainError])[] = [
  ['products_organization_id_slug_key', () => CatalogErrors.SlugTaken()],
  ['product_variants_organization_id_sku_idx', () => CatalogErrors.SkuTaken()],
  ['product_variants_organization_id_barcode_idx', () => CatalogErrors.BarcodeTaken()],
  ['product_categories_organization_id_parent_id_slug_idx', () => CatalogErrors.SlugTaken()],
  ['product_collections_organization_id_slug_idx', () => CatalogErrors.SlugTaken()],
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
  if (error.code === '42501') return CommonErrors.Forbidden({ message: error.message });
  if (error.code === '28000') return CommonErrors.Unauthenticated();
  if (error.code === '23514' || error.code === '23502' || error.code === '23503') {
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

/** Runs a query that must return one row (RPC results, optimistic concurrency) and returns it. */
export async function exactlyOne<S extends z.ZodType>(
  query: PromiseLike<unknown>,
  schema: S,
  missing: () => DomainError,
): Promise<Result<z.output<S>, DomainError>> {
  const row = await one(query, schema);
  if (!row.ok) return row;
  if (row.value === null) return err(missing());
  return ok(row.value);
}
