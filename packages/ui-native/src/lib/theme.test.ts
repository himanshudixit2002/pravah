import { describe, expect, it } from 'vitest';
import { invertThemeMode, isThemePreference, resolveThemeMode } from './theme';

describe('theme resolution', () => {
  it('honours explicit preferences', () => {
    expect(resolveThemeMode('dark', 'light')).toBe('dark');
    expect(resolveThemeMode('light', 'dark')).toBe('light');
  });
  it('follows the system and defaults to light when unknown', () => {
    expect(resolveThemeMode('system', 'dark')).toBe('dark');
    expect(resolveThemeMode('system', 'light')).toBe('light');
    expect(resolveThemeMode('system', null)).toBe('light');
    expect(resolveThemeMode('system', undefined)).toBe('light');
  });
  it('validates preferences and inverts modes', () => {
    expect(isThemePreference('system')).toBe(true);
    expect(isThemePreference('auto')).toBe(false);
    expect(invertThemeMode('dark')).toBe('light');
  });
});
