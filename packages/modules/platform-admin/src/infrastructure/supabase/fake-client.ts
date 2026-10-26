import {
  type PlatformAdminClientLike,
  type PlatformAdminFilterBuilder,
  type PostgrestErrorLike,
} from './client';

export interface RecordedCall {
  readonly kind: 'from' | 'rpc';
  readonly target: string;
  readonly args: Record<string, unknown> | undefined;
  readonly ops: { readonly op: string; readonly args: readonly unknown[] }[];
}

export interface ScriptedResponse {
  readonly data?: unknown;
  readonly error?: PostgrestErrorLike | null;
}

/**
 * A scripted stand-in for supabase-js used by the adapter tests: it records every call (table or
 * RPC, arguments and chained filters) and answers from a script. It is a plain
 * `PlatformAdminClientLike`, so adapters accept it without a cast.
 */
export class ScriptedPlatformAdminClient implements PlatformAdminClientLike {
  readonly calls: RecordedCall[] = [];

  constructor(private readonly respond: (call: RecordedCall) => ScriptedResponse) {}

  private builder(call: RecordedCall): PlatformAdminFilterBuilder {
    const step =
      (op: string) =>
      (...args: unknown[]): PlatformAdminFilterBuilder => {
        call.ops.push({ op, args });
        return chain;
      };
    const chain: PlatformAdminFilterBuilder = {
      select: step('select'),
      eq: step('eq'),
      order: step('order'),
      then: (onFulfilled, onRejected) =>
        Promise.resolve(this.respond(call)).then(onFulfilled, onRejected),
    };
    return chain;
  }

  from(table: string) {
    const call: RecordedCall = { kind: 'from', target: table, args: undefined, ops: [] };
    this.calls.push(call);
    return { select: (columns?: string) => this.builder(call).select(columns) };
  }

  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<unknown> {
    const call: RecordedCall = { kind: 'rpc', target: fn, args, ops: [] };
    this.calls.push(call);
    return this.builder(call);
  }

  /** The arguments of the last call to `fn`. */
  argsOf(fn: string): Record<string, unknown> | undefined {
    return [...this.calls].reverse().find((c) => c.target === fn)?.args;
  }
}
