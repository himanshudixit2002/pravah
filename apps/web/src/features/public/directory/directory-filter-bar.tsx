'use client';

import { cn } from '@/lib/cn';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@pravah/ui-web/components/sheet';
import { Switch } from '@pravah/ui-web/components/switch';
import { List, LocateFixed, Map as MapIcon, SlidersHorizontal, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { useGeolocation } from '../components/use-geolocation';
import {
  activeFilterCount,
  DIRECTORY_SORTS,
  RADIUS_OPTIONS_KM,
  RATING_OPTIONS,
  type DirectoryFilters,
  type DirectorySort,
} from '../model/directory-filters';
import { localized } from '../model/localized';
import { type CategoryView } from '../model/types';
import { useFilterUrl, type FilterMode } from './use-filter-url';

const ALL = 'all';

export interface DirectoryFilterBarProps {
  readonly mode: FilterMode;
  /** Category choices; omitted on category landing pages, where the path fixes the category. */
  readonly categories?: readonly CategoryView[];
  /** Offer the list/map switch (the directory only). */
  readonly showViewToggle?: boolean;
}

/** Parents first, each followed by its children, as the taxonomy orders them. */
function categoryOptions(categories: readonly CategoryView[], locale: string) {
  const parents = categories.filter((category) => category.parentKey === null);
  return parents.flatMap((parent) => [
    { value: parent.key, label: localized(parent.name, locale) },
    ...categories
      .filter((category) => category.parentKey === parent.key)
      .map((child) => ({ value: child.key, label: `${localized(parent.name, locale)} · ${localized(child.name, locale)}` })),
  ]);
}

function FilterControls({
  filters,
  apply,
  categories,
  mode,
}: {
  readonly filters: DirectoryFilters;
  readonly apply: (patch: Partial<DirectoryFilters>) => void;
  readonly categories: readonly CategoryView[] | undefined;
  readonly mode: FilterMode;
}) {
  const t = useTranslations('public.directory.filters');
  const locale = useLocale();
  const ids = useId();
  const geo = useGeolocation();
  const [city, setCity] = useState(filters.city ?? '');
  const sorts = DIRECTORY_SORTS.filter((sort) => (sort === 'relevance' ? mode === 'search' : true)).filter(
    (sort) => sort !== 'distance' || filters.near !== null,
  );
  const locate = async () => {
    const point = await geo.request();
    if (point) apply({ near: point, sort: 'distance' });
  };
  return (
    <div className="flex flex-col gap-5 lg:flex-row lg:flex-wrap lg:items-end lg:gap-4">
      {categories && categories.length > 0 ? (
        <div className="space-y-1.5 lg:w-56">
          <Label htmlFor={`${ids}-category`}>{t('category')}</Label>
          <SimpleSelect
            id={`${ids}-category`}
            value={filters.category ?? ALL}
            onValueChange={(value) => apply({ category: value === ALL ? null : value })}
            options={[{ value: ALL, label: t('allCategories') }, ...categoryOptions(categories, locale)]}
          />
        </div>
      ) : null}
      <div className="space-y-1.5 lg:w-40">
        <Label htmlFor={`${ids}-rating`}>{t('rating')}</Label>
        <SimpleSelect
          id={`${ids}-rating`}
          value={filters.minRating === null ? ALL : String(filters.minRating)}
          onValueChange={(value) => apply({ minRating: value === ALL ? null : Number(value) })}
          options={[
            { value: ALL, label: t('anyRating') },
            ...RATING_OPTIONS.map((rating) => ({ value: String(rating), label: t('ratingAtLeast', { rating }) })),
          ]}
        />
      </div>
      <div className="space-y-1.5 lg:w-44">
        <Label htmlFor={`${ids}-distance`}>{t('distance')}</Label>
        <SimpleSelect
          id={`${ids}-distance`}
          disabled={filters.near === null}
          value={filters.radiusKm === null ? ALL : String(filters.radiusKm)}
          onValueChange={(value) => apply({ radiusKm: value === ALL ? null : Number(value) })}
          options={[
            { value: ALL, label: t('anyDistance') },
            ...RADIUS_OPTIONS_KM.map((km) => ({ value: String(km), label: t('withinKm', { km }) })),
          ]}
        />
      </div>
      <form
        className="space-y-1.5 lg:w-44"
        onSubmit={(event) => {
          event.preventDefault();
          apply({ city: city.trim() || null });
        }}
      >
        <Label htmlFor={`${ids}-city`}>{t('city')}</Label>
        <Input
          id={`${ids}-city`}
          value={city}
          placeholder={t('cityPlaceholder')}
          onChange={(event) => setCity(event.target.value)}
          onBlur={() => {
            if ((filters.city ?? '') !== city.trim()) apply({ city: city.trim() || null });
          }}
          enterKeyHint="search"
        />
      </form>
      <div className="space-y-1.5 lg:w-44">
        <Label htmlFor={`${ids}-sort`}>{t('sort')}</Label>
        <SimpleSelect
          id={`${ids}-sort`}
          value={filters.sort}
          onValueChange={(value) => apply({ sort: value as DirectorySort })}
          options={sorts.map((sort) => ({ value: sort, label: t(`sorts.${sort}`) }))}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 lg:pb-2">
        <Switch label={t('openNow')} checked={filters.openNow} onCheckedChange={(openNow) => apply({ openNow })} />
        <Switch label={t('hasOffers')} checked={filters.hasOffers} onCheckedChange={(hasOffers) => apply({ hasOffers })} />
        <Switch label={t('verified')} checked={filters.verified} onCheckedChange={(verified) => apply({ verified })} />
      </div>
      <div className="flex flex-col gap-2 lg:pb-1">
        {filters.near ? (
          <Button type="button" variant="outline" size="sm" leadingIcon={<X />} onClick={() => apply({ near: null })}>
            {t('clearLocation')}
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            leadingIcon={<LocateFixed />}
            loading={geo.state.status === 'locating'}
            loadingLabel={t('locating')}
            onClick={() => void locate()}
          >
            {t('useLocation')}
          </Button>
        )}
        {geo.state.status === 'denied' || geo.state.status === 'unavailable' ? (
          <p role="status" className="max-w-xs text-xs text-muted-foreground">
            {t('locationDenied')}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Directory, category and search filters, synced with the URL: inline from large screens, in a
 * sheet on phones and tablets, with a list/map switch for the directory.
 */
export function DirectoryFilterBar({ mode, categories, showViewToggle = false }: DirectoryFilterBarProps) {
  const t = useTranslations('public.directory');
  const { filters, apply, pending } = useFilterUrl(mode);
  const [open, setOpen] = useState(false);
  const count = activeFilterCount(filters);
  const reset = () =>
    apply({
      category: null,
      city: null,
      radiusKm: null,
      openNow: false,
      hasOffers: false,
      verified: false,
      minRating: null,
    });
  return (
    <div aria-busy={pending} className={cn('space-y-4 transition-opacity', pending && 'opacity-70')}>
      <div className="flex flex-wrap items-center gap-2">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button type="button" variant="outline" leadingIcon={<SlidersHorizontal />} className="lg:hidden">
              {count > 0 ? t('filters.withCount', { count }) : t('filters.button')}
            </Button>
          </SheetTrigger>
          <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto">
            <SheetTitle>{t('filters.title')}</SheetTitle>
            <SheetDescription className="sr-only">{t('description')}</SheetDescription>
            <div className="mt-6 space-y-6">
              <FilterControls key={filters.city ?? ''} filters={filters} apply={apply} categories={categories} mode={mode} />
              <div className="flex gap-2">
                <Button type="button" variant="ghost" onClick={reset} disabled={count === 0}>
                  {t('filters.reset')}
                </Button>
                <Button type="button" className="flex-1" onClick={() => setOpen(false)}>
                  {t('filters.apply')}
                </Button>
              </div>
            </div>
          </SheetContent>
        </Sheet>
        {count > 0 ? (
          <Badge variant="secondary" className="lg:hidden">
            {count}
          </Badge>
        ) : null}
        {showViewToggle ? (
          <div role="radiogroup" aria-label={t('view.label')} className="ml-auto inline-flex rounded-lg border border-border bg-muted p-0.5">
            {(['list', 'map'] as const).map((view) => {
              const Icon = view === 'list' ? List : MapIcon;
              return (
                <button
                  key={view}
                  type="button"
                  role="radio"
                  aria-checked={filters.view === view}
                  onClick={() => apply({ view })}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11',
                    filters.view === view ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon aria-hidden="true" className="size-4" />
                  {t(`view.${view}`)}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
      <div className="hidden rounded-xl border border-border bg-card p-4 lg:block">
        <FilterControls key={filters.city ?? ''} filters={filters} apply={apply} categories={categories} mode={mode} />
        {count > 0 ? (
          <div className="mt-4 flex justify-end border-t border-border pt-3">
            <Button type="button" variant="ghost" size="sm" onClick={reset}>
              {t('filters.reset')}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
