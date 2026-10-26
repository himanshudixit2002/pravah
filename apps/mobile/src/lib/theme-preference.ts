import { isThemePreference, type ThemePreference } from '@pravah/ui-native';
import { type KeyValueStorage } from './key-value-storage';
import { STORAGE_KEYS } from './storage-keys';

/** Light, dark or system, as chosen in settings; system when never chosen. */
export async function readThemePreference(storage: KeyValueStorage): Promise<ThemePreference> {
  const stored = await storage.getItem(STORAGE_KEYS.theme);
  return isThemePreference(stored) ? stored : 'system';
}

export function storeThemePreference(
  storage: KeyValueStorage,
  preference: ThemePreference,
): Promise<void> {
  return storage.setItem(STORAGE_KEYS.theme, preference);
}
