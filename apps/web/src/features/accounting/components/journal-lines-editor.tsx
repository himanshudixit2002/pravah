'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Combobox, type ComboboxOption } from '@pravah/ui-web/components/combobox';
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useFieldArray,
  useFormContext,
  useFormState,
  useWatch,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { MoneyInput } from '@pravah/ui-web/components/money-input';
import { CircleAlert, CircleCheck, Plus, Scale, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { MoneyText } from '@/components/money-text';
import { cn } from '@/lib/cn';
import { accountLabel, type AccountOption } from '../model/account-options';
import {
  balancingAmount,
  emptyJournalLine,
  journalTotals,
  MIN_JOURNAL_LINES,
  type JournalLineFormValues,
} from '../model/journal-entry';
import { absMinor, formatMinor } from '../shared/money';
import { useFinanceErrorTranslator } from '../shared/use-form-errors';

/** The slice of a form this editor works on: manual and recurring journals both have `lines`. */
interface LinesFormShape {
  lines: JournalLineFormValues[];
}

export interface JournalLinesEditorProps {
  readonly accounts: readonly AccountOption[];
  readonly currency: string;
}

/**
 * Debit/credit lines with a live balance check: totals, the difference and a one-click "balance
 * the last line". A table on wide screens, stacked cards on phones. Lives inside a `Form` whose
 * values have `lines`.
 */
export function JournalLinesEditor({ accounts, currency }: JournalLinesEditorProps) {
  const t = useTranslations('dashboard.accounting.journals.form');
  const tError = useFinanceErrorTranslator();
  const locale = useLocale();
  const { control, setValue } = useFormContext<LinesFormShape>();
  const { fields, append, remove } = useFieldArray({ control, name: 'lines' });
  const lines = useWatch({ control, name: 'lines' });
  const { errors, isSubmitted } = useFormState({ control, name: 'lines' });
  const totals = journalTotals(lines);
  const remainder = balancingAmount(lines);
  const options = useMemo<ComboboxOption[]>(
    () =>
      accounts.map((account) => ({
        value: account.id,
        label: accountLabel(account),
        keywords: [account.code, account.name, account.groupKey],
      })),
    [accounts],
  );
  const linesMessage = errors.lines?.root?.message ?? errors.lines?.message;
  const showBalanceError = isSubmitted && typeof linesMessage === 'string';

  const balanceLastLine = () => {
    if (!remainder) return;
    const lastIndex = lines.length - 1;
    const last = lines[lastIndex];
    // A last line that already has an amount on the other side gets a fresh line instead.
    const otherSide = remainder.side === 'debit' ? 'credit' : 'debit';
    if (!last || (last[otherSide] ?? '') !== '') {
      append({ ...emptyJournalLine(), [remainder.side]: remainder.amount });
      return;
    }
    setValue(`lines.${lastIndex}.${remainder.side}`, remainder.amount, {
      shouldDirty: true,
      shouldValidate: isSubmitted,
    });
  };

  return (
    <fieldset className="grid gap-3">
      <legend className="mb-2 text-sm font-semibold">{t('lines')}</legend>
      <div
        aria-hidden="true"
        className="hidden grid-cols-[minmax(0,2.2fr)_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_2.5rem] gap-3 px-1 text-xs font-medium text-muted-foreground md:grid"
      >
        <span>{t('account')}</span>
        <span>{t('lineNarration')}</span>
        <span className="text-right">{t('debit')}</span>
        <span className="text-right">{t('credit')}</span>
        <span />
      </div>
      <ol className="grid gap-3">
        {fields.map((field, index) => (
          <li
            key={field.id}
            aria-label={t('lineLabel', { number: index + 1 })}
            className="grid grid-cols-2 gap-3 rounded-lg border border-border p-3 md:grid-cols-[minmax(0,2.2fr)_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_2.5rem] md:items-start md:border-0 md:p-1"
          >
            <FormField
              control={control}
              name={`lines.${index}.accountId`}
              render={({ field: accountField, fieldState }) => (
                <FormItem className="col-span-2 md:col-span-1">
                  <FormLabel className="md:sr-only">{t('account')}</FormLabel>
                  <FormControl>
                    <Combobox
                      options={options}
                      value={accountField.value === '' ? null : accountField.value}
                      onValueChange={(value) => accountField.onChange(value ?? '')}
                      invalid={fieldState.invalid}
                      labels={{
                        placeholder: t('accountPlaceholder'),
                        searchPlaceholder: t('accountSearch'),
                        empty: t('noAccounts'),
                      }}
                    />
                  </FormControl>
                  <FormMessage t={tError} />
                </FormItem>
              )}
            />
            <FormField
              control={control}
              name={`lines.${index}.narration`}
              render={({ field: noteField }) => (
                <FormItem className="col-span-2 md:col-span-1">
                  <FormLabel className="md:sr-only">{t('lineNarration')}</FormLabel>
                  <FormControl>
                    <Input {...noteField} autoComplete="off" maxLength={500} />
                  </FormControl>
                  <FormMessage t={tError} />
                </FormItem>
              )}
            />
            {(['debit', 'credit'] as const).map((side) => (
              <FormField
                key={side}
                control={control}
                name={`lines.${index}.${side}`}
                render={({ field: amountField, fieldState }) => (
                  <FormItem>
                    <FormLabel className="md:sr-only">{t(side)}</FormLabel>
                    <FormControl>
                      <MoneyInput
                        name={amountField.name}
                        ref={amountField.ref}
                        value={amountField.value ?? null}
                        onValueChange={(value) => amountField.onChange(value)}
                        onBlur={amountField.onBlur}
                        currency={currency}
                        locale={locale}
                        invalid={fieldState.invalid}
                        className="text-right"
                        aria-label={`${t(side)} · ${t('lineLabel', { number: index + 1 })}`}
                      />
                    </FormControl>
                    <FormMessage t={tError} />
                  </FormItem>
                )}
              />
            ))}
            <div className="col-span-2 flex justify-end md:col-span-1 md:pt-0.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => remove(index)}
                disabled={fields.length <= MIN_JOURNAL_LINES}
                aria-label={t('removeLine', { number: index + 1 })}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          leadingIcon={<Plus />}
          onClick={() => append(emptyJournalLine())}
        >
          {t('addLine')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          leadingIcon={<Scale />}
          onClick={balanceLastLine}
          disabled={!remainder || totals.filledLines === 0}
        >
          {t('balanceRemainder')}
        </Button>
      </div>
      <div
        className={cn(
          'grid gap-3 rounded-xl border p-4 sm:grid-cols-3',
          totals.balanced ? 'border-success/40 bg-success/5' : 'border-border bg-muted/30',
          showBalanceError && 'border-destructive/50 bg-destructive/5',
        )}
      >
        <div>
          <p className="text-xs text-muted-foreground">{t('totalDebit')}</p>
          <MoneyText value={{ amount: totals.debit, currency }} emphasis="strong" />
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{t('totalCredit')}</p>
          <MoneyText value={{ amount: totals.credit, currency }} emphasis="strong" />
        </div>
        <div role="status" aria-live="polite" className="flex items-center gap-2 text-sm">
          {totals.balanced ? (
            <>
              <CircleCheck aria-hidden="true" className="size-4 text-success" />
              <span className="font-medium text-success">{t('balanced')}</span>
            </>
          ) : (
            <>
              <CircleAlert
                aria-hidden="true"
                className={cn(
                  'size-4',
                  showBalanceError ? 'text-destructive' : 'text-muted-foreground',
                )}
              />
              <span className={cn(showBalanceError && 'font-medium text-destructive')}>
                {t('outOfBalance', {
                  amount: formatMinor(absMinor(totals.difference), currency, locale),
                })}
              </span>
            </>
          )}
        </div>
        {showBalanceError ? (
          <p role="alert" className="text-xs font-medium text-destructive sm:col-span-3">
            {tError(linesMessage, {}) ?? linesMessage}
          </p>
        ) : null}
      </div>
    </fieldset>
  );
}
