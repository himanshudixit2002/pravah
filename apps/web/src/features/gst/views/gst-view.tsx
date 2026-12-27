import { type Gstr1SummaryDto, type Gstr3bSummaryDto, type TaxHeadsDto } from '@pravah/tax';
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
import { CircleAlert, CircleCheck, CircleX, Info } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { MoneyText } from '@/components/money-text';
import { valueOrFail, valueOrNull } from '@/features/accounting/server/results';
import { type FinanceContext } from '@/features/accounting/server/scope';
import { monthRange } from '@/features/accounting/shared/dates';
import { sumMinor } from '@/features/accounting/shared/money';
import { financePaths } from '@/features/accounting/shared/paths';
import { formatQuantity } from '@/features/reports/model/report-result';
import { formatBasisPoints } from '@/features/reports/model/statements';
import { Figure } from '@/features/reports/views/statement-views';
import { GstPeriodSelect } from '../components/gst-period-select';
import { GstTabs, type GstTab } from '../components/gst-tabs';
import { Gstr1ExportButton } from '../components/gstr1-export-button';
import {
  cashPayable,
  filingChecklist,
  gstPeriodChoices,
  gstr1SectionRows,
  GSTR3B_HEADS,
  type ChecklistItem,
} from '../model/gst-views';

const HEAD_KEYS = ['igst', 'cgst', 'sgst', 'cess'] as const;

function headsTotal(heads: TaxHeadsDto) {
  return {
    amount: sumMinor(HEAD_KEYS.map((head) => heads[head].amount)),
    currency: heads.taxable.currency,
  };
}

/**
 * The GST workspace for one month: registration (regular or composition), GSTR-1 by table with
 * the GSTN JSON export, GSTR-3B with the set-off and the cash to pay, the HSN summary and a
 * filing checklist built from the books (approvals, bank matching, locked month).
 */
export async function GstView({
  context,
  period,
  tab,
}: {
  readonly context: FinanceContext;
  readonly period: string;
  readonly tab: GstTab;
}) {
  const { container, accounting, actor } = context;
  const ctx = actor.ctx;
  const range = monthRange(period);
  const [gstr1, gstr3b, settings, status, periods, t] = await Promise.all([
    container.tax.queries.getGstr1.execute({ period }, ctx),
    container.tax.queries.getGstr3b.execute({ period }, ctx),
    container.organizations.queries.getSettings.execute(ctx),
    accounting.queries.getAccountingStatus.execute({ asOf: range.to }, ctx),
    accounting.queries.listPeriods.execute({}, ctx),
    getTranslations('dashboard.gst'),
  ]);
  const summary1 = valueOrFail(gstr1);
  const summary3b = valueOrFail(gstr3b);
  const tax = valueOrNull(settings)?.tax ?? null;
  const gstin = tax?.gstin ?? actor.organization.gstin;
  const composition = tax?.compositionScheme ?? false;
  const statusValue = valueOrNull(status);
  const month =
    valueOrNull(periods)?.find((candidate) => candidate.startDate === range.from) ?? null;
  const documents =
    summary1.totals.invoices + summary1.totals.creditNotes + summary1.totals.debitNotes;
  const checklist = filingChecklist({
    hasGstin: gstin !== null,
    documentCount: documents,
    pendingApprovals: statusValue?.pendingApprovals ?? null,
    unmatchedLines: statusValue
      ? statusValue.bankAccounts.reduce((sum, bank) => sum + bank.unmatchedLines, 0)
      : null,
    periodLocked: month === null ? null : month.status === 'locked',
    composition,
  });
  const paths = financePaths(context.orgSlug);
  const currency = summary1.totals.taxable.currency;

  return (
    <div className="grid gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <GstPeriodSelect value={period} choices={gstPeriodChoices(context.today)} />
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={composition ? 'accent' : 'info'}>
            {composition ? t('composition') : t('regular')}
          </Badge>
          {gstin ? (
            <Badge variant="outline">{t('gstin', { gstin })}</Badge>
          ) : (
            <Link
              href={`/app/${encodeURIComponent(context.orgSlug)}/settings` as Route}
              className="text-sm text-primary hover:underline"
            >
              {t('addGstin')}
            </Link>
          )}
          {!composition && gstin && context.can.reportExport ? (
            <Gstr1ExportButton orgSlug={context.orgSlug} period={period} gstin={gstin} />
          ) : null}
        </div>
      </div>
      {composition ? (
        <p className="flex items-start gap-2 rounded-lg border border-info/30 bg-info/5 p-3 text-sm">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-info" />
          {t('compositionNotice')}
        </p>
      ) : null}
      <section aria-label={t('kpis')} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Figure label={t('outwardTaxable')} value={summary1.totals.taxable} />
        <Figure label={t('outputTax')} value={headsTotal(summary1.totals)} />
        <Figure label={t('itc')} value={headsTotal(summary3b.itc.net)} />
        <Figure label={t('cashPayable')} value={cashPayable(summary3b)} />
      </section>
      <GstTabs
        active={tab}
        panels={{
          gstr1: <Gstr1Panel summary={summary1} currency={currency} />,
          gstr3b: <Gstr3bPanel summary={summary3b} />,
          hsn: <HsnPanel summary={summary1} />,
          checklist: (
            <ChecklistPanel
              items={checklist}
              orgSlug={context.orgSlug}
              period={period}
              paths={paths}
            />
          ),
        }}
      />
    </div>
  );
}

async function Gstr1Panel({
  summary,
  currency,
}: {
  readonly summary: Gstr1SummaryDto;
  readonly currency: string;
}) {
  const t = await getTranslations('dashboard.gst.gstr1');
  const rows = gstr1SectionRows(summary, currency);
  return (
    <div className="grid gap-6">
      <div className="overflow-x-auto rounded-xl border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('table')}</TableHead>
              <TableHead className="text-right">{t('documents')}</TableHead>
              <TableHead className="text-right">{t('taxable')}</TableHead>
              <TableHead className="text-right">{t('tax')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.section}>
                <TableCell>
                  <span className="block font-medium">{t(`sections.${row.section}.title`)}</span>
                  <span className="block text-xs text-muted-foreground">
                    {t(`sections.${row.section}.hint`)}
                  </span>
                </TableCell>
                <TableCell className="text-right tabular-nums">{row.documents}</TableCell>
                <TableCell className="text-right">
                  <MoneyText value={row.taxable} />
                </TableCell>
                <TableCell className="text-right">
                  <MoneyText value={row.tax} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell className="font-semibold">{t('total')}</TableCell>
              <TableCell className="text-right font-semibold tabular-nums">
                {summary.totals.invoices + summary.totals.creditNotes + summary.totals.debitNotes}
              </TableCell>
              <TableCell className="text-right">
                <MoneyText value={summary.totals.taxable} emphasis="strong" />
              </TableCell>
              <TableCell className="text-right">
                <MoneyText value={headsTotal(summary.totals)} emphasis="strong" />
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>
      {summary.b2b.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('b2bTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('gstin')}</TableHead>
                  <TableHead>{t('invoice')}</TableHead>
                  <TableHead className="text-right">{t('value')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.b2b.flatMap((group) =>
                  group.documents.map((document) => (
                    <TableRow key={`${group.gstin}-${document.documentId}`}>
                      <TableCell className="font-mono text-xs">{group.gstin}</TableCell>
                      <TableCell>{document.documentNumber}</TableCell>
                      <TableCell className="text-right">
                        <MoneyText value={document.value} />
                      </TableCell>
                    </TableRow>
                  )),
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

async function Gstr3bPanel({ summary }: { readonly summary: Gstr3bSummaryDto }) {
  const t = await getTranslations('dashboard.gst.gstr3b');
  const headsRow = (label: string, heads: TaxHeadsDto, key: string) => (
    <TableRow key={key}>
      <TableCell>{label}</TableCell>
      <TableCell className="text-right">
        <MoneyText value={heads.taxable} />
      </TableCell>
      {HEAD_KEYS.map((head) => (
        <TableCell key={head} className="text-right">
          <MoneyText value={heads[head]} />
        </TableCell>
      ))}
    </TableRow>
  );
  const headHeaders = (
    <TableRow>
      <TableHead>{t('nature')}</TableHead>
      <TableHead className="text-right">{t('taxable')}</TableHead>
      {HEAD_KEYS.map((head) => (
        <TableHead key={head} className="text-right">
          {t(`heads.${head}`)}
        </TableHead>
      ))}
    </TableRow>
  );
  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('outwardTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>{headHeaders}</TableHeader>
            <TableBody>
              {headsRow(t('outward.taxable'), summary.outward.taxable, 'taxable')}
              {headsRow(t('outward.zeroRated'), summary.outward.zeroRated, 'zero')}
              {headsRow(t('outward.nilExempt'), summary.outward.nilExempt, 'nil')}
              {headsRow(
                t('outward.inwardReverseCharge'),
                summary.outward.inwardReverseCharge,
                'rcm',
              )}
              {headsRow(t('outward.nonGst'), summary.outward.nonGst, 'non-gst')}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('itcTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>{headHeaders}</TableHeader>
            <TableBody>
              {headsRow(t('itc.inwardReverseCharge'), summary.itc.inwardReverseCharge, 'rcm')}
              {headsRow(t('itc.allOther'), summary.itc.allOther, 'other')}
              {headsRow(t('itc.reversed'), summary.itc.reversed, 'reversed')}
              {headsRow(t('itc.net'), summary.itc.net, 'net')}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('payableTitle')}</CardTitle>
          <p className="text-sm text-muted-foreground">{t('payableHint')}</p>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('head')}</TableHead>
                <TableHead className="text-right">{t('output')}</TableHead>
                <TableHead className="text-right">{t('credit')}</TableHead>
                <TableHead className="text-right">{t('cash')}</TableHead>
                <TableHead className="text-right">{t('carriedForward')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {GSTR3B_HEADS.map((head) => (
                <TableRow key={head}>
                  <TableCell>{t(`heads.${head}`)}</TableCell>
                  <TableCell className="text-right">
                    <MoneyText value={summary.payable[head].output} />
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyText value={summary.payable[head].itc} />
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyText value={summary.payable[head].netPayable} emphasis="strong" />
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyText value={summary.payable[head].carriedForward} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={3} className="font-semibold">
                  {t('cashTotal')}
                </TableCell>
                <TableCell className="text-right">
                  <MoneyText value={cashPayable(summary)} emphasis="strong" />
                </TableCell>
                <TableCell />
              </TableRow>
            </TableFooter>
          </Table>
          <p className="mt-3 text-xs text-muted-foreground">
            {t('counts', {
              invoices: summary.counts.invoices,
              creditNotes: summary.counts.creditNotes,
              bills: summary.counts.vendorBills,
            })}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

async function HsnPanel({ summary }: { readonly summary: Gstr1SummaryDto }) {
  const [t, locale] = await Promise.all([getTranslations('dashboard.gst.hsn'), getLocale()]);
  const hsn = summary.hsn;
  if (hsn.rows.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('empty')}</p>;
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('code')}</TableHead>
            <TableHead className="min-w-48">{t('description')}</TableHead>
            <TableHead>{t('quantity')}</TableHead>
            <TableHead>{t('rate')}</TableHead>
            <TableHead className="text-right">{t('taxable')}</TableHead>
            {HEAD_KEYS.map((head) => (
              <TableHead key={head} className="text-right">
                {t(`heads.${head}`)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {hsn.rows.map((row) => (
            <TableRow key={`${row.hsnSac}-${row.rateBasisPoints}-${row.uqc}`}>
              <TableCell className="font-mono text-xs">{row.hsnSac}</TableCell>
              <TableCell>{row.description}</TableCell>
              <TableCell className="whitespace-nowrap">
                {row.quantity ? formatQuantity(row.quantity.scaled, row.uqc, locale) : row.uqc}
              </TableCell>
              <TableCell className="tabular-nums">
                {formatBasisPoints(String(row.rateBasisPoints))}%
              </TableCell>
              <TableCell className="text-right">
                <MoneyText value={row.taxable} />
              </TableCell>
              {HEAD_KEYS.map((head) => (
                <TableCell key={head} className="text-right">
                  <MoneyText value={row[head]} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell colSpan={4} className="font-semibold">
              {t('total')}
            </TableCell>
            <TableCell className="text-right">
              <MoneyText value={hsn.totals.taxable} emphasis="strong" />
            </TableCell>
            {HEAD_KEYS.map((head) => (
              <TableCell key={head} className="text-right">
                <MoneyText value={hsn.totals[head]} emphasis="strong" />
              </TableCell>
            ))}
          </TableRow>
        </TableFooter>
      </Table>
    </div>
  );
}

async function ChecklistPanel({
  items,
  orgSlug,
  period,
  paths,
}: {
  readonly items: readonly ChecklistItem[];
  readonly orgSlug: string;
  readonly period: string;
  readonly paths: ReturnType<typeof financePaths>;
}) {
  const t = await getTranslations('dashboard.gst.checklist');
  const links: Partial<Record<ChecklistItem['key'], Route>> = {
    gstin: `/app/${encodeURIComponent(orgSlug)}/settings` as Route,
    approvals: paths.accounting.journals({ status: 'pending_approval' }),
    reconciled: paths.accounting.banking(),
    locked: paths.accounting.periods(),
    gstr3b: paths.gst(period, 'gstr3b'),
  };
  return (
    <ol className="grid gap-3">
      {items.map((item) => {
        const link = links[item.key];
        const Icon =
          item.state === 'done' ? CircleCheck : item.state === 'blocked' ? CircleX : CircleAlert;
        return (
          <li key={item.key} className="flex items-start gap-3 rounded-lg border border-border p-3">
            <Icon
              aria-hidden="true"
              className={
                item.state === 'done'
                  ? 'mt-0.5 size-5 shrink-0 text-success'
                  : item.state === 'blocked'
                    ? 'mt-0.5 size-5 shrink-0 text-destructive'
                    : 'mt-0.5 size-5 shrink-0 text-warning'
              }
            />
            <div className="grid gap-0.5">
              <span className="text-sm font-medium">{t(`items.${item.key}.title`)}</span>
              <span className="text-sm text-muted-foreground">
                {item.state === 'done'
                  ? t(`items.${item.key}.done`, { count: item.count ?? 0 })
                  : t(`items.${item.key}.todo`, { count: item.count ?? 0 })}
              </span>
              {item.state !== 'done' && link ? (
                <Link href={link} className="text-sm text-primary hover:underline">
                  {t('fix')}
                </Link>
              ) : null}
            </div>
            <span className="sr-only">{t(`states.${item.state}`)}</span>
          </li>
        );
      })}
    </ol>
  );
}
