'use client';

import {
  type GeneralLedgerDto,
  type MatchStatementLineInput,
  type ReconciliationDto,
  type StatementLineDto,
} from '@pravah/accounting';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { toast } from '@pravah/ui-web/components/toaster';
import { Sparkles, Upload } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useMemo, useOptimistic, useReducer, useTransition } from 'react';
import { MoneyText } from '@/components/money-text';
import { type AccountOption } from '../model/account-options';
import {
  applyLinePatch,
  INITIAL_MATCHING_STATE,
  ledgerItems,
  matchingReducer,
  summarize,
  visibleLines,
  type LinePatch,
} from '../model/reconciliation';
import { autoCategorize, matchStatementLine } from '../server/actions/banking';
import { financePaths } from '../shared/paths';
import { FinishReconciliation } from './finish-reconciliation';
import { ReconcileLedgerPane } from './reconcile-ledger-pane';
import { StatementLineList } from './statement-line-list';

export interface ReconcileWorkspaceProps {
  readonly orgSlug: string;
  readonly bankAccount: {
    readonly id: string;
    readonly name: string;
    readonly currency: string;
  };
  readonly lines: readonly StatementLineDto[];
  readonly ledger: GeneralLedgerDto;
  readonly accounts: readonly AccountOption[];
  readonly reconciliations: readonly ReconciliationDto[];
  readonly today: string;
  /** `bank.reconcile` on a plan with full accounting: otherwise the screen is read-only. */
  readonly canEdit: boolean;
}

/**
 * Two panes: statement lines (left) and the bank account's ledger entries (right). Picking a line
 * suggests journals with the same amount, closest date first; a match, a new categorised entry or
 * an exclusion updates the line at once (optimistic) while the server confirms it.
 */
export function ReconcileWorkspace({
  orgSlug,
  bankAccount,
  lines,
  ledger,
  accounts,
  reconciliations,
  today,
  canEdit,
}: ReconcileWorkspaceProps) {
  const t = useTranslations('dashboard.accounting.reconcile');
  const [state, dispatch] = useReducer(matchingReducer, INITIAL_MATCHING_STATE);
  const [optimisticLines, patchLine] = useOptimistic(lines, applyLinePatch);
  const [pending, startTransition] = useTransition();
  const items = useMemo(
    () =>
      ledgerItems(
        ledger.lines.map((line) => line.entry),
        optimisticLines,
      ),
    [ledger, optimisticLines],
  );
  const summary = summarize(optimisticLines);
  const shown = visibleLines(optimisticLines, state.filter);
  const selectedLine = optimisticLines.find((line) => line.id === state.selectedLineId) ?? null;
  const currency = bankAccount.currency;

  const act = (input: MatchStatementLineInput, patch: LinePatch, success: string) => {
    startTransition(async () => {
      patchLine(patch);
      const result = await matchStatementLine({ orgSlug, input });
      if (result.ok) {
        toast.success(success);
        dispatch({ type: 'clear' });
      } else {
        toast.error(result.error.message);
      }
    });
  };

  const runAutoCategorize = () => {
    startTransition(async () => {
      const result = await autoCategorize({ orgSlug, input: { bankAccountId: bankAccount.id } });
      if (result.ok) toast.success(t('autoCategorized', { count: result.data.categorized }));
      else toast.error(result.error.message);
    });
  };

  return (
    <div className="grid gap-6">
      <section
        aria-label={t('summaryLabel')}
        className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs text-muted-foreground">{t('unmatched')}</dt>
            <dd className="font-semibold tabular-nums" data-testid="unmatched-count">
              {summary.unmatchedCount}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('unmatchedIn')}</dt>
            <dd>
              <MoneyText value={{ amount: summary.unmatchedIn, currency }} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('unmatchedOut')}</dt>
            <dd>
              <MoneyText value={{ amount: summary.unmatchedOut, currency }} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('matched')}</dt>
            <dd className="font-semibold tabular-nums">{summary.matchedCount}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-2">
          {canEdit ? (
            <Button
              variant="outline"
              size="sm"
              leadingIcon={<Sparkles />}
              onClick={runAutoCategorize}
              disabled={pending || summary.unmatchedCount === 0}
            >
              {t('autoCategorize')}
            </Button>
          ) : null}
          <Button asChild variant="ghost" size="sm" leadingIcon={<Upload />}>
            <Link href={financePaths(orgSlug).accounting.importStatement(bankAccount.id)}>
              {t('importStatement')}
            </Link>
          </Button>
        </div>
      </section>

      {!canEdit ? <Badge variant="secondary">{t('readOnly')}</Badge> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <StatementLineList
          lines={shown}
          accounts={accounts}
          filter={state.filter}
          selectedLineId={state.selectedLineId}
          onFilterChange={(filter) => dispatch({ type: 'setFilter', filter })}
          onSelect={(lineId) => dispatch({ type: 'selectLine', lineId })}
          unmatchedCount={summary.unmatchedCount}
          totalCount={optimisticLines.length}
        />
        <ReconcileLedgerPane
          line={selectedLine}
          items={items}
          accounts={accounts}
          selectedJournalId={state.selectedJournalId}
          canEdit={canEdit}
          busy={pending}
          currency={currency}
          orgSlug={orgSlug}
          onSelectJournal={(journalId) => dispatch({ type: 'selectJournal', journalId })}
          onMatch={(line, journalId) =>
            act(
              { action: 'match_journal', lineId: line.id, journalId },
              { lineId: line.id, status: 'matched', journalId },
              t('matchedToast'),
            )
          }
          onCategorize={(line, categoryAccountId, narration) =>
            act(
              {
                action: 'categorize',
                lineId: line.id,
                categoryAccountId,
                ...(narration ? { narration } : {}),
              },
              { lineId: line.id, status: 'matched', journalId: null },
              t('categorizedToast'),
            )
          }
          onExclude={(line) =>
            act(
              { action: 'exclude', lineId: line.id },
              { lineId: line.id, status: 'excluded' },
              t('excludedToast'),
            )
          }
          onUnmatch={(line) =>
            act(
              { action: 'unmatch', lineId: line.id },
              { lineId: line.id, status: 'unmatched' },
              t('unmatchedToast'),
            )
          }
        />
      </div>

      <FinishReconciliation
        orgSlug={orgSlug}
        bankAccountId={bankAccount.id}
        currency={currency}
        lines={optimisticLines}
        ledger={ledger}
        reconciliations={reconciliations}
        today={today}
        canEdit={canEdit}
        unmatchedCount={summary.unmatchedCount}
      />
    </div>
  );
}
