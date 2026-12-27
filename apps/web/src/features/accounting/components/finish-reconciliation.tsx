'use client';

import {
  type GeneralLedgerDto,
  type ReconciliationDto,
  type StatementLineDto,
} from '@pravah/accounting';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { MoneyInput } from '@pravah/ui-web/components/money-input';
import { CircleAlert, CircleCheck, Flag } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState, useTransition } from 'react';
import { MoneyText } from '@/components/money-text';
import { ledgerBalanceAt, statementBalanceAt } from '../model/reconciliation';
import { reconcile } from '../server/actions/banking';
import { isIsoDate } from '../shared/dates';
import { subtractMinor } from '../shared/money';

export interface FinishReconciliationProps {
  readonly orgSlug: string;
  readonly bankAccountId: string;
  readonly currency: string;
  readonly lines: readonly StatementLineDto[];
  readonly ledger: GeneralLedgerDto;
  readonly reconciliations: readonly ReconciliationDto[];
  readonly today: string;
  readonly canEdit: boolean;
  readonly unmatchedCount: number;
}

/**
 * Closes a reconciliation at a statement date: the statement's closing balance against the ledger
 * balance on that date. The database recomputes both and stores the difference; a reconciliation
 * is balanced only with no difference and no unmatched lines up to the date.
 */
export function FinishReconciliation({
  orgSlug,
  bankAccountId,
  currency,
  lines,
  ledger,
  reconciliations,
  today,
  canEdit,
  unmatchedCount,
}: FinishReconciliationProps) {
  const t = useTranslations('dashboard.accounting.reconcile.finish');
  const locale = useLocale();
  const id = useId();
  const latestLineDate =
    [...lines]
      .map((line) => line.txnDate)
      .sort()
      .at(-1) ?? today;
  const [date, setDate] = useState(latestLineDate);
  const [balance, setBalance] = useState<string | null>(statementBalanceAt(lines, latestLineDate));
  const [result, setResult] = useState<ReconciliationDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const ledgerBalance = isIsoDate(date) ? ledgerBalanceAt(ledger, date) : null;
  const difference =
    balance !== null && ledgerBalance !== null ? subtractMinor(balance, ledgerBalance) : null;

  const finish = () => {
    if (balance === null || !isIsoDate(date)) return;
    setError(null);
    startTransition(async () => {
      const outcome = await reconcile({
        orgSlug,
        input: {
          bankAccountId,
          statementDate: date,
          statementBalance: { amount: balance, currency },
        },
      });
      if (outcome.ok) setResult(outcome.data);
      else setError(outcome.error.message);
    });
  };

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="grid gap-4 rounded-xl border border-border bg-card p-4"
    >
      <h2 id={`${id}-title`} className="flex items-center gap-2 text-base font-semibold">
        <Flag aria-hidden="true" className="size-4" />
        {t('title')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('description')}</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-date`}>{t('statementDate')}</Label>
          <Input
            id={`${id}-date`}
            type="date"
            value={date}
            max={today}
            onChange={(event) => {
              setDate(event.target.value);
              if (isIsoDate(event.target.value)) {
                setBalance(statementBalanceAt(lines, event.target.value) ?? balance);
              }
            }}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-balance`}>{t('statementBalance')}</Label>
          <MoneyInput
            id={`${id}-balance`}
            value={balance}
            onValueChange={setBalance}
            currency={currency}
            locale={locale}
          />
        </div>
        <div className="grid content-start gap-1.5">
          <span className="text-sm font-medium">{t('ledgerBalance')}</span>
          {ledgerBalance === null ? null : (
            <MoneyText value={{ amount: ledgerBalance, currency }} emphasis="strong" />
          )}
        </div>
        <div className="grid content-start gap-1.5" role="status">
          <span className="text-sm font-medium">{t('difference')}</span>
          {difference === null ? (
            <span className="text-sm text-muted-foreground">{t('enterBalance')}</span>
          ) : (
            <MoneyText
              value={{ amount: difference, currency }}
              emphasis="strong"
              className={difference === '0' ? 'text-success' : 'text-destructive'}
            />
          )}
        </div>
      </div>
      {unmatchedCount > 0 ? (
        <p className="flex items-center gap-2 text-sm text-warning">
          <CircleAlert aria-hidden="true" className="size-4" />
          {t('unmatchedWarning', { count: unmatchedCount })}
        </p>
      ) : null}
      {canEdit ? (
        <Button
          className="justify-self-start"
          onClick={finish}
          disabled={balance === null || !isIsoDate(date)}
          loading={pending}
        >
          {t('action')}
        </Button>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {result ? (
        <div
          role="status"
          className={
            result.status === 'balanced'
              ? 'flex items-start gap-2 rounded-lg border border-success/40 bg-success/5 p-3 text-sm'
              : 'flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm'
          }
        >
          {result.status === 'balanced' ? (
            <CircleCheck aria-hidden="true" className="mt-0.5 size-4 text-success" />
          ) : (
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 text-warning" />
          )}
          <span>
            {result.status === 'balanced'
              ? t('balancedResult', { date: result.statementDate })
              : t('unbalancedResult', { count: result.unmatchedCount })}{' '}
            {result.status === 'unbalanced' ? <MoneyText value={result.difference} /> : null}
          </span>
        </div>
      ) : null}
      {reconciliations.length > 0 ? (
        <div className="grid gap-2">
          <h3 className="text-sm font-medium">{t('history')}</h3>
          <ul className="grid gap-1 text-sm">
            {reconciliations.slice(0, 6).map((run) => (
              <li key={run.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="tabular-nums">{run.statementDate}</span>
                <MoneyText value={run.statementBalance} />
                <Badge variant={run.status === 'balanced' ? 'success' : 'warning'} size="sm">
                  {t(`status.${run.status}`)}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
