'use client';

import { CATALOG_LIMITS } from '@pravah/catalog';
import { Button } from '@pravah/ui-web/components/button';
import { IconButton } from '@pravah/ui-web/components/icon-button';
import { Input } from '@pravah/ui-web/components/input';
import { Spinner } from '@pravah/ui-web/components/spinner';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ImageIcon, Plus, Search, X } from 'lucide-react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { searchProductsAction, type PickedProduct } from '../server/lookup-actions';
import { useDebouncedValue } from '../shared/use-debounced-value';

export interface ProductPickerProps {
  readonly orgSlug: string;
  /** The picked products in display order. */
  readonly value: readonly PickedProduct[];
  readonly onChange: (products: PickedProduct[]) => void;
}

function Thumbnail({ url }: { readonly url: string | null }) {
  return (
    <span className="relative size-9 shrink-0 overflow-hidden rounded-md bg-muted">
      {url ? (
        <Image src={url} alt="" fill sizes="36px" className="object-cover" />
      ) : (
        <ImageIcon aria-hidden="true" className="absolute inset-0 m-auto size-4 text-muted-foreground" />
      )}
    </span>
  );
}

/**
 * Search products by name, SKU or barcode and build an ordered list: add from the results, move up
 * or down, remove. The order is the order the storefront shows.
 */
export function ProductPicker({ orgSlug, value, onChange }: ProductPickerProps) {
  const t = useTranslations('dashboard.catalog.collections.picker');
  const [query, setQuery] = useState('');
  const search = useDebouncedValue(query.trim(), 300);
  const results = useQuery({
    queryKey: ['catalog', 'product-search', orgSlug, search],
    enabled: search.length >= 2,
    queryFn: async () => {
      const result = await searchProductsAction({ orgSlug, query: search });
      if (!result.ok) throw new Error(result.error.message);
      return result.data;
    },
  });
  const picked = new Set(value.map((product) => product.id));
  const full = value.length >= CATALOG_LIMITS.maxCollectionItems;

  const moveBy = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= value.length) return;
    const next = [...value];
    const [item] = next.splice(index, 1);
    if (item) next.splice(target, 0, item);
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('search')}
          aria-label={t('search')}
          className="pl-9"
          maxLength={200}
        />
      </div>
      {search.length >= 2 ? (
        <div className="max-h-56 overflow-y-auto rounded-lg border border-border" aria-live="polite">
          {results.isFetching ? (
            <div className="flex justify-center p-4">
              <Spinner label={t('searching')} />
            </div>
          ) : (results.data?.length ?? 0) === 0 ? (
            <p className="p-3 text-sm text-muted-foreground">{t('noResults')}</p>
          ) : (
            <ul>
              {results.data?.map((product) => (
                <li key={product.id} className="flex items-center gap-3 border-b border-border px-3 py-2 last:border-b-0">
                  <Thumbnail url={product.thumbnailUrl} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{product.name}</span>
                    {product.sku ? <span className="block text-xs text-muted-foreground">{product.sku}</span> : null}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    leadingIcon={<Plus />}
                    disabled={picked.has(product.id) || full}
                    onClick={() => onChange([...value, product])}
                  >
                    {picked.has(product.id) ? t('added') : t('add')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">{t('selected', { count: value.length })}</p>
        {value.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('emptySelection')}</p>
        ) : (
          <ol className="flex flex-col gap-1">
            {value.map((product, index) => (
              <li key={product.id} className="flex items-center gap-2 rounded-lg border border-border px-2 py-1.5">
                <span className="w-6 text-center text-xs text-muted-foreground tabular-nums">{index + 1}</span>
                <Thumbnail url={product.thumbnailUrl} />
                <span className="min-w-0 flex-1 truncate text-sm">{product.name}</span>
                <IconButton type="button" variant="ghost" size="sm" label={t('moveUp', { name: product.name })} disabled={index === 0} onClick={() => moveBy(index, -1)}>
                  <ArrowUp />
                </IconButton>
                <IconButton type="button" variant="ghost" size="sm" label={t('moveDown', { name: product.name })} disabled={index === value.length - 1} onClick={() => moveBy(index, 1)}>
                  <ArrowDown />
                </IconButton>
                <IconButton type="button" variant="ghost" size="sm" label={t('remove', { name: product.name })} onClick={() => onChange(value.filter((p) => p.id !== product.id))}>
                  <X />
                </IconButton>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
