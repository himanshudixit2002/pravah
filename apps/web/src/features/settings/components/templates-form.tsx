'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { TemplateSettings } from '@pravah/organizations';
import { Button } from '@pravah/ui-web/components/button';
import { Form, FormItem, FormLabel } from '@pravah/ui-web/components/form';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { FileUpload } from '@/components/file-upload/file-upload';
import { applyActionError, stripPrefixes } from '@/features/company/shared/action-error';
import { KEYED_ERRORS } from '@/features/company/shared/form-errors';
import { SelectField, SwitchField, TextareaField } from '@/features/company/shared/form-fields';
import type { ActionResult } from '@/lib/actions/action-result';
import { SectionFormCard } from './section-form-card';

/** Layouts the document renderer offers; the key is stored, the renderer picks the design. */
export const TEMPLATE_LAYOUTS = ['classic', 'modern', 'compact'] as const;

const TemplatesFormSchema = z.object({
  invoiceTemplateKey: z.enum(TEMPLATE_LAYOUTS),
  showLogo: z.boolean(),
  footerNote: z.string().trim().max(500),
  termsAndConditions: z.string().trim().max(5000),
  signatureFileId: z.uuid().nullable(),
});
type TemplatesFormValues = z.infer<typeof TemplatesFormSchema>;

function toTemplateSettings(value: TemplatesFormValues): TemplateSettings {
  return {
    ...value,
    footerNote: value.footerNote === '' ? null : value.footerNote,
    termsAndConditions: value.termsAndConditions === '' ? null : value.termsAndConditions,
  };
}

function toValues(value: TemplateSettings): TemplatesFormValues {
  const key = (TEMPLATE_LAYOUTS as readonly string[]).includes(value.invoiceTemplateKey)
    ? (value.invoiceTemplateKey as TemplatesFormValues['invoiceTemplateKey'])
    : 'classic';
  return {
    invoiceTemplateKey: key,
    showLogo: value.showLogo,
    footerNote: value.footerNote ?? '',
    termsAndConditions: value.termsAndConditions ?? '',
    signatureFileId: value.signatureFileId,
  };
}

export interface TemplatesFormProps {
  readonly orgSlug: string;
  readonly value: TemplateSettings;
  readonly onSave: (
    value: TemplateSettings,
  ) => Promise<ActionResult<{ readonly templates: TemplateSettings }>>;
}

/** Layout, logo, footer, terms and signature printed on invoices and quotations. */
export function TemplatesForm({ orgSlug, value, onSave }: TemplatesFormProps) {
  const t = useTranslations('dashboard.company.settings.templates');
  const tCommon = useTranslations('dashboard.company.common');
  const form = useForm({
    resolver: zodResolver(TemplatesFormSchema, KEYED_ERRORS),
    defaultValues: toValues(value),
    mode: 'onTouched',
  });
  const signatureFileId = useWatch({ control: form.control, name: 'signatureFileId' });

  const submit = async (values: TemplatesFormValues) => {
    const result = await onSave(toTemplateSettings(values));
    if (result.ok) {
      form.reset(toValues(result.data.templates));
      toast.success(tCommon('saved'));
      return;
    }
    applyActionError(form.setError, result.error, {
      mapPath: stripPrefixes('input.value.', 'templates.'),
    });
  };

  return (
    <Form form={form} onSubmit={submit}>
      <SectionFormCard title={t('title')} description={t('description')}>
        <div className="grid gap-5 md:grid-cols-2">
          <SelectField<TemplatesFormValues>
            control={form.control}
            name="invoiceTemplateKey"
            label={t('layout')}
            options={TEMPLATE_LAYOUTS.map((key) => ({
              value: key,
              label: t(`layouts.${key}`),
              description: t(`layoutHints.${key}`),
            }))}
          />
          <SwitchField<TemplatesFormValues>
            control={form.control}
            name="showLogo"
            label={t('showLogo')}
            description={t('showLogoHint')}
            className="md:pt-7"
          />
        </div>
        <TextareaField<TemplatesFormValues>
          control={form.control}
          name="footerNote"
          label={t('footerNote')}
          description={t('footerNoteHint')}
          rows={2}
          maxLength={500}
        />
        <TextareaField<TemplatesFormValues>
          control={form.control}
          name="termsAndConditions"
          label={t('terms')}
          rows={6}
          maxLength={5000}
        />
        <FormItem>
          <FormLabel>{t('signature')}</FormLabel>
          {signatureFileId ? (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span>{t('signatureSet')}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  form.setValue('signatureFileId', null, { shouldDirty: true, shouldTouch: true })
                }
              >
                {t('removeSignature')}
              </Button>
            </div>
          ) : (
            <FileUpload
              purpose="other"
              orgSlug={orgSlug}
              accept={['image/png', 'image/jpeg', 'image/webp']}
              onUploaded={(file) =>
                form.setValue('signatureFileId', file.id, { shouldDirty: true, shouldTouch: true })
              }
            />
          )}
          <p className="text-xs text-muted-foreground">{t('signatureHint')}</p>
        </FormItem>
      </SectionFormCard>
    </Form>
  );
}
