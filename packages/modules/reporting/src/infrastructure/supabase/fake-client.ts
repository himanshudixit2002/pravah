import {
  type FilterBuilderLike,
  type PostgrestResponse,
  type QueryBuilderLike,
  type SupabaseClientLike,
} from './client';

/** One recorded call: a table chain (`from`) or a function call (`rpc`). */
export interface RecordedCall {
  readonly kind: 'from' | 'rpc';
  readonly target: string;
  readonly args: Record<string, unknown> | undefined;
  readonly steps: { readonly op: string; readonly args: readonly unknown[] }[];
}

export type Responder = (call: RecordedCall) => PostgrestResponse;

/**
 * A scripted stand-in for the slice of supabase-js the adapters use: records every chained call
 * so tests can assert the exact query, and lets a responder decide what comes back.
 */
export class FakeSupabaseClient implements SupabaseClientLike {
  readonly calls: RecordedCall[] = [];

  constructor(private responder: Responder = () => ({ data: null, error: null })) {}

  respond(responder: Responder): this {
    this.responder = responder;
    return this;
  }

  from(table: string): QueryBuilderLike {
    const call: RecordedCall = { kind: 'from', target: table, args: undefined, steps: [] };
    this.calls.push(call);
    const builder = this.builder(call);
    const start =
      (op: string) =>
      (...args: unknown[]) => {
        call.steps.push({ op, args });
        return builder;
      };
    return {
      select: start('select'),
      insert: start('insert'),
      update: start('update'),
      delete: start('delete'),
    };
  }

  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<PostgrestResponse> {
    const call: RecordedCall = { kind: 'rpc', target: fn, args, steps: [] };
    this.calls.push(call);
    return Promise.resolve(this.responder(call));
  }

  last(): RecordedCall | undefined {
    return this.calls.at(-1);
  }

  private builder(call: RecordedCall): FilterBuilderLike {
    const resolve = (): PostgrestResponse => this.responder(call);
    const chain =
      (op: string) =>
      (...args: unknown[]) => {
        call.steps.push({ op, args });
        return builder;
      };
    const builder: FilterBuilderLike = {
      select: chain('select'),
      eq: chain('eq'),
      in: chain('in'),
      gte: chain('gte'),
      lte: chain('lte'),
      order: chain('order'),
      limit: chain('limit'),
      maybeSingle: () => {
        call.steps.push({ op: 'maybeSingle', args: [] });
        return Promise.resolve(resolve());
      },
      then: (onFulfilled, onRejected) => Promise.resolve(resolve()).then(onFulfilled, onRejected),
    };
    return builder;
  }
}
