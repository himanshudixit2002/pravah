import { CommonErrors, err, ok, type OrganizationId, type Result } from '@pravah/kernel';
import { INVENTORY_LIMITS, VALUATION_METHODS, type ValuationMethod } from './types';

/**
 * Organization-level inventory policy (ADR-0063). Stored in `inventory_settings`, one row per
 * organization; a missing row means the defaults below.
 */
export interface InventorySettings {
  readonly organizationId: OrganizationId;
  readonly valuationMethod: ValuationMethod;
  /**
   * When false, no operation may take on-hand stock below zero (or below what is reserved for
   * others). Defaults to true: the catalog tracks stock for new variants by default, and a shop
   * must be able to bill before it has counted its opening stock.
   */
  readonly allowNegativeStock: boolean;
  /** Horizon of the "expiring soon" report when the caller gives none. */
  readonly expiryAlertDays: number;
  /** 0 until the row exists. */
  readonly version: number;
}

export const DEFAULT_SETTINGS = {
  valuationMethod: 'weighted_average',
  allowNegativeStock: true,
  expiryAlertDays: 30,
} as const satisfies Omit<InventorySettings, 'organizationId' | 'version'>;

export function defaultSettings(organizationId: OrganizationId): InventorySettings {
  return { organizationId, ...DEFAULT_SETTINGS, version: 0 };
}

export interface SettingsPatch {
  readonly valuationMethod?: ValuationMethod | undefined;
  readonly allowNegativeStock?: boolean | undefined;
  readonly expiryAlertDays?: number | undefined;
}

export function isValuationMethod(value: unknown): value is ValuationMethod {
  return typeof value === 'string' && (VALUATION_METHODS as readonly string[]).includes(value);
}

/** Applies a patch; the version stays as loaded so the repository can check it. */
export function applySettingsPatch(
  current: InventorySettings,
  patch: SettingsPatch,
): Result<InventorySettings> {
  const days = patch.expiryAlertDays ?? current.expiryAlertDays;
  if (!Number.isInteger(days) || days < 1 || days > INVENTORY_LIMITS.maxExpiryAlertDays) {
    return err(CommonErrors.ValidationFailed({ field: 'expiryAlertDays', value: days }));
  }
  return ok({
    ...current,
    valuationMethod: patch.valuationMethod ?? current.valuationMethod,
    allowNegativeStock: patch.allowNegativeStock ?? current.allowNegativeStock,
    expiryAlertDays: days,
  });
}

/**
 * A caller can only tighten the organization's policy: `false` refuses negative stock even where
 * the organization allows it (marketplace orders, prizes); `null` or `true` defer to the setting.
 * Letting a caller loosen it would let any cashier bypass "non-negative stock where configured".
 */
export function effectiveAllowNegative(
  settings: Pick<InventorySettings, 'allowNegativeStock'>,
  requested: boolean | null,
): boolean {
  return settings.allowNegativeStock && requested !== false;
}
