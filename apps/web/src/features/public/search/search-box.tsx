'use client';

import { cn } from '@/lib/cn';
import { Button } from '@pravah/ui-web/components/button';
import { Spinner } from '@pravah/ui-web/components/spinner';
import { Clock, Gift, Search, ShoppingBag, Store } from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { PUBLIC_PATHS, searchPath } from '../model/paths';
import { type DocumentKind, type RecentSearchView } from '../model/types';
import { useSuggestions, type SuggestionFetcher } from './use-suggestions';

const KIND_ICONS: Record<DocumentKind, typeof Store> = { business: Store, product: ShoppingBag, offer: Gift };

interface Option {
  readonly id: string;
  readonly label: string;
  readonly href: string;
  readonly kind: DocumentKind | 'recent';
}

export interface SearchBoxProps {
  /** The signed-in visitor's recent searches, shown while the box is empty. */
  readonly recent?: readonly RecentSearchView[];
  readonly defaultValue?: string;
  readonly size?: 'md' | 'lg';
  readonly autoFocus?: boolean;
  readonly className?: string;
  /** Called with the query on submit (records it as a recent search for signed-in visitors). */
  readonly onSearch?: (query: string) => void;
  readonly fetcher?: SuggestionFetcher;
}

/**
 * One search box for businesses, products and offers (WAI-ARIA combobox): instant suggestions while
 * typing, recent searches when empty, arrow keys to move, Enter to open a suggestion or search
 * everything. It is a GET form to `/search`, so it works before JavaScript loads.
 */
export function SearchBox({ recent = [], defaultValue = '', size = 'md', autoFocus, className, onSearch, fetcher }: SearchBoxProps) {
  const t = useTranslations('public.home');
  const router = useRouter();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const suggestions = useSuggestions(value, fetcher ? { fetcher } : {});

  const showRecent = value.trim().length === 0 && recent.length > 0;
  const options: Option[] = showRecent
    ? recent.map((item, index) => ({ id: `${listId}-r${index}`, label: item.query, href: searchPath(item.query), kind: 'recent' }))
    : suggestions.items.map((item, index) => ({ id: `${listId}-s${index}`, label: item.title, href: item.href, kind: item.kind }));
  const expanded = open && (options.length > 0 || (!showRecent && suggestions.status === 'ready' && value.trim().length > 1));
  const activeOption = active >= 0 ? options[active] : undefined;

  const go = (href: string, query?: string) => {
    setOpen(false);
    setActive(-1);
    if (query) onSearch?.(query);
    router.push(href as Route);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (activeOption) {
      go(activeOption.href, activeOption.kind === 'recent' ? activeOption.label : undefined);
      return;
    }
    const query = value.trim();
    go(query ? searchPath(query) : PUBLIC_PATHS.search, query || undefined);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (options.length === 0) return;
      event.preventDefault();
      setOpen(true);
      const last = options.length - 1;
      // -1 is the input itself; moving past either end wraps through it.
      setActive((current) =>
        event.key === 'ArrowDown' ? (current >= last ? -1 : current + 1) : current <= -1 ? last : current - 1,
      );
    } else if (event.key === 'Escape') {
      setOpen(false);
      setActive(-1);
    }
  };

  return (
    <form
      role="search"
      action={PUBLIC_PATHS.search}
      method="get"
      onSubmit={submit}
      className={cn('relative w-full', className)}
    >
      <label htmlFor={`${listId}-input`} className="sr-only">
        {t('searchLabel')}
      </label>
      <div
        className={cn(
          'flex items-center gap-2 rounded-2xl border border-input bg-card shadow-lg ring-ring/40 transition-shadow focus-within:ring-4',
          size === 'lg' ? 'p-2 pl-4' : 'p-1.5 pl-3',
        )}
      >
        <Search aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
        <input
          ref={inputRef}
          id={`${listId}-input`}
          name="q"
          type="search"
          role="combobox"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeOption?.id}
          autoComplete="off"
          enterKeyHint="search"
          autoFocus={autoFocus}
          value={value}
          placeholder={t('searchPlaceholder')}
          onChange={(event) => {
            setValue(event.target.value);
            setActive(-1);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          className={cn(
            'min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden',
            size === 'lg' ? 'h-11 text-base sm:text-lg' : 'h-9 text-sm',
          )}
        />
        {suggestions.status === 'loading' ? <Spinner className="size-4 text-muted-foreground" /> : null}
        <Button type="submit" size={size === 'lg' ? 'lg' : 'md'} className="rounded-xl">
          {t('searchSubmit')}
        </Button>
      </div>
      <div
        id={listId}
        role="listbox"
        aria-label={showRecent ? t('recentSearches') : t('suggestions')}
        hidden={!expanded}
        className="absolute inset-x-0 top-full z-40 mt-2 max-h-80 overflow-y-auto rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl"
      >
        {showRecent ? (
          <p className="px-3 pt-1.5 pb-1 text-2xs font-semibold tracking-wide text-muted-foreground uppercase">{t('recentSearches')}</p>
        ) : null}
        {options.map((option, index) => {
          const Icon = option.kind === 'recent' ? Clock : KIND_ICONS[option.kind];
          return (
            <div
              key={option.id}
              id={option.id}
              role="option"
              aria-selected={index === active}
              // Keep focus in the input: the option acts on mouse down, before the input blurs.
              onMouseDown={(event) => {
                event.preventDefault();
                go(option.href, option.kind === 'recent' ? option.label : undefined);
              }}
              onMouseEnter={() => setActive(index)}
              className={cn(
                'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm',
                index === active ? 'bg-muted text-foreground' : 'text-foreground/90',
              )}
            >
              <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
              {option.kind !== 'recent' ? (
                <span className="text-2xs font-medium text-muted-foreground">{t(`suggestionKinds.${option.kind}`)}</span>
              ) : null}
            </div>
          );
        })}
        {!showRecent && options.length === 0 ? (
          <p className="px-3 py-2.5 text-sm text-muted-foreground">{t('noSuggestions')}</p>
        ) : null}
      </div>
    </form>
  );
}
