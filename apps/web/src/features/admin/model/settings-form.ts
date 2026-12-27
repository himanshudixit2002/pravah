import {
  GlobalSettingsSchema,
  SETTING_FIELDS,
  SETTING_VALUE_SCHEMAS,
  type GlobalSettingsDto,
  type GlobalSettingsValues,
  type SettingChangeInput,
  type SettingField,
  type SettingMetaDto,
} from '@pravah/platform-admin';
import { z } from 'zod';

/**
 * The global settings form is platform-admin's `GlobalSettingsSchema` (every setting's own
 * schema); only the two rules whose contract messages are English are re-declared with
 * translation keys. Saving sends only the settings that changed, each with the version the form
 * loaded: admins editing different settings never overwrite each other, and the same setting
 * edited twice fails with a conflict instead of silently losing a change.
 */
const E164_PATTERN = /^\+[1-9]\d{6,14}$/;

export const SettingsFormSchema = GlobalSettingsSchema.extend({
  supportPhone: z.string().regex(E164_PATTERN, 'PHONE_INVALID').nullable(),
  fees: SETTING_VALUE_SCHEMAS.fees.extend({
    fixedFee: z.object({
      amount: z.string().regex(/^\d{1,15}$/, 'PRICE_INVALID'),
      currency: z.literal('INR'),
    }),
  }),
});

export type SettingsFormValues = GlobalSettingsValues;

/** The loaded version of a setting; 0 when it was never written (the default applies). */
export function versionOf(meta: readonly SettingMetaDto[], field: SettingField): number {
  return meta.find((m) => m.field === field)?.version ?? 0;
}

export function metaOf(
  meta: readonly SettingMetaDto[],
  field: SettingField,
): SettingMetaDto | undefined {
  return meta.find((m) => m.field === field);
}

/** Structural equality of two JSON-compatible values (settings are plain JSON). */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) =>
    sameJson((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
  );
}

type ChangeBuilders = {
  readonly [F in SettingField]: (
    value: SettingsFormValues[F],
    expectedVersion: number,
  ) => SettingChangeInput;
};

/** One builder per setting pairs the field name with that field's value type. */
const CHANGE_BUILDERS: ChangeBuilders = {
  supportEmail: (value, expectedVersion) => ({ field: 'supportEmail', value, expectedVersion }),
  supportPhone: (value, expectedVersion) => ({ field: 'supportPhone', value, expectedVersion }),
  defaultTrialDays: (value, expectedVersion) => ({
    field: 'defaultTrialDays',
    value,
    expectedVersion,
  }),
  fees: (value, expectedVersion) => ({ field: 'fees', value, expectedVersion }),
  maintenance: (value, expectedVersion) => ({ field: 'maintenance', value, expectedVersion }),
  reportRateLimitPerHour: (value, expectedVersion) => ({
    field: 'reportRateLimitPerHour',
    value,
    expectedVersion,
  }),
};

function changeOf<F extends SettingField>(
  field: F,
  values: SettingsFormValues,
  meta: readonly SettingMetaDto[],
): SettingChangeInput {
  const build: ChangeBuilders[F] = CHANGE_BUILDERS[field];
  return build(values[field], versionOf(meta, field));
}

/** The changes to send: one per setting whose value differs from what the form loaded. */
export function settingChanges(
  initial: SettingsFormValues,
  values: SettingsFormValues,
  meta: readonly SettingMetaDto[],
): SettingChangeInput[] {
  return SETTING_FIELDS.filter((field) => !sameJson(initial[field], values[field])).map((field) =>
    changeOf(field, values, meta),
  );
}

export function formValuesOf(settings: GlobalSettingsDto): SettingsFormValues {
  return settings.values;
}

/** "250" basis points → "2.50": percent with two decimals, in integers (no float rounding). */
export function basisPointsToPercent(basisPoints: number): string {
  const whole = Math.trunc(basisPoints / 100);
  const fraction = Math.abs(basisPoints % 100);
  return `${whole}.${String(fraction).padStart(2, '0')}`;
}
