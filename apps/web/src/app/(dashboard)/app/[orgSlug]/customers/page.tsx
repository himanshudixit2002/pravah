import { Button } from '@pravah/ui-web/components/button';
import { FileUp, Filter, GitMerge, Users } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { DataTableShell } from '@/components/data-table/data-table-shell';
import { PageShell } from '@/components/page-shell';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { CustomerFilters } from '@/features/customers/components/customer-filters';
import { NewCustomerButton } from '@/features/customers/components/customer-dialogs';
import { CustomersTable } from '@/features/customers/components/customers-table';
import { ExportCustomersButton } from '@/features/customers/components/export-button';
import {
  CUSTOMER_FILTER_KEYS,
  isFiltered,
  readCustomerListParams,
} from '@/features/customers/model/list-params';
import { loadCustomersPage } from '@/features/customers/server/load';
import { Alert } from '@/features/sales/common/alert';
import { customerRoutes } from '@/features/sales/common/routes';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.customers.list');
  return { title: t('title') };
}

/**
 * The CRM list: search, segment and type filters in the URL, keyset pages, import, export,
 * duplicate finder and segments. A segment shows its live size with its first customers.
 */
export default async function CustomersPage({
  params,
  searchParams,
}: PageProps<'/app/[orgSlug]/customers'>) {
  const [{ orgSlug }, query, t] = await Promise.all([
    params,
    searchParams,
    getTranslations('dashboard.customers.list'),
  ]);
  const listParams = readCustomerListParams(query);
  const data = await loadCustomersPage(orgSlug, listParams);
  const { permissions } = data;

  const actions = (
    <>
      <Button asChild variant="ghost" leadingIcon={<Filter />}>
        <Link href={customerRoutes.segments(orgSlug)}>{t('segments')}</Link>
      </Button>
      <Button asChild variant="ghost" leadingIcon={<GitMerge />}>
        <Link href={customerRoutes.duplicates(orgSlug)}>{t('duplicates')}</Link>
      </Button>
      {permissions.manage ? (
        <Button asChild variant="outline" leadingIcon={<FileUp />}>
          <Link href={customerRoutes.importCustomers(orgSlug)}>{t('import')}</Link>
        </Button>
      ) : null}
      {permissions.export ? <ExportCustomersButton orgSlug={orgSlug} params={listParams} /> : null}
      {permissions.manage ? <NewCustomerButton orgSlug={orgSlug} /> : null}
    </>
  );

  if (data.rows.length === 0 && !isFiltered(listParams) && listParams.cursor === null) {
    return (
      <PageShell title={t('title')} description={t('description')} actions={actions}>
        <EmptyPageState
          icon={<Users />}
          title={t('empty.title')}
          description={t('empty.description')}
          action={permissions.manage ? <NewCustomerButton orgSlug={orgSlug} /> : undefined}
          secondaryAction={
            permissions.manage ? (
              <Button asChild variant="outline" leadingIcon={<FileUp />}>
                <Link href={customerRoutes.importCustomers(orgSlug)}>{t('empty.import')}</Link>
              </Button>
            ) : undefined
          }
        />
      </PageShell>
    );
  }

  return (
    <PageShell title={t('title')} description={t('description')} actions={actions}>
      <DataTableShell
        paging={{ kind: 'cursor', nextCursor: data.nextCursor }}
        filterKeys={CUSTOMER_FILTER_KEYS}
        searchLabel={t('search')}
        filters={<CustomerFilters params={listParams} segments={data.segments} />}
      >
        <div className="flex flex-col gap-3">
          {data.segmentView ? (
            <Alert tone="info" title={data.segmentView.segment.name}>
              {data.segmentView.count > data.rows.length
                ? t('segmentSample', { count: data.segmentView.count, shown: data.rows.length })
                : t('segmentCount', { count: data.segmentView.count })}
            </Alert>
          ) : null}
          <CustomersTable orgSlug={orgSlug} rows={data.rows} timeZone={data.timeZone} />
        </div>
      </DataTableShell>
    </PageShell>
  );
}
