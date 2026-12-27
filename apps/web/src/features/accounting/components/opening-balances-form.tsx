'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Combobox } from '@pravah/ui-web/components/combobox';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { MoneyInput } from '@pravah/ui-web/components/money-input';
import { Textarea } from '@pravah/ui-web/components/textarea';
import { ClipboardPaste, Plus, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useMemo, useState } from 'react';
import { MoneyText } from '@/components/money-text';
import { accountLabel, selectableAccounts, type AccountOption } from '../model/account-options';
import {
  parseOpeningBalancesPaste,
  toOpeningBalancesInput,
  type OpeningBalanceRow,
} from '../model/opening-balances';
import { importOpeningBalances } from '../server/actions/periods';
import { isIsoDate } from '../shared/dates';
import { subtractMinor, sumMinor } from '../shared/money';
import { useActionRunner } from '../shared/use-action';

const emptyRow = (): OpeningBalanceRow => ({ accountId: '', debit: null, credit: null });

/**
 * Opening balances on the day the books start in Pravah: one amount per account (typed or pasted
 * from a spreadsheet). The difference between debits and credits goes to Opening Balance Equity.
 */
export function OpeningBalancesForm({
  orgSlug,
  accounts,
  currency,
  defaultDate,
}: {
  readonly orgSlug: string;
  readonly accounts: readonly AccountOption[];
  readonly currency: string;
  readonly defaultDate: string;
}) {
  const t = useTranslations('dashboard.accounting.openingBalances');
  const locale = useLocale();
  const id = useId();
  const { pending, run } = useActionRunner();
  const [asOf, setAsOf] = useState(defaultDate);
  const [rows, setRows] = useState<OpeningBalanceRow[]>([emptyRow(), emptyRow()]);
  const [paste, setPaste] = useState('');
  const [rejected, setRejected] = useState<readonly number[]>([]);
  const options = useMemo(
    () =>
      selectableAccounts(accounts)
        .filter((account) => account.systemKey !== 'opening_balance_equity')
        .map((account) => ({ value: account.id, label: accountLabel(account) })),
    [accounts],
  );
  const debit = sumMinor(rows.map((row) => row.debit));
  const credit = sumMinor(rows.map((row) => row.credit));
  const toEquity = subtractMinor(debit, credit);
  const input = toOpeningBalancesInput(asOf, rows, currency);

  const update = (index: number, patch: Partial<OpeningBalanceRow>) =>
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const applyPaste = () => {
    const parsed = parseOpeningBalancesPaste(paste, accounts);
    setRejected(parsed.rejectedLines);
    if (parsed.rows.length > 0) {
      setRows([...rows.filter((row) => row.accountId !== ''), ...parsed.rows]);
      setPaste('');
    }
  };

  return (
    <div className="grid gap-5">
      <div className="grid max-w-xs gap-1.5">
        <Label htmlFor={`${id}-asof`}>{t('asOf')}</Label>
        <Input
          id={`${id}-asof`}
          type="date"
          value={asOf}
          onChange={(event) => setAsOf(event.target.value)}
        />
        <p className="text-xs text-muted-foreground">{t('asOfHint')}</p>
      </div>
      <ol className="grid gap-3">
        {rows.map((row, index) => (
          <li
            // reason: rows have no identity until saved; position is their identity here.
            key={index}
            className="grid grid-cols-2 gap-3 rounded-lg border border-border p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_2.5rem] sm:border-0 sm:p-1"
            aria-label={t('row', { number: index + 1 })}
          >
            <div className="col-span-2 sm:col-span-1">
              <Combobox
                aria-label={t('account')}
                options={options}
                value={row.accountId === '' ? null : row.accountId}
                onValueChange={(value) => update(index, { accountId: value ?? '' })}
                labels={{
                  placeholder: t('accountPlaceholder'),
                  searchPlaceholder: t('accountSearch'),
                  empty: t('noAccounts'),
                }}
              />
            </div>
            <MoneyInput
              aria-label={`${t('debit')} · ${t('row', { number: index + 1 })}`}
              value={row.debit}
              onValueChange={(value) =>
                update(index, { debit: value, ...(value ? { credit: null } : {}) })
              }
              currency={currency}
              locale={locale}
            />
            <MoneyInput
              aria-label={`${t('credit')} · ${t('row', { number: index + 1 })}`}
              value={row.credit}
              onValueChange={(value) =>
                update(index, { credit: value, ...(value ? { debit: null } : {}) })
              }
              currency={currency}
              locale={locale}
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('removeRow', { number: index + 1 })}
              onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
              disabled={rows.length <= 1}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ol>
      <Button
        variant="outline"
        size="sm"
        className="justify-self-start"
        leadingIcon={<Plus />}
        onClick={() => setRows((current) => [...current, emptyRow()])}
      >
        {t('addRow')}
      </Button>
      <details className="rounded-lg border border-border p-3">
        <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium">
          <ClipboardPaste aria-hidden="true" className="size-4" />
          {t('paste')}
        </summary>
        <div className="mt-3 grid gap-2">
          <Label htmlFor={`${id}-paste`}>{t('pasteLabel')}</Label>
          <Textarea
            id={`${id}-paste`}
            value={paste}
            onChange={(event) => setPaste(event.target.value)}
            rows={5}
            placeholder={'1100, 250000, \n2000, , 80000'}
            className="font-mono text-xs"
          />
          {rejected.length > 0 ? (
            <p role="alert" className="text-xs text-destructive">
              {t('pasteRejected', { lines: rejected.join(', ') })}
            </p>
          ) : null}
          <Button variant="outline" size="sm" className="justify-self-start" onClick={applyPaste}>
            {t('pasteApply')}
          </Button>
        </div>
      </details>
      <dl className="grid gap-3 rounded-xl border border-border bg-muted/30 p-4 sm:grid-cols-3">
        <div>
          <dt className="text-xs text-muted-foreground">{t('totalDebit')}</dt>
          <dd>
            <MoneyText value={{ amount: debit, currency }} emphasis="strong" />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('totalCredit')}</dt>
          <dd>
            <MoneyText value={{ amount: credit, currency }} emphasis="strong" />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('toEquity')}</dt>
          <dd>
            <MoneyText value={{ amount: toEquity, currency }} signed emphasis="strong" />
          </dd>
        </div>
      </dl>
      <Button
        className="justify-self-start"
        disabled={!isIsoDate(asOf) || input.entries.length === 0}
        loading={pending}
        onClick={() =>
          run(() => importOpeningBalances({ orgSlug, input }), {
            success: t('done'),
            onSuccess: () => setRows([emptyRow(), emptyRow()]),
          })
        }
      >
        {t('import', { count: input.entries.length })}
      </Button>
    </div>
  );
}
