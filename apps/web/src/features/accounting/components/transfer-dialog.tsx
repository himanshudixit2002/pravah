'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { IsoDateSchema, RecordTransferInputSchema } from '@pravah/accounting';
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
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormRootMessage,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { MoneyInput } from '@pravah/ui-web/components/money-input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { toast } from '@pravah/ui-web/components/toaster';
import { ArrowLeftRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import { applyActionError } from '@/lib/actions/apply-action-error';
import { recordTransfer } from '../server/actions/banking';
import { financeFieldPath, formFieldGuard } from '../shared/action-errors';
import { isPositiveMinor } from '../shared/money';
import { KEYED_ISSUES, useFinanceErrorTranslator } from '../shared/use-form-errors';

const TransferFormSchema = z
  .object({
    fromBankAccountId: z.uuid(),
    toBankAccountId: z.uuid(),
    amount: z.string().nullable(),
    journalDate: IsoDateSchema,
    narration: RecordTransferInputSchema.shape.narration,
  })
  .superRefine((values, ctx) => {
    if (values.fromBankAccountId === values.toBankAccountId) {
      ctx.addIssue({ code: 'custom', path: ['toBankAccountId'], message: 'SAME_ACCOUNT' });
    }
    if (!isPositiveMinor(values.amount)) {
      ctx.addIssue({ code: 'custom', path: ['amount'], message: 'AMOUNT_POSITIVE' });
    }
  });
type TransferFormValues = z.input<typeof TransferFormSchema>;

const isFormField = formFieldGuard<Path<TransferFormValues>>([
  'fromBankAccountId',
  'toBankAccountId',
  'amount',
  'journalDate',
  'narration',
]);

/** Moves money between two bank or cash accounts, including topping up petty cash. */
export function TransferDialog({
  orgSlug,
  bankAccounts,
  currency,
  today,
}: {
  readonly orgSlug: string;
  readonly bankAccounts: readonly { readonly id: string; readonly name: string }[];
  readonly currency: string;
  readonly today: string;
}) {
  const t = useTranslations('dashboard.accounting.banking.transfer');
  const tError = useFinanceErrorTranslator();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const idempotencyKey = useRef(`transfer:${globalThis.crypto.randomUUID()}`);
  const options = bankAccounts.map((bank) => ({ value: bank.id, label: bank.name }));
  const form = useForm<TransferFormValues>({
    resolver: zodResolver(TransferFormSchema, KEYED_ISSUES),
    mode: 'onTouched',
    defaultValues: {
      fromBankAccountId: bankAccounts[0]?.id ?? '',
      toBankAccountId: bankAccounts[1]?.id ?? '',
      amount: null,
      journalDate: today,
      narration: '',
    },
  });

  const submit = async (values: TransferFormValues) => {
    const result = await recordTransfer({
      orgSlug,
      input: {
        fromBankAccountId: values.fromBankAccountId,
        toBankAccountId: values.toBankAccountId,
        amount: { amount: values.amount ?? '0', currency },
        journalDate: values.journalDate,
        narration: values.narration.trim(),
        idempotencyKey: idempotencyKey.current,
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
    toast.success(t('done'));
    idempotencyKey.current = `transfer:${globalThis.crypto.randomUUID()}`;
    form.reset();
    setOpen(false);
  };

  return (
    <>
      <Button
        variant="outline"
        leadingIcon={<ArrowLeftRight />}
        onClick={() => setOpen(true)}
        disabled={bankAccounts.length < 2}
      >
        {t('open')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('title')}</DialogTitle>
            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>
          <Form form={form} onSubmit={submit} className="gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              {(['fromBankAccountId', 'toBankAccountId'] as const).map((name) => (
                <FormField
                  key={name}
                  control={form.control}
                  name={name}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t(name === 'fromBankAccountId' ? 'from' : 'to')}</FormLabel>
                      <SimpleSelect
                        value={field.value}
                        onValueChange={field.onChange}
                        options={options}
                        aria-label={t(name === 'fromBankAccountId' ? 'from' : 'to')}
                      />
                      <FormMessage t={tError} />
                    </FormItem>
                  )}
                />
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('amount')}</FormLabel>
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
                name="journalDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('date')}</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
                    </FormControl>
                    <FormMessage t={tError} />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="narration"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('narration')}</FormLabel>
                  <FormControl>
                    <Input {...field} placeholder={t('narrationPlaceholder')} maxLength={300} />
                  </FormControl>
                  <FormMessage t={tError} />
                </FormItem>
              )}
            />
            <FormRootMessage />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {t('cancel')}
              </Button>
              <Button type="submit" loading={form.formState.isSubmitting}>
                {t('submit')}
              </Button>
            </DialogFooter>
          </Form>
        </DialogContent>
      </Dialog>
    </>
  );
}
