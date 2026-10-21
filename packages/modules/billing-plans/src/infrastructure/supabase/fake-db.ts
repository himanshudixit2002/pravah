import {
  type BillingDb,
  type DbError,
  type DbQuery,
  type DbResponse,
  type DbTable,
} from './client';

export interface RecordedCall {
  readonly kind: 'rpc' | 'select';
  readonly name: string;
  readonly args: Record<string, unknown>;
  readonly filters: readonly (readonly [string, unknown])[];
  readonly order: readonly string[];
  readonly limit: number | null;
  readonly single: boolean;
}

type Responder = (call: RecordedCall) => DbResponse;

/**
 * A scripted stand-in for supabase-js used by the adapter tests: records every call and answers
 * from canned rows, so mapping, argument building and error mapping are tested without a database.
 */
export class FakeBillingDb implements BillingDb {
  readonly calls: RecordedCall[] = [];
  private readonly responders = new Map<string, Responder>();

  on(name: string, responder: Responder | DbResponse): this {
    this.responders.set(name, typeof responder === 'function' ? responder : () => responder);
    return this;
  }

  rpc(fn: string, args: Record<string, unknown> = {}): PromiseLike<DbResponse> {
    const call: RecordedCall = {
      kind: 'rpc',
      name: fn,
      args,
      filters: [],
      order: [],
      limit: null,
      single: false,
    };
    return Promise.resolve(this.answer(call));
  }

  from(table: string): DbTable {
    return {
      select: (columns: string) => this.query(table, columns),
    };
  }

  private query(table: string, columns: string): DbQuery {
    const state = {
      filters: [] as (readonly [string, unknown])[],
      order: [] as string[],
      limit: null as number | null,
    };
    const finish = (single: boolean): DbResponse =>
      this.answer({
        kind: 'select',
        name: table,
        args: { columns },
        filters: state.filters,
        order: state.order,
        limit: state.limit,
        single,
      });
    const query: DbQuery = {
      eq: (column, value) => {
        state.filters.push([column, value]);
        return query;
      },
      order: (column, options) => {
        state.order.push(`${column}:${options?.ascending === false ? 'desc' : 'asc'}`);
        return query;
      },
      limit: (count) => {
        state.limit = count;
        return query;
      },
      maybeSingle: () => Promise.resolve(finish(true)),
      then: (onfulfilled, onrejected) =>
        Promise.resolve(finish(false)).then(onfulfilled, onrejected),
    };
    return query;
  }

  private answer(call: RecordedCall): DbResponse {
    this.calls.push(call);
    const responder = this.responders.get(call.name);
    if (!responder) return { data: null, error: { message: `no responder for ${call.name}` } };
    return responder(call);
  }
}

export function dbError(message: string, code?: string): DbError {
  return code === undefined ? { message } : { message, code };
}
