'use client';

import type { MovementDto, MovementType } from '@pravah/inventory';
import { Badge } from '@pravah/ui-web/components/badge';
import {
  DataTable,
  createDataTableColumns,
  type DataTableColumn,
} from '@pravah/ui-web/components/data-table';
import { DatePicker } from '@pravah/ui-web/components/date-picker';
import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { LoadMore } from '@pravah/ui-web/components/pagination';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { toast } from '@pravah/ui-web/components/toaster';
import { History } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { MoneyText } from '@/components/money-text';
import { useTableUrl } from '@/components/data-table/data-table-shell';
import { formatQuantity, isNegativeQuantity } from '@/features/catalog/shared/quantity';
import type { Messages } from '@/i18n/messages';
import { loadMoreMovementsAction } from '../server/actions';
import type { ItemName, Location } from '../server/load';
import { useInventoryErrors } from '../shared/use-inventory-errors';

type ReferenceKey = keyof Messages['dashboard']['inventory']['movements']['references'];

const ANY = 'any';
const VIRTUALIZE_FROM = 60;

export interface MovementsViewProps {
  readonly orgSlug: string;
  readonly locations: readonly Location[];
  readonly types: readonly MovementType[];
  readonly movements: readonly MovementDto[];
  readonly names: Readonly<Record<string, ItemName>>;
  readonly nextCursor: string | null;
  readonly query: string;
  readonly filters: {
    readonly locationId: string | null;
    readonly type: MovementType | null;
    readonly from: string | null;
    readonly to: string | null;
  };
  readonly timeZone: string;
}

/** A picker date (local midnight) as the calendar day the URL carries, and back. */
function dayText(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function pickerDate(day: string | null): Date | null {
  if (day === null) return null;
  const [year = 1970, month = 1, date = 1] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
}

/** The movements ledger: every change with its reason and document, filterable, newest first. */
export function MovementsView({
  orgSlug,
  locations,
  types,
  movements,
  names,
  nextCursor,
  query,
  filters,
  timeZone,
}: MovementsViewProps) {
  const t = useTranslations('dashboard.inventory.movements');
  const tTypes = useTranslations('dashboard.inventory.movementTypes');
  const tReferences: { (key: ReferenceKey): string; has(key: string): boolean } = useTranslations(
    'dashboard.inventory.movements.references',
  );
  const referenceText = (type: string) => (tReferences.has(type) ? tReferences(type as ReferenceKey) : '—');
  const format = useFormatter();
  const locale = useLocale();
  const errors = useInventoryErrors();
  const { update, pending } = useTableUrl();
  const [more, setMore] = useState<{
    movements: readonly MovementDto[];
    names: Readonly<Record<string, ItemName>>;
    cursor: string | null;
  } | null>(null);
  const [loading, startLoading] = useTransition();
  const rows = more ? [...movements, ...more.movements] : movements;
  const allNames = more ? { ...names, ...more.names } : names;
  const cursor = more ? more.cursor : nextCursor;

  const loadMore = () => {
    if (cursor === null) return;
    startLoading(async () => {
      const result = await loadMoreMovementsAction({ orgSlug, query, cursor });
      if (!result.ok) {
        toast.error(errors.message(result.error));
        return;
      }
      setMore((current) => ({
        movements: [...(current?.movements ?? []), ...result.data.movements],
        names: { ...(current?.names ?? {}), ...result.data.names },
        cursor: result.data.nextCursor,
      }));
    });
  };

  const locationName = (id: string) => locations.find((location) => location.id === id)?.name ?? '—';
  const col = createDataTableColumns<MovementDto>();
  const columns: readonly DataTableColumn<MovementDto>[] = col.columns([
    col.accessor('occurredAt', {
      header: t('columns.date'),
      enableSorting: false,
      enableHiding: false,
      cell: ({ getValue }) => (
        <span className="whitespace-nowrap">{format.dateTime(new Date(getValue()), { dateStyle: 'medium', timeStyle: 'short', timeZone })}</span>
      ),
    }),
    col.accessor('variantId', {
      header: t('columns.item'),
      enableSorting: false,
      cell: ({ getValue }) => {
        const item = allNames[getValue()];
        return (
          <div className="min-w-40">
            <p className="font-medium">{item?.name ?? t('unknownItem')}</p>
            {item?.sku ? <p className="text-xs text-muted-foreground">{item.sku}</p> : null}
          </div>
        );
      },
    }),
    col.accessor('locationId', {
      header: t('columns.location'),
      enableSorting: false,
      cell: ({ getValue }) => <span className="whitespace-nowrap">{locationName(getValue())}</span>,
    }),
    col.accessor('type', {
      header: t('columns.type'),
      enableSorting: false,
      cell: ({ getValue }) => (
        <Badge variant="outline" size="sm">
          {tTypes(getValue())}
        </Badge>
      ),
    }),
    col.accessor('quantity', {
      header: t('columns.quantity'),
      enableSorting: false,
      cell: ({ row }) => {
        const negative = isNegativeQuantity(row.original.quantity);
        return (
          <span className={`whitespace-nowrap font-medium tabular-nums ${negative ? 'text-destructive' : 'text-success'}`}>
            {negative ? '' : '+'}
            {formatQuantity(row.original.quantity, locale)} {row.original.unit}
          </span>
        );
      },
    }),
    col.accessor('totalCost', {
      header: t('columns.value'),
      enableSorting: false,
      cell: ({ getValue }) => <MoneyText value={getValue()} className="whitespace-nowrap tabular-nums" />,
    }),
    col.accessor('reason', {
      header: t('columns.reason'),
      enableSorting: false,
      cell: ({ row }) => (
        <span className="line-clamp-2 text-muted-foreground">
          {row.original.reason ?? (row.original.reference ? referenceText(row.original.reference.type) : '—')}
        </span>
      ),
    }),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end" aria-busy={pending}>
        <SimpleSelect
          aria-label={t('location')}
          className="sm:w-48"
          value={filters.locationId ?? ANY}
          onValueChange={(value) => update({ filters: { location: value === ANY ? null : value } })}
          options={[{ value: ANY, label: t('allLocations') }, ...locations.map((location) => ({ value: location.id, label: location.name }))]}
        />
        <SimpleSelect
          aria-label={t('type')}
          className="sm:w-48"
          value={filters.type ?? ANY}
          onValueChange={(value) => update({ filters: { type: value === ANY ? null : value } })}
          options={[{ value: ANY, label: t('allTypes') }, ...types.map((type) => ({ value: type, label: tTypes(type) }))]}
        />
        <div className="sm:w-44">
          <DatePicker
            aria-label={t('from')}
            value={pickerDate(filters.from)}
            onValueChange={(date) => update({ filters: { from: date ? dayText(date) : null } })}
            labels={{ placeholder: t('from'), clear: t('clearDate') }}
          />
        </div>
        <div className="sm:w-44">
          <DatePicker
            aria-label={t('to')}
            value={pickerDate(filters.to)}
            onValueChange={(date) => update({ filters: { to: date ? dayText(date) : null } })}
            labels={{ placeholder: t('to'), clear: t('clearDate') }}
          />
        </div>
      </div>
      <DataTable
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        virtualize={rows.length > VIRTUALIZE_FROM}
        height={640}
        caption={t('caption')}
        emptyState={
          <EmptyState size="sm" icon={<History />} title={t('emptyTitle')} description={t('emptyDescription')} className="rounded-none border-0" />
        }
      />
      <LoadMore
        hasMore={cursor !== null}
        loading={loading}
        onLoadMore={loadMore}
        loaded={rows.length}
        labels={{ loadMore: t('loadMore'), loading: t('loadingMore'), allLoaded: t('allLoaded'), summary: (loaded) => t('loaded', { count: loaded }) }}
      />
    </div>
  );
}
