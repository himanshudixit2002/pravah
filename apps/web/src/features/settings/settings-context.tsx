'use client';

import type { SettingsDto } from '@pravah/organizations';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { ActionResult } from '@/lib/actions/action-result';
import { updateSettings } from './actions';

type UpdateInput = Parameters<typeof updateSettings>[0]['input'];

/** One section's change, without the version: the provider supplies the one it last saw. */
export type SectionUpdate = UpdateInput extends infer U
  ? U extends unknown
    ? Omit<U, 'expectedVersion'>
    : never
  : never;

export type SaveSection = (update: SectionUpdate) => Promise<ActionResult<SettingsDto>>;

interface SettingsContextValue {
  readonly orgSlug: string;
  readonly settings: SettingsDto;
  readonly save: SaveSection;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

/**
 * Every settings section lives in one row with one `version`, so the tabs share it: a save in one
 * tab hands the new version to the others, and a stale version comes back as `CONFLICT` instead of
 * overwriting someone else's change. Fresh server data (after a refresh) wins once it is newer.
 */
export function SettingsProvider({
  orgSlug,
  initial,
  children,
}: {
  readonly orgSlug: string;
  readonly initial: SettingsDto;
  readonly children: ReactNode;
}) {
  const [saved, setSaved] = useState<SettingsDto | null>(null);
  const settings = saved !== null && saved.version >= initial.version ? saved : initial;

  const save = useCallback<SaveSection>(
    async (update) => {
      const result = await updateSettings({
        orgSlug,
        input: { ...update, expectedVersion: settings.version },
      });
      if (result.ok) setSaved(result.data);
      return result;
    },
    [orgSlug, settings.version],
  );

  const value = useMemo(() => ({ orgSlug, settings, save }), [orgSlug, settings, save]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const value = useContext(SettingsContext);
  if (!value) throw new Error('useSettings must be used inside <SettingsProvider>');
  return value;
}
