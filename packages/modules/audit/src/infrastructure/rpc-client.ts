import { type SupabaseClient } from '@supabase/supabase-js';

export interface RpcFailure {
  readonly message: string;
  readonly code?: string | null | undefined;
  readonly details?: string | null | undefined;
  readonly hint?: string | null | undefined;
}

export interface RpcResponse {
  readonly data: unknown;
  readonly error: RpcFailure | null;
}

/**
 * The slice of supabase-js the adapters use. Every write and every read goes through a SQL
 * function, so one method is enough; tests substitute an in-process fake.
 */
export interface RpcClient {
  rpc(fn: string, args?: Readonly<Record<string, unknown>>): PromiseLike<RpcResponse>;
}

export function rpcClientFrom(supabase: SupabaseClient): RpcClient {
  return {
    rpc: (fn, args) => supabase.rpc(fn, args),
  };
}
