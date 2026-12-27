import { Badge, Button, Card, CardContent, CardFooter, CardHeader, CardTitle } from '@pravah/ui-web';
import { Building } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { roleLabelKey } from '@/components/dashboard/roles';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { formatDate } from '@/i18n/format';
import { dashboardBase } from '@/navigation/dashboard';
import { flagsOf, type ClientRow } from './practice';

/** One card per client: open periods, unreconciled banks, approvals and drafts, with shortcuts. */
export async function PracticeView({ clients }: { readonly clients: readonly ClientRow[] }) {
  const [t, tRoles, locale] = await Promise.all([
    getTranslations('dashboard.company.accountant'),
    getTranslations('dashboard.roles'),
    getLocale(),
  ]);
  if (clients.length === 0) {
    return <EmptyPageState icon={<Building />} title={t('emptyTitle')} description={t('emptyDescription')} />;
  }
  return (
    <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {clients.map((client) => {
        const base = dashboardBase(client.slug);
        const flags = client.status ? flagsOf(client.status) : null;
        const clear =
          flags !== null &&
          flags.unlockedPastPeriods + flags.unreconciledAccounts + flags.pendingApprovals + flags.draftJournals === 0;
        return (
          <li key={client.slug}>
            <Card className="flex h-full flex-col">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-base">{client.name}</CardTitle>
                  <Badge variant="secondary">{tRoles(roleLabelKey(client.roleKey))}</Badge>
                </div>
              </CardHeader>
              <CardContent className="grid flex-1 content-start gap-2 text-sm">
                {flags === null ? (
                  <p className="text-muted-foreground">{t('noStatus')}</p>
                ) : clear ? (
                  <Badge variant="success" className="w-fit">
                    {t('allClear')}
                  </Badge>
                ) : (
                  <ul className="grid gap-1.5">
                    {flags.unlockedPastPeriods > 0 ? (
                      <li>
                        <Link href={`${base}/accounting/periods` as Route} className="flex items-center gap-2 hover:underline">
                          <Badge variant="warning">{flags.unlockedPastPeriods}</Badge>
                          {client.status?.oldestUnlockedPeriodStart
                            ? t('unlockedSince', {
                                count: flags.unlockedPastPeriods,
                                date: formatDate(`${client.status.oldestUnlockedPeriodStart}T12:00:00Z`, { locale }),
                              })
                            : t('unlocked', { count: flags.unlockedPastPeriods })}
                        </Link>
                      </li>
                    ) : null}
                    {flags.unreconciledAccounts > 0 ? (
                      <li>
                        <Link href={`${base}/accounting/banking` as Route} className="flex items-center gap-2 hover:underline">
                          <Badge variant="warning">{flags.unreconciledAccounts}</Badge>
                          {t('unreconciled', { count: flags.unreconciledAccounts, lines: flags.unmatchedLines })}
                        </Link>
                      </li>
                    ) : null}
                    {flags.pendingApprovals > 0 ? (
                      <li className="flex items-center gap-2">
                        <Badge variant="info">{flags.pendingApprovals}</Badge>
                        {t('approvals', { count: flags.pendingApprovals })}
                      </li>
                    ) : null}
                    {flags.draftJournals > 0 ? (
                      <li className="flex items-center gap-2">
                        <Badge variant="outline">{flags.draftJournals}</Badge>
                        {t('drafts', { count: flags.draftJournals })}
                      </li>
                    ) : null}
                  </ul>
                )}
              </CardContent>
              <CardFooter className="flex flex-wrap gap-2">
                <Button asChild size="sm">
                  <Link href={`${base}/accounting` as Route}>{t('openBooks')}</Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href={`${base}/accounting/journals/new` as Route}>{t('adjust')}</Link>
                </Button>
                <Button asChild size="sm" variant="ghost">
                  <Link href={base as Route}>{t('openDashboard')}</Link>
                </Button>
              </CardFooter>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
