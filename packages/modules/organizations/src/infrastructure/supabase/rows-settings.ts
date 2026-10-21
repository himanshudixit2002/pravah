import { type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import {
  SETTINGS_COLUMNS,
  type OrganizationSettingsProps,
  type SettingsSection,
  type SettingsSections,
} from '../../domain/settings';
import {
  DeliverySettingsSchema,
  DocumentSeriesSettingsSchema,
  FiscalSettingsSchema,
  LocaleSettingsSchema,
  NotificationPrefsSchema,
  PaymentTermsSettingsSchema,
  TaxSettingsSchema,
  TemplateSettingsSchema,
} from '../../contracts/settings';
import { type OnboardingStepRow } from '../in-memory/database';
import { BranchRowSchema, NullableTimestamp, OrganizationRowSchema, Uuid } from './rows-tenancy';

/** Row schemas and mappers for settings, onboarding and the creation function's output. */
export const SettingsRowSchema = z.object({
  organization_id: Uuid,
  document_series: DocumentSeriesSettingsSchema,
  fiscal: FiscalSettingsSchema,
  tax: TaxSettingsSchema,
  locale: LocaleSettingsSchema,
  payment_terms: PaymentTermsSettingsSchema,
  delivery: DeliverySettingsSchema,
  templates: TemplateSettingsSchema,
  notification_prefs: NotificationPrefsSchema,
  sample_data_loaded_at: NullableTimestamp,
  version: z.number().int(),
});
export type SettingsRow = z.output<typeof SettingsRowSchema>;

export function toSettingsProps(row: SettingsRow): OrganizationSettingsProps {
  return {
    organizationId: row.organization_id as OrganizationId,
    documentSeries: row.document_series,
    fiscal: row.fiscal,
    tax: row.tax,
    locale: row.locale,
    paymentTerms: row.payment_terms,
    delivery: row.delivery,
    templates: row.templates,
    notificationPrefs: row.notification_prefs,
    sampleDataLoadedAt: row.sample_data_loaded_at,
    version: row.version,
  };
}

/** Section values keyed by column name, the shape `org_create_organization` / `org_update_settings` take. */
export function toSettingsJson(sections: SettingsSections): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const section of Object.keys(SETTINGS_COLUMNS) as SettingsSection[]) {
    out[SETTINGS_COLUMNS[section]] = sections[section];
  }
  return out;
}

export const OnboardingStepRowSchema = z.object({
  step_key: z.string(),
  completed_at: NullableTimestamp,
  data: z.record(z.string(), z.unknown()).default({}),
});

export function toOnboardingRow(row: z.output<typeof OnboardingStepRowSchema>): OnboardingStepRow {
  return { key: row.step_key, completedAt: row.completed_at, data: row.data };
}

export const OnboardingCompletionRowSchema = z.object({
  steps: z.array(OnboardingStepRowSchema),
  activated: z.boolean(),
});

export const CreationRowSchema = z.object({
  organization: OrganizationRowSchema,
  branch: BranchRowSchema,
});
