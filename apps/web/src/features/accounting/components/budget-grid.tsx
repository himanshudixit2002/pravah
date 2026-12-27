'use client';

import { type BudgetVsActualDto } from '@pravah/accounting';
import { Button } from '@pravah/ui-web/components/button';
import { Combobox } from '@pravah/ui-web/components/combobox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import { Label } from '@pravah/ui-web/components/label';
import { MoneyInput } from '@pravah/ui-web/components/money-input';
import { Pencil, Plus } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { MoneyText } from '@/components/money-text';
import { cn } from '@/lib/cn';
import { accountLabel, type AccountOption } from '../model/account-options';
import { setBudget } from '../server/actions/planning';
import { sumMinor, toBigInt } from '../shared/money';
import { useActionRunner } from '../shared/use-action';

type BudgetRow = BudgetVsActualDto['rows'][number];

export interface BudgetGridProps {
  readonly orgSlug: string;
  readonly fiscalYearId: string;
  readonly report: BudgetVsActualDto;
  /** Income and expense accounts that can be budgeted. */
  readonly accounts: readonly AccountOption[];
  readonly currency: string;
  readonly canEdit: boolean;
}

/**
 * Budget against actuals per account and month. Variance is actual minus budget: for expense
 * accounts above zero is overspending (red), for income it is ahead of plan (green).
 */
export function BudgetGrid({
  orgSlug,
  fiscalYearId,
  report,
  accounts,
  currency,
  canEdit,
}: BudgetGridProps) {
  const t = useTranslations('dashboard.accounting.budgets');
  const format = useFormatter();
  const [editing, setEditing] = useState<{
    accountId: string;
    months: Record<string, string | null>;
  } | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const typeOf = (accountId: string) => accounts.find((account) => account.id === accountId)?.type;
  const monthLabel = (month: string) =>
    format.dateTime(new Date(`${month}-01T00:00:00Z`), { month: 'short', timeZone: 'UTC' });
  const budgeted = new Set(report.rows.map((row) => row.accountId));
  const unbudgeted = accounts.filter((account) => !budgeted.has(account.id));

  const varianceTone = (row: BudgetRow, variance: string) => {
    const amount = toBigInt(variance);
    if (amount === 0n) return 'text-muted-foreground';
    const good = typeOf(row.accountId) === 'income' ? amount > 0n : amount < 0n;
    return good ? 'text-success' : 'text-destructive';
  };

  const openEditor = (row: BudgetRow | null, accountId: string) => {
    const months = Object.fromEntries(
      report.months.map((month) => [
        month,
        row?.months.find((cell) => cell.month === month)?.budget.amount ?? null,
      ]),
    );
    setEditing({ accountId, months });
  };

  return (
    <div className="grid gap-4">
      {canEdit ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid w-full gap-1.5 sm:w-80">
            <span className="text-sm font-medium" id="budget-add-label">
              {t('addAccount')}
            </span>
            <Combobox
              aria-labelledby="budget-add-label"
              options={unbudgeted.map((account) => ({
                value: account.id,
                label: accountLabel(account),
              }))}
              value={adding}
              onValueChange={setAdding}
              labels={{
                placeholder: t('accountPlaceholder'),
                searchPlaceholder: t('accountSearch'),
                empty: t('noAccounts'),
              }}
            />
          </div>
          <Button
            variant="outline"
            leadingIcon={<Plus />}
            disabled={adding === null}
            onClick={() => adding && openEditor(null, adding)}
          >
            {t('setBudget')}
          </Button>
        </div>
      ) : null}
      {report.rows.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          {t('empty')}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[56rem] text-sm">
            <caption className="sr-only">{t('caption')}</caption>
            <thead className="bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="sticky left-0 bg-muted/40 p-3 text-left font-medium">
                  {t('account')}
                </th>
                {report.months.map((month) => (
                  <th key={month} scope="col" className="p-3 text-right font-medium">
                    {monthLabel(month)}
                  </th>
                ))}
                <th scope="col" className="p-3 text-right font-medium">
                  {t('total')}
                </th>
                {canEdit ? (
                  <th scope="col" className="p-3">
                    <span className="sr-only">{t('edit')}</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {report.rows.map((row) => (
                <tr key={row.accountId} className="border-t border-border align-top">
                  <th scope="row" className="sticky left-0 bg-card p-3 text-left font-medium">
                    <span className="block font-mono text-xs text-muted-foreground">
                      {row.code}
                    </span>
                    {row.name}
                  </th>
                  {row.months.map((cell) => (
                    <td key={cell.month} className="p-3 text-right">
                      <MoneyText
                        value={cell.budget}
                        trimZeroFraction
                        className="block font-medium"
                      />
                      <MoneyText
                        value={cell.actual}
                        trimZeroFraction
                        className="block text-xs text-muted-foreground"
                      />
                      <MoneyText
                        value={cell.variance}
                        trimZeroFraction
                        className={cn('block text-xs', varianceTone(row, cell.variance.amount))}
                      />
                    </td>
                  ))}
                  <td className="p-3 text-right">
                    <MoneyText value={row.budget} className="block font-semibold" />
                    <MoneyText value={row.actual} className="block text-xs text-muted-foreground" />
                    <MoneyText
                      value={row.variance}
                      className={cn('block text-xs', varianceTone(row, row.variance.amount))}
                    />
                  </td>
                  {canEdit ? (
                    <td className="p-2">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t('editRow', { name: row.name })}
                        onClick={() => openEditor(row, row.accountId)}
                      >
                        <Pencil aria-hidden="true" />
                      </Button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-border p-3 text-xs text-muted-foreground">{t('legend')}</p>
        </div>
      )}
      {editing ? (
        <BudgetEditor
          orgSlug={orgSlug}
          fiscalYearId={fiscalYearId}
          accountName={(() => {
            const account = accounts.find((candidate) => candidate.id === editing.accountId);
            return account ? accountLabel(account) : '';
          })()}
          accountId={editing.accountId}
          initial={editing.months}
          monthLabel={monthLabel}
          currency={currency}
          onClose={() => {
            setEditing(null);
            setAdding(null);
          }}
        />
      ) : null}
    </div>
  );
}

function BudgetEditor({
  orgSlug,
  fiscalYearId,
  accountId,
  accountName,
  initial,
  monthLabel,
  currency,
  onClose,
}: {
  readonly orgSlug: string;
  readonly fiscalYearId: string;
  readonly accountId: string;
  readonly accountName: string;
  readonly initial: Readonly<Record<string, string | null>>;
  readonly monthLabel: (month: string) => string;
  readonly currency: string;
  readonly onClose: () => void;
}) {
  const t = useTranslations('dashboard.accounting.budgets.editor');
  const locale = useLocale();
  const id = useId();
  const [months, setMonths] = useState<Record<string, string | null>>({ ...initial });
  const [spread, setSpread] = useState<string | null>(null);
  const { pending, run } = useActionRunner();
  const keys = Object.keys(months).sort();
  const total = sumMinor(Object.values(months));

  const spreadEvenly = () => {
    if (spread === null) return;
    // Every paisa allocated: the remainder goes to the first months, one paisa each.
    const amount = toBigInt(spread);
    const count = BigInt(keys.length);
    const base = amount / count;
    let remainder = amount % count;
    const next: Record<string, string | null> = {};
    for (const key of keys) {
      const extra = remainder > 0n ? 1n : 0n;
      remainder -= extra;
      next[key] = (base + extra).toString();
    }
    setMonths(next);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>{t('title', { account: accountName })}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-spread`}>{t('annual')}</Label>
            <MoneyInput
              id={`${id}-spread`}
              value={spread}
              onValueChange={setSpread}
              currency={currency}
              locale={locale}
            />
          </div>
          <Button variant="outline" onClick={spreadEvenly} disabled={spread === null}>
            {t('spread')}
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {keys.map((month) => (
            <div key={month} className="grid gap-1">
              <Label htmlFor={`${id}-${month}`}>{monthLabel(month)}</Label>
              <MoneyInput
                id={`${id}-${month}`}
                value={months[month] ?? null}
                onValueChange={(value) => setMonths((current) => ({ ...current, [month]: value }))}
                currency={currency}
                locale={locale}
              />
            </div>
          ))}
        </div>
        <p className="text-sm">
          {t('total')} <MoneyText value={{ amount: total, currency }} emphasis="strong" />
        </p>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            loading={pending}
            onClick={() =>
              run(
                () =>
                  setBudget({
                    orgSlug,
                    input: {
                      fiscalYearId,
                      accountId,
                      periodAmounts: keys.map((month) => ({
                        month,
                        amount: { amount: months[month] ?? '0', currency },
                      })),
                    },
                  }),
                { success: t('saved'), onSuccess: onClose },
              )
            }
          >
            {t('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
