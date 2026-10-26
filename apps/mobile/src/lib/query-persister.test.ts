import { MemoryLogger } from '@pravah/kernel';
import { QueryClient } from '@tanstack/react-query';
import { InMemoryKeyValueStorage } from './key-value-storage';
import {
  CACHE_MAX_AGE_MS,
  isJsonValue,
  persistQueryCache,
  restoreQueryCache,
  type QueryPersisterOptions,
} from './query-persister';

const KEY = 'test.query-cache';

function setup(now = 1_000_000) {
  const storage = new InMemoryKeyValueStorage();
  const options: QueryPersisterOptions = {
    storage,
    key: KEY,
    buster: '1.0.0:1',
    logger: new MemoryLogger(),
    throttleMs: 10,
    now: () => now,
  };
  return { storage, options };
}

describe('query cache persistence', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('persists successful JSON queries and restores them into a fresh client', async () => {
    const { storage, options } = setup();
    const client = new QueryClient();
    const stop = persistQueryCache(client, options);
    await client.prefetchQuery({
      queryKey: ['organizations', 'mine', 'u1'],
      queryFn: () => Promise.resolve([{ slug: 'chai-point' }]),
    });
    await client.prefetchQuery({
      queryKey: ['secret'],
      queryFn: () => Promise.resolve({ token: 'x' }),
      meta: { persist: false },
    });
    await client.prefetchQuery({
      queryKey: ['class-instance'],
      queryFn: () => Promise.resolve(new Date(0)),
    });
    await jest.advanceTimersByTimeAsync(20);
    await stop();

    const restored = new QueryClient();
    expect(await restoreQueryCache(restored, options)).toBe('restored');
    expect(restored.getQueryData(['organizations', 'mine', 'u1'])).toEqual([
      { slug: 'chai-point' },
    ]);
    expect(restored.getQueryData(['secret'])).toBeUndefined();
    expect(restored.getQueryData(['class-instance'])).toBeUndefined();
    expect(await storage.getItem(KEY)).not.toBeNull();
  });

  it('flushes a pending write when persistence stops', async () => {
    const { storage, options } = setup();
    const client = new QueryClient();
    const stop = persistQueryCache(client, { ...options, throttleMs: 10_000 });
    client.setQueryData(['k'], 1);

    await stop();

    expect(await storage.getItem(KEY)).toContain('"buster":"1.0.0:1"');
  });

  it('discards snapshots from another app version, older than a day, or corrupt', async () => {
    const { storage, options } = setup();
    await storage.setItem(
      KEY,
      JSON.stringify({
        buster: 'old',
        timestamp: 1_000_000,
        state: { queries: [], mutations: [] },
      }),
    );
    expect(await restoreQueryCache(new QueryClient(), options)).toBe('discarded');
    expect(await storage.getItem(KEY)).toBeNull();

    await storage.setItem(
      KEY,
      JSON.stringify({
        buster: '1.0.0:1',
        timestamp: 1_000_000 - CACHE_MAX_AGE_MS - 1,
        state: { queries: [], mutations: [] },
      }),
    );
    expect(await restoreQueryCache(new QueryClient(), options)).toBe('discarded');

    await storage.setItem(KEY, '{not json');
    expect(await restoreQueryCache(new QueryClient(), options)).toBe('empty');
    expect(await restoreQueryCache(new QueryClient(), options)).toBe('empty');
  });
});

describe('isJsonValue', () => {
  it('accepts plain JSON and rejects what JSON would change', () => {
    expect(isJsonValue({ a: [1, 'b', null, true, { c: 2 }] })).toBe(true);
    expect(isJsonValue(Object.create(null))).toBe(true);
    expect(isJsonValue(10n)).toBe(false);
    expect(isJsonValue(new Date())).toBe(false);
    expect(isJsonValue({ value: Number.NaN })).toBe(false);
    expect(isJsonValue({ fn: () => 1 })).toBe(false);
    expect(isJsonValue(new Map())).toBe(false);
  });
});
