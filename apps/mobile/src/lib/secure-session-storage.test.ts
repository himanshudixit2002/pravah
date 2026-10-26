import {
  SECURE_STORE_MAX_CHUNKS,
  SecureStoreSessionStorage,
  splitIntoChunks,
  toSecureStoreKey,
  type SecureKeyValueStore,
} from './secure-session-storage';

class FakeSecureStore implements SecureKeyValueStore {
  readonly items = new Map<string, string>();

  getItemAsync(key: string) {
    return Promise.resolve(this.items.get(key) ?? null);
  }

  setItemAsync(key: string, value: string) {
    if (!/^[\w.-]+$/.test(key)) throw new Error(`invalid key ${key}`);
    this.items.set(key, value);
    return Promise.resolve();
  }

  deleteItemAsync(key: string) {
    this.items.delete(key);
    return Promise.resolve();
  }
}

const KEY = 'sb-127-auth-token';

describe('SecureStoreSessionStorage', () => {
  it('round-trips a session larger than one keychain entry', async () => {
    const store = new FakeSecureStore();
    const storage = new SecureStoreSessionStorage(store, 10);
    const session = JSON.stringify({ access_token: 'a'.repeat(35), user: { id: 'u1' } });

    await storage.setItem(KEY, session);

    expect(await storage.getItem(KEY)).toBe(session);
    expect(store.items.get(`${KEY}.chunks`)).toBe(String(Math.ceil(session.length / 10)));
  });

  it('removes chunks left over from a longer previous value', async () => {
    const store = new FakeSecureStore();
    const storage = new SecureStoreSessionStorage(store, 4);
    await storage.setItem(KEY, 'abcdefghijkl');

    await storage.setItem(KEY, 'xyz');

    expect(await storage.getItem(KEY)).toBe('xyz');
    expect([...store.items.keys()].sort()).toEqual([`${KEY}.0`, `${KEY}.chunks`]);
  });

  it('treats an interrupted write as signed out and clears it', async () => {
    const store = new FakeSecureStore();
    const storage = new SecureStoreSessionStorage(store, 4);
    await storage.setItem(KEY, 'abcdefgh');
    store.items.delete(`${KEY}.1`);

    expect(await storage.getItem(KEY)).toBeNull();
    expect(store.items.size).toBe(0);
  });

  it('returns null for missing keys and clears everything on remove', async () => {
    const store = new FakeSecureStore();
    const storage = new SecureStoreSessionStorage(store, 4);
    expect(await storage.getItem(KEY)).toBeNull();

    await storage.setItem(KEY, 'abcdefgh');
    await storage.removeItem(KEY);

    expect(store.items.size).toBe(0);
  });

  it('refuses values beyond the chunk budget', async () => {
    const storage = new SecureStoreSessionStorage(new FakeSecureStore(), 1);

    await expect(storage.setItem(KEY, 'x'.repeat(SECURE_STORE_MAX_CHUNKS + 1))).rejects.toThrow(
      /too large/,
    );
  });

  it('maps keys onto the characters SecureStore accepts', async () => {
    const store = new FakeSecureStore();
    const storage = new SecureStoreSessionStorage(store);

    await storage.setItem('sb:my project/auth', 'v');

    expect(toSecureStoreKey('sb:my project/auth')).toBe('sb_my_project_auth');
    expect(await storage.getItem('sb:my project/auth')).toBe('v');
  });
});

describe('splitIntoChunks', () => {
  it('splits by size and keeps an empty value as one chunk', () => {
    expect(splitIntoChunks('abcde', 2)).toEqual(['ab', 'cd', 'e']);
    expect(splitIntoChunks('', 2)).toEqual(['']);
  });
});
