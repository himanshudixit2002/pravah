'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Combobox } from '@pravah/ui-web/components/combobox';
import { Input } from '@pravah/ui-web/components/input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Search, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useTableUrl } from '@/components/data-table/data-table-shell';
import type { CategoryOption } from '../categories/category-tree';
import {
  MARKETPLACE_FILTERS,
  PRODUCT_FILTER_KEYS,
  SORTS,
  STATUS_FILTERS,
  TYPE_FILTERS,
  isFiltered,
  type ProductListParams,
} from './list-filters';

const ANY = 'any';
const SEARCH_DEBOUNCE_MS = 300;

export interface ProductsToolbarProps {
  readonly params: ProductListParams;
  readonly categories: readonly CategoryOption[];
}

/** Search, filters and sort of the product list, all kept in the URL. */
export function ProductsToolbar({ params, categories }: ProductsToolbarProps) {
  const t = useTranslations('dashboard.catalog.products.filters');
  const tTable = useTranslations('common.table');
  const { update, pending } = useTableUrl();
  const [text, setText] = useState(params.text);

  useEffect(() => {
    if (text.trim() === params.text) return undefined;
    const timer = window.setTimeout(() => update({ q: text }), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  });

  const set = (key: (typeof PRODUCT_FILTER_KEYS)[number], value: string | null) =>
    update({ filters: { [key]: value === ANY ? null : value } });

  const statusOptions = STATUS_FILTERS.map((value) => ({ value, label: t(`statusOptions.${value}`) }));
  const typeOptions = TYPE_FILTERS.map((value) => ({ value, label: t(`typeOptions.${value}`) }));
  const marketplaceOptions = MARKETPLACE_FILTERS.map((value) => ({
    value,
    label: t(`marketplaceOptions.${value}`),
  }));
  const sortOptions = SORTS.map((value) => ({ value, label: t(`sortOptions.${value}`) }));

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center" aria-busy={pending}>
      <div className="relative w-full sm:max-w-xs">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={t('search')}
          aria-label={t('search')}
          className="pl-9"
          maxLength={200}
        />
      </div>
      <SimpleSelect
        aria-label={t('status')}
        className="sm:w-40"
        value={params.status ?? ANY}
        onValueChange={(value) => set('status', value)}
        options={[{ value: ANY, label: t('statusOptions.current') }, ...statusOptions]}
      />
      <SimpleSelect
        aria-label={t('type')}
        className="sm:w-36"
        value={params.type ?? ANY}
        onValueChange={(value) => set('type', value)}
        options={[{ value: ANY, label: t('typeOptions.any') }, ...typeOptions]}
      />
      <div className="sm:w-52">
        <Combobox
          aria-label={t('category')}
          options={categories.map((category) => ({ value: category.id, label: category.trail }))}
          value={params.categoryId}
          onValueChange={(value) => set('category', value)}
          clearable
          labels={{
            placeholder: t('categoryAny'),
            searchPlaceholder: t('categorySearch'),
            empty: t('categoryEmpty'),
            clear: t('categoryClear'),
          }}
        />
      </div>
      <SimpleSelect
        aria-label={t('marketplace')}
        className="sm:w-44"
        value={params.marketplace ?? ANY}
        onValueChange={(value) => set('marketplace', value)}
        options={[{ value: ANY, label: t('marketplaceOptions.any') }, ...marketplaceOptions]}
      />
      <SimpleSelect
        aria-label={t('sort')}
        className="sm:w-44"
        value={params.sort}
        onValueChange={(value) => set('sort', value === 'newest' ? null : value)}
        options={sortOptions}
      />
      {isFiltered(params) ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          leadingIcon={<X />}
          onClick={() => {
            setText('');
            update({ q: '', filters: Object.fromEntries(PRODUCT_FILTER_KEYS.map((key) => [key, null])) });
          }}
        >
          {tTable('clearFilters')}
        </Button>
      ) : null}
    </div>
  );
}
