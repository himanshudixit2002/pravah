import { type SessionStorageAdapter } from '@pravah/identity-access';
import { createClient, processLock, type SupabaseClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { AppState, type AppStateStatus } from 'react-native';
import { SecureStoreSessionStorage, type SecureKeyValueStore } from './secure-session-storage';

/**
 * expo-secure-store with "after first unlock" accessibility, so a token refresh that runs while
 * the phone is locked (background fetch, notification tap) can still read the session.
 */
const expoSecureStore: SecureKeyValueStore = {
  getItemAsync: (key) =>
    SecureStore.getItemAsync(key, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }),
  setItemAsync: (key, value) =>
    SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }),
  deleteItemAsync: (key) =>
    SecureStore.deleteItemAsync(key, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }),
};

export function createSecureSessionStorage(): SessionStorageAdapter {
  return new SecureStoreSessionStorage(expoSecureStore);
}

export interface SupabaseClientOptions {
  readonly url: string;
  readonly anonKey: string;
  readonly storage: SessionStorageAdapter;
}

/**
 * The one supabase-js client of the app: user session in SecureStore, RLS on every request.
 * `detectSessionInUrl` is off because native deep links are handled by the router, and the
 * process lock serialises refreshes the way the browser lock does on web.
 */
export function createSupabaseClient(options: SupabaseClientOptions): SupabaseClient {
  // Without generated database types supabase-js infers `any` schema parameters; the bridge
  // through `unknown` pins the client to the untyped `SupabaseClient` every module adapter takes.
  const client: unknown = createClient(options.url, options.anonKey, {
    auth: {
      storage: options.storage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      lock: processLock,
    },
  });
  return client as SupabaseClient;
}

/** What `bindAuthAutoRefresh` needs from supabase-js and from React Native's AppState. */
export interface AutoRefreshAuth {
  startAutoRefresh(): Promise<void>;
  stopAutoRefresh(): Promise<void>;
}

export interface AppStateSource {
  /** React Native types this loosely (null before the first native event). */
  readonly currentState: string | null | undefined;
  addEventListener(type: 'change', listener: (state: AppStateStatus) => void): { remove(): void };
}

/**
 * React Native has no visibility events, so supabase-js cannot pause its refresh timer by itself:
 * refresh only while the app is in the foreground (Supabase's documented pattern for RN).
 * Returns the unsubscribe function.
 */
export function bindAuthAutoRefresh(
  auth: AutoRefreshAuth,
  appState: AppStateSource = AppState,
): () => void {
  const apply = (state: string | null | undefined) => {
    void (state === 'active' ? auth.startAutoRefresh() : auth.stopAutoRefresh());
  };
  apply(appState.currentState);
  const subscription = appState.addEventListener('change', apply);
  return () => {
    subscription.remove();
    void auth.stopAutoRefresh();
  };
}
