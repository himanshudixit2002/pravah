'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Command as CommandPrimitive } from 'cmdk';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { Search } from 'lucide-react';
import { cn } from '../lib/cn';
import { isEditableTarget, matchesShortcut } from '../lib/keyboard';
import { mergeLabels } from '../lib/labels';
import { DialogOverlay, DialogPortal } from './dialog';
import { Kbd } from './kbd';
import { Spinner } from './spinner';

export interface CommandItem {
  id: string;
  label: string;
  description?: string | undefined;
  icon?: ReactNode;
  /** "mod+k" style; rendered as key caps. */
  shortcut?: string | undefined;
  keywords?: readonly string[] | undefined;
  disabled?: boolean | undefined;
  onSelect: () => void;
}

export interface CommandGroup {
  id: string;
  heading: string;
  items: readonly CommandItem[];
}

/** Async source of items for a query (customers, invoices, products). */
export type CommandProvider = (query: string, signal: AbortSignal) => Promise<CommandGroup | null>;

export interface CommandPaletteLabels {
  title: string;
  placeholder: string;
  empty: string;
  loading: string;
  navigate: string;
  select: string;
  close: string;
}

const DEFAULT_LABELS: CommandPaletteLabels = {
  title: 'Command palette',
  placeholder: 'Type a command or search…',
  empty: 'No results found',
  loading: 'Searching…',
  navigate: 'to navigate',
  select: 'to select',
  close: 'to close',
};

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: readonly CommandGroup[];
  providers?: readonly CommandProvider[] | undefined;
  providerDebounceMs?: number | undefined;
  labels?: Partial<CommandPaletteLabels> | undefined;
  /** Rendered above the list, e.g. recent items. */
  children?: ReactNode;
}

/** Registers a global shortcut (default mod+k) that opens the palette unless typing in a field. */
export function useCommandPaletteHotkey(onOpen: () => void, shortcut = 'mod+k'): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (matchesShortcut(event, shortcut) && !isEditableTarget(event.target)) {
        event.preventDefault();
        onOpen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onOpen, shortcut]);
}

function useProviderResults(
  providers: readonly CommandProvider[] | undefined,
  query: string,
  delay: number,
  enabled: boolean,
) {
  const [results, setResults] = useState<CommandGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const hasProviders = Boolean(providers && providers.length > 0);
  useEffect(() => {
    if (!hasProviders || !enabled) return undefined;
    const trimmed = query.trim();
    const controller = new AbortController();
    const timer = setTimeout(() => {
      if (!trimmed) {
        setResults([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      void Promise.all(
        (providers ?? []).map((provider) => provider(trimmed, controller.signal).catch(() => null)),
      )
        .then((groups) => {
          if (controller.signal.aborted) return;
          setResults(
            groups.filter(
              (group): group is CommandGroup => group !== null && group.items.length > 0,
            ),
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [providers, query, delay, enabled, hasProviders]);
  return { results, loading };
}

const itemClasses = cn(
  'relative flex min-h-10 cursor-default items-center gap-3 rounded-md px-2 py-2 text-sm outline-none select-none',
  'pointer-coarse:min-h-11',
  'data-[selected=true]:bg-muted data-[selected=true]:text-foreground',
  'data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50',
  '[&_svg]:text-muted-foreground [&_svg]:size-4 [&_svg]:shrink-0',
);

/**
 * cmdk-powered palette: static groups filter instantly, async providers search as you type.
 * Items with shortcuts show key caps; selecting an item closes the palette.
 */
export function CommandPalette({
  open,
  onOpenChange,
  groups,
  providers,
  providerDebounceMs = 200,
  labels: labelOverrides,
  children,
}: CommandPaletteProps) {
  const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
  const [query, setQuery] = useState('');
  const { results, loading } = useProviderResults(providers, query, providerDebounceMs, open);
  const inputRef = useRef<HTMLInputElement>(null);
  const allGroups = [...groups, ...results];

  const run = (item: CommandItem) => {
    onOpenChange(false);
    item.onSelect();
  };

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setQuery('');
      }}
    >
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            inputRef.current?.focus();
          }}
          className={cn(
            'border-border bg-popover text-popover-foreground fixed top-[15vh] left-1/2 z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border shadow-2xl outline-none',
            'motion-safe:data-[state=open]:animate-pop-in motion-safe:data-[state=closed]:animate-fade-out',
          )}
        >
          <DialogPrimitive.Title className="sr-only">{labels.title}</DialogPrimitive.Title>
          <CommandPrimitive
            label={labels.title}
            loop
            shouldFilter
            filter={(value, search, keywords) => {
              const haystack = `${value} ${keywords?.join(' ') ?? ''}`.toLowerCase();
              const needle = search.toLowerCase().trim();
              if (!needle) return 1;
              if (haystack.includes(needle)) return 1;
              // Loose subsequence match ("inv" -> "Create invoice") ranked lower.
              let index = 0;
              for (const char of haystack) {
                if (char === needle[index]) index += 1;
                if (index === needle.length) return 0.5;
              }
              return 0;
            }}
            className="flex max-h-[70vh] flex-col"
          >
            <div className="border-border flex items-center gap-3 border-b px-4">
              <Search className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
              <CommandPrimitive.Input
                ref={inputRef}
                value={query}
                onValueChange={setQuery}
                placeholder={labels.placeholder}
                className="placeholder:text-muted-foreground h-12 flex-1 bg-transparent text-base outline-none sm:text-sm"
              />
              {loading ? <Spinner size="sm" tone="muted" label={labels.loading} /> : <Kbd>Esc</Kbd>}
            </div>
            {children}
            <CommandPrimitive.List className="flex-1 overflow-y-auto p-2">
              <CommandPrimitive.Empty className="text-muted-foreground px-2 py-10 text-center text-sm">
                {loading ? labels.loading : labels.empty}
              </CommandPrimitive.Empty>
              {allGroups.map((group) => (
                <CommandPrimitive.Group
                  key={group.id}
                  heading={group.heading}
                  className="[&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold"
                >
                  {group.items.map((item) => (
                    <CommandPrimitive.Item
                      key={item.id}
                      value={`${group.id}:${item.id}:${item.label}`}
                      keywords={[item.label, ...(item.keywords ?? [])]}
                      disabled={item.disabled ?? false}
                      onSelect={() => run(item)}
                      className={itemClasses}
                    >
                      {item.icon ? (
                        <span className="bg-muted flex size-8 items-center justify-center rounded-md">
                          {item.icon}
                        </span>
                      ) : null}
                      <span className="grid min-w-0 flex-1">
                        <span className="truncate font-medium">{item.label}</span>
                        {item.description ? (
                          <span className="text-muted-foreground truncate text-xs">
                            {item.description}
                          </span>
                        ) : null}
                      </span>
                      {item.shortcut ? <Kbd shortcut={item.shortcut} /> : null}
                    </CommandPrimitive.Item>
                  ))}
                </CommandPrimitive.Group>
              ))}
            </CommandPrimitive.List>
            <div className="border-border text-2xs text-muted-foreground flex items-center gap-4 border-t px-4 py-2">
              <span className="inline-flex items-center gap-1">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd> {labels.navigate}
              </span>
              <span className="inline-flex items-center gap-1">
                <Kbd>↵</Kbd> {labels.select}
              </span>
              <span className="inline-flex items-center gap-1">
                <Kbd>Esc</Kbd> {labels.close}
              </span>
            </div>
          </CommandPrimitive>
        </DialogPrimitive.Content>
      </DialogPortal>
    </DialogPrimitive.Root>
  );
}
