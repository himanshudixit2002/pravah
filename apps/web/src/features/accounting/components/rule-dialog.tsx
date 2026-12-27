'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { SaveReconciliationRuleInputSchema } from '@pravah/accounting';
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
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormRootMessage,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { MoneyInput } from '@pravah/ui-web/components/money-input';
import { NumberInput } from '@pravah/ui-web/components/number-input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { toast } from '@pravah/ui-web/components/toaster';
import { Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import { applyActionError } from '@/lib/actions/apply-action-error';
import { accountLabel, selectableAccounts, type AccountOption } from '../model/account-options';
import { saveReconciliationRule } from '../server/actions/banking';
import { financeFieldPath, formFieldGuard } from '../shared/action-errors';
import { isPositiveMinor } from '../shared/money';
import { KEYED_ISSUES, useFinanceErrorTranslator } from '../shared/use-form-errors';

const ANY = 'any';
const shape = SaveReconciliationRuleInputSchema.shape;

const RuleFormSchema = z
  .object({
    pattern: shape.pattern,
    matchType: z.enum(['contains', 'regex']),
    direction: z.enum([ANY, 'debit', 'credit']),
    amount: z.string().nullable(),
    tolerance: z.string().nullable(),
    accountId: z.string(),
    bankAccountId: z.string(),
    priority: z.number().int().min(0).max(10_000),
  })
  .superRefine((values, ctx) => {
    if (!z.uuid().safeParse(values.accountId).success) {
      ctx.addIssue({ code: 'custom', path: ['accountId'], message: 'ACCOUNT_REQUIRED' });
    }
    if (values.matchType === 'regex') {
      try {
        new RegExp(values.pattern, 'i');
      } catch {
        ctx.addIssue({ code: 'custom', path: ['pattern'], message: 'PATTERN_INVALID' });
      }
    }
  });
type RuleFormValues = z.input<typeof RuleFormSchema>;

const isFormField = formFieldGuard<Path<RuleFormValues>>([
  'pattern',
  'matchType',
  'direction',
  'amount',
  'tolerance',
  'accountId',
  'bankAccountId',
  'priority',
]);

/**
 * A categorisation rule: statement lines whose narration contains the pattern (or matches the
 * regular expression), optionally of one direction and amount, are suggested to an account.
 * Rules never post; the reconciliation screen applies their suggestions one line at a time.
 */
export function RuleDialog({
  orgSlug,
  accounts,
  bankAccounts,
  currency,
}: {
  readonly orgSlug: string;
  readonly accounts: readonly AccountOption[];
  readonly bankAccounts: readonly { readonly id: string; readonly name: string }[];
  readonly currency: string;
}) {
  const t = useTranslations('dashboard.accounting.banking.ruleForm');
  const tError = useFinanceErrorTranslator();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const form = useForm<RuleFormValues>({
    resolver: zodResolver(RuleFormSchema, KEYED_ISSUES),
    mode: 'onTouched',
    defaultValues: {
      pattern: '',
      matchType: 'contains',
      direction: ANY,
      amount: null,
      tolerance: null,
      accountId: '',
      bankAccountId: ANY,
      priority: 100,
    },
  });
  const accountOptions = selectableAccounts(accounts)
    .filter((account) => !account.isBank && !account.isCash)
    .map((account) => ({ value: account.id, label: accountLabel(account) }));

  const submit = async (values: RuleFormValues) => {
    const result = await saveReconciliationRule({
      orgSlug,
      input: {
        pattern: values.pattern.trim(),
        matchType: values.matchType,
        direction: values.direction === ANY ? null : values.direction,
        amount: isPositiveMinor(values.amount) ? { amount: values.amount ?? '0', currency } : null,
        amountTolerance: isPositiveMinor(values.tolerance)
          ? { amount: values.tolerance ?? '0', currency }
          : null,
        accountId: values.accountId,
        bankAccountId: values.bankAccountId === ANY ? null : values.bankAccountId,
        priority: values.priority,
      },
    });
    if (!result.ok) {
      applyActionError(
        form.setError,
        result.error,
        {
          fields: isFormField,
          mapPath: (path) => {
            const field = financeFieldPath(path);
            return field === 'amountTolerance' ? 'tolerance' : field;
          },
        },
      );
      return;
    }
    toast.success(t('saved'));
    form.reset();
    setOpen(false);
  };

  return (
    <>
      <Button variant="outline" size="sm" leadingIcon={<Plus />} onClick={() => setOpen(true)}>
        {t('add')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>{t('title')}</DialogTitle>
            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>
          <Form form={form} onSubmit={submit} className="gap-4">
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_10rem]">
              <FormField
                control={form.control}
                name="pattern"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('pattern')}</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder={t('patternPlaceholder')} />
                    </FormControl>
                    <FormMessage t={tError} />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="matchType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('matchType')}</FormLabel>
                    <SimpleSelect
                      value={field.value}
                      onValueChange={field.onChange}
                      aria-label={t('matchType')}
                      options={[
                        { value: 'contains', label: t('contains') },
                        { value: 'regex', label: t('regex') },
                      ]}
                    />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="accountId"
              render={({ field, fieldState }) => (
                <FormItem>
                  <FormLabel>{t('account')}</FormLabel>
                  <FormControl>
                    <Combobox
                      options={accountOptions}
                      value={field.value === '' ? null : field.value}
                      onValueChange={(value) => field.onChange(value ?? '')}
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
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="direction"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('direction')}</FormLabel>
                    <SimpleSelect
                      value={field.value}
                      onValueChange={field.onChange}
                      aria-label={t('direction')}
                      options={[
                        { value: ANY, label: t('anyDirection') },
                        { value: 'debit', label: t('moneyOut') },
                        { value: 'credit', label: t('moneyIn') },
                      ]}
                    />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="bankAccountId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('bankAccount')}</FormLabel>
                    <SimpleSelect
                      value={field.value}
                      onValueChange={field.onChange}
                      aria-label={t('bankAccount')}
                      options={[
                        { value: ANY, label: t('anyBankAccount') },
                        ...bankAccounts.map((bank) => ({ value: bank.id, label: bank.name })),
                      ]}
                    />
                  </FormItem>
                )}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              {(['amount', 'tolerance'] as const).map((name) => (
                <FormField
                  key={name}
                  control={form.control}
                  name={name}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t(name)}</FormLabel>
                      <FormControl>
                        <MoneyInput
                          value={field.value ?? null}
                          onValueChange={field.onChange}
                          currency={currency}
                          locale={locale}
                        />
                      </FormControl>
                      <FormMessage t={tError} />
                    </FormItem>
                  )}
                />
              ))}
              <FormField
                control={form.control}
                name="priority"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('priority')}</FormLabel>
                    <FormControl>
                      <NumberInput
                        value={field.value}
                        onValueChange={(value) => field.onChange(value ?? 100)}
                        min={0}
                        max={10_000}
                        precision={0}
                      />
                    </FormControl>
                    <FormDescription>{t('priorityHint')}</FormDescription>
                  </FormItem>
                )}
              />
            </div>
            <FormRootMessage />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {t('cancel')}
              </Button>
              <Button type="submit" loading={form.formState.isSubmitting}>
                {t('save')}
              </Button>
            </DialogFooter>
          </Form>
        </DialogContent>
      </Dialog>
    </>
  );
}
