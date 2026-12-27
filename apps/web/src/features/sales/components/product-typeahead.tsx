'use client';

import { Input } from '@pravah/ui-web/components/input';
import { Popover, PopoverAnchor, PopoverContent } from '@pravah/ui-web/components/popover';
import { Spinner } from '@pravah/ui-web/components/spinner';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { MoneyText } from '@/components/money-text';
import { cn } from '@/lib/cn';
import { type ActionResult } from '@/lib/actions/action-result';
import { type ProductOption } from '../model/product-option';
import { searchProductsAction } from '../server/lookup-actions';

/** Searches the catalog; the editor and POS pass the Server Action, tests a fake. */
export type ProductSearcher = (query: string) => Promise<ActionResult<ProductOption[]>>;

const SEARCH_DEBOUNCE_MS = 250;
const MIN_QUERY = 2;

/** Default searcher bound to an organization. */
export function catalogSearcher(orgSlug: string): ProductSearcher {
  return (query) => searchProductsAction({ orgSlug, query });
}

/**
 * Debounced catalog search: the latest query's results only (an older, slower response never
 * replaces a newer one), nothing below two characters.
 */
export function useProductSearch(query: string, search: ProductSearcher) {
  const [state, setState] = useState<{
    readonly query: string;
    readonly results: readonly ProductOption[];
  }>({ query: '', results: [] });
  const trimmed = query.trim();
  const active = trimmed.length >= MIN_QUERY;

  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const result = await search(trimmed);
      if (!cancelled) setState({ query: trimmed, results: result.ok ? result.data : [] });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [active, trimmed, search]);

  const fresh = active && state.query === trimmed;
  return { results: fresh ? state.results : [], loading: active && !fresh };
}

export interface ProductTypeaheadProps {
  /** The line's description (free text until a product is picked). */
  readonly value: string;
  readonly onTextChange: (text: string) => void;
  readonly onPick: (product: ProductOption) => void;
  readonly search: ProductSearcher;
  readonly id?: string;
  readonly invalid?: boolean;
  readonly disabled?: boolean;
  readonly placeholder?: string;
  readonly 'aria-label'?: string;
}

/**
 * Keyboard-first item field: type to search the catalog (name, SKU, barcode), arrow keys to move,
 * Enter to pick, Escape to keep the typed text as a free-text line (services, one-offs).
 */
export function ProductTypeahead({
  value,
  onTextChange,
  onPick,
  search,
  id,
  invalid,
  disabled,
  placeholder,
  'aria-label': ariaLabel,
}: ProductTypeaheadProps) {
  const t = useTranslations('dashboard.sales.editor.search');
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const { results, loading } = useProductSearch(open ? value : '', search);
  const showList = open && (loading || results.length > 0 || value.trim().length >= MIN_QUERY);

  const pick = (product: ProductOption) => {
    onPick(product);
    setOpen(false);
    setActive(0);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!showList) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((index) => Math.min(index + 1, Math.max(results.length - 1, 0)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter') {
      const product = results[active];
      if (product) {
        event.preventDefault();
        pick(product);
      }
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <Popover open={showList} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <Input
          id={id}
          role="combobox"
          aria-label={ariaLabel}
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={showList && results[active] ? `${listId}-${active}` : undefined}
          aria-invalid={invalid ? true : undefined}
          autoComplete="off"
          value={value}
          disabled={disabled}
          placeholder={placeholder ?? t('placeholder')}
          onChange={(event) => {
            onTextChange(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(value.trim().length >= MIN_QUERY)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
        />
      </PopoverAnchor>
      <PopoverContent
        align="start"
        className="w-[min(32rem,calc(100vw-2rem))] p-1"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        {loading ? (
          <p className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
            <Spinner size="sm" /> {t('searching')}
          </p>
        ) : results.length === 0 ? (
          <p className="px-3 py-2 text-sm text-muted-foreground">{t('noMatch')}</p>
        ) : (
          <ul id={listId} role="listbox" aria-label={t('results')} className="grid max-h-72 overflow-y-auto">
            {results.map((product, index) => (
              <li
                key={product.variantId}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                className={cn(
                  'flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm',
                  index === active ? 'bg-muted' : 'hover:bg-muted/60',
                )}
                onMouseEnter={() => setActive(index)}
                onMouseDown={(event) => {
                  event.preventDefault();
                  pick(product);
                }}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{product.displayName}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[product.sku, product.barcode, product.hsnSac ? `HSN ${product.hsnSac}` : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <MoneyText value={product.unitPrice} className="shrink-0 tabular-nums" />
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
