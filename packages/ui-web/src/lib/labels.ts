/**
 * Components declare their English defaults once and accept a partial `labels` override so apps
 * can pass translated copy from their i18n catalog. No user-facing string lives inline in JSX.
 */
export function mergeLabels<T extends object>(defaults: T, overrides: Partial<T> | undefined): T {
  if (!overrides) return defaults;
  const merged: Record<string, unknown> = { ...(defaults as Record<string, unknown>) };
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) merged[key] = value;
  }
  return merged as T;
}
