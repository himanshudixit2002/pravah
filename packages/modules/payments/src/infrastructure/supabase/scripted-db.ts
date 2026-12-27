import { type DbFilter, type DbResponse, type DbTable, type PaymentsDb } from './client';

export interface RecordedCall {
  readonly kind: 'rpc' | 'select';
  readonly name: string;
  readonly args: Record<string, unknown>;
  readonly filters: readonly (readonly [string, unknown])[];
}

type Reply = DbResponse | ((args: Record<string, unknown>) => DbResponse);

/**
 * A scripted stand-in for supabase-js in the adapter tests: each RPC or table answers what the test
 * scripted, and every call is recorded so argument mapping can be asserted. The SQL itself is
 * covered by pgTAP; these tests cover what the adapters send and how they read the answers.
 */
export class ScriptedPaymentsDb implements PaymentsDb {
  readonly calls: RecordedCall[] = [];
  private readonly rpcReplies = new Map<string, Reply>();
  private readonly tableReplies = new Map<string, Reply>();

  onRpc(fn: string, reply: Reply): this {
    this.rpcReplies.set(fn, reply);
    return this;
  }

  onTable(table: string, reply: Reply): this {
    this.tableReplies.set(table, reply);
    return this;
  }

  rpc(fn: string, args: Record<string, unknown> = {}): PromiseLike<DbResponse> {
    this.calls.push({ kind: 'rpc', name: fn, args, filters: [] });
    return Promise.resolve(this.answer(this.rpcReplies.get(fn), args, fn));
  }

  from(table: string): DbTable {
    const filters: [string, unknown][] = [];
    const resolve = (): DbResponse => {
      this.calls.push({ kind: 'select', name: table, args: {}, filters });
      return this.answer(this.tableReplies.get(table), Object.fromEntries(filters), table);
    };
    const filter: DbFilter = {
      eq: (column, value) => {
        filters.push([column, value]);
        return filter;
      },
      order: (column, options) => {
        filters.push([`order:${column}`, options?.ascending ?? true]);
        return filter;
      },
      limit: (count) => {
        filters.push(['limit', count]);
        return filter;
      },
      maybeSingle: () => Promise.resolve(resolve()),
      then: (onfulfilled, onrejected) => Promise.resolve(resolve()).then(onfulfilled, onrejected),
    };
    return { select: () => filter };
  }

  last(name: string): RecordedCall | undefined {
    return [...this.calls].reverse().find((c) => c.name === name);
  }

  private answer(
    reply: Reply | undefined,
    args: Record<string, unknown>,
    name: string,
  ): DbResponse {
    if (reply === undefined) return { data: null, error: { message: `no script for ${name}` } };
    return typeof reply === 'function' ? reply(args) : reply;
  }
}
