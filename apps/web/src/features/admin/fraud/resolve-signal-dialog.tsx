'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { REASON_MAX_LENGTH, type RiskSignalDto } from '@pravah/platform-admin';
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
  FormField,
  FormItem,
  FormMessage,
  FormRootMessage,
  useFieldArray,
  useWatch,
} from '@pravah/ui-web/components/form';
import { IconButton } from '@pravah/ui-web/components/icon-button';
import { toast } from '@pravah/ui-web/components/toaster';
import { Ban, CircleCheck, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm, type Path } from 'react-hook-form';
import {
  MAX_BLOCK_ENTRIES,
  resolveSignalInput,
  resolveSignalSchema,
  suggestedBlockEntries,
  type ResolveSignalFormValues,
} from '../model/risk';
import { resolveRiskSignal } from '../server/actions/fraud';
import { applyAdminActionError } from '../shared/apply-action-error';
import { ChoiceField, TextareaField } from '../shared/fields';
import { KEYED_ERRORS, useAdminFormErrors } from '../shared/form-errors';
import { useResolveActionError } from '../shared/use-admin-action';
import { BlockEntryFields } from './block-entry-fields';

const schema = resolveSignalSchema(() => new Date());

const ENTRY_FIELD = /^block\.\d+\.(kind|value|expiresOn)$/;

function isField(path: string): path is Path<ResolveSignalFormValues> {
  return path === 'note' || path === 'block' || ENTRY_FIELD.test(path);
}

/** The module reports entries as `block.<n>.expiresAt`; the form calls that field `expiresOn`. */
function formPath(path: string): string | null {
  return path.replace(/^(block\.\d+)\.expiresAt$/, '$1.expiresOn') || null;
}

/**
 * Triage of one risk signal: resolve it, or block the values behind it (prefilled from what the
 * signal names) with a note either way.
 */
export function ResolveSignalDialog({ signal }: { readonly signal: RiskSignalDto }) {
  const t = useTranslations('admin.fraud');
  const tActions = useTranslations('common.actions');
  const tCommon = useTranslations('admin.common');
  const errors = useAdminFormErrors();
  const resolve = useResolveActionError();
  const [open, setOpen] = useState(false);
  const suggested = suggestedBlockEntries(signal);
  const defaults: ResolveSignalFormValues = {
    resolution: 'resolved',
    note: '',
    block: suggested.length > 0 ? suggested : [{ kind: 'phone', value: '', expiresOn: '' }],
  };
  const form = useForm<ResolveSignalFormValues>({
    resolver: zodResolver(schema, KEYED_ERRORS),
    defaultValues: defaults,
    mode: 'onTouched',
  });
  const entries = useFieldArray({ control: form.control, name: 'block' });
  const resolution = useWatch({ control: form.control, name: 'resolution' });
  const blocking = resolution === 'blocked';

  const submit = async (values: ResolveSignalFormValues) => {
    const result = await resolveRiskSignal(resolveSignalInput(signal.id, values));
    if (!result.ok) {
      applyAdminActionError(form.setError, resolve(result.error), {
        fields: isField,
        mapPath: formPath,
      });
      return;
    }
    toast.success(
      result.data.entries.length > 0
        ? t('resolve.blockedDone', { count: result.data.entries.length })
        : t('resolve.done'),
    );
    setOpen(false);
  };

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {t('signals.triage')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) form.reset(defaults);
          setOpen(next);
        }}
      >
        <DialogContent size="lg" closeLabel={tActions('close')}>
          <DialogHeader>
            <DialogTitle>{t('resolve.title')}</DialogTitle>
            <DialogDescription>
              {t('resolve.description', {
                activity: t(`kinds.${signal.kind}`),
                score: signal.score,
                source: signal.source,
              })}
            </DialogDescription>
          </DialogHeader>
          <Form form={form} onSubmit={submit}>
            <ChoiceField<ResolveSignalFormValues>
              control={form.control}
              name="resolution"
              label={t('resolve.label')}
              choices={[
                {
                  value: 'resolved',
                  title: t('resolve.resolved'),
                  description: t('resolve.resolvedHint'),
                  icon: <CircleCheck aria-hidden="true" />,
                },
                {
                  value: 'blocked',
                  title: t('resolve.blocked'),
                  description: t('resolve.blockedHint'),
                  icon: <Ban aria-hidden="true" />,
                },
              ]}
            />
            {blocking ? (
              <fieldset className="grid gap-4">
                <legend className="mb-2 text-sm font-medium">{t('resolve.entries')}</legend>
                <ul className="grid gap-4">
                  {entries.fields.map((entry, index) => (
                    <li
                      key={entry.id}
                      className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[1fr_auto]"
                    >
                      <BlockEntryFields<ResolveSignalFormValues>
                        control={form.control}
                        kindName={`block.${index}.kind`}
                        valueName={`block.${index}.value`}
                        expiresName={`block.${index}.expiresOn`}
                      />
                      <IconButton
                        label={t('resolve.removeEntry', { index: index + 1 })}
                        size="sm"
                        disabled={entries.fields.length === 1}
                        onClick={() => entries.remove(index)}
                      >
                        <Trash2 aria-hidden="true" />
                      </IconButton>
                    </li>
                  ))}
                </ul>
                <FormField
                  control={form.control}
                  name="block"
                  render={() => (
                    <FormItem>
                      <FormMessage t={errors} />
                    </FormItem>
                  )}
                />
                <div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    leadingIcon={<Plus />}
                    disabled={entries.fields.length >= MAX_BLOCK_ENTRIES}
                    onClick={() => entries.append({ kind: 'phone', value: '', expiresOn: '' })}
                  >
                    {t('resolve.addEntry')}
                  </Button>
                </div>
              </fieldset>
            ) : null}
            <TextareaField<ResolveSignalFormValues>
              control={form.control}
              name="note"
              label={tCommon('note')}
              description={tCommon('reasonHint')}
              maxLength={REASON_MAX_LENGTH}
            />
            <FormRootMessage />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {tActions('cancel')}
              </Button>
              <Button
                type="submit"
                variant={blocking ? 'destructive' : 'default'}
                loading={form.formState.isSubmitting}
              >
                {blocking ? t('resolve.submitBlock') : t('resolve.submitResolve')}
              </Button>
            </DialogFooter>
          </Form>
        </DialogContent>
      </Dialog>
    </>
  );
}
