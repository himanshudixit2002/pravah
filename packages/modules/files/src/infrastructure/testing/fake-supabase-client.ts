import { type SupabaseClient } from '@supabase/supabase-js';
import { type Clock } from '@pravah/kernel';
import { FakeQuery, FakeTable, type Row, type RpcHandler } from './fake-postgrest';
import { FakeStorage } from './fake-storage';
import { type PostgrestResult, type SupabaseErrorLike } from '../supabase-errors';

export { FakeTable, type FakeTableOptions, type Row, type RpcHandler } from './fake-postgrest';
export {
  FakeStorage,
  FakeStorageBucket,
  type FakeObject,
  type SignUploadGuard,
  type StorageError,
} from './fake-storage';

export interface FakeSupabase {
  readonly client: SupabaseClient;
  readonly tables: Map<string, FakeTable>;
  readonly storage: FakeStorage;
  readonly rpcs: Map<string, RpcHandler>;
}

/** Column defaults of `public.files` so fake rows look like what PostgREST returns. */
export const FILES_TABLE_DEFAULTS: Row = {
  organization_id: null,
  owner_user_id: null,
  file_name: null,
  width: null,
  height: null,
  checksum: null,
  created_by: null,
  updated_by: null,
  deleted_at: null,
};

/** A `files` table with the unique constraints and defaults of the migration. */
export function createFakeFilesTable(
  clock: Clock,
  check?: (row: Row) => SupabaseErrorLike | null,
): FakeTable {
  return new FakeTable(clock, {
    unique: ['id', 'path'],
    defaults: FILES_TABLE_DEFAULTS,
    ...(check === undefined ? {} : { check }),
  });
}

/**
 * Builds a structural stand-in and casts it once; the adapters only ever call the members implemented
 * here, and a call outside that slice fails loudly in the test rather than silently.
 */
export function createFakeSupabase(tables: Record<string, FakeTable>): FakeSupabase {
  const tableMap = new Map(Object.entries(tables));
  const storage = new FakeStorage();
  const rpcs = new Map<string, RpcHandler>();
  const client = {
    from(table: string): FakeQuery {
      const found = tableMap.get(table);
      if (found === undefined) throw new Error(`fake table missing: ${table}`);
      return new FakeQuery(found);
    },
    rpc(fn: string, args: Record<string, unknown> = {}): PromiseLike<PostgrestResult> {
      const handler = rpcs.get(fn);
      return Promise.resolve(
        handler === undefined
          ? { data: null, error: { message: `function ${fn} does not exist`, code: '42883' } }
          : handler(args),
      );
    },
    storage,
  };
  return { client: client as unknown as SupabaseClient, tables: tableMap, storage, rpcs };
}

/** A query that accepts any chain and resolves to the given error, for adapter error-path tests. */
export class FailingQuery implements PromiseLike<PostgrestResult> {
  constructor(private readonly error: SupabaseErrorLike) {}

  select(): this {
    return this;
  }

  insert(): this {
    return this;
  }

  update(): this {
    return this;
  }

  delete(): this {
    return this;
  }

  eq(): this {
    return this;
  }

  neq(): this {
    return this;
  }

  lte(): this {
    return this;
  }

  in(): this {
    return this;
  }

  or(): this {
    return this;
  }

  order(): this {
    return this;
  }

  limit(): this {
    return this;
  }

  maybeSingle(): this {
    return this;
  }

  then<R1 = PostgrestResult, R2 = never>(
    onFulfilled?: ((value: PostgrestResult) => R1 | PromiseLike<R1>) | null,
    onRejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    return Promise.resolve({ data: null, error: this.error }).then(onFulfilled, onRejected);
  }
}

/** Every table query and RPC fails with `error`. */
export function createFailingSupabase(error: SupabaseErrorLike): SupabaseClient {
  const client = {
    from: () => new FailingQuery(error),
    rpc: () => Promise.resolve({ data: null, error }),
    storage: new FakeStorage(),
  };
  return client as unknown as SupabaseClient;
}
