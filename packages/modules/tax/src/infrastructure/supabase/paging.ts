import { CommonErrors, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { type SupabaseFilter } from './client';
import { failed } from './errors';

/** Rows per request; below PostgREST's `max_rows` (1000 in supabase/config.toml). */
export const PAGE_SIZE = 500;
/** A safety stop (half a million rows) so a misbehaving server can never loop the reader forever. */
export const MAX_PAGES = 1000;

/**
 * Reads every row a query matches. PostgREST caps each response at `max_rows` without saying so, so a
 * read that must see every row (a tax return) pages by the unique `id` (keyset) until a page comes back
 * empty. It never stops at a short page: a server cap below `PAGE_SIZE` would otherwise cut the result
 * silently. Callers sort the rows themselves.
 */
export async function readAllPages<T extends { readonly id: string }>(
  query: () => SupabaseFilter,
  parse: (data: unknown) => Result<T[], DomainError>,
): Promise<Result<T[], DomainError>> {
  const rows: T[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const base = query();
    const filtered = after === null ? base : base.gt('id', after);
    const { data, error } = await filtered.order('id').limit(PAGE_SIZE);
    if (error) return failed(error);
    const parsed = parse(data);
    if (!parsed.ok) return parsed;
    const last = parsed.value.at(-1);
    if (last === undefined) return ok(rows);
    rows.push(...parsed.value);
    after = last.id;
  }
  return err(
    CommonErrors.Unexpected({ reason: 'result exceeds the paging limit', rows: rows.length }),
  );
}
