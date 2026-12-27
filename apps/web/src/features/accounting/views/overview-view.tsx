import { AGING_BUCKETS, templateKeyForBusinessType, chartTemplates } from '@pravah/accounting';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import { StatCard } from '@pravah/ui-web/components/stat-card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pravah/ui-web/components/table';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  BookOpen,
  CircleCheck,
  HandCoins,
  Landmark,
  Receipt,
  Scale,
} from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { MoneyText } from '@/components/money-text';
import { ChartTemplatePicker } from '../components/chart-template-picker';
import { LazyAgingChart } from '../components/lazy-aging-chart';
import { closingBalances } from '../model/balances';
import { getLedgerLabels } from '../server/labels';
import { valueOrFail, valueOrNull } from '../server/results';
import { type FinanceContext } from '../server/scope';
import { fiscalYearOf } from '../shared/dates';
import { sumMinor } from '../shared/money';
import { financePaths } from '../shared/paths';

const RECENT_JOURNALS = 8;

/**
 * The accounting overview: cash and bank balances, receivables and payables with their aging,
 * what needs attention (approvals, open past months, unmatched bank lines) and recent journals.
 * Everything loads in parallel; a failing side panel degrades to "unavailable", never the page.
 */
export async function OverviewView({ context }: { readonly context: FinanceContext }) {
  const { accounting, actor, today, currency } = context;
  const ctx = actor.ctx;
  const year = fiscalYearOf(today, context.fiscalYearStartMonth);
  const [accounts, trialBalance, banks, receivables, payables, recent, status, t, labels] =
    await Promise.all([
      accounting.queries.listAccounts.execute({}, ctx),
      accounting.queries.getTrialBalance.execute({ from: year.from, to: today }, ctx),
      accounting.queries.listBankAccounts.execute({}, ctx),
      accounting.queries.getAging.execute({ partyType: 'customer', asOf: today }, ctx),
      accounting.queries.getAging.execute({ partyType: 'vendor', asOf: today }, ctx),
      accounting.queries.listJournals.execute({ limit: RECENT_JOURNALS }, ctx),
      accounting.queries.getAccountingStatus.execute({ asOf: today }, ctx),
      getTranslations('dashboard.accounting'),
      getLedgerLabels(),
    ]);
  const paths = financePaths(context.orgSlug);

  if (valueOrFail(accounts).length === 0) {
    const suggested = templateKeyForBusinessType(actor.organization.businessType);
    return (
      <EmptyPageState
        icon={<BookOpen />}
        title={t('overview.setupTitle')}
        description={t('overview.setupDescription')}
        action={
          context.can.post ? (
            <ChartTemplatePicker
              orgSlug={context.orgSlug}
              suggested={suggested}
              templates={chartTemplates().map((template) => ({
                key: template.key,
                accountCount: template.accounts.length,
              }))}
            />
          ) : undefined
        }
      />
    );
  }

  const balances = closingBalances(valueOrFail(trialBalance));
  const bankRows = valueOrFail(banks).map((bank) => ({
    ...bank,
    balance: balances.get(bank.accountId) ?? '0',
  }));
  const cashTotal = sumMinor(bankRows.map((bank) => bank.balance));
  const aging = { customer: valueOrNull(receivables), vendor: valueOrNull(payables) };
  const statusValue = valueOrNull(status);
  const unmatched = statusValue
    ? statusValue.bankAccounts.reduce((sum, bank) => sum + bank.unmatchedLines, 0)
    : null;
  const alerts: { key: string; text: string; href: Route }[] = [];
  if (statusValue) {
    if (statusValue.pendingApprovals > 0) {
      alerts.push({
        key: 'approvals',
        text: t('overview.pendingApprovals', { count: statusValue.pendingApprovals }),
        href: paths.accounting.journals({ status: 'pending_approval' }),
      });
    }
    if (statusValue.draftJournals > 0) {
      alerts.push({
        key: 'drafts',
        text: t('overview.drafts', { count: statusValue.draftJournals }),
        href: paths.accounting.journals({ status: 'draft' }),
      });
    }
    if (statusValue.unlockedPastPeriods > 0) {
      alerts.push({
        key: 'periods',
        text: t('overview.unlockedPeriods', { count: statusValue.unlockedPastPeriods }),
        href: paths.accounting.periods(),
      });
    }
    if (unmatched !== null && unmatched > 0) {
      alerts.push({
        key: 'unmatched',
        text: t('overview.unreconciledHint', { count: unmatched }),
        href: paths.accounting.banking(),
      });
    }
  }

  const agingRows = AGING_BUCKETS.map((bucket) => ({
    bucket,
    label: t(`buckets.${bucket}`),
    receivables: aging.customer?.buckets[bucket].amount ?? '0',
    payables: aging.vendor?.buckets[bucket].amount ?? '0',
  }));

  return (
    <div className="grid gap-6">
      <section aria-label={t('overview.kpis')} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t('overview.cashAndBank')}
          icon={<Landmark />}
          value={<MoneyText value={{ amount: cashTotal, currency }} emphasis="hero" />}
          hint={t('overview.accountsHint', { count: bankRows.length })}
        />
        <StatCard
          label={t('overview.receivables')}
          icon={<HandCoins />}
          value={
            aging.customer ? (
              <MoneyText value={aging.customer.total} emphasis="hero" />
            ) : (
              t('overview.unavailable')
            )
          }
          hint={
            aging.customer
              ? t('overview.receivablesHint', { count: aging.customer.parties.length })
              : undefined
          }
        />
        <StatCard
          label={t('overview.payables')}
          icon={<Receipt />}
          value={
            aging.vendor ? (
              <MoneyText value={aging.vendor.total} emphasis="hero" />
            ) : (
              t('overview.unavailable')
            )
          }
          hint={
            aging.vendor
              ? t('overview.payablesHint', { count: aging.vendor.parties.length })
              : undefined
          }
        />
        <StatCard
          label={t('overview.unreconciled')}
          icon={<Scale />}
          value={unmatched ?? t('overview.unavailable')}
          hint={
            unmatched === null ? undefined : t('overview.unreconciledHint', { count: unmatched })
          }
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">{t('overview.accountsTitle')}</CardTitle>
            <Button asChild variant="ghost" size="sm" trailingIcon={<ArrowRight />}>
              <Link href={paths.accounting.banking()}>{t('overview.manageBanking')}</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {bankRows.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('overview.accountsEmpty')}</p>
            ) : (
              <ul className="divide-y divide-border">
                {bankRows.map((bank) => (
                  <li key={bank.id} className="flex items-center justify-between gap-3 py-3">
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <Banknote aria-hidden="true" className="size-4" />
                      </span>
                      <span className="grid min-w-0">
                        <span className="truncate text-sm font-medium">{bank.name}</span>
                        <span className="truncate text-xs text-muted-foreground">
                          {bank.isPettyCash
                            ? t('overview.pettyCash')
                            : [bank.bankName, bank.accountNumberMasked].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                    </span>
                    <Link
                      href={paths.reports.generalLedger(bank.accountId, {
                        from: year.from,
                        to: today,
                      })}
                      className="underline-offset-4 hover:underline"
                    >
                      <MoneyText value={{ amount: bank.balance, currency }} emphasis="strong" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('overview.alertsTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            {alerts.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <CircleCheck aria-hidden="true" className="size-4 text-success" />
                {statusValue ? t('overview.allClear') : t('overview.unavailable')}
              </p>
            ) : (
              <ul className="grid gap-2">
                {alerts.map((alert) => (
                  <li key={alert.key}>
                    <Link
                      href={alert.href}
                      className="flex items-start gap-2 rounded-lg p-2 text-sm hover:bg-muted"
                    >
                      <AlertTriangle
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-warning"
                      />
                      {alert.text}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">{t('overview.agingTitle')}</CardTitle>
          <div className="flex gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link href={paths.accounting.ledgers('customer')}>
                {t('overview.customerLedgers')}
              </Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href={paths.accounting.ledgers('vendor')}>{t('overview.vendorLedgers')}</Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('overview.agingBucket')}</TableHead>
                <TableHead className="text-right">{t('overview.agingReceivables')}</TableHead>
                <TableHead className="text-right">{t('overview.agingPayables')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {agingRows.map((row) => (
                <TableRow key={row.bucket}>
                  <TableCell>{row.label}</TableCell>
                  <TableCell className="text-right">
                    <MoneyText value={{ amount: row.receivables, currency }} />
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyText value={{ amount: row.payables, currency }} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <LazyAgingChart currency={currency} rows={agingRows} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-base">{t('overview.recentTitle')}</CardTitle>
          <Button asChild variant="ghost" size="sm" trailingIcon={<ArrowRight />}>
            <Link href={paths.accounting.journals()}>{t('overview.viewAll')}</Link>
          </Button>
        </CardHeader>
        <CardContent>
          {valueOrFail(recent).items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('overview.recentEmpty')}</p>
          ) : (
            <ul className="divide-y divide-border">
              {valueOrFail(recent).items.map((journal) => (
                <li key={journal.id}>
                  <Link
                    href={paths.accounting.journal(journal.id)}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 hover:bg-muted/40"
                  >
                    <span className="grid min-w-0 gap-0.5">
                      <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                        {journal.number ?? t(`status.${journal.status}`)}
                        <Badge variant="outline" size="sm">
                          {labels.source(journal.sourceType)}
                        </Badge>
                      </span>
                      <span className="truncate text-xs text-muted-foreground">
                        {journal.journalDate} · {journal.narration}
                      </span>
                    </span>
                    <MoneyText value={journal.totalDebit} emphasis="strong" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
