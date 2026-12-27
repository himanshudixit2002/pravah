'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { REASON_MAX_LENGTH } from '@pravah/platform-admin';
import { Button } from '@pravah/ui-web/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import { Form, FormRootMessage } from '@pravah/ui-web/components/form';
import { toast } from '@pravah/ui-web/components/toaster';
import { Ban } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { type z } from 'zod';
import {
  addToBlocklistSchema,
  blockRequestOf,
  type AddToBlocklistFormValues,
} from '../model/blocklist';
import { addToBlocklist } from '../server/actions/fraud';
import { applyAdminActionError } from '../shared/apply-action-error';
import { TextareaField } from '../shared/fields';
import { KEYED_ERRORS } from '../shared/form-errors';
import { useResolveActionError } from '../shared/use-admin-action';
import { BlockEntryFields } from './block-entry-fields';

const schema = addToBlocklistSchema(() => new Date());
type AddOutput = z.output<typeof schema>;

const DEFAULTS: AddToBlocklistFormValues = {
  entry: { kind: 'phone', value: '', expiresOn: '' },
  reason: '',
};

const FIELDS = ['entry.kind', 'entry.value', 'entry.expiresOn', 'reason'] as const;

function isField(path: string): path is (typeof FIELDS)[number] {
  return (FIELDS as readonly string[]).includes(path);
}

/** Server paths are the module's (`value`, `expiresAt`); the form nests them under `entry`. */
function formPath(path: string): string | null {
  if (path === 'kind' || path === 'value') return `entry.${path}`;
  if (path === 'expiresAt') return 'entry.expiresOn';
  return path || null;
}

/**
 * Blocks a phone, email, device, IP address or user. The value is previewed exactly as it will be
 * stored (the module normalises it the same way), with an optional end date and a reason.
 */
export function AddToBlocklistDialog() {
  const t = useTranslations('admin.fraud.blocklist');
  const tCommon = useTranslations('admin.common');
  const tActions = useTranslations('common.actions');
  const resolve = useResolveActionError();
  const [open, setOpen] = useState(false);
  const form = useForm<AddToBlocklistFormValues, unknown, AddOutput>({
    resolver: zodResolver(schema, KEYED_ERRORS),
    defaultValues: DEFAULTS,
    mode: 'onTouched',
  });

  const submit = async (values: AddOutput) => {
    const request = blockRequestOf(values.entry);
    const result = await addToBlocklist({ ...request, reason: values.reason });
    if (!result.ok) {
      applyAdminActionError(form.setError, resolve(result.error), {
        fields: isField,
        mapPath: formPath,
      });
      return;
    }
    toast.success(t('addDialog.done', { value: result.data.value }));
    form.reset(DEFAULTS);
    setOpen(false);
  };

  return (
    <>
      <Button leadingIcon={<Ban />} onClick={() => setOpen(true)}>
        {t('add')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) form.reset(DEFAULTS);
          setOpen(next);
        }}
      >
        <DialogContent size="lg" closeLabel={tActions('close')}>
          <DialogHeader>
            <DialogTitle>{t('addDialog.title')}</DialogTitle>
            <DialogDescription>{t('addDialog.description')}</DialogDescription>
          </DialogHeader>
          <Form form={form} onSubmit={submit}>
            <BlockEntryFields<AddToBlocklistFormValues>
              control={form.control}
              kindName="entry.kind"
              valueName="entry.value"
              expiresName="entry.expiresOn"
            />
            <TextareaField<AddToBlocklistFormValues>
              control={form.control}
              name="reason"
              label={tCommon('reason')}
              description={tCommon('reasonHint')}
              placeholder={tCommon('reasonPlaceholder')}
              maxLength={REASON_MAX_LENGTH}
            />
            <FormRootMessage />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {tActions('cancel')}
              </Button>
              <Button type="submit" variant="destructive" loading={form.formState.isSubmitting}>
                {t('addDialog.submit')}
              </Button>
            </DialogFooter>
          </Form>
        </DialogContent>
      </Dialog>
    </>
  );
}
