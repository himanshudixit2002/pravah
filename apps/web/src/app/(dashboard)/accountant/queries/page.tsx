import { Badge } from '@pravah/ui-web';
import { MessageSquareText } from 'lucide-react';
import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { MoneyText } from '@/components/money-text';
import { PageShell } from '@/components/page-shell';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { loadPendingJournals } from '@/features/company/accountant/load-queries';
import { formatDate } from '@/i18n/format';
import { dashboardBase } from '@/navigation/dashboard';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.accountant.items');
  return { title: t('queries') };
}

/** `/accountant/queries`: journals waiting for a decision across every client (read-only for now). */
export default async function AccountantQueriesPage() {
  const [journals, t, tNav, locale] = await Promise.all([
    loadPendingJournals(),
    getTranslations('dashboard.company.accountant.queries'),
    getTranslations('nav.accountant.items'),
    getLocale(),
  ]);
  return (
    <PageShell title={tNav('queries')} description={t('description')}>
      {journals.length === 0 ? (
        <EmptyPageState icon={<MessageSquareText />} title={t('emptyTitle')} description={t('emptyDescription')} />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {journals.map(({ clientSlug, clientName, journal }) => (
            <li key={journal.id}>
              <Link
                href={`${dashboardBase(clientSlug)}/accounting/journals/${journal.id}` as Route}
                className="flex flex-col gap-2 p-4 outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{journal.narration}</span>
                  <span className="text-xs text-muted-foreground">
                    {clientName} · {journal.number ?? t('unnumbered')} ·{' '}
                    {formatDate(`${journal.journalDate}T12:00:00Z`, { locale })}
                  </span>
                </span>
                <span className="flex items-center gap-3">
                  <MoneyText value={journal.totalDebit} />
                  <Badge variant="info">{t('awaiting')}</Badge>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
