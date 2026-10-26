import {
  CommonErrors,
  Money,
  err,
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { PurchasingErrors } from './errors';
import {
  PURCHASING_LIMITS,
  type MoneyAccountId,
  type PaymentMethod,
  type VendorBillId,
  type VendorId,
  type VendorPaymentId,
} from './types';
import { applyPayment, isOpen, outstandingOf, type VendorBillProps } from './vendor-bill';

/**
 * One payment against one bill. A payment that settles several bills is several rows sharing a
 * `groupId`, so every `VendorBillPaid` carries its own payment id (accounting posts one journal
 * per payment id).
 */
export interface VendorPaymentProps {
  readonly id: VendorPaymentId;
  readonly organizationId: OrganizationId;
  readonly groupId: VendorPaymentId;
  readonly vendorId: VendorId;
  readonly billId: VendorBillId;
  readonly amount: Money;
  readonly method: PaymentMethod;
  /** Accounting bank account it was paid from; null means cash. */
  readonly bankAccountId: MoneyAccountId | null;
  /** UTR, cheque number or UPI reference. */
  readonly reference: string | null;
  readonly paidAt: Date;
  readonly notes: string | null;
  readonly createdAt: Date;
}

export interface PaymentAllocation {
  readonly billId: VendorBillId;
  readonly amount: Money;
}

function byDueDate(a: VendorBillProps, b: VendorBillProps): number {
  const dueA = a.dueAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
  const dueB = b.dueAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
  if (dueA !== dueB) return dueA - dueB;
  if (a.billDate.getTime() !== b.billDate.getTime())
    return a.billDate.getTime() - b.billDate.getTime();
  const keyA = a.number ?? a.id;
  const keyB = b.number ?? b.id;
  return keyA < keyB ? -1 : keyA > keyB ? 1 : 0;
}

/**
 * Spreads an amount over the vendor's open bills, oldest due first, never more than a bill's
 * outstanding amount. More than the total outstanding is refused as an overpayment: money only
 * leaves against a recorded bill.
 */
export function allocateOldestFirst(
  amount: Money,
  bills: readonly VendorBillProps[],
): Result<readonly PaymentAllocation[], DomainError> {
  if (!amount.isPositive()) return err(CommonErrors.ValidationFailed({ field: 'amount' }));
  const open = bills.filter(isOpen).sort(byDueDate);
  const allocations: PaymentAllocation[] = [];
  let remaining = amount;
  for (const bill of open) {
    if (remaining.isZero()) break;
    const share = Money.min(remaining, outstandingOf(bill));
    allocations.push({ billId: bill.id, amount: share });
    remaining = remaining.subtract(share);
  }
  if (remaining.isPositive()) {
    return err(
      PurchasingErrors.Overpayment({ unallocated: remaining.toJSON(), amount: amount.toJSON() }),
    );
  }
  return ok(allocations);
}

/**
 * Applies allocations to their bills: every bill belongs to the vendor, appears once, is open, and
 * receives no more than it owes. Returns the bills as they will be stored.
 */
export function settleBills(
  vendorId: VendorId,
  allocations: readonly PaymentAllocation[],
  bills: readonly VendorBillProps[],
  now: Date,
): Result<readonly VendorBillProps[], DomainError> {
  if (allocations.length === 0) return err(PurchasingErrors.EmptyDocument());
  if (allocations.length > PURCHASING_LIMITS.maxAllocations)
    return err(
      CommonErrors.ValidationFailed({
        field: 'allocations',
        max: PURCHASING_LIMITS.maxAllocations,
      }),
    );
  const seen = new Set<string>();
  const updated: VendorBillProps[] = [];
  for (const allocation of allocations) {
    if (seen.has(allocation.billId))
      return err(CommonErrors.ValidationFailed({ field: 'allocations', reason: 'bill repeated' }));
    seen.add(allocation.billId);
    const bill = bills.find((b) => b.id === allocation.billId);
    if (bill === undefined)
      return err(PurchasingErrors.BillNotFound({ billId: allocation.billId }));
    if (bill.vendorId !== vendorId)
      return err(PurchasingErrors.VendorMismatch({ billId: bill.id }));
    const paid = applyPayment(bill, allocation.amount, now);
    if (!paid.ok) return paid;
    updated.push(paid.value);
  }
  return ok(updated);
}
