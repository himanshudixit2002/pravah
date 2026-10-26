import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { type SupabaseFilter, type SupabaseResponse } from './client';
import { FakeSupabase, POSTGREST_MAX_ROWS } from './fake-supabase';
import { MAX_PAGES, PAGE_SIZE, readAllPages } from './paging';
import { parseRows } from './rows';

const IdRow = z.object({ id: z.string() });
const parse = (data: unknown) => parseRows(IdRow, data);
const ids = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: `id-${String(i).padStart(4, '0')}` }));

/** A server that ignores the keyset cursor and answers the same row forever. */
class StuckFilter implements SupabaseFilter {
  calls = 0;
  select(): SupabaseFilter {
    return this;
  }
  eq(): SupabaseFilter {
    return this;
  }
  in(): SupabaseFilter {
    return this;
  }
  gt(): SupabaseFilter {
    return this;
  }
  lte(): SupabaseFilter {
    return this;
  }
  like(): SupabaseFilter {
    return this;
  }
  or(): SupabaseFilter {
    return this;
  }
  order(): SupabaseFilter {
    return this;
  }
  limit(): SupabaseFilter {
    return this;
  }
  maybeSingle(): PromiseLike<SupabaseResponse> {
    return this;
  }
  then<R1 = SupabaseResponse, R2 = never>(
    onFulfilled?: ((value: SupabaseResponse) => R1 | PromiseLike<R1>) | null,
    onRejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    this.calls += 1;
    const response: SupabaseResponse = { data: [{ id: 'same' }], error: null };
    return Promise.resolve(response).then(onFulfilled, onRejected);
  }
}

describe('readAllPages', () => {
  it('pages below the PostgREST row cap', () => {
    expect(PAGE_SIZE).toBeLessThan(POSTGREST_MAX_ROWS);
  });

  it('reads every row in id order, even past a server cap below the page size', async () => {
    const db = new FakeSupabase({ maxRows: 7 });
    const rows = [...ids(23)].reverse();
    db.seed('items', rows);
    const read = await readAllPages(() => db.from('items').select('id'), parse);
    expect(read.ok && read.value.map((r) => r.id)).toEqual(ids(23).map((r) => r.id));
    const empty = await readAllPages(() => db.from('nothing').select('id'), parse);
    expect(empty).toEqual({ ok: true, value: [] });
  });

  it('stops at a failed request or a row that fails validation', async () => {
    const denied = new FakeSupabase();
    denied.setLedgerReadable(false);
    const forbidden = await readAllPages(() => denied.from('gst_ledger').select('id'), parse);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const odd = new FakeSupabase();
    odd.seed('items', [{ id: 42 }]);
    const invalid = await readAllPages(() => odd.from('items').select('id'), parse);
    expect(!invalid.ok && invalid.error.code).toBe('UNEXPECTED');
  });

  it('refuses to loop forever on a server that ignores the cursor', async () => {
    const stuck = new StuckFilter();
    const read = await readAllPages(() => stuck, parse);
    expect(!read.ok && read.error.code).toBe('UNEXPECTED');
    expect(!read.ok && read.error.details).toMatchObject({
      reason: 'result exceeds the paging limit',
      rows: MAX_PAGES,
    });
    expect(stuck.calls).toBe(MAX_PAGES);
  });
});
