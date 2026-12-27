import { type CommandGroup, type CommandItem } from '@pravah/ui-web/components/command-palette';
import { type Theme } from '@pravah/ui-web/components/theme';
import { type VisibleNavItem } from '@/navigation/types';
import { hrefFor } from '@/navigation/access';

export interface PaletteLabels<TItem extends string, TCreate extends string> {
  readonly groups: {
    readonly navigation: string;
    readonly create: string;
    readonly preferences: string;
  };
  readonly item: (key: TItem) => string;
  readonly create: (key: TCreate) => string;
  readonly locked: string;
  readonly theme: Readonly<Record<Theme, string>>;
  readonly shortcuts: string;
}

export interface PaletteCommandsInput<TItem extends string, TCreate extends string> {
  /** Area root the segments hang from (`/app/acme`). */
  readonly base: string;
  readonly items: readonly VisibleNavItem<TItem>[];
  readonly createActions: readonly VisibleNavItem<TCreate>[];
  readonly labels: PaletteLabels<TItem, TCreate>;
  readonly navigate: (href: string) => void;
  readonly setTheme: (theme: Theme) => void;
  readonly showShortcuts: () => void;
}

const THEMES: readonly Theme[] = ['light', 'dark', 'system'];

function navCommand<K extends string>(
  item: VisibleNavItem<K>,
  idPrefix: string,
  label: string,
  input: Pick<PaletteCommandsInput<string, string>, 'base' | 'navigate'> & {
    readonly locked: string;
  },
): CommandItem {
  const href = hrefFor(input.base, item.segment);
  return {
    id: `${idPrefix}:${item.key}`,
    label,
    description: item.state === 'locked' ? input.locked : undefined,
    keywords: item.keywords,
    shortcut: item.shortcut,
    onSelect: () => input.navigate(href),
  };
}

/**
 * The palette's static groups: every destination the member may open, every "create" action they
 * may perform (both filtered by permission upstream; plan-locked ones stay, marked) and the theme
 * and shortcut preferences. Async search results are added by `CommandProvider`s.
 */
export function buildPaletteGroups<TItem extends string, TCreate extends string>(
  input: PaletteCommandsInput<TItem, TCreate>,
): CommandGroup[] {
  const shared = { base: input.base, navigate: input.navigate, locked: input.labels.locked };
  const groups: CommandGroup[] = [];
  if (input.createActions.length > 0) {
    groups.push({
      id: 'create',
      heading: input.labels.groups.create,
      items: input.createActions.map((action) =>
        navCommand(action, 'create', input.labels.create(action.key), shared),
      ),
    });
  }
  if (input.items.length > 0) {
    groups.push({
      id: 'navigation',
      heading: input.labels.groups.navigation,
      items: input.items.map((item) => navCommand(item, 'go', input.labels.item(item.key), shared)),
    });
  }
  groups.push({
    id: 'preferences',
    heading: input.labels.groups.preferences,
    items: [
      ...THEMES.map((theme) => ({
        id: `theme:${theme}`,
        label: input.labels.theme[theme],
        onSelect: () => input.setTheme(theme),
      })),
      {
        id: 'shortcuts',
        label: input.labels.shortcuts,
        shortcut: 'shift+?',
        onSelect: input.showShortcuts,
      },
    ],
  });
  return groups;
}
