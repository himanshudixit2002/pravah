'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Input } from '@pravah/ui-web/components/input';
import { Spinner } from '@pravah/ui-web/components/spinner';
import { Store } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useSuggestions, type SuggestionFetcher } from '../search/use-suggestions';

export interface PickedBusiness {
  readonly slug: string;
  readonly name: string;
}

/** `/b/<slug>` → `<slug>`: suggestions link to storefronts, which carry the business slug. */
export function slugFromBusinessHref(href: string): string | null {
  const match = /^\/b\/([a-z0-9][a-z0-9-]{1,58}[a-z0-9])(?:[/?#]|$)/.exec(href);
  return match?.[1] ?? null;
}

/**
 * Finds the business a claim is for, with the marketplace's instant suggestions limited to
 * businesses. Arrives pre-filled from an offer page (`/claim?business=<slug>`).
 */
export function BusinessPicker({
  id,
  value,
  onChange,
  invalid,
  describedBy,
  fetcher,
}: {
  readonly id: string;
  readonly value: PickedBusiness | null;
  readonly onChange: (business: PickedBusiness | null) => void;
  readonly invalid?: boolean | undefined;
  readonly describedBy?: string | undefined;
  readonly fetcher?: SuggestionFetcher | undefined;
}) {
  const t = useTranslations('public.claim');
  const [query, setQuery] = useState('');
  const suggestions = useSuggestions(value ? '' : query, fetcher ? { fetcher } : {});
  const businesses = suggestions.items
    .filter((item) => item.kind === 'business')
    .map((item) => ({ name: item.title, slug: slugFromBusinessHref(item.href) }))
    .filter((item): item is PickedBusiness => item.slug !== null);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border border-input bg-card px-3 py-2">
        <span className="inline-flex min-w-0 items-center gap-2 text-sm font-medium text-foreground">
          <Store aria-hidden="true" className="size-4 shrink-0 text-primary" />
          <span className="truncate">{t('business.selected', { name: value.name })}</span>
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
          {t('business.change')}
        </Button>
      </div>
    );
  }

  const listId = `${id}-results`;
  const showList = query.trim().length >= 2 && suggestions.status !== 'idle';
  const pick = (business: PickedBusiness) => {
    onChange(business);
    setQuery('');
  };
  return (
    <div className="relative">
      <Input
        id={id}
        type="search"
        aria-controls={listId}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        value={query}
        placeholder={t('fields.businessPlaceholder')}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div id={listId} hidden={!showList} aria-live="polite" className="absolute inset-x-0 top-full z-30 mt-1 rounded-lg border border-border bg-popover p-1 shadow-lg">
        {suggestions.status === 'loading' && businesses.length === 0 ? (
          <p className="inline-flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
            <Spinner className="size-4" />
            {t('business.searching')}
          </p>
        ) : businesses.length === 0 ? (
          <p className="px-3 py-2 text-sm text-muted-foreground">{t('business.noResults')}</p>
        ) : (
          <ul aria-label={t('fields.business')}>
            {businesses.map((business) => (
              <li key={business.slug}>
                <button
                  type="button"
                  onClick={() => pick(business)}
                  className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-foreground outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
                >
                  <Store aria-hidden="true" className="size-4 text-muted-foreground" />
                  {business.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
