'use client';

import { Button } from '@pravah/ui-web/components/button';
import {
  CommandPalette,
  useCommandPaletteHotkey,
  type CommandProvider,
} from '@pravah/ui-web/components/command-palette';
import { Kbd } from '@pravah/ui-web/components/kbd';
import { useTheme } from '@pravah/ui-web/components/theme';
import { Search } from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useMemo, useState } from 'react';
import { KeyboardShortcutsDialog, useHelpShortcut } from '@/components/shell/keyboard-shortcuts';
import { type VisibleNavItem } from '@/navigation/types';
import { buildPaletteGroups, type PaletteLabels } from './commands';

export interface AreaCommandPaletteProps<TItem extends string, TCreate extends string> {
  readonly base: string;
  readonly items: readonly VisibleNavItem<TItem>[];
  readonly createActions: readonly VisibleNavItem<TCreate>[];
  readonly itemLabel: (key: TItem) => string;
  readonly createLabel: (key: TCreate) => string;
  /** Async search sources (e.g. `createSearchProvider` over a search Server Action). */
  readonly providers?: readonly CommandProvider[];
}

/**
 * The trigger button in the topbar plus the palette itself: ⌘K/Ctrl+K anywhere, `?` for the
 * shortcuts help. Navigation, "create" actions and preferences are static groups; search results
 * come from the providers as the user types.
 */
export function AreaCommandPalette<TItem extends string, TCreate extends string>({
  base,
  items,
  createActions,
  itemLabel,
  createLabel,
  providers,
}: AreaCommandPaletteProps<TItem, TCreate>) {
  const t = useTranslations('nav.palette');
  const tLocked = useTranslations('nav.dashboard');
  const router = useRouter();
  const { setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const openPalette = useCallback(() => setOpen(true), []);
  const openHelp = useCallback(() => setHelpOpen(true), []);
  useCommandPaletteHotkey(openPalette);
  useHelpShortcut(openHelp);

  const groups = useMemo(() => {
    const labels: PaletteLabels<TItem, TCreate> = {
      groups: {
        navigation: t('groups.navigation'),
        create: t('groups.create'),
        preferences: t('groups.preferences'),
      },
      item: itemLabel,
      create: createLabel,
      locked: tLocked('locked'),
      theme: { light: t('theme.light'), dark: t('theme.dark'), system: t('theme.system') },
      shortcuts: t('shortcuts'),
    };
    return buildPaletteGroups({
      base,
      items,
      createActions,
      labels,
      navigate: (href) => router.push(href as Route),
      setTheme,
      showShortcuts: openHelp,
    });
  }, [base, items, createActions, itemLabel, createLabel, router, setTheme, openHelp, t, tLocked]);

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="w-full max-w-xs justify-start gap-2 font-normal text-muted-foreground"
        onClick={openPalette}
      >
        <Search aria-hidden="true" className="size-4" />
        <span className="flex-1 truncate text-left">{t('open')}</span>
        <Kbd shortcut="mod+k" className="hidden sm:inline-flex" />
      </Button>
      <CommandPalette
        open={open}
        onOpenChange={setOpen}
        groups={groups}
        providers={providers}
        labels={{
          title: t('title'),
          placeholder: t('placeholder'),
          empty: t('empty'),
          loading: t('loading'),
          navigate: t('navigate'),
          select: t('select'),
          close: t('close'),
        }}
      />
      <KeyboardShortcutsDialog open={helpOpen} onOpenChange={setHelpOpen} />
    </>
  );
}
