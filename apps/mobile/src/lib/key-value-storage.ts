import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Port for small, non-secret persisted values (cache snapshots, preferences). AsyncStorage in the
 * app, an in-memory map in tests. Secrets never go here: sessions use SecureStore.
 */
export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export const asyncKeyValueStorage: KeyValueStorage = {
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
  removeItem: (key) => AsyncStorage.removeItem(key),
};

/** Deterministic storage for tests and previews. */
export class InMemoryKeyValueStorage implements KeyValueStorage {
  private readonly items = new Map<string, string>();

  getItem(key: string): Promise<string | null> {
    return Promise.resolve(this.items.get(key) ?? null);
  }

  setItem(key: string, value: string): Promise<void> {
    this.items.set(key, value);
    return Promise.resolve();
  }

  removeItem(key: string): Promise<void> {
    this.items.delete(key);
    return Promise.resolve();
  }

  keys(): readonly string[] {
    return [...this.items.keys()];
  }
}

/** Reads a JSON value, treating missing or corrupt entries as absent (and removing corrupt ones). */
export async function readJson(storage: KeyValueStorage, key: string): Promise<unknown> {
  const raw = await storage.getItem(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    await storage.removeItem(key);
    return null;
  }
}

export function writeJson(storage: KeyValueStorage, key: string, value: unknown): Promise<void> {
  return storage.setItem(key, JSON.stringify(value));
}
