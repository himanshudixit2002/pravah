'use client';

import { BLOCKLIST_KINDS, type BlocklistKind } from '@pravah/platform-admin';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useWatch,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type Control, type FieldPath, type FieldValues } from 'react-hook-form';
import { previewBlocklistValue } from '../model/blocklist';
import { useAdminFormErrors } from '../shared/form-errors';

function isKind(value: unknown): value is BlocklistKind {
  return typeof value === 'string' && (BLOCKLIST_KINDS as readonly string[]).includes(value);
}

/**
 * Shows the exact value that will be stored and matched while the admin types (`98765 43210`
 * becomes `+919876543210`), or says the value is not valid for the chosen type.
 */
export function BlocklistValuePreview({
  kind,
  value,
}: {
  readonly kind: BlocklistKind;
  readonly value: string;
}) {
  const t = useTranslations('admin.fraud.blocklist');
  const preview = previewBlocklistValue(kind, value);
  if (preview.state === 'empty') return null;
  if (preview.state === 'invalid') {
    return (
      <p
        className="flex items-center gap-1.5 text-xs font-medium text-destructive"
        aria-live="polite"
      >
        <CircleAlert aria-hidden="true" className="size-3.5" />
        {t('addDialog.invalid', { kind: t(`kinds.${kind}`) })}
      </p>
    );
  }
  return (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
      <CircleCheck aria-hidden="true" className="size-3.5 text-success" />
      {t('addDialog.storedAs', { value: preview.value })}
    </p>
  );
}

/**
 * The type, value (with its normalised preview) and optional "block until" date of one blocklist
 * entry, for any form that holds entries (adding to the blocklist, blocking from a risk signal).
 */
export function BlockEntryFields<TValues extends FieldValues>({
  control,
  kindName,
  valueName,
  expiresName,
}: {
  readonly control: Control<TValues>;
  readonly kindName: FieldPath<TValues>;
  readonly valueName: FieldPath<TValues>;
  readonly expiresName: FieldPath<TValues>;
}) {
  const t = useTranslations('admin.fraud.blocklist');
  const errors = useAdminFormErrors();
  const kindValue: unknown = useWatch({ control, name: kindName });
  const rawValue: unknown = useWatch({ control, name: valueName });
  const kind: BlocklistKind = isKind(kindValue) ? kindValue : 'phone';
  return (
    <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
      <FormField
        control={control}
        name={kindName}
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('addDialog.kind')}</FormLabel>
            <FormControl>
              <SimpleSelect
                value={isKind(field.value) ? field.value : 'phone'}
                onValueChange={field.onChange}
                options={BLOCKLIST_KINDS.map((option) => ({
                  value: option,
                  label: t(`kinds.${option}`),
                }))}
              />
            </FormControl>
            <FormMessage t={errors} />
          </FormItem>
        )}
      />
      <FormField
        control={control}
        name={valueName}
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('addDialog.value')}</FormLabel>
            <FormControl>
              <Input
                name={field.name}
                ref={field.ref}
                value={typeof field.value === 'string' ? field.value : ''}
                onChange={(event) => field.onChange(event.target.value)}
                onBlur={field.onBlur}
                placeholder={t(`placeholders.${kind}`)}
                autoComplete="off"
                spellCheck={false}
                maxLength={320}
              />
            </FormControl>
            <BlocklistValuePreview
              kind={kind}
              value={typeof rawValue === 'string' ? rawValue : ''}
            />
            <FormMessage t={errors} />
          </FormItem>
        )}
      />
      <FormField
        control={control}
        name={expiresName}
        render={({ field }) => (
          <FormItem className="sm:col-span-2 sm:max-w-xs">
            <FormLabel>{t('addDialog.expires')}</FormLabel>
            <FormControl>
              <Input
                type="date"
                name={field.name}
                ref={field.ref}
                value={typeof field.value === 'string' ? field.value : ''}
                onChange={(event) => field.onChange(event.target.value)}
                onBlur={field.onBlur}
              />
            </FormControl>
            <FormDescription>{t('addDialog.expiresHint')}</FormDescription>
            <FormMessage t={errors} />
          </FormItem>
        )}
      />
    </div>
  );
}
