'use client';

import { type CustomerListItemDto } from '@pravah/customers';
import { Avatar, AvatarFallback, initialsOf } from '@pravah/ui-web/components/avatar';
import { Badge } from '@pravah/ui-web/components/badge';
import {
  createDataTableColumns,
  DataTable,
  type DataTableColumn,
} from '@pravah/ui-web/components/data-table';
import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { Link2, SearchX } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { MoneyText } from '@/components/money-text';
import { customerRoutes } from '@/features/sales/common/routes';

/** Rows past this count render through TanStack Virtual (segment views show up to 50). */
const VIRTUALIZE_FROM = 30;
const ROW_HEIGHT = 60;

export interface CustomersTableProps {
  readonly orgSlug: string;
  readonly rows: readonly CustomerListItemDto[];
  readonly timeZone: string;
}

/** The customer list: contacts, type, tags, purchase stats and link state; a row opens the 360. */
export function CustomersTable({ orgSlug, rows, timeZone }: CustomersTableProps) {
  const t = useTranslations('dashboard.customers.list');
  const tTable = useTranslations('common.table');
  const format = useFormatter();
  const router = useRouter();

  const col = createDataTableColumns<CustomerListItemDto>();
  const columns: readonly DataTableColumn<CustomerListItemDto>[] = col.columns([
    col.accessor('displayName', {
      header: t('columns.customer'),
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => {
        const customer = row.original;
        return (
          <div className="flex min-w-52 items-center gap-3">
            <Avatar size="sm">
              <AvatarFallback>{initialsOf(customer.displayName)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <Link
                href={customerRoutes.customer(orgSlug, customer.id)}
                className="line-clamp-1 font-medium hover:underline"
                onClick={(event) => event.stopPropagation()}
              >
                {customer.displayName}
              </Link>
              <p className="line-clamp-1 text-xs text-muted-foreground">
                {[customer.phone, customer.email].filter(Boolean).join(' · ') || t('noContact')}
              </p>
            </div>
          </div>
        );
      },
    }),
    col.accessor('isB2b', {
      header: t('columns.type'),
      enableSorting: false,
      cell: ({ row }) =>
        row.original.isB2b ? (
          <Badge variant="info" size="sm">
            {t('b2b')}
          </Badge>
        ) : (
          <span className="text-sm text-muted-foreground">{t('b2c')}</span>
        ),
    }),
    col.accessor('tags', {
      header: t('columns.tags'),
      enableSorting: false,
      cell: ({ getValue }) => (
        <span className="flex max-w-48 flex-wrap gap-1">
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
    col.display({
      id: 'visits',
      header: t('columns.visits'),
      cell: ({ row }) => (
        <span className="tabular-nums">
          {row.original.stats ? format.number(row.original.stats.visitCount) : '—'}
        </span>
      ),
    }),
    col.display({
      id: 'lifetimeSpend',
      header: t('columns.lifetimeSpend'),
      cell: ({ row }) =>
        row.original.stats ? (
          <MoneyText value={row.original.stats.lifetimeSpend} className="tabular-nums" />
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    }),
    col.display({
      id: 'outstanding',
      header: t('columns.outstanding'),
      cell: ({ row }) => {
        const outstanding = row.original.stats?.outstanding;
        if (!outstanding) return <span className="text-muted-foreground">—</span>;
        return BigInt(outstanding.amount) > 0n ? (
          <MoneyText value={outstanding} className="font-medium text-warning tabular-nums" />
        ) : (
          <MoneyText value={outstanding} className="text-muted-foreground tabular-nums" />
        );
      },
    }),
    col.accessor('linked', {
      header: t('columns.linked'),
      enableSorting: false,
      cell: ({ getValue }) =>
        getValue() ? (
          <Badge variant="success" size="sm" icon={<Link2 className="size-3" aria-hidden="true" />}>
            {t('linked')}
          </Badge>
        ) : (
          <span className="text-sm text-muted-foreground">{t('notLinked')}</span>
        ),
    }),
    col.accessor('createdAt', {
      header: t('columns.added'),
      enableSorting: false,
      cell: ({ getValue }) => (
        <span className="whitespace-nowrap text-muted-foreground">
          {format.dateTime(new Date(getValue()), { dateStyle: 'medium', timeZone })}
        </span>
      ),
    }),
  ]);

  const virtualize = rows.length > VIRTUALIZE_FROM;

  return (
    <DataTable
      columns={columns}
      data={rows}
      getRowId={(row) => row.id}
      virtualize={virtualize}
      height={virtualize ? 640 : undefined}
      estimateRowHeight={ROW_HEIGHT}
      stickyHeader
      onRowClick={(row) => router.push(customerRoutes.customer(orgSlug, row.original.id))}
      caption={t('caption')}
      emptyState={
        <EmptyState
          size="sm"
          icon={<SearchX />}
          title={tTable('noResults')}
          description={tTable('noResultsDescription')}
          className="rounded-none border-0"
        />
      }
      labels={{ columns: tTable('columns'), loading: t('loading') }}
    />
  );
}
