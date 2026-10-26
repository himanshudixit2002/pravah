import { DEFAULT_TIMEZONE, Money, err, ok, type Result } from '@pravah/kernel';
import { AccountingErrors } from './errors';

/**
 * The organisation settings accounting reads. The first group comes from the organisation itself
 * (name for exports, fiscal calendar, currency, zone, business type for the chart template); the
 * second is the accounting policy this module owns (`accounting_settings`, ADR-0082).
 */
export interface AccountingSettings {
  readonly organizationName: string;
  readonly fiscalYearStartMonth: number;
  readonly currency: string;
  readonly timeZone: string;
  readonly businessType: string;
  /** Maker-checker: manual journals wait for a second person before they post. */
  readonly requireJournalApproval: boolean;
  /**
   * Redemption value of one loyalty point. `PointsEarned` and `PointsExpired` carry no value, so the
   * liability is accrued and released at this rate; zero means points are not accrued at all.
   */
  readonly loyaltyPointValue: Money;
  /** Version of the stored policy; 0 while the organisation still runs on the defaults. */
  readonly policyVersion: number;
}

/** The editable part of the settings. */
export interface AccountingPolicy {
  readonly requireJournalApproval: boolean;
  readonly loyaltyPointValue: Money;
}

export const DEFAULT_ACCOUNTING_SETTINGS: AccountingSettings = {
  organizationName: 'Pravah business',
  fiscalYearStartMonth: 4,
  currency: 'INR',
  timeZone: DEFAULT_TIMEZONE,
  businessType: 'retail',
  requireJournalApproval: false,
  loyaltyPointValue: Money.zero('INR'),
  policyVersion: 0,
};

/** One point is worth at most ₹1,000: a guard against a value typed in rupees instead of paise. */
export const MAX_LOYALTY_POINT_VALUE_MINOR = 100_000n;

export function validatePolicy(
  policy: AccountingPolicy,
  currency: string,
): Result<AccountingPolicy> {
  const value = policy.loyaltyPointValue;
  if (value.currency.code !== currency.toUpperCase())
    return err(AccountingErrors.CurrencyMismatch({ field: 'loyaltyPointValue' }));
  if (value.isNegative() || value.amount > MAX_LOYALTY_POINT_VALUE_MINOR)
    return err(AccountingErrors.InvalidSettings({ field: 'loyaltyPointValue' }));
  return ok(policy);
}

/** Applies a stored policy onto the organisation-derived settings. */
export function withPolicy(
  settings: AccountingSettings,
  policy: AccountingPolicy,
  version: number,
): AccountingSettings {
  return {
    ...settings,
    requireJournalApproval: policy.requireJournalApproval,
    loyaltyPointValue: policy.loyaltyPointValue,
    policyVersion: version,
  };
}
