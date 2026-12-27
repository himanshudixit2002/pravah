import {
  type SupabaseFilter,
  type SupabaseLike,
  type SupabaseResponse,
  type SupabaseTable,
} from './client';

export interface ScriptedCall {
  readonly kind: 'from' | 'rpc';
  readonly target: string;
  readonly args: Record<string, unknown> | null;
  readonly ops: { readonly op: string; readonly args: readonly unknown[] }[];
}

export type Script = (call: ScriptedCall) => Partial<SupabaseResponse>;

class ScriptedFilter implements SupabaseFilter, SupabaseTable {
  constructor(
    private readonly call: ScriptedCall,
    private readonly script: Script,
  ) {}

  private chain(op: string, args: readonly unknown[]): ScriptedFilter {
    this.call.ops.push({ op, args });
    return this;
  }

  select(columns?: string): SupabaseFilter {
    return this.chain('select', columns === undefined ? [] : [columns]);
  }

  eq(column: string, value: unknown): SupabaseFilter {
    return this.chain('eq', [column, value]);
  }

  neq(column: string, value: unknown): SupabaseFilter {
    return this.chain('neq', [column, value]);
  }

  in(column: string, values: readonly unknown[]): SupabaseFilter {
    return this.chain('in', [column, values]);
  }

  limit(count: number): SupabaseFilter {
    return this.chain('limit', [count]);
  }

  maybeSingle(): PromiseLike<SupabaseResponse> {
    this.call.ops.push({ op: 'maybeSingle', args: [] });
    return this.resolve();
  }

  then<R1 = SupabaseResponse, R2 = never>(
    onFulfilled?: ((value: SupabaseResponse) => R1 | PromiseLike<R1>) | null,
    onRejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    return this.resolve().then(onFulfilled, onRejected);
  }

  private resolve(): Promise<SupabaseResponse> {
    const answer = this.script(this.call);
    return Promise.resolve({ data: answer.data ?? null, error: answer.error ?? null });
  }
}

/**
 * A stand-in for supabase-js in adapter tests: records every table chain and RPC (with arguments)
 * and answers from a script, so tests check the exact calls and the row mapping without a database.
 */
export class ScriptedSupabase implements SupabaseLike {
  readonly calls: ScriptedCall[] = [];

  constructor(private readonly script: Script) {}

  from(table: string): SupabaseTable {
    const call: ScriptedCall = { kind: 'from', target: table, args: null, ops: [] };
    this.calls.push(call);
    return new ScriptedFilter(call, this.script);
  }

  rpc(fn: string, args: Record<string, unknown> = {}): PromiseLike<SupabaseResponse> {
    const call: ScriptedCall = { kind: 'rpc', target: fn, args, ops: [] };
    this.calls.push(call);
    const answer = this.script(call);
    return Promise.resolve({ data: answer.data ?? null, error: answer.error ?? null });
  }

  last(): ScriptedCall | undefined {
    return this.calls[this.calls.length - 1];
  }
}
