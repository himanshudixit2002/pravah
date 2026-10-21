import type { ThemeMode } from '@pravah/design-tokens';

/** What the user asked for: a fixed mode or "follow the system". */
export type ThemePreference = ThemeMode | 'system';

export const THEME_PREFERENCES: readonly ThemePreference[] = ['light', 'dark', 'system'];

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === 'string' && (THEME_PREFERENCES as readonly string[]).includes(value);
}

/**
 * Resolves the effective theme mode. The system scheme can be `null`/`undefined` on first render or
 * on platforms without a scheme, in which case light wins so the UI never flashes dark by accident.
 */
export function resolveThemeMode(
  preference: ThemePreference,
  systemScheme: ThemeMode | null | undefined,
): ThemeMode {
  if (preference === 'light' || preference === 'dark') return preference;
  return systemScheme === 'dark' ? 'dark' : 'light';
}

/** The opposite mode, used by toggles. */
export function invertThemeMode(mode: ThemeMode): ThemeMode {
  return mode === 'dark' ? 'light' : 'dark';
}
