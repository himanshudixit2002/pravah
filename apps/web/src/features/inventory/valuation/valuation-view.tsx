'use client';

import type { ValuationReportDto } from '@pravah/inventory';
import { Card, CardContent } from '@pravah/ui-web/components/card';
import {
  DataTable,
  createDataTableColumns,
  type DataTableColumn,
} from '@pravah/ui-web/components/data-table';
import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Scale } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { MoneyText } from '@/components/money-text';
import { useTableUrl } from '@/components/data-table/data-table-shell';
import { formatQuantity } from '@/features/catalog/shared/quantity';
import type { Location } from '../server/load';

type ValuationRow = ValuationReportDto['rows'][number];

const ANY = 'any';
const VIRTUALIZE_FROM = 60;

/** Stock value by item and location under the organization's method (FIFO or weighted average). */
export function ValuationView({
  report,
  locations,
}: {
  readonly report: ValuationReportDto;
  readonly locations: readonly Location[];
}) {
  const t = useTranslations('dashboard.inventory.valuation');
  const locale = useLocale();
  const { update, pending } = useTableUrl();
  const locationName = (id: string) => locations.find((location) => location.id === id)?.name ?? '—';

  const col = createDataTableColumns<ValuationRow>();
  const columns: readonly DataTableColumn<ValuationRow>[] = col.columns([
    col.accessor('productName', {
      header: t('columns.item'),
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => (
        <div>
          <p className="font-medium">
            {row.original.productName}
            {row.original.variantName ? <span className="text-muted-foreground"> · {row.original.variantName}</span> : null}
          </p>
          {row.original.sku ? <p className="text-xs text-muted-foreground">{row.original.sku}</p> : null}
        </div>
      ),
    }),
    col.accessor('locationId', { header: t('columns.location'), enableSorting: false, cell: ({ getValue }) => locationName(getValue()) }),
    col.accessor('onHand', {
      header: t('columns.onHand'),
      enableSorting: false,
      cell: ({ row }) => <span className="tabular-nums">{formatQuantity(row.original.onHand, locale)} {row.original.unit}</span>,
    }),
    col.accessor('averageCost', {
      header: t('columns.averageCost'),
      enableSorting: false,
      cell: ({ getValue }) => <MoneyText value={getValue()} className="tabular-nums" />,
    }),
    col.accessor('value', {
      header: t('columns.value'),
      enableSorting: false,
      cell: ({ getValue }) => <MoneyText value={getValue()} className="font-medium tabular-nums" />,
    }),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between" aria-busy={pending}>
        <SimpleSelect
          aria-label={t('location')}
          className="sm:w-48"
          value={report.locationId ?? ANY}
          onValueChange={(value) => update({ filters: { location: value === ANY ? null : value } })}
          options={[{ value: ANY, label: t('allLocations') }, ...locations.map((location) => ({ value: location.id, label: location.name }))]}
        />
        <Card>
          <CardContent className="flex items-baseline gap-3 p-4">
            <span className="text-sm text-muted-foreground">{t('total', { method: t(`methods.${report.method}`) })}</span>
            <MoneyText value={report.totalValue} emphasis="strong" />
          </CardContent>
        </Card>
      </div>
      <DataTable
        columns={columns}
        data={report.rows}
        getRowId={(row) => `${row.variantId}:${row.locationId}`}
        virtualize={report.rows.length > VIRTUALIZE_FROM}
        height={640}
        caption={t('caption')}
        emptyState={<EmptyState size="sm" icon={<Scale />} title={t('emptyTitle')} description={t('emptyDescription')} className="rounded-none border-0" />}
      />
    </div>
  );
}
