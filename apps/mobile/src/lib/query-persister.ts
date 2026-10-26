import {
  defaultShouldDehydrateQuery,
  dehydrate,
  hydrate,
  type DehydratedState,
  type Query,
  type QueryClient,
} from '@tanstack/react-query';
import { type Logger } from '@pravah/kernel';
import { readJson, type KeyValueStorage } from './key-value-storage';

/**
 * Persists the TanStack Query cache to AsyncStorage so reads survive restarts and work offline.
 * A small stand-in for `@tanstack/react-query-persist-client` + `query-async-storage-persister`,
 * which are not installed (see NEEDS.md); the envelope format mirrors theirs (buster + timestamp).
 */

/** Persisted snapshots older than this are discarded on restore; `gcTime` must be at least as long. */
export const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const WRITE_THROTTLE_MS = 1000;

export interface PersistedCache {
  readonly buster: string;
  readonly timestamp: number;
  readonly state: DehydratedState;
}

export interface QueryPersisterOptions {
  readonly storage: KeyValueStorage;
  readonly key: string;
  /** Changes when the cached shapes may change (app version); a mismatch discards the snapshot. */
  readonly buster: string;
  readonly logger: Logger;
  readonly maxAgeMs?: number;
  readonly throttleMs?: number;
  readonly now?: () => number;
}

/** True for plain JSON (objects, arrays, strings, finite numbers, booleans, null). */
export function isJsonValue(value: unknown, depth = 0): boolean {
  if (depth > 64) return false;
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((item) => isJsonValue(item, depth + 1));
  if (typeof value !== 'object') return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  return Object.values(value).every((item) => isJsonValue(item, depth + 1));
}

/**
 * Successful queries are persisted unless they opt out (`meta.persist === false`) or hold data
 * that JSON would mangle (class instances, bigint, dates): restoring those would hand screens a
 * different shape than the query function returns. Use cases return contract DTOs, which are JSON.
 */
export function shouldPersistQuery(query: Query): boolean {
  if (!defaultShouldDehydrateQuery(query)) return false;
  if (query.meta?.persist === false) return false;
  return isJsonValue(query.state.data);
}

function isPersistedCache(value: unknown): value is PersistedCache {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<PersistedCache>;
  return (
    typeof candidate.buster === 'string' &&
    typeof candidate.timestamp === 'number' &&
    typeof candidate.state === 'object' &&
    candidate.state !== null &&
    Array.isArray(candidate.state.queries)
  );
}

export type RestoreOutcome = 'restored' | 'empty' | 'discarded';

/** Loads the snapshot into the client; stale, foreign or corrupt snapshots are removed instead. */
export async function restoreQueryCache(
  client: QueryClient,
  options: QueryPersisterOptions,
): Promise<RestoreOutcome> {
  const now = options.now ?? Date.now;
  try {
    const stored = await readJson(options.storage, options.key);
    if (stored === null) return 'empty';
    const fresh =
      isPersistedCache(stored) &&
      stored.buster === options.buster &&
      now() - stored.timestamp <= (options.maxAgeMs ?? CACHE_MAX_AGE_MS);
    if (!fresh) {
      await options.storage.removeItem(options.key);
      return 'discarded';
    }
    hydrate(client, stored.state);
    return 'restored';
  } catch (error) {
    options.logger.warn('query cache restore failed', { error: String(error) });
    await options.storage.removeItem(options.key);
    return 'discarded';
  }
}

/**
 * Writes the cache after changes, at most once per `throttleMs`. Returns a function that stops
 * persisting (pending writes are flushed first, so sign-out can clear storage afterwards).
 */
export function persistQueryCache(
  client: QueryClient,
  options: QueryPersisterOptions,
): () => Promise<void> {
  const now = options.now ?? Date.now;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const write = async () => {
    timer = null;
    if (stopped) return;
    const envelope: PersistedCache = {
      buster: options.buster,
      timestamp: now(),
      state: dehydrate(client, { shouldDehydrateQuery: shouldPersistQuery }),
    };
    try {
      await options.storage.setItem(options.key, JSON.stringify(envelope));
    } catch (error) {
      options.logger.warn('query cache persist failed', { error: String(error) });
    }
  };

  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (stopped || timer !== null) return;
    if (event.type !== 'added' && event.type !== 'removed' && event.type !== 'updated') return;
    timer = setTimeout(() => void write(), options.throttleMs ?? WRITE_THROTTLE_MS);
  });

  return async () => {
    unsubscribe();
    if (timer !== null) {
      clearTimeout(timer);
      await write();
    }
    stopped = true;
  };
}
