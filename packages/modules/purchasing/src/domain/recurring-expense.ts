import {
  CommonErrors,
  err,
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { addDays, addMonths, compareIsoDates, type IsoDate } from './dates';
import { isCategoryKey } from './expense-category';
import { PurchasingErrors } from './errors';
import { checkTaxConsistency, type DocumentTotals, type TaxBreakupEntry } from './taxes';
import {
  PURCHASING_LIMITS,
  type LocationId,
  type MoneyAccountId,
  type PaymentMethod,
  type RecurrenceFrequency,
  type RecurringExpenseId,
  type VendorId,
} from './types';

/**
 * A template the recurring-expenses job turns into expenses: rent on the 1st, a yearly domain.
 * Amounts and GST are fixed when the template is saved, so every occurrence posts the same entry.
 */
export interface RecurringExpenseProps {
  readonly id: RecurringExpenseId;
  readonly organizationId: OrganizationId;
  readonly name: string;
  readonly categoryKey: string;
  readonly description: string;
  readonly vendorId: VendorId | null;
  readonly branchId: LocationId | null;
  readonly currency: string;
  readonly taxRateBasisPoints: number;
  readonly totals: DocumentTotals;
  readonly taxBreakup: readonly TaxBreakupEntry[];
  readonly method: PaymentMethod;
  readonly paidFromAccountId: MoneyAccountId | null;
  readonly frequency: RecurrenceFrequency;
  /** The anchor: occurrence k is `startOn + k steps` (never a step from the previous result). */
  readonly startOn: IsoDate;
  readonly endOn: IsoDate | null;
  /** How many occurrences were recorded; the next is number `occurrencesRun`. */
  readonly occurrencesRun: number;
  /** Null once the schedule has ended. */
  readonly nextRunOn: IsoDate | null;
  readonly lastRunOn: IsoDate | null;
  readonly isActive: boolean;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

const MONTHS: Readonly<Record<RecurrenceFrequency, number>> = {
  weekly: 0,
  monthly: 1,
  quarterly: 3,
  yearly: 12,
};

/**
 * Date of occurrence `k` (0-based). Months are added to the anchor and clamped to the month's
 * end, so a schedule anchored on the 31st runs on the 30th or 28th/29th and returns to the 31st.
 * The SQL job uses the same rule (`start_on + k * interval`).
 */
export function occurrenceOn(startOn: IsoDate, frequency: RecurrenceFrequency, k: number): IsoDate {
  return frequency === 'weekly'
    ? addDays(startOn, 7 * k)
    : addMonths(startOn, MONTHS[frequency] * k);
}

function nextAfter(
  schedule: Pick<RecurringExpenseProps, 'startOn' | 'frequency' | 'endOn'>,
  k: number,
) {
  const next = occurrenceOn(schedule.startOn, schedule.frequency, k);
  return schedule.endOn !== null && compareIsoDates(next, schedule.endOn) > 0 ? null : next;
}

export type RecurringExpenseDraft = Omit<
  RecurringExpenseProps,
  'occurrencesRun' | 'nextRunOn' | 'lastRunOn' | 'isActive' | 'version' | 'createdAt' | 'updatedAt'
> & { readonly now: Date };

export function createRecurringExpense(
  draft: RecurringExpenseDraft,
): Result<RecurringExpenseProps, DomainError> {
  const name = draft.name.trim();
  if (name.length < 2 || name.length > PURCHASING_LIMITS.maxNameLength)
    return err(CommonErrors.ValidationFailed({ field: 'name', reason: '2 to 200 characters' }));
  if (!isCategoryKey(draft.categoryKey))
    return err(PurchasingErrors.CategoryNotFound({ categoryKey: draft.categoryKey }));
  const description = draft.description.trim();
  if (description.length === 0 || description.length > PURCHASING_LIMITS.maxTextLength)
    return err(CommonErrors.ValidationFailed({ field: 'description', reason: 'required' }));
  if (draft.endOn !== null && compareIsoDates(draft.endOn, draft.startOn) < 0)
    return err(PurchasingErrors.InvalidSchedule({ startOn: draft.startOn, endOn: draft.endOn }));
  if (!draft.totals.total.isPositive())
    return err(CommonErrors.ValidationFailed({ field: 'amount', reason: 'must be positive' }));
  const consistent = checkTaxConsistency(
    [{ taxableAmount: draft.totals.subtotal, taxAmount: draft.totals.taxTotal }],
    draft.taxBreakup,
    draft.totals,
    false,
  );
  if (!consistent.ok) return consistent;
  const { now, ...rest } = draft;
  return ok({
    ...rest,
    name,
    description,
    occurrencesRun: 0,
    nextRunOn: draft.startOn,
    lastRunOn: null,
    isActive: true,
    version: 1,
    createdAt: now,
    updatedAt: now,
  });
}

/** Occurrences due on or before `asOf`, oldest first, at most `max` (catch-up after downtime). */
export function dueOccurrences(
  recurring: RecurringExpenseProps,
  asOf: IsoDate,
  max: number = PURCHASING_LIMITS.maxRecurringCatchUp,
): readonly IsoDate[] {
  if (!recurring.isActive) return [];
  const due: IsoDate[] = [];
  for (let k = recurring.occurrencesRun; due.length < max; k += 1) {
    const date = nextAfter(recurring, k);
    if (date === null || compareIsoDates(date, asOf) > 0) break;
    due.push(date);
  }
  return due;
}

/**
 * Records that the next occurrence ran. It must be exactly the scheduled date, which makes a
 * concurrent or repeated run of the same occurrence a refusal instead of a duplicate expense.
 */
export function advanceSchedule(
  recurring: RecurringExpenseProps,
  ranOn: IsoDate,
  now: Date,
): Result<RecurringExpenseProps, DomainError> {
  if (recurring.nextRunOn === null || recurring.nextRunOn !== ranOn)
    return err(
      CommonErrors.Conflict({
        recurringExpenseId: recurring.id,
        expected: recurring.nextRunOn,
        ranOn,
      }),
    );
  const occurrencesRun = recurring.occurrencesRun + 1;
  return ok({
    ...recurring,
    occurrencesRun,
    lastRunOn: ranOn,
    nextRunOn: nextAfter(recurring, occurrencesRun),
    updatedAt: now,
  });
}

/** Pause or resume; a finished schedule stays finished. */
export function setRecurringActive(
  recurring: RecurringExpenseProps,
  isActive: boolean,
  now: Date,
): RecurringExpenseProps {
  return recurring.isActive === isActive ? recurring : { ...recurring, isActive, updatedAt: now };
}
