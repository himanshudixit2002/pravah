'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  definitionOfField,
  type GlobalSettingsDto,
  type SettingField,
  type SettingMetaDto,
} from '@pravah/platform-admin';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import { Form, FormRootMessage, useWatch } from '@pravah/ui-web/components/form';
import { toast } from '@pravah/ui-web/components/toaster';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import {
  SettingsFormSchema,
  basisPointsToPercent,
  formValuesOf,
  metaOf,
  settingChanges,
  type SettingsFormValues,
} from '../model/settings-form';
import { updateGlobalSettings } from '../server/actions/settings';
import { applyAdminActionError } from '../shared/apply-action-error';
import { MoneyField, NumberField, SwitchField, TextField, TextareaField } from '../shared/fields';
import { KEYED_ERRORS } from '../shared/form-errors';
import { useResolveActionError } from '../shared/use-admin-action';

const FIELD_PATHS = [
  'supportEmail',
  'supportPhone',
  'defaultTrialDays',
  'fees.marketplaceCommissionBasisPoints',
  'fees.paymentProcessingBasisPoints',
  'fees.fixedFee.amount',
  'maintenance.enabled',
  'maintenance.message',
  'reportRateLimitPerHour',
] as const;

function isFieldPath(path: string): path is (typeof FIELD_PATHS)[number] {
  return (FIELD_PATHS as readonly string[]).includes(path);
}

/**
 * Server paths come as `changes.<n>.value.<path>` (the action's schema) or as the setting's
 * field; both land on the form field they belong to.
 */
function formPath(path: string): string | null {
  const nested = /^changes\.\d+\.value\.?(.*)$/.exec(path);
  const inner = nested ? (nested[1] ?? '') : path;
  if (inner === 'fees.fixedFee') return 'fees.fixedFee.amount';
  return inner || null;
}

function SettingMeta({ field, meta }: { readonly field: SettingField; readonly meta: readonly SettingMetaDto[] }) {
  const t = useTranslations('admin.settings');
  const format = useFormatter();
  const current = metaOf(meta, field);
  const isPublic = current?.isPublic ?? definitionOfField(field).isPublic;
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <Badge variant={isPublic ? 'info' : 'secondary'} size="sm">
        {isPublic ? t('public') : t('private')}
      </Badge>
      {current?.updatedAt
        ? t('updated', { date: format.dateTime(new Date(current.updatedAt), 'dateTime') })
        : t('default')}
    </span>
  );
}

function SettingsSection({
  title,
  fields,
  meta,
  children,
}: {
  readonly title: string;
  readonly fields: readonly SettingField[];
  readonly meta: readonly SettingMetaDto[];
  readonly children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-5">
        {children}
        <div className="grid gap-1">
          {fields.map((field) => (
            <SettingMeta key={field} field={field} meta={meta} />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * The platform's global settings: support contacts, default trial, fees (basis points and a fixed
 * fee in paise), maintenance mode and the report rate limit. Only changed settings are saved,
 * each against the version this form loaded.
 */
export function SettingsForm({ settings }: { readonly settings: GlobalSettingsDto }) {
  const t = useTranslations('admin.settings');
  const resolve = useResolveActionError();
  const [loaded, setLoaded] = useState(settings);
  const form = useForm<SettingsFormValues, unknown, SettingsFormValues>({
    resolver: zodResolver(SettingsFormSchema, KEYED_ERRORS),
    defaultValues: formValuesOf(settings),
    mode: 'onTouched',
  });
  const commission = useWatch({ control: form.control, name: 'fees.marketplaceCommissionBasisPoints' });
  const processing = useWatch({ control: form.control, name: 'fees.paymentProcessingBasisPoints' });
  const percentHint = (value: number | undefined) =>
    t('fields.basisPointsHint', {
      percent: basisPointsToPercent(typeof value === 'number' ? value : 0),
    });

  const submit = async (values: SettingsFormValues) => {
    const changes = settingChanges(formValuesOf(loaded), values, loaded.meta);
    if (changes.length === 0) {
      toast.info(t('noChanges'));
      return;
    }
    const result = await updateGlobalSettings({ changes });
    if (!result.ok) {
      applyAdminActionError(form.setError, resolve(result.error), {
        fields: isFieldPath,
        mapPath: formPath,
      });
      return;
    }
    setLoaded(result.data);
    form.reset(formValuesOf(result.data));
    toast.success(t('saved', { count: changes.length }));
  };

  return (
    <Form form={form} onSubmit={submit}>
      <div className="grid gap-6 lg:grid-cols-2">
        <SettingsSection
          title={t('sections.support')}
          fields={['supportEmail', 'supportPhone']}
          meta={loaded.meta}
        >
          <TextField<SettingsFormValues>
            control={form.control}
            name="supportEmail"
            label={t('fields.supportEmail')}
            type="email"
            autoComplete="off"
          />
          <TextField<SettingsFormValues>
            control={form.control}
            name="supportPhone"
            label={t('fields.supportPhone')}
            description={t('fields.supportPhoneHint')}
            type="tel"
            autoComplete="off"
            emptyAsNull
          />
        </SettingsSection>

        <SettingsSection title={t('sections.trials')} fields={['defaultTrialDays']} meta={loaded.meta}>
          <NumberField<SettingsFormValues>
            control={form.control}
            name="defaultTrialDays"
            label={t('fields.defaultTrialDays')}
            min={0}
            max={365}
          />
        </SettingsSection>

        <SettingsSection title={t('sections.fees')} fields={['fees']} meta={loaded.meta}>
          <NumberField<SettingsFormValues>
            control={form.control}
            name="fees.marketplaceCommissionBasisPoints"
            label={t('fields.marketplaceCommission')}
            description={percentHint(commission)}
            min={0}
            max={10_000}
          />
          <NumberField<SettingsFormValues>
            control={form.control}
            name="fees.paymentProcessingBasisPoints"
            label={t('fields.paymentProcessing')}
            description={percentHint(processing)}
            min={0}
            max={10_000}
          />
          <MoneyField<SettingsFormValues>
            control={form.control}
            name="fees.fixedFee.amount"
            label={t('fields.fixedFee')}
          />
        </SettingsSection>

        <SettingsSection title={t('sections.maintenance')} fields={['maintenance']} meta={loaded.meta}>
          <SwitchField<SettingsFormValues>
            control={form.control}
            name="maintenance.enabled"
            label={t('fields.maintenanceEnabled')}
            description={t('fields.maintenanceEnabledHint')}
          />
          <TextareaField<SettingsFormValues>
            control={form.control}
            name="maintenance.message"
            label={t('fields.maintenanceMessage')}
            maxLength={280}
            emptyAsNull
          />
        </SettingsSection>

        <SettingsSection
          title={t('sections.reports')}
          fields={['reportRateLimitPerHour']}
          meta={loaded.meta}
        >
          <NumberField<SettingsFormValues>
            control={form.control}
            name="reportRateLimitPerHour"
            label={t('fields.reportRateLimit')}
            description={t('fields.reportRateLimitHint')}
            min={1}
            max={100}
          />
        </SettingsSection>
      </div>
      <FormRootMessage />
      <div className="flex justify-end">
        <Button type="submit" loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}>
          {t('save')}
        </Button>
      </div>
    </Form>
  );
}
