/** The settings tabs, in display order; the first one is the default (no `?tab=` in the URL). */
export const SETTINGS_TABS = [
  'series',
  'fiscal',
  'tax',
  'locale',
  'terms',
  'templates',
  'notifications',
  'account',
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

export function isSettingsTab(value: unknown): value is SettingsTab {
  return typeof value === 'string' && (SETTINGS_TABS as readonly string[]).includes(value);
}
