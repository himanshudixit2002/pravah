import { CommonErrors, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import {
  OrganizationSettings,
  type SettingsSection,
  type SettingsSections,
} from '../../domain/settings';
import {
  type OnboardingRepository,
  type OnboardingStepCompletion,
  type SettingsRepository,
} from '../../domain/ports';
import {
  OnboardingChecklist,
  REQUIRED_ONBOARDING_STEP_KEYS,
  isOnboardingStepKey,
} from '../../domain/onboarding';
import { OrganizationErrors } from '../../domain/errors';
import { type InMemoryOrganizationsDatabase, type SettingsRow } from './database';

function toSettings(row: SettingsRow): OrganizationSettings {
  return OrganizationSettings.rehydrate({
    organizationId: row.organizationId as OrganizationId,
    ...row.sections,
    sampleDataLoadedAt: row.sampleDataLoadedAt,
    version: row.version,
  });
}

export class InMemorySettingsRepository implements SettingsRepository {
  constructor(private readonly db: InMemoryOrganizationsDatabase) {}

  get(organizationId: OrganizationId): AsyncResult<OrganizationSettings | null> {
    const row = this.db.settings.get(organizationId);
    return Promise.resolve(ok(row ? toSettings(row) : null));
  }

  updateSection<S extends SettingsSection>(
    organizationId: OrganizationId,
    section: S,
    value: SettingsSections[S],
    expectedVersion: number,
    defaults: SettingsSections,
  ): AsyncResult<OrganizationSettings> {
    const row = this.lock(organizationId, expectedVersion, defaults);
    if (!row.ok) return Promise.resolve(row);
    const next: SettingsRow = {
      ...row.value,
      sections: { ...row.value.sections, [section]: value },
      version: row.value.version + 1,
    };
    this.db.settings.set(organizationId, next);
    this.writeThrough(organizationId, section, value);
    return Promise.resolve(ok(toSettings(next)));
  }

  markSampleDataLoaded(
    organizationId: OrganizationId,
    at: Date,
    defaults: SettingsSections,
  ): AsyncResult<OrganizationSettings> {
    const existing = this.db.settings.get(organizationId);
    const row = this.lock(organizationId, existing?.version ?? 0, defaults);
    if (!row.ok) return Promise.resolve(row);
    const next: SettingsRow = {
      ...row.value,
      sampleDataLoadedAt: at,
      version: row.value.version + 1,
    };
    this.db.settings.set(organizationId, next);
    return Promise.resolve(ok(toSettings(next)));
  }

  /** Mirrors `org_update_settings`: a missing row is seeded from defaults and counts as version 0. */
  private lock(
    organizationId: OrganizationId,
    expectedVersion: number,
    defaults: SettingsSections,
  ) {
    if (!this.db.organizations.has(organizationId)) {
      return err(CommonErrors.NotFound({ organizationId }));
    }
    const row = this.db.settings.get(organizationId) ?? {
      organizationId,
      sections: defaults,
      sampleDataLoadedAt: null,
      version: 0,
    };
    if (row.version !== expectedVersion) {
      return err(
        CommonErrors.Conflict({
          record: 'settings',
          actual: row.version,
          expected: expectedVersion,
        }),
      );
    }
    return ok(row);
  }

  private writeThrough<S extends SettingsSection>(
    organizationId: string,
    section: S,
    value: SettingsSections[S],
  ): void {
    const org = this.db.organizations.get(organizationId);
    if (!org) return;
    const sections: SettingsSections = {
      ...this.db.settings.get(organizationId)?.sections,
      [section]: value,
    } as SettingsSections;
    const patch =
      section === 'tax'
        ? { gstin: sections.tax.gstin, pan: sections.tax.pan, stateCode: sections.tax.stateCode }
        : section === 'fiscal'
          ? { fiscalYearStartMonth: sections.fiscal.startMonth }
          : section === 'locale'
            ? {
                currency: sections.locale.currency,
                locale: sections.locale.locale,
                timezone: sections.locale.timezone,
              }
            : null;
    if (patch === null) return;
    this.db.organizations.set(organizationId, {
      ...org,
      ...patch,
      version: org.version + 1,
      updatedAt: this.db.clock.now(),
    });
  }
}

export class InMemoryOnboardingRepository implements OnboardingRepository {
  constructor(private readonly db: InMemoryOrganizationsDatabase) {}

  get(organizationId: OrganizationId): AsyncResult<OnboardingChecklist> {
    return Promise.resolve(
      ok(OnboardingChecklist.rehydrate(this.db.onboarding.get(organizationId) ?? [])),
    );
  }

  /** Mirrors `org_complete_onboarding_step`: the step catalogue and the required list are not inputs. */
  completeStep(
    organizationId: OrganizationId,
    stepKey: string,
    data: Readonly<Record<string, unknown>>,
    at: Date,
  ): AsyncResult<OnboardingStepCompletion> {
    const org = this.db.organizations.get(organizationId);
    if (!org) return Promise.resolve(err(CommonErrors.NotFound({ organizationId })));
    if (!isOnboardingStepKey(stepKey)) {
      return Promise.resolve(err(OrganizationErrors.OnboardingStepUnknown({ step: stepKey })));
    }
    const rows = this.db.onboarding.get(organizationId) ?? [];
    const existing = rows.find((r) => r.key === stepKey);
    const next = existing
      ? rows.map((r) => (r.key === stepKey ? { ...r, completedAt: r.completedAt ?? at, data } : r))
      : [...rows, { key: stepKey, completedAt: at, data }];
    this.db.onboarding.set(organizationId, next);
    const done = new Set(next.filter((r) => r.completedAt !== null).map((r) => r.key));
    const allRequired = REQUIRED_ONBOARDING_STEP_KEYS.every((k) => done.has(k));
    let activated = false;
    if (allRequired && org.status === 'onboarding') {
      this.db.organizations.set(organizationId, {
        ...org,
        status: 'active',
        version: org.version + 1,
        updatedAt: at,
      });
      activated = true;
    }
    return Promise.resolve(ok({ checklist: OnboardingChecklist.rehydrate(next), activated }));
  }
}
