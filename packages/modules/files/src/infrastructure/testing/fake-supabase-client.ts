import { type Clock } from '@pravah/kernel';
import { FakeQuery, FakeTable, type Row, type RpcHandler } from './fake-postgrest';
import { FakeStorage } from './fake-storage';
import { type FilesDbClientLike, type FilesStorageClientLike } from '../supabase-client';
import { type PostgrestResult, type SupabaseErrorLike } from '../supabase-errors';

export { FakeTable, type FakeTableOptions, type Row, type RpcHandler } from './fake-postgrest';
export {
  FakeStorage,
  FakeStorageBucket,
  type FakeObject,
  type SignUploadGuard,
} from './fake-storage';

/**
 * Structural stand-in for a supabase-js client: the rows half (`from`, `rpc`) and the storage half. It
 * implements the adapters' narrow client interfaces directly, so it is passed without any cast; a call
 * outside that slice fails loudly in the test rather than silently.
 */
export interface FakeSupabaseClient extends FilesDbClientLike, FilesStorageClientLike {
  readonly storage: FakeStorage;
}

export interface FakeSupabase {
  readonly client: FakeSupabaseClient;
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

/** Columns a client's update may never change (identity, location, type and content facts). */
const API_FIXED_COLUMNS = [
  'id',
  'organization_id',
  'owner_user_id',
  'bucket',
  'path',
  'content_type',
  'visibility',
  'purpose',
  'created_at',
  'created_by',
  'size_bytes',
  'width',
  'height',
  'checksum',
  'file_name',
] as const;

/**
 * The client-facing half of `app.files_before_write`: an update through the API may attach the file and
 * soft-delete it, nothing else. Confirming an upload is `files_finalize`'s job (its stand-in writes
 * around this guard, as the security definer function does).
 */
export function filesApiWriteGuard(before: Row, after: Row): SupabaseErrorLike | null {
  if (API_FIXED_COLUMNS.some((column) => before[column] !== after[column])) {
    return { message: 'VALIDATION_FAILED: only owner and status may change', code: '23514' };
  }
  const from = String(before.status);
  const to = String(after.status);
  if (from !== to && (to !== 'deleted' || from === 'deleted')) {
    return { message: `INVALID_STATE_TRANSITION: ${from} -> ${to}`, code: '23514' };
  }
  return null;
}

/** A `files` table with the unique constraints, defaults and write guard of the migration. */
export function createFakeFilesTable(
  clock: Clock,
  check?: (row: Row) => SupabaseErrorLike | null,
): FakeTable {
  return new FakeTable(clock, {
    unique: ['id', 'path'],
    defaults: FILES_TABLE_DEFAULTS,
    guardUpdate: filesApiWriteGuard,
    ...(check === undefined ? {} : { check }),
  });
}

/** A fake client over the given tables, with an empty storage and no RPCs registered. */
export function createFakeSupabase(tables: Record<string, FakeTable>): FakeSupabase {
  const tableMap = new Map(Object.entries(tables));
  const storage = new FakeStorage();
  const rpcs = new Map<string, RpcHandler>();
  const client: FakeSupabaseClient = {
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
  return { client, tables: tableMap, storage, rpcs };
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
export function createFailingSupabase(error: SupabaseErrorLike): FakeSupabaseClient {
  return {
    from: () => new FailingQuery(error),
    rpc: () => Promise.resolve({ data: null, error }),
    storage: new FakeStorage(),
  };
}
