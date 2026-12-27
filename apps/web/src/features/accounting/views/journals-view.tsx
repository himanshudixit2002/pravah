import { JOURNAL_STATUSES, type JournalStatus } from '@pravah/accounting';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pravah/ui-web/components/table';
import { ArrowRight, BookOpen, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { MoneyText } from '@/components/money-text';
import { JournalFilters } from '../components/journal-filters';
import { JOURNAL_SOURCE_FILTERS, isJournalSourceFilter } from '../model/journal-sources';
import { getLedgerLabels } from '../server/labels';
import { valueOrFail } from '../server/results';
import { type FinanceContext } from '../server/scope';
import { isIsoDate } from '../shared/dates';
import { financePaths } from '../shared/paths';

const PAGE_SIZE = 25;

export const STATUS_BADGE: Record<JournalStatus, 'success' | 'warning' | 'secondary' | 'outline'> =
  {
    posted: 'success',
    pending_approval: 'warning',
    draft: 'outline',
    reversed: 'secondary',
  };

export interface JournalListQuery {
  readonly status?: string | undefined;
  readonly source?: string | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly cursor?: string | undefined;
}

function isStatus(value: unknown): value is JournalStatus {
  return typeof value === 'string' && (JOURNAL_STATUSES as readonly string[]).includes(value);
}

/** Every journal, newest first, filtered from the URL and paged by keyset cursor. */
export async function JournalsView({
  context,
  query,
}: {
  readonly context: FinanceContext;
  readonly query: JournalListQuery;
}) {
  const filters = {
    status: isStatus(query.status) ? query.status : undefined,
    sourceType: isJournalSourceFilter(query.source) ? query.source : undefined,
    from: isIsoDate(query.from) ? query.from : undefined,
    to: isIsoDate(query.to) ? query.to : undefined,
  };
  const [page, t, labels] = await Promise.all([
    context.accounting.queries.listJournals.execute(
      {
        limit: PAGE_SIZE,
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.sourceType ? { sourceType: filters.sourceType } : {}),
        ...(filters.from ? { from: filters.from } : {}),
        ...(filters.to ? { to: filters.to } : {}),
        ...(query.cursor ? { cursor: query.cursor } : {}),
      },
      context.actor.ctx,
    ),
    getTranslations('dashboard.accounting'),
    getLedgerLabels(),
  ]);
  const journals = valueOrFail(page);
  const paths = financePaths(context.orgSlug).accounting;
  const baseQuery = {
    status: filters.status,
    source: filters.sourceType,
    from: filters.from,
    to: filters.to,
  };
  const filtered = Object.values(baseQuery).some((value) => value !== undefined);

  return (
    <div className="grid gap-4">
      <JournalFilters sourceTypes={JOURNAL_SOURCE_FILTERS} />
      {journals.items.length === 0 ? (
        <EmptyPageState
          icon={<BookOpen />}
          title={filtered || query.cursor ? t('journals.noMatches') : t('journals.emptyTitle')}
          description={
            filtered || query.cursor ? t('journals.noMatchesHint') : t('journals.emptyDescription')
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('journals.columns.number')}</TableHead>
                <TableHead>{t('journals.columns.date')}</TableHead>
                <TableHead className="min-w-56">{t('journals.columns.narration')}</TableHead>
                <TableHead>{t('journals.columns.source')}</TableHead>
                <TableHead>{t('journals.columns.status')}</TableHead>
                <TableHead className="text-right">{t('journals.columns.amount')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {journals.items.map((journal) => (
                <TableRow key={journal.id}>
                  <TableCell className="font-medium whitespace-nowrap">
                    <Link
                      href={paths.journal(journal.id)}
                      className="text-primary underline-offset-4 hover:underline"
                    >
                      {journal.number ?? t('journals.unnumbered')}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    {journal.journalDate}
                  </TableCell>
                  <TableCell className="max-w-md truncate">{journal.narration}</TableCell>
                  <TableCell>
                    <Badge variant="outline" size="sm">
                      {labels.source(journal.sourceType)}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={STATUS_BADGE[journal.status]} size="sm">
                      {t(`status.${journal.status}`)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyText value={journal.totalDebit} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <nav aria-label={t('journals.pagination')} className="flex flex-wrap justify-end gap-2">
        {query.cursor ? (
          <Button asChild variant="ghost" size="sm" leadingIcon={<RotateCcw />}>
            <Link href={paths.journals(baseQuery)}>{t('journals.firstPage')}</Link>
          </Button>
        ) : null}
        {journals.nextCursor ? (
          <Button asChild variant="outline" size="sm" trailingIcon={<ArrowRight />}>
            <Link href={paths.journals({ ...baseQuery, cursor: journals.nextCursor })}>
              {t('journals.nextPage')}
            </Link>
          </Button>
        ) : null}
      </nav>
    </div>
  );
}
