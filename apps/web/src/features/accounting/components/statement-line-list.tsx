'use client';

import { type StatementLineDto } from '@pravah/accounting';
import { Badge } from '@pravah/ui-web/components/badge';
import { ArrowDownLeft, ArrowUpRight, Inbox, Lightbulb } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { MoneyText } from '@/components/money-text';
import { cn } from '@/lib/cn';
import { accountLabel, type AccountOption } from '../model/account-options';
import { type LineFilter } from '../model/reconciliation';

export interface StatementLineListProps {
  readonly lines: readonly StatementLineDto[];
  readonly accounts: readonly AccountOption[];
  readonly filter: LineFilter;
  readonly selectedLineId: string | null;
  readonly unmatchedCount: number;
  readonly totalCount: number;
  readonly onFilterChange: (filter: LineFilter) => void;
  readonly onSelect: (lineId: string) => void;
}

const STATUS_VARIANT = {
  unmatched: 'warning',
  matched: 'success',
  excluded: 'secondary',
} as const;

/** The statement side: newest first, unmatched only by default, one line selected at a time. */
export function StatementLineList({
  lines,
  accounts,
  filter,
  selectedLineId,
  unmatchedCount,
  totalCount,
  onFilterChange,
  onSelect,
}: StatementLineListProps) {
  const t = useTranslations('dashboard.accounting.reconcile');
  const headingId = useId();
  const accountName = (id: string | null) => {
    const account = accounts.find((candidate) => candidate.id === id);
    return account ? accountLabel(account) : null;
  };
  return (
    <section aria-labelledby={headingId} className="grid content-start gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="text-base font-semibold">
          {t('statementLines')}
        </h2>
        <div role="group" aria-label={t('filterLabel')} className="flex rounded-lg border p-0.5">
          {(['unmatched', 'all'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => onFilterChange(value)}
              className={cn(
                'rounded-md px-3 py-1 text-xs font-medium transition-colors duration-fast pointer-coarse:min-h-11',
                filter === value
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {value === 'unmatched'
                ? t('filterUnmatched', { count: unmatchedCount })
                : t('filterAll', { count: totalCount })}
            </button>
          ))}
        </div>
      </div>
      {lines.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          <Inbox aria-hidden="true" className="size-6" />
          {filter === 'unmatched' ? t('allMatched') : t('noLines')}
        </div>
      ) : (
        <ul className="grid max-h-[32rem] gap-2 overflow-y-auto pr-1">
          {lines.map((line) => {
            const moneyIn = line.credit.amount !== '0';
            const suggestion =
              line.status === 'unmatched' ? accountName(line.categoryAccountId) : null;
            const selected = line.id === selectedLineId;
            return (
              <li key={line.id}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelect(line.id)}
                  className={cn(
                    'grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 rounded-lg border p-3 text-left transition-colors duration-fast',
                    selected
                      ? 'border-primary bg-primary/5 ring-2 ring-primary/30'
                      : 'border-border hover:bg-muted/50',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'mt-0.5 flex size-7 items-center justify-center rounded-full',
                      moneyIn ? 'bg-success/15 text-success' : 'bg-destructive/10 text-destructive',
                    )}
                  >
                    {moneyIn ? (
                      <ArrowDownLeft className="size-4" />
                    ) : (
                      <ArrowUpRight className="size-4" />
                    )}
                  </span>
                  <span className="grid min-w-0 gap-1">
                    <span className="truncate text-sm font-medium">{line.narration}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {line.txnDate}
                    </span>
                    {suggestion ? (
                      <span className="flex items-center gap-1 text-xs text-info">
                        <Lightbulb aria-hidden="true" className="size-3" />
                        {t('ruleSuggestion', { account: suggestion })}
                      </span>
                    ) : null}
                  </span>
                  <span className="grid justify-items-end gap-1">
                    <MoneyText
                      value={moneyIn ? line.credit : line.debit}
                      emphasis="strong"
                      className={moneyIn ? 'text-success' : ''}
                    />
                    <Badge variant={STATUS_VARIANT[line.status]} size="sm">
                      {t(`status.${line.status}`)}
                    </Badge>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
