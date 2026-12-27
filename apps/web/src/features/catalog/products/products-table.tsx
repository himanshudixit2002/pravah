'use client';

import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import {
  DataTable,
  createDataTableColumns,
  type DataTableColumn,
} from '@pravah/ui-web/components/data-table';
import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { LoadMore } from '@pravah/ui-web/components/pagination';
import { toast } from '@pravah/ui-web/components/toaster';
import type { ColumnVisibilityState, RowSelectionState } from '@tanstack/react-table';
import { ImageIcon, PencilLine, SearchX } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { MoneyText } from '@/components/money-text';
import type { CategoryOption } from '../categories/category-tree';
import { catalogRoutes } from '../routes';
import { loadMoreProductsAction } from '../server/product-actions';
import { formatQuantity } from '../shared/quantity';
import { parseFlags, useStoredState } from '../shared/use-stored-state';
import { BulkEditDialog } from './bulk-edit-dialog';
import { MarketplaceBadges, ProductStatusBadge } from './product-badges';
import type { ProductRow } from './product-row';

export interface ProductsTableProps {
  readonly orgSlug: string;
  readonly initialRows: readonly ProductRow[];
  readonly initialCursor: string | null;
  /** The list's URL query string: "load more" asks for the next page of the same filters. */
  readonly query: string;
  readonly categories: readonly CategoryOption[];
  readonly taxSlabs: readonly number[];
  readonly canManage: boolean;
  readonly canPublish: boolean;
  readonly timeZone: string;
}

const COLUMNS_KEY = 'pravah.catalog.products.columns';

function uniqueById(rows: readonly ProductRow[]): ProductRow[] {
  return [...new Map(rows.map((row) => [row.id, row])).values()];
}
const ROW_HEIGHT = 64;
/** Beyond this many rows the table renders only what is on screen. */
const VIRTUALIZE_FROM = 60;

/**
 * The product list: thumbnails, prices, stock, category and marketplace flags, with column
 * choices remembered per browser, multi-select for bulk edits and keyset "load more". Long lists
 * are virtualised, so thousands of products scroll smoothly.
 */
export function ProductsTable({
  orgSlug,
  initialRows,
  initialCursor,
  query,
  categories,
  taxSlabs,
  canManage,
  canPublish,
  timeZone,
}: ProductsTableProps) {
  const t = useTranslations('dashboard.catalog.products');
  const tTable = useTranslations('common.table');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  // the first page always comes from the server (fresh after every refresh); pages loaded
  // afterwards are appended here until the filters change (the page re-keys this component)
  const [more, setMore] = useState<{ rows: readonly ProductRow[]; cursor: string | null } | null>(
    null,
  );
  const rows = more ? uniqueById([...initialRows, ...more.rows]) : initialRows;
  const cursor = more ? more.cursor : initialCursor;
  const [loading, startLoading] = useTransition();
  const [selection, setSelection] = useState<RowSelectionState>({});
  const [bulkOpen, setBulkOpen] = useState(false);
  const [visibility, setVisibility] = useStoredState<ColumnVisibilityState>(
    COLUMNS_KEY,
    { tags: false },
    parseFlags,
  );

  const loadMore = () => {
    if (cursor === null) return;
    startLoading(async () => {
      const result = await loadMoreProductsAction({ orgSlug, query, cursor });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      setMore((current) => ({
        rows: [...(current?.rows ?? []), ...result.data.rows],
        cursor: result.data.nextCursor,
      }));
    });
  };

  const col = createDataTableColumns<ProductRow>();
  const columns: readonly DataTableColumn<ProductRow>[] = col.columns([
    col.accessor('name', {
      header: t('columns.product'),
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => {
        const product = row.original;
        return (
          <div className="flex min-w-56 items-center gap-3">
            <div className="relative size-10 shrink-0 overflow-hidden rounded-md bg-muted">
              {product.thumbnailUrl ? (
                <Image src={product.thumbnailUrl} alt="" fill sizes="40px" className="object-cover" />
              ) : (
                <ImageIcon aria-hidden="true" className="absolute inset-0 m-auto size-4 text-muted-foreground" />
              )}
            </div>
            <div className="min-w-0">
              <Link
                href={catalogRoutes.product(orgSlug, product.id)}
                className="line-clamp-1 font-medium hover:underline"
                onClick={(event) => event.stopPropagation()}
              >
                {product.name}
              </Link>
              <p className="line-clamp-1 text-xs text-muted-foreground">
                {[
                  product.sku,
                  product.variantCount > 1 ? t('variantCount', { count: product.variantCount }) : null,
                  product.type === 'service' ? t('service') : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || t('noSku')}
              </p>
            </div>
          </div>
        );
      },
    }),
    col.accessor('status', {
      header: t('columns.status'),
      enableSorting: false,
      cell: ({ row }) => <ProductStatusBadge status={row.original.status} />,
    }),
    col.accessor('price', {
      header: t('columns.price'),
      enableSorting: false,
      cell: ({ row }) => {
        const price = row.original.price;
        if (!price) return <span className="text-muted-foreground">—</span>;
        return price.min.amount === price.max.amount ? (
          <MoneyText value={price.min} className="tabular-nums" />
        ) : (
          <span className="whitespace-nowrap tabular-nums">
            <MoneyText value={price.min} /> – <MoneyText value={price.max} />
          </span>
        );
      },
    }),
    col.accessor('stock', {
      header: t('columns.stock'),
      enableSorting: false,
      cell: ({ row }) => {
        const { stock, unit, type } = row.original;
        if (type === 'service' || stock === null) return <span className="text-muted-foreground">—</span>;
        return (
          <span className="flex items-center gap-2 whitespace-nowrap tabular-nums">
            {formatQuantity(stock.onHand, locale)} {unit}
            {stock.isLow ? (
              <Badge variant="warning" size="sm">
                {t('low')}
              </Badge>
            ) : null}
          </span>
        );
      },
    }),
    col.accessor('categoryPath', {
      header: t('columns.category'),
      enableSorting: false,
      cell: ({ getValue }) => (
        <span className="line-clamp-1 text-muted-foreground">{getValue() ?? t('uncategorised')}</span>
      ),
    }),
    col.display({
      id: 'marketplace',
      header: t('columns.marketplace'),
      cell: ({ row }) => (
        <MarketplaceBadges isPublished={row.original.isPublished} isFeatured={row.original.isFeatured} />
      ),
    }),
    col.accessor('tags', {
      header: t('columns.tags'),
      enableSorting: false,
      cell: ({ getValue }) => (
        <span className="flex flex-wrap gap-1">
          {getValue()
            .slice(0, 3)
            .map((tag) => (
              <Badge key={tag} variant="outline" size="sm">
                {tag}
              </Badge>
            ))}
        </span>
      ),
    }),
    col.accessor('updatedAt', {
      header: t('columns.updated'),
      enableSorting: false,
      cell: ({ getValue }) => (
        <span className="whitespace-nowrap text-muted-foreground">
          {format.dateTime(new Date(getValue()), { dateStyle: 'medium', timeZone })}
        </span>
      ),
    }),
  ]);

  const selectedIds = Object.entries(selection)
    .filter(([, selected]) => selected)
    .map(([id]) => id);
  const virtualize = rows.length > VIRTUALIZE_FROM;

  return (
    <div className="flex flex-col gap-3">
      <DataTable
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        enableRowSelection={canManage}
        rowSelection={selection}
        onRowSelectionChange={setSelection}
        columnVisibility={visibility}
        onColumnVisibilityChange={(updater) =>
          setVisibility(typeof updater === 'function' ? updater(visibility) : updater)
        }
        showColumnToggle
        virtualize={virtualize}
        height={virtualize ? 640 : undefined}
        estimateRowHeight={ROW_HEIGHT}
        onRowClick={(row) => router.push(catalogRoutes.product(orgSlug, row.original.id))}
        caption={t('caption')}
        toolbar={() =>
          selectedIds.length > 0 ? (
            <span className="flex items-center gap-2">
              <Button type="button" size="sm" leadingIcon={<PencilLine />} onClick={() => setBulkOpen(true)}>
                {t('bulkEdit')}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setSelection({})}>
                {t('clearSelection')}
              </Button>
            </span>
          ) : null
        }
        emptyState={
          <EmptyState
            size="sm"
            icon={<SearchX />}
            title={tTable('noResults')}
            description={tTable('noResultsDescription')}
            className="rounded-none border-0"
          />
        }
        labels={{
          columns: tTable('columns'),
          toggleColumns: t('toggleColumns'),
          selectAll: t('selectAll'),
          selectRow: t('selectRow'),
          selectedCount: (count) => t('selected', { count }),
          loading: t('loading'),
        }}
      />
      <LoadMore
        hasMore={cursor !== null}
        loading={loading}
        onLoadMore={loadMore}
        loaded={rows.length}
        labels={{
          loadMore: t('loadMore'),
          loading: t('loadingMore'),
          allLoaded: t('allLoaded', { count: rows.length }),
          summary: (loaded) => t('loaded', { count: loaded }),
        }}
      />
      <BulkEditDialog
        orgSlug={orgSlug}
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        productIds={selectedIds}
        categories={categories}
        taxSlabs={taxSlabs}
        canPublish={canPublish}
        onDone={() => {
          setSelection({});
          setMore(null);
        }}
      />
    </div>
  );
}
