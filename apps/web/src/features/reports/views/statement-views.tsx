import {
  type BalanceSheetDto,
  type CashFlowDto,
  type ExpensesByCategoryDto,
  type PeriodComparisonDto,
  type ProfitAndLossDto,
  type ReportSectionDto,
} from '@pravah/accounting';
import { type MoneyJson } from '@pravah/kernel';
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
import { CircleAlert, CircleCheck } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { MoneyText } from '@/components/money-text';
import { cn } from '@/lib/cn';
import { getLedgerLabels } from '@/features/accounting/server/labels';
import { type DateRange } from '@/features/accounting/shared/dates';
import { financePaths } from '@/features/accounting/shared/paths';
import { LazyReportChart } from '../components/lazy-report-chart';
import { formatBasisPoints } from '../model/statements';

interface DrillDown {
  readonly orgSlug: string;
  readonly range: DateRange;
}

/** Sections of accounts with a total each; every account opens its general ledger for the range. */
async function SectionsCard({
  title,
  sections,
  total,
  totalLabel,
  drill,
}: {
  readonly title: string;
  readonly sections: readonly ReportSectionDto[];
  readonly total: MoneyJson;
  readonly totalLabel: string;
  readonly drill: DrillDown;
}) {
  const [t, labels] = await Promise.all([getTranslations('dashboard.reports'), getLedgerLabels()]);
  const paths = financePaths(drill.orgSlug).reports;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {sections.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noEntries')}</p>
        ) : (
          sections.map((section) => (
            <section key={section.groupKey} aria-label={labels.group(section.groupKey)}>
              <h3 className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {labels.group(section.groupKey)}
              </h3>
              <ul className="divide-y divide-border">
                {section.lines.map((line) => (
                  <li key={line.accountId}>
                    <Link
                      href={paths.generalLedger(line.accountId, drill.range)}
                      className="flex items-center justify-between gap-3 py-2 text-sm hover:bg-muted/40"
                      aria-label={t('drillDown', { account: line.name })}
                    >
                      <span className="min-w-0 truncate">
                        <span className="me-2 font-mono text-xs text-muted-foreground">
                          {line.code}
                        </span>
                        {line.name}
                      </span>
                      <MoneyText value={line.amount} />
                    </Link>
                  </li>
                ))}
                <li className="flex items-center justify-between gap-3 py-2 text-sm font-medium">
                  <span>{t('rows.sectionTotal', { group: labels.group(section.groupKey) })}</span>
                  <MoneyText value={section.total} emphasis="strong" />
                </li>
              </ul>
            </section>
          ))
        )}
        <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
          <span className="font-semibold">{totalLabel}</span>
          <MoneyText value={total} emphasis="strong" />
        </div>
      </CardContent>
    </Card>
  );
}

function sectionChartData(sections: readonly ReportSectionDto[], label: (key: string) => string) {
  return sections.map((section) => ({
    name: label(section.groupKey),
    value: section.total.amount,
  }));
}

export async function ProfitAndLossView({
  report,
  drill,
}: {
  readonly report: ProfitAndLossDto;
  readonly drill: DrillDown;
}) {
  const [t, labels] = await Promise.all([getTranslations('dashboard.reports'), getLedgerLabels()]);
  const profit = BigInt(report.netProfit.amount) >= 0n;
  return (
    <div className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Figure label={t('rows.totalIncome')} value={report.totalIncome} />
        <Figure label={t('rows.totalExpenses')} value={report.totalExpenses} />
        <Figure
          label={profit ? t('rows.netProfit') : t('rows.netLoss')}
          value={report.netProfit}
          signed
        />
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('charts.expenseMix')}</CardTitle>
        </CardHeader>
        <CardContent>
          <LazyReportChart
            kind="donut"
            caption={t('charts.expenseMix')}
            categoryLabel={t('columns.section')}
            currency={report.totalExpenses.currency}
            data={sectionChartData(report.expenses, labels.group)}
            xKey="name"
            series={[{ key: 'value', label: t('columns.amount') }]}
          />
        </CardContent>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <SectionsCard
          title={t('rows.income')}
          sections={report.income}
          total={report.totalIncome}
          totalLabel={t('rows.totalIncome')}
          drill={drill}
        />
        <SectionsCard
          title={t('rows.expenses')}
          sections={report.expenses}
          total={report.totalExpenses}
          totalLabel={t('rows.totalExpenses')}
          drill={drill}
        />
      </div>
    </div>
  );
}

export async function ComparisonView({
  report,
  drill,
  previous,
}: {
  readonly report: PeriodComparisonDto;
  readonly drill: DrillDown;
  readonly previous: DateRange;
}) {
  const t = await getTranslations('dashboard.reports');
  const paths = financePaths(drill.orgSlug).reports;
  const rows = [
    ...report.income.map((line) => ({ ...line, group: t('rows.income') })),
    ...report.expenses.map((line) => ({ ...line, group: t('rows.expenses') })),
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          {t('comparing', {
            from: drill.range.from,
            to: drill.range.to,
            previousFrom: previous.from,
            previousTo: previous.to,
          })}
        </CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('columns.account')}</TableHead>
              <TableHead className="text-right">{t('columns.current')}</TableHead>
              <TableHead className="text-right">{t('columns.previous')}</TableHead>
              <TableHead className="text-right">{t('columns.change')}</TableHead>
              <TableHead className="text-right">{t('columns.changePercent')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={`${row.group}-${row.accountId}`}>
                <TableCell>
                  <Link
                    href={paths.generalLedger(row.accountId, drill.range)}
                    className="hover:underline"
                  >
                    <span className="me-2 font-mono text-xs text-muted-foreground">{row.code}</span>
                    {row.name}
                  </Link>
                  <span className="block text-xs text-muted-foreground">{row.group}</span>
                </TableCell>
                <TableCell className="text-right">
                  <MoneyText value={row.current} />
                </TableCell>
                <TableCell className="text-right">
                  <MoneyText value={row.previous} />
                </TableCell>
                <TableCell className="text-right">
                  <MoneyText value={row.change} signed />
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {row.changeBasisPoints === null
                    ? '—'
                    : `${formatBasisPoints(row.changeBasisPoints)}%`}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell className="font-semibold">{t('rows.netProfit')}</TableCell>
              <TableCell className="text-right">
                <MoneyText value={report.netProfit.current} emphasis="strong" />
              </TableCell>
              <TableCell className="text-right">
                <MoneyText value={report.netProfit.previous} emphasis="strong" />
              </TableCell>
              <TableCell className="text-right">
                <MoneyText value={report.netProfit.change} signed emphasis="strong" />
              </TableCell>
              <TableCell />
            </TableRow>
          </TableFooter>
        </Table>
      </CardContent>
    </Card>
  );
}

export async function BalanceSheetView({
  report,
  drill,
}: {
  readonly report: BalanceSheetDto;
  readonly drill: DrillDown;
}) {
  const t = await getTranslations('dashboard.reports');
  const liabilitiesAndEquity = {
    amount: (BigInt(report.totalLiabilities.amount) + BigInt(report.totalEquity.amount)).toString(),
    currency: report.totalLiabilities.currency,
  };
  return (
    <div className="grid gap-6">
      <BalanceBadge balanced={report.isBalanced} />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('charts.balance')}</CardTitle>
        </CardHeader>
        <CardContent>
          <LazyReportChart
            kind="bar"
            caption={t('charts.balance')}
            categoryLabel={t('columns.section')}
            currency={report.totalAssets.currency}
            data={[
              { name: t('rows.assets'), value: report.totalAssets.amount },
              { name: t('rows.liabilities'), value: report.totalLiabilities.amount },
              { name: t('rows.equity'), value: report.totalEquity.amount },
            ]}
            xKey="name"
            series={[{ key: 'value', label: t('columns.amount') }]}
          />
        </CardContent>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <SectionsCard
          title={t('rows.assets')}
          sections={report.assets}
          total={report.totalAssets}
          totalLabel={t('rows.totalAssets')}
          drill={drill}
        />
        <div className="grid content-start gap-6">
          <SectionsCard
            title={t('rows.liabilities')}
            sections={report.liabilities}
            total={report.totalLiabilities}
            totalLabel={t('rows.totalLiabilities')}
            drill={drill}
          />
          <SectionsCard
            title={t('rows.equity')}
            sections={report.equity}
            total={report.totalEquity}
            totalLabel={t('rows.totalEquity')}
            drill={drill}
          />
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border p-4 text-sm">
            <span>{t('rows.currentEarnings')}</span>
            <MoneyText value={report.currentEarnings} signed />
          </div>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border p-4">
            <span className="font-semibold">{t('rows.liabilitiesAndEquity')}</span>
            <MoneyText value={liabilitiesAndEquity} emphasis="strong" />
          </div>
        </div>
      </div>
    </div>
  );
}

export async function CashFlowView({
  report,
  drill,
}: {
  readonly report: CashFlowDto;
  readonly drill: DrillDown;
}) {
  const t = await getTranslations('dashboard.reports');
  const paths = financePaths(drill.orgSlug).reports;
  const block = (title: string, lines: CashFlowDto['investing']['lines'], total: MoneyJson) => (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border">
          {lines.map((line) => (
            <li key={line.accountId}>
              <Link
                href={paths.generalLedger(line.accountId, drill.range)}
                className="flex items-center justify-between gap-3 py-2 text-sm hover:bg-muted/40"
              >
                <span className="min-w-0 truncate">{line.name}</span>
                <MoneyText value={line.amount} signed />
              </Link>
            </li>
          ))}
          <li className="flex items-center justify-between gap-3 py-2 text-sm font-semibold">
            <span>{t('rows.sectionTotal', { group: title })}</span>
            <MoneyText value={total} signed emphasis="strong" />
          </li>
        </ul>
      </CardContent>
    </Card>
  );
  return (
    <div className="grid gap-6">
      {report.reconciles ? null : (
        <p className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm">
          <CircleAlert aria-hidden="true" className="size-4 text-warning" />
          {t('cashFlowMismatch')}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Figure label={t('rows.openingCash')} value={report.openingCash} />
        <Figure label={t('rows.netChange')} value={report.netChange} signed />
        <Figure label={t('rows.closingCash')} value={report.closingCash} />
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('charts.cashFlow')}</CardTitle>
        </CardHeader>
        <CardContent>
          <LazyReportChart
            kind="bar"
            caption={t('charts.cashFlow')}
            categoryLabel={t('columns.section')}
            currency={report.netChange.currency}
            data={[
              { name: t('rows.operating'), value: report.operating.amount },
              { name: t('rows.investing'), value: report.investing.total.amount },
              { name: t('rows.financing'), value: report.financing.total.amount },
            ]}
            xKey="name"
            series={[{ key: 'value', label: t('columns.amount') }]}
          />
        </CardContent>
      </Card>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('rows.operating')}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border text-sm">
              <li className="flex justify-between gap-3 py-2">
                <span>{t('rows.netProfit')}</span>
                <MoneyText value={report.netProfit} signed />
              </li>
              <li className="flex justify-between gap-3 py-2">
                <span>{t('rows.depreciation')}</span>
                <MoneyText value={report.depreciation} signed />
              </li>
              {report.workingCapital.lines.map((line) => (
                <li key={line.accountId}>
                  <Link
                    href={paths.generalLedger(line.accountId, drill.range)}
                    className="flex justify-between gap-3 py-2 hover:bg-muted/40"
                  >
                    <span className="min-w-0 truncate">{line.name}</span>
                    <MoneyText value={line.amount} signed />
                  </Link>
                </li>
              ))}
              <li className="flex justify-between gap-3 py-2 font-semibold">
                <span>{t('rows.sectionTotal', { group: t('rows.operating') })}</span>
                <MoneyText value={report.operating} signed emphasis="strong" />
              </li>
            </ul>
          </CardContent>
        </Card>
        {block(t('rows.investing'), report.investing.lines, report.investing.total)}
        {block(t('rows.financing'), report.financing.lines, report.financing.total)}
      </div>
    </div>
  );
}

export async function ExpensesView({
  report,
  drill,
}: {
  readonly report: ExpensesByCategoryDto;
  readonly drill: DrillDown;
}) {
  const [t, labels] = await Promise.all([getTranslations('dashboard.reports'), getLedgerLabels()]);
  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('charts.expenseMix')}</CardTitle>
        </CardHeader>
        <CardContent>
          <LazyReportChart
            kind="donut"
            caption={t('charts.expenseMix')}
            categoryLabel={t('columns.section')}
            currency={report.total.currency}
            data={sectionChartData(report.sections, labels.group)}
            xKey="name"
            series={[{ key: 'value', label: t('columns.amount') }]}
          />
        </CardContent>
      </Card>
      <SectionsCard
        title={t('titles.expenses-by-category')}
        sections={report.sections}
        total={report.total}
        totalLabel={t('rows.totalExpenses')}
        drill={drill}
      />
    </div>
  );
}

export function Figure({
  label,
  value,
  signed = false,
}: {
  readonly label: string;
  readonly value: MoneyJson;
  readonly signed?: boolean;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <MoneyText value={value} emphasis="hero" signed={signed} />
    </div>
  );
}

export async function BalanceBadge({ balanced }: { readonly balanced: boolean }) {
  const t = await getTranslations('dashboard.reports');
  return (
    <Badge
      variant={balanced ? 'success' : 'destructive'}
      icon={balanced ? <CircleCheck /> : <CircleAlert />}
      className={cn('w-fit')}
    >
      {balanced ? t('balanced') : t('notBalanced')}
    </Badge>
  );
}
