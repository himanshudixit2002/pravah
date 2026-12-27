'use client';

import { zodResolver } from '@hookform/resolvers/zod';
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
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { toast } from '@pravah/ui-web/components/toaster';
import { Info, Paperclip } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { useForm, useWatch, type Path } from 'react-hook-form';
import { FileUpload } from '@/components/file-upload/file-upload';
import { applyActionError } from '@/lib/actions/apply-action-error';
import { type AccountOption } from '../model/account-options';
import {
  emptyJournalLine,
  JournalFormSchema,
  toPostManualJournalInput,
  type JournalFormValues,
} from '../model/journal-entry';
import { financeFieldPath, formFieldGuard } from '../shared/action-errors';
import { postManualJournal } from '../server/actions/journals';
import { financePaths } from '../shared/paths';
import { KEYED_ISSUES, useFinanceErrorTranslator } from '../shared/use-form-errors';
import { JournalLinesEditor } from './journal-lines-editor';

export interface JournalFormProps {
  readonly orgSlug: string;
  readonly accounts: readonly AccountOption[];
  readonly branches: readonly { readonly id: string; readonly name: string }[];
  readonly defaultDate: string;
  readonly currency: string;
  /** The organisation's maker-checker policy: posting submits for approval instead. */
  readonly requiresApproval: boolean;
}

const isFormField = formFieldGuard<Path<JournalFormValues>>(
  ['journalDate', 'narration', 'branchId', 'lines', 'attachmentFileIds'],
  ['lines'],
);

/** A per-form key: a double click or a retried request never posts the journal twice. */
function newIdempotencyKey(): string {
  return `manual:${globalThis.crypto.randomUUID()}`;
}

/**
 * Manual journal entry: date, narration, branch, balanced lines and attachments. Posts at once,
 * submits for approval when the organisation requires a checker, or saves a draft.
 */
export function JournalForm({
  orgSlug,
  accounts,
  branches,
  defaultDate,
  currency,
  requiresApproval,
}: JournalFormProps) {
  const t = useTranslations('dashboard.accounting.journals.form');
  const tError = useFinanceErrorTranslator();
  const router = useRouter();
  const idempotencyKey = useRef(newIdempotencyKey());
  const [mode, setMode] = useState<'post' | 'draft'>('post');
  const form = useForm<JournalFormValues>({
    resolver: zodResolver(JournalFormSchema, KEYED_ISSUES),
    mode: 'onTouched',
    defaultValues: {
      journalDate: defaultDate,
      narration: '',
      branchId: '',
      lines: [emptyJournalLine(), emptyJournalLine()],
      attachmentFileIds: [],
    },
  });
  const attachmentCount = useWatch({ control: form.control, name: 'attachmentFileIds' }).length;

  const submit = async (values: JournalFormValues) => {
    const saveAsDraft = mode === 'draft';
    const result = await postManualJournal({
      orgSlug,
      input: toPostManualJournalInput(values, {
        currency,
        saveAsDraft,
        idempotencyKey: idempotencyKey.current,
      }),
    });
    if (!result.ok) {
      applyActionError(
        form.setError,
        result.error,
        { fields: isFormField, mapPath: financeFieldPath },
      );
      return;
    }
    const journal = result.data;
    if (journal.status === 'posted') toast.success(t('posted', { number: journal.number ?? '' }));
    else if (journal.status === 'pending_approval') toast.success(t('submitted'));
    else toast.success(t('savedDraft'));
    router.push(financePaths(orgSlug).accounting.journal(journal.id));
  };

  const busy = form.formState.isSubmitting;
  return (
    <Form form={form} onSubmit={submit} className="gap-6">
      {requiresApproval ? (
        <p className="flex items-start gap-2 rounded-lg border border-info/30 bg-info/5 p-3 text-sm">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-info" />
          {t('approvalNotice')}
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[12rem_minmax(0,1fr)_14rem]">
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
        <FormField
          control={form.control}
          name="narration"
          render={({ field }) => (
            <FormItem className="sm:col-span-2 lg:col-span-1">
              <FormLabel>{t('narration')}</FormLabel>
              <FormControl>
                <Input {...field} placeholder={t('narrationPlaceholder')} maxLength={500} />
              </FormControl>
              <FormMessage t={tError} />
            </FormItem>
          )}
        />
        {branches.length > 1 ? (
          <FormField
            control={form.control}
            name="branchId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('branch')}</FormLabel>
                <SimpleSelect
                  value={field.value === '' ? 'none' : field.value}
                  onValueChange={(value) => field.onChange(value === 'none' ? '' : value)}
                  options={[
                    { value: 'none', label: t('noBranch') },
                    ...branches.map((branch) => ({ value: branch.id, label: branch.name })),
                  ]}
                  aria-label={t('branch')}
                />
                <FormMessage t={tError} />
              </FormItem>
            )}
          />
        ) : null}
      </div>

      <JournalLinesEditor accounts={accounts} currency={currency} />

      <section className="grid gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Paperclip aria-hidden="true" className="size-4" />
          {t('attachments')}
        </h2>
        <p className="text-xs text-muted-foreground">{t('attachmentsHint')}</p>
        <FileUpload
          purpose="receipt"
          orgSlug={orgSlug}
          accept={['application/pdf', 'image/jpeg', 'image/png', 'image/webp']}
          maxFiles={10}
          onUploaded={(file) =>
            form.setValue('attachmentFileIds', [...form.getValues('attachmentFileIds'), file.id], {
              shouldDirty: true,
            })
          }
        />
        {attachmentCount > 0 ? (
          <p className="text-xs text-muted-foreground" role="status">
            {t('attachmentCount', { count: attachmentCount })}
          </p>
        ) : null}
      </section>

      <FormRootMessage />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          type="submit"
          variant="outline"
          onClick={() => setMode('draft')}
          loading={busy && mode === 'draft'}
          disabled={busy}
        >
          {t('saveDraft')}
        </Button>
        <Button
          type="submit"
          onClick={() => setMode('post')}
          loading={busy && mode === 'post'}
          disabled={busy}
        >
          {requiresApproval ? t('submitForApproval') : t('post')}
        </Button>
      </div>
    </Form>
  );
}
