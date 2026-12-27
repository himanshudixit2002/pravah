'use client';

import type { StockLevelDto } from '@pravah/inventory';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import {
  DataTable,
  createDataTableColumns,
  type DataTableColumn,
} from '@pravah/ui-web/components/data-table';
import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { Input } from '@pravah/ui-web/components/input';
import { LoadMore } from '@pravah/ui-web/components/pagination';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Switch } from '@pravah/ui-web/components/switch';
import { toast } from '@pravah/ui-web/components/toaster';
import { PackageSearch, ScanBarcode, Search, SlidersHorizontal } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState, useTransition } from 'react';
import { MoneyText } from '@/components/money-text';
import { useTableUrl } from '@/components/data-table/data-table-shell';
import { formatQuantity } from '@/features/catalog/shared/quantity';
import { loadMoreStockAction } from '../server/actions';
import type { Location } from '../server/load';
import { useInventoryErrors } from '../shared/use-inventory-errors';
import { AdjustDialog, type AdjustTarget } from './adjust-dialog';
import { ReorderLevelCell } from './reorder-level-cell';
import { ScannerDialog } from './scanner-dialog';

const ANY = 'any';
const VIRTUALIZE_FROM = 60;

export interface StockViewProps {
  readonly orgSlug: string;
  readonly locations: readonly Location[];
  readonly levels: readonly StockLevelDto[];
  readonly nextCursor: string | null;
  readonly query: string;
  readonly filters: { readonly locationId: string | null; readonly search: string; readonly lowOnly: boolean };
  readonly canAdjust: boolean;
}

function rowKey(level: Pick<StockLevelDto, 'variantId' | 'locationId'>): string {
  return `${level.variantId}:${level.locationId}`;
}

/**
 * Stock per location: on hand, reserved, available and incoming, low-stock badges, the low-stock
 * level edited in place, an adjust dialog and the barcode stock check.
 */
export function StockView({ orgSlug, locations, levels, nextCursor, query, filters, canAdjust }: StockViewProps) {
  const t = useTranslations('dashboard.inventory.stock');
  const locale = useLocale();
  const errors = useInventoryErrors();
  const { update, pending: navigating } = useTableUrl();
  const [text, setText] = useState(filters.search);
  const [more, setMore] = useState<{ levels: readonly StockLevelDto[]; cursor: string | null } | null>(null);
  const [loading, startLoading] = useTransition();
  const [adjusting, setAdjusting] = useState<AdjustTarget | null>(null);
  const [scanning, setScanning] = useState(false);
  const rows = more ? [...new Map([...levels, ...more.levels].map((level) => [rowKey(level), level])).values()] : levels;
  const cursor = more ? more.cursor : nextCursor;

  useEffect(() => {
    if (text.trim() === filters.search) return undefined;
    const timer = window.setTimeout(() => update({ q: text }), 300);
    return () => window.clearTimeout(timer);
  });

  const loadMore = () => {
    if (cursor === null) return;
    startLoading(async () => {
      const result = await loadMoreStockAction({ orgSlug, query, cursor });
      if (!result.ok) {
        toast.error(errors.message(result.error));
        return;
      }
      setMore((current) => ({ levels: [...(current?.levels ?? []), ...result.data.levels], cursor: result.data.nextCursor }));
    });
  };

  const locationName = (id: string) => locations.find((location) => location.id === id)?.name ?? '—';
  const quantity = (value: string, unit: string) => `${formatQuantity(value, locale)} ${unit}`;

  const col = createDataTableColumns<StockLevelDto>();
  const columns: readonly DataTableColumn<StockLevelDto>[] = col.columns([
    col.accessor('productName', {
      header: t('columns.item'),
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => (
        <div className="min-w-48">
          <p className="font-medium">
            {row.original.productName}
            {row.original.variantName ? <span className="text-muted-foreground"> · {row.original.variantName}</span> : null}
          </p>
          {row.original.sku ? <p className="text-xs text-muted-foreground">{row.original.sku}</p> : null}
        </div>
      ),
    }),
    col.accessor('locationId', {
      header: t('columns.location'),
      enableSorting: false,
      cell: ({ getValue }) => <span className="whitespace-nowrap">{locationName(getValue())}</span>,
    }),
    col.accessor('onHand', {
      header: t('columns.onHand'),
      enableSorting: false,
      cell: ({ row }) => (
        <span className="flex items-center gap-2 whitespace-nowrap tabular-nums">
          {quantity(row.original.onHand, row.original.unit)}
          {row.original.isLow ? (
            <Badge variant="warning" size="sm">
              {t('low')}
            </Badge>
          ) : null}
        </span>
      ),
    }),
    col.accessor('reserved', {
      header: t('columns.reserved'),
      enableSorting: false,
      cell: ({ row }) => <span className="whitespace-nowrap tabular-nums text-muted-foreground">{quantity(row.original.reserved, row.original.unit)}</span>,
    }),
    col.accessor('available', {
      header: t('columns.available'),
      enableSorting: false,
      cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{quantity(row.original.available, row.original.unit)}</span>,
    }),
    col.accessor('incoming', {
      header: t('columns.incoming'),
      enableSorting: false,
      cell: ({ row }) => <span className="whitespace-nowrap tabular-nums text-muted-foreground">{quantity(row.original.incoming, row.original.unit)}</span>,
    }),
    col.accessor('reorderLevel', {
      header: t('columns.reorder'),
      enableSorting: false,
      cell: ({ row }) => (
        <ReorderLevelCell
          key={`${rowKey(row.original)}:${row.original.reorderLevel ?? ''}`}
          orgSlug={orgSlug}
          variantId={row.original.variantId}
          locationId={row.original.locationId}
          itemName={row.original.productName}
          level={row.original.reorderLevel}
          overridden={row.original.reorderLevelOverride !== null}
          editable={canAdjust}
        />
      ),
    }),
    col.accessor('value', {
      header: t('columns.value'),
      enableSorting: false,
      cell: ({ getValue }) => <MoneyText value={getValue()} className="whitespace-nowrap tabular-nums" />,
    }),
    col.display({
      id: 'actions',
      header: t('columns.actions'),
      cell: ({ row }) =>
        canAdjust ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            leadingIcon={<SlidersHorizontal />}
            aria-label={t('adjustItem', { name: row.original.productName })}
            onClick={() =>
              setAdjusting({
                variantId: row.original.variantId,
                name: row.original.variantName ? `${row.original.productName} · ${row.original.variantName}` : row.original.productName,
                unit: row.original.unit,
                locationId: row.original.locationId,
              })
            }
          >
            {t('adjust')}
          </Button>
        ) : null,
    }),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center" aria-busy={navigating}>
        <div className="relative w-full sm:max-w-xs">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={t('search')}
            aria-label={t('search')}
            className="pl-9"
            maxLength={100}
          />
        </div>
        <SimpleSelect
          aria-label={t('location')}
          className="sm:w-48"
          value={filters.locationId ?? ANY}
          onValueChange={(value) => update({ filters: { location: value === ANY ? null : value } })}
          options={[{ value: ANY, label: t('allLocations') }, ...locations.map((location) => ({ value: location.id, label: location.name }))]}
        />
        <Switch
          checked={filters.lowOnly}
          onCheckedChange={(checked) => update({ filters: { low: checked ? '1' : null } })}
          label={t('lowOnly')}
        />
        <Button type="button" variant="outline" leadingIcon={<ScanBarcode />} onClick={() => setScanning(true)} className="sm:ml-auto">
          {t('scan')}
        </Button>
      </div>
      <DataTable
        columns={columns}
        data={rows}
        getRowId={rowKey}
        virtualize={rows.length > VIRTUALIZE_FROM}
        height={640}
        estimateRowHeight={60}
        caption={t('caption')}
        emptyState={
          <EmptyState
            size="sm"
            icon={<PackageSearch />}
            title={filters.search || filters.lowOnly || filters.locationId ? t('noMatches') : t('emptyTitle')}
            description={filters.search || filters.lowOnly || filters.locationId ? t('noMatchesHint') : t('emptyDescription')}
            className="rounded-none border-0"
          />
        }
      />
      <LoadMore
        hasMore={cursor !== null}
        loading={loading}
        onLoadMore={loadMore}
        loaded={rows.length}
        labels={{
          loadMore: t('loadMore'),
          loading: t('loadingMore'),
          allLoaded: t('allLoaded'),
          summary: (loaded) => t('loaded', { count: loaded }),
        }}
      />
      <AdjustDialog orgSlug={orgSlug} locations={locations} target={adjusting} onClose={() => setAdjusting(null)} />
      <ScannerDialog orgSlug={orgSlug} locations={locations} open={scanning} onOpenChange={setScanning} />
    </div>
  );
}
