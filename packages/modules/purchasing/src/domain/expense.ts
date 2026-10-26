import {
  CommonErrors,
  err,
  ok,
  type DomainError,
  type Money,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type IsoDate } from './dates';
import { isCategoryKey } from './expense-category';
import { PurchasingErrors } from './errors';
import { checkTaxConsistency, type DocumentTotals, type TaxBreakupEntry } from './taxes';
import {
  PURCHASING_LIMITS,
  type ExpenseId,
  type FileId,
  type LocationId,
  type MoneyAccountId,
  type PaymentMethod,
  type RecurringExpenseId,
  type VendorId,
} from './types';

/** A spend paid on the spot (rent, a courier, a software subscription), optionally with GST input. */
export interface ExpenseProps {
  readonly id: ExpenseId;
  readonly organizationId: OrganizationId;
  /** Assigned when recorded (`EXP/2026-27/0001`). */
  readonly number: string | null;
  readonly categoryKey: string;
  readonly description: string;
  readonly vendorId: VendorId | null;
  readonly payeeName: string | null;
  readonly branchId: LocationId | null;
  readonly at: Date;
  readonly currency: string;
  readonly taxRateBasisPoints: number;
  /**
   * `subtotal` is the taxable amount (`amount` in `ExpenseRecorded`), `taxTotal` the GST input.
   * No reverse charge: `ExpenseRecorded` has no such flag and accounting credits the paying account
   * with the full total, so reverse-charge purchases go through vendor bills.
   */
  readonly totals: DocumentTotals;
  readonly taxBreakup: readonly TaxBreakupEntry[];
  readonly method: PaymentMethod;
  /** An accounting bank or ledger account; null means cash. */
  readonly paidFromAccountId: MoneyAccountId | null;
  readonly reference: string | null;
  /** The receipt photo (files module). */
  readonly receiptFileId: FileId | null;
  /** Set when a recurring expense produced it; (recurring id, occurrence) is unique. */
  readonly recurringExpenseId: RecurringExpenseId | null;
  readonly occurrenceOn: IsoDate | null;
  readonly createdAt: Date;
}

export type ExpenseDraft = Omit<ExpenseProps, 'number' | 'createdAt'> & { readonly now: Date };

function optionalText(value: string | null, max: number): string | null | undefined {
  if (value === null) return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  return trimmed.length > max ? undefined : trimmed;
}

export function buildExpense(draft: ExpenseDraft): Result<ExpenseProps, DomainError> {
  if (!isCategoryKey(draft.categoryKey))
    return err(PurchasingErrors.CategoryNotFound({ categoryKey: draft.categoryKey }));
  const description = draft.description.trim();
  if (description.length === 0 || description.length > PURCHASING_LIMITS.maxTextLength)
    return err(CommonErrors.ValidationFailed({ field: 'description', reason: 'required' }));
  const payeeName = optionalText(draft.payeeName, PURCHASING_LIMITS.maxNameLength);
  if (payeeName === undefined) return err(CommonErrors.ValidationFailed({ field: 'payeeName' }));
  const reference = optionalText(draft.reference, PURCHASING_LIMITS.maxReferenceLength);
  if (reference === undefined) return err(CommonErrors.ValidationFailed({ field: 'reference' }));
  if (!draft.totals.total.isPositive())
    return err(CommonErrors.ValidationFailed({ field: 'amount', reason: 'must be positive' }));
  if ((draft.recurringExpenseId === null) !== (draft.occurrenceOn === null))
    return err(CommonErrors.ValidationFailed({ field: 'occurrenceOn' }));
  const consistent = checkTaxConsistency(
    [{ taxableAmount: draft.totals.subtotal, taxAmount: draft.totals.taxTotal }],
    draft.taxBreakup,
    draft.totals,
    false,
  );
  if (!consistent.ok) return consistent;
  const { now, ...rest } = draft;
  return ok({ ...rest, description, payeeName, reference, number: null, createdAt: now });
}

/** What leaves the paying account. */
export function amountPaidOut(expense: ExpenseProps): Money {
  return expense.totals.total;
}
