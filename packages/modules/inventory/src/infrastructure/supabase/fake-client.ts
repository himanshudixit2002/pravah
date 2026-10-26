import {
  type FilterBuilderLike,
  type InventoryClientLike,
  type PostgrestResponse,
  type QueryBuilderLike,
} from './client';

export interface RecordedCall {
  readonly fn: string;
  readonly args: Record<string, unknown> | undefined;
}

export interface RecordedQuery {
  readonly table: string;
  readonly steps: { readonly op: string; readonly args: readonly unknown[] }[];
}

/**
 * A scripted stand-in for the slice of supabase-js the adapters use (tests only): every RPC and
 * table query is recorded, and responses are set per function or for table reads.
 */
export class FakeInventoryClient implements InventoryClientLike {
  readonly calls: RecordedCall[] = [];
  readonly queries: RecordedQuery[] = [];
  private readonly responses = new Map<string, PostgrestResponse>();
  private tableResponse: PostgrestResponse = { data: null, error: null };

  respondTo(fn: string, data: unknown, error: PostgrestResponse['error'] = null): this {
    this.responses.set(fn, { data, error });
    return this;
  }

  respondToTables(data: unknown, error: PostgrestResponse['error'] = null): this {
    this.tableResponse = { data, error };
    return this;
  }

  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<PostgrestResponse> {
    this.calls.push({ fn, args });
    return Promise.resolve(
      this.responses.get(fn) ?? { data: null, error: { message: `no response for ${fn}` } },
    );
  }

  from(table: string): QueryBuilderLike {
    const query: RecordedQuery = { table, steps: [] };
    this.queries.push(query);
    const resolve = () => Promise.resolve(this.tableResponse);
    const builder: FilterBuilderLike = {
      eq: (...args) => (query.steps.push({ op: 'eq', args }), builder),
      order: (...args) => (query.steps.push({ op: 'order', args }), builder),
      maybeSingle: () => (query.steps.push({ op: 'maybeSingle', args: [] }), resolve()),
      then: (onFulfilled, onRejected) => resolve().then(onFulfilled, onRejected),
    };
    return { select: (...args) => (query.steps.push({ op: 'select', args }), builder) };
  }

  lastCall(): RecordedCall | undefined {
    return this.calls.at(-1);
  }
}
