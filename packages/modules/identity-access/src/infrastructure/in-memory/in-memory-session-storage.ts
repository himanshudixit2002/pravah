import { type SessionStorageAdapter } from '../../domain/ports';

/** Tests and the demo client. The apps provide cookie (web) and SecureStore (mobile) adapters. */
export class InMemorySessionStorage implements SessionStorageAdapter {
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
