'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { CreateRecurringJournalInputSchema, IsoDateSchema } from '@pravah/accounting';
import { Button } from '@pravah/ui-web/components/button';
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
import { NumberInput } from '@pravah/ui-web/components/number-input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useForm, useWatch, type Path } from 'react-hook-form';
import { z } from 'zod';
import { applyActionError } from '@/lib/actions/apply-action-error';
import { type AccountOption } from '../model/account-options';
import {
  emptyJournalLine,
  isBlankLine,
  journalTotals,
  JOURNAL_FORM_MESSAGES,
  JournalLineFormSchema,
  MIN_JOURNAL_LINES,
  toJournalLineInputs,
} from '../model/journal-entry';
import { FREQUENCIES, toRrule, usesDayOfMonth } from '../model/recurring-schedule';
import { createRecurringJournal } from '../server/actions/journals';
import { financeFieldPath, formFieldGuard } from '../shared/action-errors';
import { KEYED_ISSUES, useFinanceErrorTranslator } from '../shared/use-form-errors';
import { JournalLinesEditor } from './journal-lines-editor';

const RecurringFormSchema = z
  .object({
    name: CreateRecurringJournalInputSchema.shape.name,
    narration: CreateRecurringJournalInputSchema.shape.narration,
    frequency: z.enum(FREQUENCIES),
    interval: z.number().int().min(1).max(60),
    dayOfMonth: z.number().int().min(1).max(31).nullable(),
    startDate: IsoDateSchema,
    lines: z.array(JournalLineFormSchema),
  })
  .superRefine((values, ctx) => {
    const used = values.lines.filter((line) => !isBlankLine(line));
    if (used.length < MIN_JOURNAL_LINES) {
      ctx.addIssue({ code: 'custom', path: ['lines'], message: JOURNAL_FORM_MESSAGES.tooFewLines });
    } else if (!journalTotals(used).balanced) {
      ctx.addIssue({ code: 'custom', path: ['lines'], message: JOURNAL_FORM_MESSAGES.unbalanced });
    }
  });
type RecurringFormValues = z.input<typeof RecurringFormSchema>;

const isFormField = formFieldGuard<Path<RecurringFormValues>>(
  ['name', 'narration', 'startDate', 'lines'],
  ['lines'],
);

export interface RecurringJournalFormProps {
  readonly orgSlug: string;
  readonly accounts: readonly AccountOption[];
  readonly currency: string;
  readonly today: string;
}

/** A template that posts itself on a schedule (rent, salaries, loan EMIs, depreciation...). */
export function RecurringJournalForm({
  orgSlug,
  accounts,
  currency,
  today,
}: RecurringJournalFormProps) {
  const t = useTranslations('dashboard.accounting.recurring.form');
  const tError = useFinanceErrorTranslator();
  const form = useForm<RecurringFormValues>({
    resolver: zodResolver(RecurringFormSchema, KEYED_ISSUES),
    mode: 'onTouched',
    defaultValues: {
      name: '',
      narration: '',
      frequency: 'MONTHLY',
      interval: 1,
      dayOfMonth: 1,
      startDate: today,
      lines: [emptyJournalLine(), emptyJournalLine()],
    },
  });
  const frequency = useWatch({ control: form.control, name: 'frequency' });

  const submit = async (values: RecurringFormValues) => {
    const result = await createRecurringJournal({
      orgSlug,
      input: {
        name: values.name.trim(),
        narration: values.narration.trim(),
        lines: toJournalLineInputs(values.lines, currency),
        schedule: toRrule({
          frequency: values.frequency,
          interval: values.interval,
          dayOfMonth: values.dayOfMonth,
        }),
        startDate: values.startDate,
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
  };

  return (
    <Form form={form} onSubmit={submit} className="gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('name')}</FormLabel>
              <FormControl>
                <Input {...field} placeholder={t('namePlaceholder')} maxLength={120} />
              </FormControl>
              <FormMessage t={tError} />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="narration"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('narration')}</FormLabel>
              <FormControl>
                <Input {...field} maxLength={500} />
              </FormControl>
              <FormMessage t={tError} />
            </FormItem>
          )}
        />
      </div>
      <fieldset className="grid gap-4 sm:grid-cols-4">
        <legend className="mb-2 text-sm font-semibold">{t('schedule')}</legend>
        <FormField
          control={form.control}
          name="frequency"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('frequency')}</FormLabel>
              <SimpleSelect
                value={field.value}
                onValueChange={field.onChange}
                aria-label={t('frequency')}
                options={FREQUENCIES.map((value) => ({ value, label: t(`frequencies.${value}`) }))}
              />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="interval"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('interval')}</FormLabel>
              <FormControl>
                <NumberInput
                  value={field.value}
                  onValueChange={(value) => field.onChange(value ?? 1)}
                  min={1}
                  max={60}
                  step={1}
                  precision={0}
                />
              </FormControl>
              <FormMessage t={tError} />
            </FormItem>
          )}
        />
        {usesDayOfMonth(frequency) ? (
          <FormField
            control={form.control}
            name="dayOfMonth"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('dayOfMonth')}</FormLabel>
                <FormControl>
                  <NumberInput
                    value={field.value}
                    onValueChange={(value) => field.onChange(value)}
                    min={1}
                    max={31}
                    step={1}
                    precision={0}
                  />
                </FormControl>
                <FormMessage t={tError} />
              </FormItem>
            )}
          />
        ) : null}
        <FormField
          control={form.control}
          name="startDate"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('startDate')}</FormLabel>
              <FormControl>
                <Input type="date" {...field} />
              </FormControl>
              <FormMessage t={tError} />
            </FormItem>
          )}
        />
      </fieldset>
      <JournalLinesEditor accounts={accounts} currency={currency} />
      <FormRootMessage />
      <Button type="submit" className="justify-self-end" loading={form.formState.isSubmitting}>
        {t('create')}
      </Button>
    </Form>
  );
}
