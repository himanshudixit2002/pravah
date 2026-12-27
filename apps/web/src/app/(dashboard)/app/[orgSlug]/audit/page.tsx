import { ScrollText } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { AuditExportButton } from '@/features/company/audit/audit-export-button';
import { AuditFilterBar } from '@/features/company/audit/audit-filter-bar';
import { auditSearch } from '@/features/company/audit/audit-filters';
import { AuditLog, AuditPager } from '@/features/company/audit/audit-log';
import { loadAuditPage } from '@/features/company/audit/load-audit';
import { dashboardBase } from '@/navigation/dashboard';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.company.audit');
  return { title: t('title') };
}

/**
 * `/app/[orgSlug]/audit`: the audit log with URL filters, keyset pages, before/after diffs and a
 * CSV export of the filtered log (`audit.view`).
 */
export default async function AuditPage({ params, searchParams }: PageProps<'/app/[orgSlug]/audit'>) {
  const [{ orgSlug }, query] = await Promise.all([params, searchParams]);
  const [data, t] = await Promise.all([
    loadAuditPage(orgSlug, query),
    getTranslations('dashboard.company.audit'),
  ]);
  const base = `${dashboardBase(orgSlug)}/audit`;
  const filters = { ...data.values, cursor: '' };
  const href = (search: string) => (search ? `${base}?${search}` : base);
  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      actions={<AuditExportButton orgSlug={orgSlug} filter={data.exportFilter} />}
    >
      <div className="grid gap-4">
        <AuditFilterBar key={auditSearch(filters)} values={data.values} />
        {data.entries.length === 0 ? (
          <EmptyPageState icon={<ScrollText />} title={t('emptyTitle')} description={t('emptyDescription')} />
        ) : (
          <AuditLog entries={data.entries} currentUserId={data.currentUserId} timeZone={data.timeZone} />
        )}
        <AuditPager
          newerHref={data.values.cursor ? href(auditSearch(filters)) : null}
          olderHref={data.nextCursor ? href(auditSearch({ ...filters, cursor: data.nextCursor })) : null}
        />
      </div>
    </PageShell>
  );
}
