import { type SupabaseClient } from '@supabase/supabase-js';
import { err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { OnboardingChecklist } from '../../domain/onboarding';
import {
  type OnboardingRepository,
  type OnboardingStepCompletion,
  type SettingsRepository,
} from '../../domain/ports';
import {
  OrganizationSettings,
  SETTINGS_COLUMNS,
  type SettingsSection,
  type SettingsSections,
} from '../../domain/settings';
import { many, mapSupabaseError, one } from './client';
import {
  OnboardingCompletionRowSchema,
  OnboardingStepRowSchema,
  SettingsRowSchema,
  toOnboardingRow,
  toSettingsJson,
  toSettingsProps,
} from './rows';

export class SupabaseSettingsRepository implements SettingsRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async get(organizationId: OrganizationId): AsyncResult<OrganizationSettings | null> {
    const row = await one(
      this.supabase
        .from('organization_settings')
        .select('*')
        .eq('organization_id', organizationId)
        .maybeSingle(),
      SettingsRowSchema,
    );
    if (!row.ok) return row;
    return ok(
      row.value === null ? null : OrganizationSettings.rehydrate(toSettingsProps(row.value)),
    );
  }

  async updateSection<S extends SettingsSection>(
    organizationId: OrganizationId,
    section: S,
    value: SettingsSections[S],
    expectedVersion: number,
    defaults: SettingsSections,
  ): AsyncResult<OrganizationSettings> {
    const row = await one(
      this.supabase.rpc('org_update_settings', {
        p_org: organizationId,
        p_section: SETTINGS_COLUMNS[section],
        p_value: value,
        p_expected_version: expectedVersion,
        p_defaults: toSettingsJson(defaults),
      }),
      SettingsRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null)
      return err(mapSupabaseError({ message: 'org_update_settings returned no row' }));
    return ok(OrganizationSettings.rehydrate(toSettingsProps(row.value)));
  }

  async markSampleDataLoaded(
    organizationId: OrganizationId,
    at: Date,
    defaults: SettingsSections,
  ): AsyncResult<OrganizationSettings> {
    const row = await one(
      this.supabase.rpc('org_mark_sample_data_loaded', {
        p_org: organizationId,
        p_at: at.toISOString(),
        p_defaults: toSettingsJson(defaults),
      }),
      SettingsRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null)
      return err(mapSupabaseError({ message: 'org_mark_sample_data_loaded returned no row' }));
    return ok(OrganizationSettings.rehydrate(toSettingsProps(row.value)));
  }
}

export class SupabaseOnboardingRepository implements OnboardingRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async get(organizationId: OrganizationId): AsyncResult<OnboardingChecklist> {
    const rows = await many(
      this.supabase
        .from('organization_onboarding_steps')
        .select('step_key, completed_at, data')
        .eq('organization_id', organizationId),
      OnboardingStepRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(OnboardingChecklist.rehydrate(rows.value.map(toOnboardingRow)));
  }

  async completeStep(
    organizationId: OrganizationId,
    stepKey: string,
    data: Readonly<Record<string, unknown>>,
    at: Date,
    requiredStepKeys: readonly string[],
  ): AsyncResult<OnboardingStepCompletion> {
    const row = await one(
      this.supabase.rpc('org_complete_onboarding_step', {
        p_org: organizationId,
        p_step: stepKey,
        p_data: data,
        p_at: at.toISOString(),
        p_required_steps: [...requiredStepKeys],
      }),
      OnboardingCompletionRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null)
      return err(mapSupabaseError({ message: 'org_complete_onboarding_step returned no row' }));
    return ok({
      checklist: OnboardingChecklist.rehydrate(row.value.steps.map(toOnboardingRow)),
      activated: row.value.activated,
    });
  }
}
