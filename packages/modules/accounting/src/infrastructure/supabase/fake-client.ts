import { type SupabaseClient } from '@supabase/supabase-js';

export interface FakeCall {
  readonly kind: 'from' | 'rpc';
  readonly target: string;
  readonly args?: unknown;
  readonly ops: { op: string; args: unknown[] }[];
}

export interface FakeResponse {
  data?: unknown;
  error?: { message: string; code?: string; details?: string } | null;
}

const OPS = [
  'select',
  'eq',
  'is',
  'in',
  'or',
  'gte',
  'lte',
  'order',
  'limit',
  'maybeSingle',
  'single',
  'update',
  'insert',
  'upsert',
];

/**
 * Minimal thenable stand-in for PostgREST builders: records the chain, answers from a script. Lets
 * the adapter tests prove query building, row mapping and error mapping without a database; the
 * SQL functions themselves are covered by pgTAP.
 */
export function fakeClient(respond: (call: FakeCall) => FakeResponse): {
  client: SupabaseClient;
  calls: FakeCall[];
} {
  const calls: FakeCall[] = [];
  const builder = (call: FakeCall) => {
    const chain: Record<string, unknown> = {
      then(resolve: (value: FakeResponse) => unknown, reject?: (reason: unknown) => unknown) {
        return Promise.resolve()
          .then(() => respond(call))
          .then(resolve, reject);
      },
    };
    for (const op of OPS) {
      chain[op] = (...args: unknown[]) => {
        call.ops.push({ op, args });
        return chain;
      };
    }
    return chain;
  };
  const client = {
    from: (table: string) => {
      const call: FakeCall = { kind: 'from', target: table, ops: [] };
      calls.push(call);
      return builder(call);
    },
    rpc: (fn: string, args: unknown) => {
      const call: FakeCall = { kind: 'rpc', target: fn, args, ops: [] };
      calls.push(call);
      return builder(call);
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}
