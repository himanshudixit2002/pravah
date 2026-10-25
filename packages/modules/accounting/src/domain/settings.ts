import { DEFAULT_TIMEZONE, Money } from '@pravah/kernel';

/**
 * The organisation settings accounting reads: its name (exports), fiscal calendar, currency, the
 * chart template and two posting choices (manual journal approval, loyalty point value for the
 * liability model of ADR-0012).
 */
export interface AccountingSettings {
  readonly organizationName: string;
  readonly fiscalYearStartMonth: number;
  readonly currency: string;
  readonly timeZone: string;
  readonly businessType: string;
  readonly requireJournalApproval: boolean;
  /**
   * Redemption value of one loyalty point. `PointsEarned` and `PointsExpired` carry no value, so the
   * liability is accrued and released at this rate; zero means points are not accrued at all.
   */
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
};
