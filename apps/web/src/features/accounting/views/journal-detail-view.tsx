import { type JournalDto } from '@pravah/accounting';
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
import { ExternalLink, FileText, Paperclip } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { type ReactNode } from 'react';
import { MoneyText } from '@/components/money-text';
import { JournalReviewActions } from '../components/journal-review-actions';
import { getLedgerLabels } from '../server/labels';
import { valueOrFail, valueOrNull } from '../server/results';
import { type FinanceContext } from '../server/scope';
import { financePaths, sourceDocumentPath } from '../shared/paths';
import { STATUS_BADGE } from './journals-view';

/** Loads one journal for the detail page (404 when it does not exist for this organization). */
export async function loadJournal(context: FinanceContext, journalId: string): Promise<JournalDto> {
  return valueOrFail(
    await context.accounting.queries.getJournal.execute({ journalId }, context.actor.ctx),
  );
}

/**
 * One journal: header facts, the lines with their accounts (each linking to the account's general
 * ledger for the journal's month), totals, attachments, links to the source document and to the
 * reversal, and the maker-checker or reversal actions the viewer may take.
 */
export async function JournalDetailView({
  context,
  journal,
}: {
  readonly context: FinanceContext;
  readonly journal: JournalDto;
}) {
  const { accounting, actor, container } = context;
  const [accounts, attachments, t, labels] = await Promise.all([
    accounting.queries.listAccounts.execute({ includeInactive: true }, actor.ctx),
    Promise.all(
      journal.attachmentFileIds.map(async (fileId) =>
        valueOrNull(await container.files.getFileUrl.execute({ fileId }, actor.ctx)),
      ),
    ),
    getTranslations('dashboard.accounting'),
    getLedgerLabels(),
  ]);
  const byId = new Map(valueOrFail(accounts).map((account) => [account.id, account]));
  const paths = financePaths(context.orgSlug);
  const source = sourceDocumentPath(context.orgSlug, journal.sourceType, journal.sourceId);
  const month = { from: `${journal.journalDate.slice(0, 7)}-01`, to: journal.journalDate };
  const canReview = context.can.post && context.features['accounting.full'];

  return (
    <div className="grid gap-6">
      <Card>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-2 lg:grid-cols-4">
          <Fact label={t('journals.detail.status')}>
            <Badge variant={STATUS_BADGE[journal.status]}>{t(`status.${journal.status}`)}</Badge>
          </Fact>
          <Fact label={t('journals.detail.date')}>
            <span className="tabular-nums">{journal.journalDate}</span>
          </Fact>
          <Fact label={t('journals.detail.source')}>
            {source ? (
              <Link
                href={source}
                className="inline-flex items-center gap-1 text-primary hover:underline"
              >
                {labels.source(journal.sourceType)}
                <ExternalLink aria-hidden="true" className="size-3.5" />
              </Link>
            ) : (
              labels.source(journal.sourceType)
            )}
          </Fact>
          <Fact label={t('journals.detail.total')}>
            <MoneyText value={journal.totalDebit} emphasis="strong" />
          </Fact>
          <div className="sm:col-span-2 lg:col-span-4">
            <Fact label={t('journals.detail.narration')}>{journal.narration}</Fact>
          </div>
          {journal.reversesJournalId ? (
            <Link
              href={paths.accounting.journal(journal.reversesJournalId)}
              className="text-sm text-primary hover:underline"
            >
              {t('journals.detail.reverses')}
            </Link>
          ) : null}
          {journal.reversedByJournalId ? (
            <Link
              href={paths.accounting.journal(journal.reversedByJournalId)}
              className="text-sm text-primary hover:underline"
            >
              {t('journals.detail.reversedBy')}
            </Link>
          ) : null}
        </CardContent>
      </Card>

      {canReview ? (
        <JournalReviewActions
          orgSlug={context.orgSlug}
          journal={journal}
          viewerId={actor.session.user.id}
          viewerIsOwner={actor.membership.permissions === '*'}
          today={context.today}
        />
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('journals.detail.lines')}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('journals.form.account')}</TableHead>
                <TableHead>{t('journals.form.lineNarration')}</TableHead>
                <TableHead className="text-right">{t('journals.form.debit')}</TableHead>
                <TableHead className="text-right">{t('journals.form.credit')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {journal.lines.map((line) => {
                const account = byId.get(line.accountId);
                return (
                  <TableRow key={line.lineNo}>
                    <TableCell>
                      <Link
                        href={paths.reports.generalLedger(line.accountId, month)}
                        className="hover:underline"
                      >
                        <span className="font-mono text-xs text-muted-foreground">
                          {account?.code ?? ''}
                        </span>{' '}
                        {account?.name ?? t('journals.detail.unknownAccount')}
                      </Link>
                      {line.taxType && line.taxType !== 'NONE' ? (
                        <Badge variant="outline" size="sm" className="ml-2">
                          {line.taxType}
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{line.narration ?? ''}</TableCell>
                    <TableCell className="text-right">
                      {line.debit.amount === '0' ? null : <MoneyText value={line.debit} />}
                    </TableCell>
                    <TableCell className="text-right">
                      {line.credit.amount === '0' ? null : <MoneyText value={line.credit} />}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={2} className="font-medium">
                  {t('journals.detail.totals')}
                </TableCell>
                <TableCell className="text-right">
                  <MoneyText value={journal.totalDebit} emphasis="strong" />
                </TableCell>
                <TableCell className="text-right">
                  <MoneyText value={journal.totalCredit} emphasis="strong" />
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </CardContent>
      </Card>

      {journal.attachmentFileIds.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Paperclip aria-hidden="true" className="size-4" />
              {t('journals.form.attachments')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2">
              {attachments.map((file, index) =>
                file ? (
                  <li key={file.fileId}>
                    <a
                      href={file.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 text-sm text-primary hover:underline"
                    >
                      <FileText aria-hidden="true" className="size-4" />
                      {t('journals.detail.attachment', { number: index + 1 })}
                    </a>
                  </li>
                ) : (
                  <li
                    key={journal.attachmentFileIds[index]}
                    className="text-sm text-muted-foreground"
                  >
                    {t('journals.detail.attachmentUnavailable')}
                  </li>
                ),
              )}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function Fact({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-sm">{children}</span>
    </div>
  );
}
