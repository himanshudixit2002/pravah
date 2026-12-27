'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { CreateBankAccountInputSchema, IsoDateSchema } from '@pravah/accounting';
import { Button } from '@pravah/ui-web/components/button';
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
import { Switch } from '@pravah/ui-web/components/switch';
import { toast } from '@pravah/ui-web/components/toaster';
import { Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm, useWatch, type Path } from 'react-hook-form';
import { z } from 'zod';
import { applyActionError } from '@/lib/actions/apply-action-error';
import { createBankAccount } from '../server/actions/banking';
import { financeFieldPath, formFieldGuard } from '../shared/action-errors';
import { isPositiveMinor } from '../shared/money';
import { KEYED_ISSUES, useFinanceErrorTranslator } from '../shared/use-form-errors';

const shape = CreateBankAccountInputSchema.shape;
const optionalText = (max: number) => z.string().trim().max(max);

const BankAccountFormSchema = z.object({
  name: shape.name,
  bankName: optionalText(120),
  accountNumber: optionalText(40),
  ifsc: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([A-Z]{4}0[A-Z0-9]{6})?$/, 'IFSC_INVALID'),
  upiId: optionalText(100),
  openingBalance: z.string().nullable(),
  openingBalanceDate: IsoDateSchema,
  isPettyCash: z.boolean(),
});
type BankAccountFormValues = z.input<typeof BankAccountFormSchema>;

const isFormField = formFieldGuard<Path<BankAccountFormValues>>([
  'name',
  'bankName',
  'accountNumber',
  'ifsc',
  'upiId',
  'openingBalance',
  'openingBalanceDate',
  'isPettyCash',
]);

const blankToNull = (value: string) => (value.trim() === '' ? null : value.trim());

/**
 * Adds a bank, UPI or petty-cash account; its ledger account is created under the bank (or cash)
 * group and the opening balance posts against Opening Balance Equity in the same transaction.
 */
export function BankAccountDialog({
  orgSlug,
  currency,
  today,
  pettyCash = false,
}: {
  readonly orgSlug: string;
  readonly currency: string;
  readonly today: string;
  readonly pettyCash?: boolean;
}) {
  const t = useTranslations('dashboard.accounting.banking.accountForm');
  const tError = useFinanceErrorTranslator();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const form = useForm<BankAccountFormValues>({
    resolver: zodResolver(BankAccountFormSchema, KEYED_ISSUES),
    mode: 'onTouched',
    defaultValues: {
      name: '',
      bankName: '',
      accountNumber: '',
      ifsc: '',
      upiId: '',
      openingBalance: null,
      openingBalanceDate: today,
      isPettyCash: pettyCash,
    },
  });
  const isPettyCash = useWatch({ control: form.control, name: 'isPettyCash' });

  const submit = async (values: BankAccountFormValues) => {
    const opening = isPositiveMinor(values.openingBalance) ? values.openingBalance : null;
    const result = await createBankAccount({
      orgSlug,
      input: {
        name: values.name.trim(),
        bankName: values.isPettyCash ? null : blankToNull(values.bankName),
        accountNumber: values.isPettyCash ? null : blankToNull(values.accountNumber),
        ifsc: values.isPettyCash ? null : blankToNull(values.ifsc.toUpperCase()),
        upiId: values.isPettyCash ? null : blankToNull(values.upiId),
        isPettyCash: values.isPettyCash,
        currency,
        ...(opening
          ? {
              openingBalance: { amount: opening, currency },
              openingBalanceDate: values.openingBalanceDate,
            }
          : {}),
      },
    });
    if (!result.ok) {
      applyActionError(
        form.setError,
        result.error,
        { fields: isFormField, mapPath: financeFieldPath },
      );
      return;
    }
    toast.success(t('created', { name: result.data.name }));
    form.reset();
    setOpen(false);
  };

  return (
    <>
      <Button
        variant={pettyCash ? 'outline' : 'default'}
        leadingIcon={<Plus />}
        onClick={() => setOpen(true)}
      >
        {pettyCash ? t('addPettyCash') : t('add')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>{pettyCash ? t('pettyCashTitle') : t('title')}</DialogTitle>
            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>
          <Form form={form} onSubmit={submit} className="gap-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('name')}</FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      placeholder={isPettyCash ? t('pettyCashPlaceholder') : t('namePlaceholder')}
                      maxLength={120}
                    />
                  </FormControl>
                  <FormMessage t={tError} />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="isPettyCash"
              render={({ field }) => (
                <FormItem className="flex flex-row items-center justify-between gap-4 rounded-lg border p-3">
                  <div className="grid gap-1">
                    <FormLabel>{t('isPettyCash')}</FormLabel>
                    <FormDescription>{t('isPettyCashHint')}</FormDescription>
                  </div>
                  <FormControl>
                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                  </FormControl>
                </FormItem>
              )}
            />
            {!isPettyCash ? (
              <div className="grid gap-4 sm:grid-cols-2">
                {(['bankName', 'accountNumber', 'ifsc', 'upiId'] as const).map((name) => (
                  <FormField
                    key={name}
                    control={form.control}
                    name={name}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t(name)}</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            autoComplete="off"
                            inputMode={name === 'accountNumber' ? 'numeric' : undefined}
                            className={name === 'ifsc' ? 'uppercase' : undefined}
                          />
                        </FormControl>
                        {name === 'accountNumber' ? (
                          <FormDescription>{t('accountNumberHint')}</FormDescription>
                        ) : null}
                        <FormMessage t={tError} />
                      </FormItem>
                    )}
                  />
                ))}
              </div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="openingBalance"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('openingBalance')}</FormLabel>
                    <FormControl>
                      <MoneyInput
                        value={field.value ?? null}
                        onValueChange={field.onChange}
                        onBlur={field.onBlur}
                        currency={currency}
                        locale={locale}
                      />
                    </FormControl>
                    <FormMessage t={tError} />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="openingBalanceDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('openingBalanceDate')}</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
                    </FormControl>
                    <FormMessage t={tError} />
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
                {t('create')}
              </Button>
            </DialogFooter>
          </Form>
        </DialogContent>
      </Dialog>
    </>
  );
}
