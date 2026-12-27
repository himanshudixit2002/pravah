import {
  AGING_BUCKETS,
  type AccountDto,
  type AgingDto,
  type DayBookDto,
  type GeneralLedgerDto,
  type RegisterDto,
  type TaxSummaryDto,
  type TrialBalanceDto,
} from '@pravah/accounting';
import { Badge } from '@pravah/ui-web/components/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@pravah/ui-web/components/table';
import { BookOpen, MousePointerClick } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { MoneyText } from '@/components/money-text';
import { cn } from '@/lib/cn';
import { getLedgerLabels } from '@/features/accounting/server/labels';
import { shortReference } from '@/features/accounting/server/party-names';
import { type DateRange } from '@/features/accounting/shared/dates';
import { financePaths, sourceDocumentPath } from '@/features/accounting/shared/paths';
import { LazyReportChart } from '../components/lazy-report-chart';
import { formatBasisPoints } from '../model/statements';
import { BalanceBadge, Figure } from './statement-views';

interface DrillDown {
  readonly orgSlug: string;
  readonly range: DateRange;
}

const zeroOr = (amount: string) => (amount === '0' ? null : amount);

export async function TrialBalanceView({
  report,
  drill,
}: {
  readonly report: TrialBalanceDto;
  readonly drill: DrillDown;
}) {
  const [t, tTypes] = await Promise.all([
    getTranslations('dashboard.reports'),
    getTranslations('dashboard.accounting.typeSingular'),
  ]);
  const paths = financePaths(drill.orgSlug).reports;
  const byType = (['asset', 'liability', 'equity', 'income', 'expense'] as const).map((type) => {
    const rows = report.rows.filter((row) => row.type === type);
    const total = (side: 'debit' | 'credit') =>
      rows.reduce((sum, row) => sum + BigInt(row[side].amount), 0n).toString();
    return { name: tTypes(type), debit: total('debit'), credit: total('credit') };
  });
  return (
    <div className="grid gap-4">
      <BalanceBadge balanced={report.isBalanced} />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('charts.movement')}</CardTitle>
        </CardHeader>
        <CardContent>
          <LazyReportChart
            kind="bar"
            caption={t('charts.movement')}
            categoryLabel={t('columns.type')}
            currency={report.totals.debit.currency}
            data={byType}
            xKey="name"
            series={[
              { key: 'debit', label: t('columns.debit') },
              { key: 'credit', label: t('columns.credit') },
            ]}
          />
        </CardContent>
      </Card>
      <div className="overflow-x-auto rounded-xl border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('columns.account')}</TableHead>
              <TableHead className="text-right">{t('columns.openingDebit')}</TableHead>
              <TableHead className="text-right">{t('columns.openingCredit')}</TableHead>
              <TableHead className="text-right">{t('columns.debit')}</TableHead>
              <TableHead className="text-right">{t('columns.credit')}</TableHead>
              <TableHead className="text-right">{t('columns.closingDebit')}</TableHead>
              <TableHead className="text-right">{t('columns.closingCredit')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.rows.map((row) => (
              <TableRow key={row.accountId}>
                <TableCell className="min-w-56">
                  <Link
                    href={paths.generalLedger(row.accountId, drill.range)}
                    className="hover:underline"
                  >
                    <span className="me-2 font-mono text-xs text-muted-foreground">{row.code}</span>
                    {row.name}
                  </Link>
                  <span className="block text-xs text-muted-foreground">{tTypes(row.type)}</span>
                </TableCell>
                {(
                  [
                    'openingDebit',
                    'openingCredit',
                    'debit',
                    'credit',
                    'closingDebit',
                    'closingCredit',
                  ] as const
                ).map((column) => (
                  <TableCell key={column} className="text-right">
                    {zeroOr(row[column].amount) === null ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <MoneyText value={row[column]} />
                    )}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell className="font-semibold">{t('rows.totals')}</TableCell>
              {(
                [
                  'openingDebit',
                  'openingCredit',
                  'debit',
                  'credit',
                  'closingDebit',
                  'closingCredit',
                ] as const
              ).map((column) => (
                <TableCell key={column} className="text-right">
                  <MoneyText value={report.totals[column]} emphasis="strong" />
                </TableCell>
              ))}
            </TableRow>
          </TableFooter>
        </Table>
      </div>
    </div>
  );
}

export async function GeneralLedgerView({
  report,
  account,
  drill,
}: {
  readonly report: GeneralLedgerDto | null;
  readonly account: AccountDto | null;
  readonly drill: DrillDown;
}) {
  const [t, labels] = await Promise.all([getTranslations('dashboard.reports'), getLedgerLabels()]);
  if (report === null) {
    return (
      <EmptyPageState
        icon={<MousePointerClick />}
        title={t('pickAccountTitle')}
        description={t('pickAccountDescription')}
      />
    );
  }
  const journalPaths = financePaths(drill.orgSlug).accounting;
  const series = report.lines.map(({ entry, runningBalance }) => ({
    date: entry.journalDate,
    balance: runningBalance.amount,
  }));
  return (
    <div className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-4">
        <Figure label={t('rows.openingBalance')} value={report.openingBalance} />
        <Figure label={t('columns.debit')} value={report.totalDebit} />
        <Figure label={t('columns.credit')} value={report.totalCredit} />
        <Figure label={t('rows.closingBalance')} value={report.closingBalance} />
      </div>
      {series.length > 1 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t('charts.runningBalance', { account: account?.name ?? '' })}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <LazyReportChart
              kind="area"
              caption={t('charts.runningBalance', { account: account?.name ?? '' })}
              categoryLabel={t('columns.date')}
              currency={report.closingBalance.currency}
              data={series}
              xKey="date"
              series={[{ key: 'balance', label: t('columns.balance') }]}
            />
          </CardContent>
        </Card>
      ) : null}
      <div className="overflow-x-auto rounded-xl border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('columns.date')}</TableHead>
              <TableHead>{t('columns.number')}</TableHead>
              <TableHead className="min-w-56">{t('columns.narration')}</TableHead>
              <TableHead>{t('columns.source')}</TableHead>
              <TableHead className="text-right">{t('columns.debit')}</TableHead>
              <TableHead className="text-right">{t('columns.credit')}</TableHead>
              <TableHead className="text-right">{t('columns.balance')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="tabular-nums">{report.from}</TableCell>
              <TableCell />
              <TableCell className="font-medium">{t('rows.openingBalance')}</TableCell>
              <TableCell />
              <TableCell />
              <TableCell />
              <TableCell className="text-right">
                <MoneyText value={report.openingBalance} />
              </TableCell>
            </TableRow>
            {report.lines.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-sm text-muted-foreground">
                  {t('noEntries')}
                </TableCell>
              </TableRow>
            ) : (
              report.lines.map(({ entry, runningBalance }) => {
                const source = sourceDocumentPath(drill.orgSlug, entry.sourceType, entry.sourceId);
                return (
                  <TableRow key={`${entry.journalId}-${entry.lineNo}`}>
                    <TableCell className="whitespace-nowrap tabular-nums">
                      {entry.journalDate}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Link
                        href={journalPaths.journal(entry.journalId)}
                        className="text-primary hover:underline"
                      >
                        {entry.journalNumber ?? t('unnumbered')}
                      </Link>
                    </TableCell>
                    <TableCell>{entry.lineNarration ?? entry.narration}</TableCell>
                    <TableCell>
                      {source ? (
                        <Link href={source} className="hover:underline">
                          {labels.source(entry.sourceType)}
                        </Link>
                      ) : (
                        <Badge variant="outline" size="sm">
                          {labels.source(entry.sourceType)}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {zeroOr(entry.debit.amount) === null ? null : (
                        <MoneyText value={entry.debit} />
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {zeroOr(entry.credit.amount) === null ? null : (
                        <MoneyText value={entry.credit} />
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <MoneyText value={runningBalance} />
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={4} className="font-semibold">
                {t('rows.closingBalance')}
              </TableCell>
              <TableCell className="text-right">
                <MoneyText value={report.totalDebit} emphasis="strong" />
              </TableCell>
              <TableCell className="text-right">
                <MoneyText value={report.totalCredit} emphasis="strong" />
              </TableCell>
              <TableCell className="text-right">
                <MoneyText value={report.closingBalance} emphasis="strong" />
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>
    </div>
  );
}

export async function DayBookView({
  report,
  accounts,
  drill,
}: {
  readonly report: DayBookDto;
  readonly accounts: readonly AccountDto[];
  readonly drill: DrillDown;
}) {
  const [t, labels] = await Promise.all([getTranslations('dashboard.reports'), getLedgerLabels()]);
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const journalPaths = financePaths(drill.orgSlug).accounting;
  if (report.days.length === 0) {
    return <EmptyPageState icon={<BookOpen />} title={t('noEntries')} />;
  }
  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('charts.daily')}</CardTitle>
        </CardHeader>
        <CardContent>
          <LazyReportChart
            kind="bar"
            caption={t('charts.daily')}
            categoryLabel={t('columns.date')}
            currency={report.days[0]?.total.currency ?? 'INR'}
            data={report.days.map((day) => ({ date: day.date, total: day.total.amount }))}
            xKey="date"
            series={[{ key: 'total', label: t('columns.total') }]}
          />
        </CardContent>
      </Card>
      {report.days.map((day) => (
        <section key={day.date} aria-label={day.date} className="rounded-xl border border-border">
          <h2 className="flex items-center justify-between gap-2 border-b border-border px-4 py-2 text-sm font-semibold">
            <span className="tabular-nums">{day.date}</span>
            <MoneyText value={day.total} emphasis="strong" />
          </h2>
          <ul className="divide-y divide-border">
            {day.journals.map((journal) => {
              const source = sourceDocumentPath(
                drill.orgSlug,
                journal.sourceType,
                journal.sourceId,
              );
              return (
                <li key={journal.journalId} className="grid gap-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      <Link
                        href={journalPaths.journal(journal.journalId)}
                        className="text-primary hover:underline"
                      >
                        {journal.journalNumber ?? t('unnumbered')}
                      </Link>
                      {source ? (
                        <Link
                          href={source}
                          className="text-xs text-muted-foreground hover:underline"
                        >
                          {labels.source(journal.sourceType)}
                        </Link>
                      ) : (
                        <Badge variant="outline" size="sm">
                          {labels.source(journal.sourceType)}
                        </Badge>
                      )}
                    </span>
                    <MoneyText value={journal.total} />
                  </div>
                  <p className="text-sm text-muted-foreground">{journal.narration}</p>
                  <ul className="grid gap-1 text-sm">
                    {journal.lines.map((entry) => {
                      const account = byId.get(entry.accountId);
                      return (
                        <li
                          key={entry.lineNo}
                          className="grid grid-cols-[minmax(0,1fr)_7rem_7rem] gap-2"
                        >
                          <span className={cn('truncate', entry.credit.amount !== '0' && 'ps-6')}>
                            {account ? `${account.code} · ${account.name}` : entry.accountId}
                          </span>
                          <span className="text-right">
                            {zeroOr(entry.debit.amount) === null ? null : (
                              <MoneyText value={entry.debit} />
                            )}
                          </span>
                          <span className="text-right">
                            {zeroOr(entry.credit.amount) === null ? null : (
                              <MoneyText value={entry.credit} />
                            )}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

export async function RegisterView({
  report,
  partyNames,
  drill,
}: {
  readonly report: RegisterDto;
  readonly partyNames: ReadonlyMap<string, string>;
  readonly drill: DrillDown;
}) {
  const [t, labels] = await Promise.all([getTranslations('dashboard.reports'), getLedgerLabels()]);
  const journalPaths = financePaths(drill.orgSlug).accounting;
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Figure label={t('columns.taxable')} value={report.taxable} />
        <Figure label={t('columns.tax')} value={report.tax} />
        <Figure label={t('columns.total')} value={report.total} />
      </div>
      <div className="overflow-x-auto rounded-xl border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('columns.date')}</TableHead>
              <TableHead>{t('columns.number')}</TableHead>
              <TableHead>{t('columns.party')}</TableHead>
              <TableHead className="min-w-48">{t('columns.narration')}</TableHead>
              <TableHead className="text-right">{t('columns.taxable')}</TableHead>
              <TableHead className="text-right">{t('columns.tax')}</TableHead>
              <TableHead className="text-right">{t('columns.total')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-sm text-muted-foreground">
                  {t('noEntries')}
                </TableCell>
              </TableRow>
            ) : (
              report.rows.map((row) => {
                const source = sourceDocumentPath(drill.orgSlug, row.sourceType, row.sourceId);
                return (
                  <TableRow
                    key={row.journalId}
                    className={row.isReversed ? 'text-muted-foreground line-through' : ''}
                  >
                    <TableCell className="whitespace-nowrap tabular-nums">
                      {row.journalDate}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Link
                        href={source ?? journalPaths.journal(row.journalId)}
                        className="text-primary hover:underline"
                      >
                        {row.journalNumber ?? labels.source(row.sourceType)}
                      </Link>
                      {row.isReversed ? (
                        <Badge variant="secondary" size="sm" className="ms-2 no-underline">
                          {t('rows.voided')}
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      {row.partyId === null
                        ? ''
                        : (partyNames.get(row.partyId) ?? shortReference(row.partyId))}
                    </TableCell>
                    <TableCell>{row.narration}</TableCell>
                    <TableCell className="text-right">
                      <MoneyText value={row.taxable} />
                    </TableCell>
                    <TableCell className="text-right">
                      <MoneyText value={row.tax} />
                    </TableCell>
                    <TableCell className="text-right">
                      <MoneyText value={row.total} />
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">{t('voidedNote')}</p>
    </div>
  );
}

export async function TaxSummaryView({ report }: { readonly report: TaxSummaryDto }) {
  const t = await getTranslations('dashboard.reports');
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Figure label={t('rows.output')} value={report.output} />
        <Figure label={t('rows.input')} value={report.input} />
        <Figure label={t('rows.netPayable')} value={report.netPayable} signed />
      </div>
      <div className="overflow-x-auto rounded-xl border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('columns.direction')}</TableHead>
              <TableHead>{t('columns.taxType')}</TableHead>
              <TableHead>{t('columns.rate')}</TableHead>
              <TableHead className="text-right">{t('columns.amount')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.rows.map((row, index) => (
              <TableRow
                key={`${row.direction}-${row.taxType ?? 'none'}-${row.rateBasisPoints ?? index}`}
              >
                <TableCell>{t(`rows.${row.direction}`)}</TableCell>
                <TableCell>{row.taxType ?? '—'}</TableCell>
                <TableCell className="tabular-nums">
                  {row.rateBasisPoints === null
                    ? '—'
                    : `${formatBasisPoints(row.rateBasisPoints)}%`}
                </TableCell>
                <TableCell className="text-right">
                  <MoneyText value={row.amount} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={3} className="font-semibold">
                {t('rows.netPayable')}
              </TableCell>
              <TableCell className="text-right">
                <MoneyText value={report.netPayable} emphasis="strong" />
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>
    </div>
  );
}

export async function AgingView({
  report,
  partyNames,
  orgSlug,
}: {
  readonly report: AgingDto;
  readonly partyNames: ReadonlyMap<string, string>;
  readonly orgSlug: string;
}) {
  const [t, tBuckets] = await Promise.all([
    getTranslations('dashboard.reports'),
    getTranslations('dashboard.accounting.buckets'),
  ]);
  const paths = financePaths(orgSlug).accounting;
  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('charts.aging')}</CardTitle>
        </CardHeader>
        <CardContent>
          <LazyReportChart
            kind="bar"
            caption={t('charts.aging')}
            categoryLabel={t('columns.age')}
            currency={report.total.currency}
            data={AGING_BUCKETS.map((bucket) => ({
              name: tBuckets(bucket),
              value: report.buckets[bucket].amount,
            }))}
            xKey="name"
            series={[{ key: 'value', label: t('columns.amount') }]}
          />
        </CardContent>
      </Card>
      <div className="overflow-x-auto rounded-xl border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('columns.party')}</TableHead>
              {AGING_BUCKETS.map((bucket) => (
                <TableHead key={bucket} className="text-right">
                  {tBuckets(bucket)}
                </TableHead>
              ))}
              <TableHead className="text-right">{t('columns.total')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.parties.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-sm text-muted-foreground">
                  {t('noEntries')}
                </TableCell>
              </TableRow>
            ) : (
              report.parties.map((party) => (
                <TableRow key={party.partyId}>
                  <TableCell>
                    <Link
                      href={paths.partyStatement(report.partyType, party.partyId)}
                      className="text-primary hover:underline"
                    >
                      {partyNames.get(party.partyId) ?? shortReference(party.partyId)}
                    </Link>
                  </TableCell>
                  {AGING_BUCKETS.map((bucket) => (
                    <TableCell key={bucket} className="text-right">
                      <MoneyText value={party.buckets[bucket]} />
                    </TableCell>
                  ))}
                  <TableCell className="text-right">
                    <MoneyText value={party.total} emphasis="strong" />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell className="font-semibold">{t('rows.totals')}</TableCell>
              {AGING_BUCKETS.map((bucket) => (
                <TableCell key={bucket} className="text-right">
                  <MoneyText value={report.buckets[bucket]} emphasis="strong" />
                </TableCell>
              ))}
              <TableCell className="text-right">
                <MoneyText value={report.total} emphasis="strong" />
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>
    </div>
  );
}
