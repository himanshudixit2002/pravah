import { Money, type MoneyJson, type UserId } from '@pravah/kernel';

/** Marketplace and payment fees the platform charges, in basis points plus a fixed fee. */
export interface FeeSettings {
  readonly marketplaceCommissionBasisPoints: number;
  readonly paymentProcessingBasisPoints: number;
  /** Minor units as an integer string (kernel `MoneyJson`), never a float. */
  readonly fixedFee: MoneyJson;
}

export interface MaintenanceSettings {
  readonly enabled: boolean;
  readonly message: string | null;
}

/**
 * Global settings as one typed object. Each field is stored as its own `platform_settings` row
 * (key/value, versioned), validated by the Zod schemas in `contracts/settings.ts` and again by
 * `app.admin_check_setting` in SQL.
 */
export interface GlobalSettings {
  readonly supportEmail: string;
  readonly supportPhone: string | null;
  readonly defaultTrialDays: number;
  readonly fees: FeeSettings;
  readonly maintenance: MaintenanceSettings;
  readonly reportRateLimitPerHour: number;
}

export type SettingField = keyof GlobalSettings;

export interface SettingDefinition {
  readonly field: SettingField;
  /** The `platform_settings.key` (snake_case data, not code). */
  readonly key: string;
  /** Public settings reach anyone through `platform_public_settings()` / `GetPublicSettings`. */
  readonly isPublic: boolean;
}

export const SETTING_DEFINITIONS: readonly SettingDefinition[] = [
  { field: 'supportEmail', key: 'support_email', isPublic: true },
  { field: 'supportPhone', key: 'support_phone', isPublic: true },
  { field: 'defaultTrialDays', key: 'default_trial_days', isPublic: true },
  { field: 'fees', key: 'fees', isPublic: false },
  { field: 'maintenance', key: 'maintenance', isPublic: true },
  { field: 'reportRateLimitPerHour', key: 'report_rate_limit_per_hour', isPublic: false },
];

export const SETTING_FIELDS: readonly SettingField[] = SETTING_DEFINITIONS.map((d) => d.field);
export const PUBLIC_SETTING_FIELDS: readonly SettingField[] = SETTING_DEFINITIONS.filter(
  (d) => d.isPublic,
).map((d) => d.field);

/** Seeded by the migration with the same values; a missing row reads as its default (version 0). */
export const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = {
  supportEmail: 'support@pravah.app',
  supportPhone: null,
  defaultTrialDays: 14,
  fees: {
    marketplaceCommissionBasisPoints: 0,
    paymentProcessingBasisPoints: 200,
    fixedFee: { amount: '0', currency: 'INR' },
  },
  maintenance: { enabled: false, message: null },
  reportRateLimitPerHour: 10,
};

export function definitionOfField(field: SettingField): SettingDefinition {
  const found = SETTING_DEFINITIONS.find((d) => d.field === field);
  // reason: SettingField is derived from the same list, so every field has a definition
  if (found === undefined) throw new RangeError(`no definition for setting ${field}`);
  return found;
}

export function definitionOfKey(key: string): SettingDefinition | undefined {
  return SETTING_DEFINITIONS.find((d) => d.key === key);
}

/** A stored row. `version` 0 and `updatedAt` null mean "never written, default applies". */
export interface StoredSetting {
  readonly key: string;
  readonly value: unknown;
  readonly isPublic: boolean;
  readonly version: number;
  readonly updatedAt: Date | null;
  readonly updatedBy: UserId | null;
}

/** One validated change; `value` is the JSON form the contracts produced. */
export interface SettingChange {
  readonly key: string;
  readonly value: unknown;
  readonly expectedVersion: number;
}

export function fixedFeeOf(fees: FeeSettings): Money {
  return Money.fromJSON(fees.fixedFee);
}
