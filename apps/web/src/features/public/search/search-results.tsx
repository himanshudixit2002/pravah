import { cn } from '@/lib/cn';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Card } from '@pravah/ui-web/components/card';
import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { ArrowRight, Gift, SearchX, ShoppingBag, Store } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { NotConnectedState } from '../components/not-connected-state';
import { loadSearch } from '../data/queries';
import {
  SEARCH_KINDS,
  serializeSearchFilters,
  toQueryString,
  type SearchFilters,
  type SearchKind,
} from '../model/directory-filters';
import { distanceParts } from '../model/localized';
import { PUBLIC_PATHS } from '../model/paths';
import { type DocumentKind, type SearchHitView } from '../model/types';

const KIND_ICONS: Record<DocumentKind, typeof Store> = { business: Store, product: ShoppingBag, offer: Gift };

function searchHref(filters: SearchFilters, patch: { kind?: SearchKind | null; cursor?: string }): string {
  const params = serializeSearchFilters({ ...filters, ...('kind' in patch ? { kind: patch.kind ?? null } : {}) });
  if (patch.cursor) params.set('cursor', patch.cursor);
  return `${PUBLIC_PATHS.search}${toQueryString(params)}`;
}

/** Result type tabs: links, so each tab is a shareable URL and works without JavaScript. */
export async function SearchKindTabs({ filters }: { readonly filters: SearchFilters }) {
  const t = await getTranslations('public.search');
  const tabs: { readonly kind: SearchKind | null; readonly label: string }[] = [
    { kind: null, label: t('kinds.all') },
    ...SEARCH_KINDS.map((kind) => ({ kind, label: t(`kinds.${kind}`) })),
  ];
  return (
    <nav aria-label={t('kindLabel')} className="no-scrollbar -mx-4 overflow-x-auto px-4">
      <ul className="flex gap-2">
        {tabs.map((tab) => {
          const current = filters.kind === tab.kind;
          return (
            <li key={tab.kind ?? 'all'}>
              <Link
                href={searchHref(filters, { kind: tab.kind }) as Route}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'inline-flex rounded-full border px-4 py-1.5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:items-center',
                  current ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-muted',
                )}
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

async function HitCard({ hit }: { readonly hit: SearchHitView }) {
  const t = await getTranslations('public');
  const Icon = KIND_ICONS[hit.kind];
  const distance = hit.distanceKm === null ? null : distanceParts(hit.distanceKm);
  return (
    <Card hoverLift className="relative flex gap-4 p-4">
      <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="size-5" />
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-display text-base font-semibold text-foreground">
            <Link
              href={hit.href as Route}
              className="rounded-sm outline-none after:absolute after:inset-0 after:content-[''] focus-visible:ring-2 focus-visible:ring-ring"
            >
              {hit.title}
            </Link>
          </h3>
          <Badge variant="secondary" size="sm">
            {t(`home.suggestionKinds.${hit.kind}`)}
          </Badge>
        </div>
        {hit.kind !== 'business' ? (
          <p className="text-sm font-medium text-primary">{t('search.at', { business: hit.business.name })}</p>
        ) : null}
        {hit.snippet ? <p className="line-clamp-2 text-sm text-muted-foreground">{hit.snippet}</p> : null}
        {distance ? (
          <p className="text-xs text-muted-foreground">
            {distance.unit === 'm'
              ? t('common.distanceM', { distance: distance.value })
              : t('common.distanceKm', { distance: distance.value })}
          </p>
        ) : null}
      </div>
    </Card>
  );
}

/** One page of typo-tolerant results across businesses, products and offers (marketplace `SearchAll`). */
export async function SearchResults({ filters, cursor }: { readonly filters: SearchFilters; readonly cursor: string | null }) {
  const t = await getTranslations('public.search');
  const page = await loadSearch(filters, cursor);
  if (page.status === 'not-connected') return <NotConnectedState section={t('title')} />;
  const { items, nextCursor } = page.value;
  if (items.length === 0) {
    return (
      <EmptyState
        size="lg"
        icon={<SearchX aria-hidden="true" />}
        title={t('empty.title', { query: filters.query })}
        description={t('empty.description')}
        action={
          <Button asChild variant="outline">
            <Link href={PUBLIC_PATHS.businesses as Route}>{t('browse')}</Link>
          </Button>
        }
      />
    );
  }
  return (
    <div className="space-y-6">
      <ul className="grid gap-3 md:grid-cols-2">
        {items.map((hit) => (
          <li key={`${hit.kind}-${hit.id}`}>
            <HitCard hit={hit} />
          </li>
        ))}
      </ul>
      {nextCursor ? (
        <div className="flex justify-center">
          <Button asChild variant="outline" trailingIcon={<ArrowRight />}>
            <Link href={searchHref(filters, { cursor: nextCursor }) as Route} rel="next">
              {t('nextPage')}
            </Link>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
