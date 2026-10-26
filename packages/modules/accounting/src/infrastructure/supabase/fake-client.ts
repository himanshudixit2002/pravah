import {
  type FilterBuilderLike,
  type PostgrestResponse,
  type QueryBuilderLike,
  type SupabaseClientLike,
} from './client';

/** One recorded call: a table query with its chained operations, or an RPC with its arguments. */
export interface FakeCall {
  readonly kind: 'from' | 'rpc';
  readonly target: string;
  readonly args?: Record<string, unknown> | undefined;
  readonly ops: { readonly op: string; readonly args: readonly unknown[] }[];
}

export interface FakeResponse {
  readonly data?: unknown;
  readonly error?: { message: string; code?: string; details?: string } | null;
}

/**
 * A scripted stand-in for the slice of supabase-js the repositories use: every call is recorded so
 * tests assert on the exact query or RPC arguments, and a responder decides what comes back. It
 * proves query building, row mapping and error mapping without a database; the SQL functions
 * themselves are covered by pgTAP.
 */
export class FakeSupabaseClient implements SupabaseClientLike {
  readonly calls: FakeCall[] = [];

  constructor(private readonly respond: (call: FakeCall) => FakeResponse = () => ({})) {}

  from(table: string): QueryBuilderLike {
    const call: FakeCall = { kind: 'from', target: table, ops: [] };
    this.calls.push(call);
    const builder = this.builder(call);
    return {
      select: (...args) => this.step(call, builder, 'select', args),
      insert: (...args) => this.step(call, builder, 'insert', args),
      update: (...args) => this.step(call, builder, 'update', args),
      upsert: (...args) => this.step(call, builder, 'upsert', args),
    };
  }

  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<PostgrestResponse> {
    const call: FakeCall = { kind: 'rpc', target: fn, args, ops: [] };
    this.calls.push(call);
    return this.resolve(call);
  }

  /** The most recent call to `target`, for compact assertions. */
  last(target: string): FakeCall | undefined {
    return [...this.calls].reverse().find((c) => c.target === target);
  }

  private resolve(call: FakeCall): Promise<PostgrestResponse> {
    return Promise.resolve().then(() => {
      const response = this.respond(call);
      return { data: response.data ?? null, error: response.error ?? null };
    });
  }

  private step(
    call: FakeCall,
    builder: FilterBuilderLike,
    op: string,
    args: readonly unknown[],
  ): FilterBuilderLike {
    call.ops.push({ op, args });
    return builder;
  }

  private builder(call: FakeCall): FilterBuilderLike {
    const builder: FilterBuilderLike = {
      select: (...args) => this.step(call, builder, 'select', args),
      eq: (...args) => this.step(call, builder, 'eq', args),
      in: (...args) => this.step(call, builder, 'in', args),
      is: (...args) => this.step(call, builder, 'is', args),
      or: (...args) => this.step(call, builder, 'or', args),
      gte: (...args) => this.step(call, builder, 'gte', args),
      lte: (...args) => this.step(call, builder, 'lte', args),
      order: (...args) => this.step(call, builder, 'order', args),
      limit: (...args) => this.step(call, builder, 'limit', args),
      maybeSingle: () => {
        call.ops.push({ op: 'maybeSingle', args: [] });
        return this.resolve(call);
      },
      single: () => {
        call.ops.push({ op: 'single', args: [] });
        return this.resolve(call);
      },
      then: (onFulfilled, onRejected) => this.resolve(call).then(onFulfilled, onRejected),
    };
    return builder;
  }
}
