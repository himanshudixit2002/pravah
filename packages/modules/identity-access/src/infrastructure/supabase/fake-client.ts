import {
  type FilterBuilderLike,
  type PostgrestResponse,
  type QueryBuilderLike,
  type SupabaseClientLike,
} from './client';

/** One recorded PostgREST call: the table, the chained operations and the args they got. */
export interface RecordedQuery {
  readonly table: string;
  readonly steps: readonly { readonly op: string; readonly args: readonly unknown[] }[];
}

export interface RecordedRpc {
  readonly fn: string;
  readonly args: Record<string, unknown> | undefined;
}

type Responder = (query: RecordedQuery) => PostgrestResponse;

/**
 * A scripted stand-in for the slice of supabase-js the repositories use. Every chained call is
 * recorded so tests can assert on the exact query, and a responder decides what comes back.
 */
export class FakeSupabaseClient implements SupabaseClientLike {
  readonly queries: RecordedQuery[] = [];
  readonly rpcs: RecordedRpc[] = [];
  private responder: Responder = () => ({ data: null, error: null });
  private rpcResponses = new Map<string, PostgrestResponse>();

  /** Decide the response of every table query (the last matching `respond` call wins). */
  respond(responder: Responder): this {
    this.responder = responder;
    return this;
  }

  respondToRpc(fn: string, response: PostgrestResponse): this {
    this.rpcResponses.set(fn, response);
    return this;
  }

  from(table: string): QueryBuilderLike {
    const steps: { op: string; args: unknown[] }[] = [];
    const record: RecordedQuery = { table, steps };
    this.queries.push(record);
    const resolve = (): PostgrestResponse => this.responder(record);
    const builder: FilterBuilderLike = {
      select: (...args) => (steps.push({ op: 'select', args }), builder),
      eq: (...args) => (steps.push({ op: 'eq', args }), builder),
      in: (...args) => (steps.push({ op: 'in', args }), builder),
      is: (...args) => (steps.push({ op: 'is', args }), builder),
      order: (...args) => (steps.push({ op: 'order', args }), builder),
      limit: (...args) => (steps.push({ op: 'limit', args }), builder),
      maybeSingle: () => (steps.push({ op: 'maybeSingle', args: [] }), Promise.resolve(resolve())),
      then: (onFulfilled, onRejected) => Promise.resolve(resolve()).then(onFulfilled, onRejected),
    };
    return {
      select: (...args) => (steps.push({ op: 'select', args }), builder),
      update: (...args) => (steps.push({ op: 'update', args }), builder),
    };
  }

  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<PostgrestResponse> {
    this.rpcs.push({ fn, args });
    return Promise.resolve(this.rpcResponses.get(fn) ?? { data: null, error: null });
  }

  /** The operations of the most recent query as `op(args)` strings, for compact assertions. */
  lastQuery(): string[] {
    const last = this.queries.at(-1);
    return last === undefined
      ? []
      : [
          `from(${last.table})`,
          ...last.steps.map((s) => `${s.op}(${s.args.map(String).join(',')})`),
        ];
  }
}
