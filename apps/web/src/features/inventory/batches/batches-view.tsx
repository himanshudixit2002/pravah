'use client';

import type { ExpiringBatchDto, SerialDto } from '@pravah/inventory';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import {
  DataTable,
  createDataTableColumns,
  type DataTableColumn,
} from '@pravah/ui-web/components/data-table';
import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { Input } from '@pravah/ui-web/components/input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { CalendarClock, Hash } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { useTableUrl } from '@/components/data-table/data-table-shell';
import { formatQuantity } from '@/features/catalog/shared/quantity';
import { lookupSerialAction } from '../server/actions';
import type { Location } from '../server/load';
import { useInventoryErrors } from '../shared/use-inventory-errors';

const WINDOWS = ['7', '30', '60', '90'] as const;
const DEFAULT_WINDOW = 'org';

export interface BatchesViewProps {
  readonly orgSlug: string;
  readonly batches: readonly ExpiringBatchDto[];
  readonly locations: readonly Location[];
  readonly days: number | null;
  readonly timeZone: string;
}

/** Lots expiring soon (expired ones first) and a serial number lookup. */
export function BatchesView({ orgSlug, batches, locations, days, timeZone }: BatchesViewProps) {
  const t = useTranslations('dashboard.inventory.batches');
  const format = useFormatter();
  const locale = useLocale();
  const errors = useInventoryErrors();
  const { update, pending } = useTableUrl();
  const [serial, setSerial] = useState('');
  const [found, setFound] = useState<SerialDto | null | undefined>(undefined);
  const [failure, setFailure] = useState<string | null>(null);
  const [looking, startLooking] = useTransition();
  const locationName = (id: string | null) => locations.find((location) => location.id === id)?.name ?? '—';

  const col = createDataTableColumns<ExpiringBatchDto>();
  const columns: readonly DataTableColumn<ExpiringBatchDto>[] = col.columns([
    col.accessor('productName', {
      header: t('columns.item'),
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => (
        <span className="font-medium">
          {row.original.productName}
          {row.original.variantName ? <span className="text-muted-foreground"> · {row.original.variantName}</span> : null}
        </span>
      ),
    }),
    col.accessor('batchNumber', {
      header: t('columns.batch'),
      enableSorting: false,
      cell: ({ getValue }) => <span className="font-mono text-xs">{getValue()}</span>,
    }),
    col.accessor('locationId', {
      header: t('columns.location'),
      enableSorting: false,
      cell: ({ getValue }) => locationName(getValue()),
    }),
    col.accessor('quantity', {
      header: t('columns.quantity'),
      enableSorting: false,
      cell: ({ row }) => (
        <span className="tabular-nums">
          {formatQuantity(row.original.quantity, locale)} {row.original.unit}
        </span>
      ),
    }),
    col.accessor('expiryDate', {
      header: t('columns.expiry'),
      enableSorting: false,
      cell: ({ row }) => (
        <span className="flex flex-wrap items-center gap-2">
          {format.dateTime(new Date(`${row.original.expiryDate}T00:00:00`), { dateStyle: 'medium' })}
          <Badge variant={row.original.isExpired ? 'destructive' : row.original.daysToExpiry <= 7 ? 'warning' : 'secondary'} size="sm">
            {row.original.isExpired ? t('expired') : t('daysLeft', { count: row.original.daysToExpiry })}
          </Badge>
        </span>
      ),
    }),
  ]);

  const lookup = () => {
    const value = serial.trim();
    if (value === '') return;
    startLooking(async () => {
      const result = await lookupSerialAction({ orgSlug, serial: value });
      if (result.ok) {
        setFound(result.data);
        setFailure(null);
      } else {
        setFailure(errors.message(result.error));
      }
    });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <section className="flex flex-col gap-4" aria-labelledby="expiring-heading">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between" aria-busy={pending}>
          <h2 id="expiring-heading" className="font-display text-lg font-semibold">
            {t('expiringTitle')}
          </h2>
          <SimpleSelect
            aria-label={t('window')}
            className="sm:w-48"
            value={days === null ? DEFAULT_WINDOW : String(days)}
            onValueChange={(value) => update({ filters: { days: value === DEFAULT_WINDOW ? null : value } })}
            options={[
              { value: DEFAULT_WINDOW, label: t('windowDefault') },
              ...WINDOWS.map((window) => ({ value: window, label: t('windowDays', { count: Number(window) }) })),
            ]}
          />
        </div>
        <DataTable
          columns={columns}
          data={batches}
          getRowId={(row) => `${row.batchId}:${row.locationId}`}
          caption={t('expiringTitle')}
          emptyState={
            <EmptyState size="sm" icon={<CalendarClock />} title={t('emptyTitle')} description={t('emptyDescription')} className="rounded-none border-0" />
          }
        />
      </section>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Hash aria-hidden="true" className="size-5" />
            {t('serialTitle')}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              lookup();
            }}
          >
            <Input
              value={serial}
              onChange={(event) => setSerial(event.target.value)}
              placeholder={t('serialPlaceholder')}
              aria-label={t('serialPlaceholder')}
              maxLength={100}
              autoComplete="off"
            />
            <Button type="submit" loading={looking}>
              {t('look')}
            </Button>
          </form>
          <div aria-live="polite" className="text-sm">
            {failure ? (
              <p className="text-destructive">{failure}</p>
            ) : found === null ? (
              <p className="text-muted-foreground">{t('serialNotFound')}</p>
            ) : found ? (
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                <dt className="text-muted-foreground">{t('serialItem')}</dt>
                <dd className="font-medium">
                  {found.productName}
                  {found.variantName ? ` · ${found.variantName}` : ''}
                </dd>
                <dt className="text-muted-foreground">{t('serialStatus')}</dt>
                <dd>
                  <Badge variant="outline" size="sm">
                    {t(`serialStatuses.${found.status}`)}
                  </Badge>
                </dd>
                <dt className="text-muted-foreground">{t('serialLocation')}</dt>
                <dd>{locationName(found.locationId)}</dd>
                <dt className="text-muted-foreground">{t('serialUpdated')}</dt>
                <dd>{format.dateTime(new Date(found.updatedAt), { dateStyle: 'medium', timeZone })}</dd>
              </dl>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
