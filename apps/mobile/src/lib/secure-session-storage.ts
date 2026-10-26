import { type SessionStorageAdapter } from '@pravah/identity-access';

/** The slice of expo-secure-store the adapter uses; injected so the chunking is unit-tested. */
export interface SecureKeyValueStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

/**
 * Keychain/Keystore entries are meant for small secrets and older platform versions reject large
 * values, while a Supabase session (tokens plus the user object) is often several kilobytes. Values
 * are therefore split across numbered entries with a count entry written last.
 */
export const SECURE_STORE_CHUNK_SIZE = 1800;
/** Upper bound on chunks (about 57 KB); anything larger is not a session and is refused. */
export const SECURE_STORE_MAX_CHUNKS = 32;

/** SecureStore keys allow only letters, digits, `.`, `-` and `_`. */
export function toSecureStoreKey(key: string): string {
  return key.replace(/[^\w.-]/g, '_');
}

function countKey(base: string): string {
  return `${base}.chunks`;
}

function chunkKey(base: string, index: number): string {
  return `${base}.${index}`;
}

export function splitIntoChunks(value: string, size: number): string[] {
  if (value.length === 0) return [''];
  const chunks: string[] = [];
  for (let offset = 0; offset < value.length; offset += size) {
    chunks.push(value.slice(offset, offset + size));
  }
  return chunks;
}

/**
 * The identity-access `SessionStorageAdapter` over SecureStore: supabase-js persists the session
 * through it, so tokens never touch AsyncStorage (ADR-0013).
 */
export class SecureStoreSessionStorage implements SessionStorageAdapter {
  constructor(
    private readonly store: SecureKeyValueStore,
    private readonly chunkSize: number = SECURE_STORE_CHUNK_SIZE,
  ) {}

  async getItem(key: string): Promise<string | null> {
    const base = toSecureStoreKey(key);
    const count = await this.readCount(base);
    if (count === null) return null;
    const parts = await Promise.all(
      Array.from({ length: count }, (_, index) => this.store.getItemAsync(chunkKey(base, index))),
    );
    if (parts.some((part) => part === null)) {
      // A write was interrupted: a partial session is worse than none, so start signed out.
      await this.removeItem(key);
      return null;
    }
    return parts.join('');
  }

  async setItem(key: string, value: string): Promise<void> {
    const base = toSecureStoreKey(key);
    const chunks = splitIntoChunks(value, this.chunkSize);
    if (chunks.length > SECURE_STORE_MAX_CHUNKS) {
      throw new Error(`Value for "${key}" is too large for secure storage`);
    }
    const previous = (await this.readCount(base)) ?? 0;
    await Promise.all(
      chunks.map((chunk, index) => this.store.setItemAsync(chunkKey(base, index), chunk)),
    );
    // The count goes last so a reader never sees a count that points at missing chunks.
    await this.store.setItemAsync(countKey(base), String(chunks.length));
    await this.deleteChunks(base, chunks.length, previous);
  }

  async removeItem(key: string): Promise<void> {
    const base = toSecureStoreKey(key);
    const count = (await this.readCount(base)) ?? SECURE_STORE_MAX_CHUNKS;
    await this.store.deleteItemAsync(countKey(base));
    await this.deleteChunks(base, 0, count);
  }

  private async readCount(base: string): Promise<number | null> {
    const raw = await this.store.getItemAsync(countKey(base));
    if (raw === null) return null;
    const count = Number(raw);
    return Number.isInteger(count) && count >= 1 && count <= SECURE_STORE_MAX_CHUNKS ? count : null;
  }

  private async deleteChunks(base: string, from: number, to: number): Promise<void> {
    const indexes = Array.from({ length: Math.max(0, to - from) }, (_, offset) => from + offset);
    await Promise.all(indexes.map((index) => this.store.deleteItemAsync(chunkKey(base, index))));
  }
}
