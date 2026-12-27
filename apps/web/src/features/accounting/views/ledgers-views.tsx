import { AGING_BUCKETS, type PartyStatementDto } from '@pravah/accounting';
import { Button } from '@pravah/ui-web/components/button';
import { Card, CardContent } from '@pravah/ui-web/components/card';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@pravah/ui-web/components/table';
import { Download, Users } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { MoneyText } from '@/components/money-text';
import { cn } from '@/lib/cn';
import { PrintButton } from '../components/print-button';
import { RangePicker } from '../components/range-picker';
import { resolvePartyNames, shortReference } from '../server/party-names';
import { valueOrFail } from '../server/results';
import { type FinanceContext } from '../server/scope';
import { type DateRange } from '../shared/dates';
import { financePaths, sourceDocumentPath, type PartyType } from '../shared/paths';

/** Receivables (customers) or payables (vendors) aging with a statement link per party. */
export async function LedgersView({
  context,
  partyType,
}: {
  readonly context: FinanceContext;
  readonly partyType: PartyType;
}) {
  const { accounting, actor, container, today } = context;
  const [aging, t] = await Promise.all([
    accounting.queries.getAging.execute({ partyType, asOf: today }, actor.ctx),
    getTranslations('dashboard.accounting'),
  ]);
  const report = valueOrFail(aging);
  const names = await resolvePartyNames(
    container,
    actor.ctx,
    partyType,
    report.parties.map((party) => party.partyId),
    context.can.customerView,
  );
  const paths = financePaths(context.orgSlug).accounting;
  return (
    <div className="grid gap-4">
      <nav aria-label={t('ledgers.partyLabel')} className="flex gap-2">
        {(['customer', 'vendor'] as const).map((type) => (
          <Button key={type} asChild size="sm" variant={type === partyType ? 'default' : 'outline'}>
            <Link href={paths.ledgers(type)} aria-current={type === partyType ? 'page' : undefined}>
              {t(`ledgers.${type}s`)}
            </Link>
          </Button>
        ))}
      </nav>
      {report.parties.length === 0 ? (
        <EmptyPageState
          icon={<Users />}
          title={t(`ledgers.empty.${partyType}`)}
          description={t('ledgers.emptyHint')}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t(`ledgers.party.${partyType}`)}</TableHead>
                {AGING_BUCKETS.map((bucket) => (
                  <TableHead key={bucket} className="text-right">
                    {t(`buckets.${bucket}`)}
                  </TableHead>
                ))}
                <TableHead className="text-right">{t('ledgers.total')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.parties.map((party) => (
                <TableRow key={party.partyId}>
                  <TableCell>
                    <Link
                      href={paths.partyStatement(partyType, party.partyId)}
                      className="font-medium text-primary hover:underline"
                    >
                      {names.get(party.partyId) ??
                        t(`ledgers.reference.${partyType}`, { ref: shortReference(party.partyId) })}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {t('ledgers.openItems', { count: party.openItems.length })}
                    </span>
                  </TableCell>
                  {AGING_BUCKETS.map((bucket) => (
                    <TableCell
                      key={bucket}
                      className={cn(
                        'text-right',
                        bucket === 'over90' &&
                          party.buckets.over90.amount !== '0' &&
                          'text-destructive',
                      )}
                    >
                      <MoneyText value={party.buckets[bucket]} />
                    </TableCell>
                  ))}
                  <TableCell className="text-right">
                    <MoneyText value={party.total} emphasis="strong" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className="font-medium">{t('ledgers.total')}</TableCell>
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
      )}
    </div>
  );
}

export interface PartyStatementData {
  readonly statement: PartyStatementDto;
  readonly name: string;
}

/** The statement of one party for a range, with its display name. */
export async function loadPartyStatement(
  context: FinanceContext,
  partyType: PartyType,
  partyId: string,
  range: DateRange,
): Promise<PartyStatementData> {
  const { accounting, actor, container } = context;
  const [statement, names, t] = await Promise.all([
    accounting.queries.getPartyStatement.execute(
      { partyType, partyId, from: range.from, to: range.to },
      actor.ctx,
    ),
    resolvePartyNames(container, actor.ctx, partyType, [partyId], context.can.customerView),
    getTranslations('dashboard.accounting.ledgers'),
  ]);
  return {
    statement: valueOrFail(statement),
    name: names.get(partyId) ?? t(`reference.${partyType}`, { ref: shortReference(partyId) }),
  };
}

/** A customer or vendor statement: opening balance, every entry with a running balance, closing. */
export async function PartyStatementView({
  context,
  partyType,
  data,
  range,
}: {
  readonly context: FinanceContext;
  readonly partyType: PartyType;
  readonly data: PartyStatementData;
  readonly range: DateRange;
}) {
  const t = await getTranslations('dashboard.accounting.ledgers');
  const { statement } = data;
  const paths = financePaths(context.orgSlug).accounting;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <RangePicker
          range={range}
          today={context.today}
          fiscalYearStartMonth={context.fiscalYearStartMonth}
        />
        <div className="flex flex-wrap gap-2">
          <PrintButton label={t('print')} />
          <Button asChild variant="outline" leadingIcon={<Download />}>
            <a href={paths.partyStatementPdf(partyType, statement.partyId, range)}>
              {t('downloadPdf')}
            </a>
          </Button>
        </div>
      </div>
      <Card>
        <CardContent className="overflow-x-auto pt-6">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('columns.date')}</TableHead>
                <TableHead>{t('columns.number')}</TableHead>
                <TableHead className="min-w-56">{t('columns.narration')}</TableHead>
                <TableHead className="text-right">{t('columns.debit')}</TableHead>
                <TableHead className="text-right">{t('columns.credit')}</TableHead>
                <TableHead className="text-right">{t('columns.balance')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className="tabular-nums">{statement.from}</TableCell>
                <TableCell />
                <TableCell className="font-medium">{t('opening')}</TableCell>
                <TableCell />
                <TableCell />
                <TableCell className="text-right">
                  <MoneyText value={statement.openingBalance} emphasis="strong" />
                </TableCell>
              </TableRow>
              {statement.lines.map((line) => {
                const source = sourceDocumentPath(context.orgSlug, line.sourceType, line.sourceId);
                return (
                  <TableRow key={`${line.journalId}-${line.journalDate}`}>
                    <TableCell className="tabular-nums">{line.journalDate}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Link
                        href={paths.journal(line.journalId)}
                        className="text-primary hover:underline"
                      >
                        {line.journalNumber ?? t('unnumbered')}
                      </Link>
                    </TableCell>
                    <TableCell>
                      {source ? (
                        <Link href={source} className="hover:underline">
                          {line.narration}
                        </Link>
                      ) : (
                        line.narration
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {line.debit.amount === '0' ? null : <MoneyText value={line.debit} />}
                    </TableCell>
                    <TableCell className="text-right">
                      {line.credit.amount === '0' ? null : <MoneyText value={line.credit} />}
                    </TableCell>
                    <TableCell className="text-right">
                      <MoneyText value={line.runningBalance} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={5} className="font-medium">
                  {t('closing', { date: statement.to })}
                </TableCell>
                <TableCell className="text-right">
                  <MoneyText value={statement.closingBalance} emphasis="strong" />
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
          {statement.lines.length === 0 ? (
            <p className="p-4 text-center text-sm text-muted-foreground">{t('noEntries')}</p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
