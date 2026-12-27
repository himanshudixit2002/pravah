import { ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { DataTableShell } from '@/components/data-table/data-table-shell';
import { PageShell } from '@/components/page-shell';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { VERIFICATION_FILTER_KEYS } from '@/features/admin/model/filters';
import { loadVerificationQueue } from '@/features/admin/verification/load-verification';
import { VerificationFilters } from '@/features/admin/verification/verification-filters';
import { VerificationTable } from '@/features/admin/verification/verification-table';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.admin.items');
  return { title: t('verification') };
}

/** `/admin/verification`: the verification queue (pending first); each request opens its review. */
export default async function AdminVerificationPage({
  searchParams,
}: PageProps<'/admin/verification'>) {
  const [query, t, tNav] = await Promise.all([
    searchParams,
    getTranslations('admin.verification'),
    getTranslations('nav.admin.items'),
  ]);
  const { page, status } = await loadVerificationQueue(query);
  return (
    <PageShell title={tNav('verification')} description={t('description')}>
      <DataTableShell
        paging={{ kind: 'cursor', nextCursor: page.nextCursor }}
        filterKeys={VERIFICATION_FILTER_KEYS}
        filters={<VerificationFilters />}
      >
        {page.items.length === 0 ? (
          <EmptyPageState
            icon={<ShieldCheck />}
            title={status === 'pending' ? t('emptyPendingTitle') : t('emptyTitle')}
            description={status === 'pending' ? t('emptyPendingDescription') : t('emptyDescription')}
          />
        ) : (
          <VerificationTable requests={page.items} />
        )}
      </DataTableShell>
    </PageShell>
  );
}
