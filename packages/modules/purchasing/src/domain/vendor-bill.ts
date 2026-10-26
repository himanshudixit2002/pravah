import {
  CommonErrors,
  Money,
  err,
  ok,
  type DomainError,
  type OrganizationId,
  type Quantity,
  type Result,
} from '@pravah/kernel';
import { wholeDaysBetween } from './dates';
import { PurchasingErrors } from './errors';
import { defineStateMachine } from './state-machine';
import {
  checkTaxConsistency,
  type DocumentTotals,
  type TaxBreakupEntry,
  type TaxContext,
} from './taxes';
import {
  PURCHASING_LIMITS,
  type BillLineKind,
  type FileId,
  type GoodsReceiptLineId,
  type ProductId,
  type PurchaseOrderId,
  type SupplyType,
  type VariantId,
  type VendorBillId,
  type VendorBillLineId,
  type VendorBillStatus,
  type VendorId,
} from './types';

export type VendorBillEvent = 'record' | 'part_settle' | 'settle' | 'void';

/**
 * draft → recorded → partially_paid → paid, or void before money moved. `settle` fires when the
 * outstanding amount reaches zero, through a payment or a debit note.
 */
export const vendorBillMachine = defineStateMachine<VendorBillStatus, VendorBillEvent>({
  draft: { record: 'recorded', void: 'void' },
  recorded: { part_settle: 'partially_paid', settle: 'paid', void: 'void' },
  partially_paid: { part_settle: 'partially_paid', settle: 'paid' },
  paid: {},
  void: {},
});

export interface VendorBillLine {
  readonly id: VendorBillLineId;
  readonly lineNo: number;
  readonly kind: BillLineKind;
  /** Stock lines are billed against the goods receipt line that brought the stock in. */
  readonly goodsReceiptLineId: GoodsReceiptLineId | null;
  readonly productId: ProductId | null;
  readonly variantId: VariantId | null;
  readonly expenseCategoryKey: string | null;
  readonly description: string;
  readonly hsnSac: string | null;
  /** Null for amount-only lines (a rent bill, a repair). */
  readonly quantity: Quantity | null;
  readonly unitCost: Money | null;
  readonly taxRateBasisPoints: number;
  readonly cessBasisPoints: number;
  readonly supplyType: SupplyType;
  readonly taxableAmount: Money;
  readonly taxAmount: Money;
  /** What debit notes already took off this line (the caps of the next one). */
  readonly debitedQuantity: Quantity | null;
  readonly debitedTaxable: Money;
  readonly debitedTax: Money;
}

export interface VendorBillContent {
  readonly vendorId: VendorId;
  /** The vendor's own invoice number: unique per vendor among recorded bills (ITC matching). */
  readonly vendorInvoiceNumber: string | null;
  readonly purchaseOrderId: PurchaseOrderId | null;
  readonly billDate: Date;
  readonly dueAt: Date | null;
  readonly taxContext: TaxContext;
  readonly currency: string;
  readonly lines: readonly VendorBillLine[];
  readonly taxBreakup: readonly TaxBreakupEntry[];
  readonly totals: DocumentTotals;
  readonly notes: string | null;
  readonly attachmentFileId: FileId | null;
}

export interface VendorBillProps extends VendorBillContent {
  readonly id: VendorBillId;
  readonly organizationId: OrganizationId;
  /** Assigned when the bill is recorded (`BILL/2026-27/0001`); drafts have none. */
  readonly number: string | null;
  readonly status: VendorBillStatus;
  readonly amountPaid: Money;
  readonly amountDebited: Money;
  readonly recordedAt: Date | null;
  readonly voidedAt: Date | null;
  readonly voidReason: string | null;
  /** Reminder bookkeeping: each stage is announced once (`VendorBillDue`). */
  readonly dueSoonRemindedAt: Date | null;
  readonly overdueRemindedAt: Date | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

const invalidLine = (field: string, lineNo: number, reason: string) =>
  err(CommonErrors.ValidationFailed({ field, lineNo, reason }));

function checkLine(line: VendorBillLine, currency: string): Result<void, DomainError> {
  const n = line.lineNo;
  if (
    line.description.trim().length === 0 ||
    line.description.length > PURCHASING_LIMITS.maxTextLength
  )
    return invalidLine('description', n, 'required, at most 500 characters');
  if (line.taxableAmount.currency.code !== currency || line.taxAmount.currency.code !== currency)
    return err(PurchasingErrors.CurrencyMismatch({ lineNo: n }));
  if (line.kind === 'inventory') {
    if (line.goodsReceiptLineId === null)
      return err(PurchasingErrors.ReceiptLineRequired({ lineNo: n }));
    if (line.variantId === null || line.productId === null || line.quantity === null)
      return invalidLine('variantId', n, 'stock lines name the received variant and quantity');
  } else if (line.goodsReceiptLineId !== null) {
    return invalidLine('goodsReceiptLineId', n, 'only stock lines reference receipts');
  }
  if (line.kind === 'expense' && line.expenseCategoryKey === null)
    return err(PurchasingErrors.CategoryRequired({ lineNo: n }));
  if (line.kind !== 'expense' && line.expenseCategoryKey !== null)
    return invalidLine('expenseCategoryKey', n, 'only expense lines carry a category');
  if (line.quantity !== null && !line.quantity.isPositive())
    return invalidLine('quantity', n, 'must be positive');
  if ((line.quantity === null) !== (line.unitCost === null))
    return invalidLine('unitCost', n, 'quantity and unit cost go together');
  return ok();
}

function checkContent(content: VendorBillContent): Result<void, DomainError> {
  if (content.lines.length === 0) return err(PurchasingErrors.EmptyDocument());
  if (content.lines.length > PURCHASING_LIMITS.maxLines)
    return err(CommonErrors.ValidationFailed({ field: 'lines', max: PURCHASING_LIMITS.maxLines }));
  for (const line of content.lines) {
    const valid = checkLine(line, content.currency);
    if (!valid.ok) return valid;
  }
  const receiptLines = content.lines.flatMap((l) =>
    l.goodsReceiptLineId === null ? [] : [l.goodsReceiptLineId],
  );
  if (new Set(receiptLines).size !== receiptLines.length)
    return err(
      CommonErrors.ValidationFailed({ field: 'goodsReceiptLineId', reason: 'billed twice' }),
    );
  if (content.dueAt !== null && content.dueAt < content.billDate)
    return err(CommonErrors.ValidationFailed({ field: 'dueAt', reason: 'before the bill date' }));
  return checkTaxConsistency(
    content.lines,
    content.taxBreakup,
    content.totals,
    content.taxContext.reverseCharge,
  );
}

export function draftVendorBill(input: {
  readonly id: VendorBillId;
  readonly organizationId: OrganizationId;
  readonly content: VendorBillContent;
  readonly now: Date;
}): Result<VendorBillProps, DomainError> {
  const valid = checkContent(input.content);
  if (!valid.ok) return valid;
  const zero = Money.zero(input.content.currency);
  return ok({
    ...input.content,
    id: input.id,
    organizationId: input.organizationId,
    number: null,
    status: 'draft',
    amountPaid: zero,
    amountDebited: zero,
    recordedAt: null,
    voidedAt: null,
    voidReason: null,
    dueSoonRemindedAt: null,
    overdueRemindedAt: null,
    version: 1,
    createdAt: input.now,
    updatedAt: input.now,
  });
}

/** Replaces a draft's content; recorded bills are corrected with debit notes or a void. */
export function reviseDraftBill(
  bill: VendorBillProps,
  content: VendorBillContent,
  now: Date,
): Result<VendorBillProps, DomainError> {
  if (bill.status !== 'draft')
    return err(PurchasingErrors.BillNotEditable({ status: bill.status }));
  const valid = checkContent(content);
  return valid.ok ? ok({ ...bill, ...content, updatedAt: now }) : valid;
}

export function recordBill(bill: VendorBillProps, now: Date): Result<VendorBillProps, DomainError> {
  if (bill.status !== 'draft')
    return err(PurchasingErrors.BillNotEditable({ status: bill.status }));
  const next = vendorBillMachine.transition(bill.status, 'record');
  return next.ok ? ok({ ...bill, status: next.value, recordedAt: now, updatedAt: now }) : next;
}

/** Payable minus what payments and debit notes already settled. */
export function outstandingOf(bill: VendorBillProps): Money {
  return bill.totals.amountPayable.subtract(bill.amountPaid).subtract(bill.amountDebited);
}

export function isOpen(bill: VendorBillProps): boolean {
  return (
    (bill.status === 'recorded' || bill.status === 'partially_paid') &&
    outstandingOf(bill).isPositive()
  );
}

/** A payment never exceeds what is outstanding; the bill moves to partially paid or paid. */
export function applyPayment(
  bill: VendorBillProps,
  amount: Money,
  now: Date,
): Result<VendorBillProps, DomainError> {
  if (!isOpen(bill))
    return err(PurchasingErrors.BillNotPayable({ billId: bill.id, status: bill.status }));
  if (!amount.isPositive() || amount.currency.code !== bill.currency)
    return err(CommonErrors.ValidationFailed({ field: 'amount', billId: bill.id }));
  const outstanding = outstandingOf(bill);
  if (amount.greaterThan(outstanding)) {
    return err(
      PurchasingErrors.Overpayment({
        billId: bill.id,
        outstanding: outstanding.toJSON(),
        amount: amount.toJSON(),
      }),
    );
  }
  const event = amount.equals(outstanding) ? 'settle' : 'part_settle';
  const next = vendorBillMachine.transition(bill.status, event);
  if (!next.ok) return next;
  return ok({
    ...bill,
    amountPaid: bill.amountPaid.add(amount),
    status: next.value,
    updatedAt: now,
  });
}

/** What a debit note takes off one bill line. */
export interface LineDebit {
  readonly lineId: VendorBillLineId;
  readonly quantity: Quantity | null;
  readonly taxableAmount: Money;
  readonly taxAmount: Money;
}

/**
 * Applies a debit note: each line stays within what is left of it (quantity and taxable value),
 * and the note never takes more than the bill's outstanding amount. Settling the bill to zero
 * marks it paid; otherwise the status is unchanged (a debit note is not a payment).
 */
export function applyDebit(
  bill: VendorBillProps,
  debits: readonly LineDebit[],
  amountApplied: Money,
  now: Date,
): Result<VendorBillProps, DomainError> {
  if (bill.status === 'draft' || bill.status === 'void')
    return err(PurchasingErrors.BillNotPayable({ billId: bill.id, status: bill.status }));
  const lines = [...bill.lines];
  for (const debit of debits) {
    const index = lines.findIndex((l) => l.id === debit.lineId);
    const line = lines[index];
    if (line === undefined) return err(PurchasingErrors.LineNotFound({ lineId: debit.lineId }));
    const taxable = line.debitedTaxable.add(debit.taxableAmount);
    if (taxable.greaterThan(line.taxableAmount))
      return err(PurchasingErrors.DebitAmountExceeded({ lineId: line.id }));
    let debitedQuantity = line.debitedQuantity;
    if (debit.quantity !== null) {
      if (line.quantity === null || debitedQuantity === null)
        return err(
          PurchasingErrors.DebitQuantityExceeded({ lineId: line.id, reason: 'amount line' }),
        );
      debitedQuantity = debitedQuantity.add(debit.quantity);
      if (debitedQuantity.compare(line.quantity) > 0)
        return err(PurchasingErrors.DebitQuantityExceeded({ lineId: line.id }));
    }
    lines[index] = {
      ...line,
      debitedQuantity,
      debitedTaxable: taxable,
      debitedTax: line.debitedTax.add(debit.taxAmount),
    };
  }
  const outstanding = outstandingOf(bill);
  if (!amountApplied.isPositive() || amountApplied.greaterThan(outstanding)) {
    return err(
      PurchasingErrors.DebitExceedsOutstanding({
        billId: bill.id,
        outstanding: outstanding.toJSON(),
        amount: amountApplied.toJSON(),
      }),
    );
  }
  const settled = amountApplied.equals(outstanding);
  const status = settled ? vendorBillMachine.transition(bill.status, 'settle') : ok(bill.status);
  if (!status.ok) return status;
  return ok({
    ...bill,
    lines,
    amountDebited: bill.amountDebited.add(amountApplied),
    status: status.value,
    updatedAt: now,
  });
}

/** Voids a draft or an untouched recorded bill; the repository releases its receipt quantities. */
export function voidBill(
  bill: VendorBillProps,
  reason: string,
  now: Date,
): Result<VendorBillProps, DomainError> {
  if (!bill.amountPaid.isZero() || !bill.amountDebited.isZero())
    return err(PurchasingErrors.BillNotVoidable({ billId: bill.id }));
  const trimmed = reason.trim();
  if (trimmed.length === 0 || trimmed.length > PURCHASING_LIMITS.maxTextLength)
    return err(CommonErrors.ValidationFailed({ field: 'reason', reason: 'required' }));
  const next = vendorBillMachine.transition(bill.status, 'void');
  if (!next.ok) return next;
  return ok({ ...bill, status: next.value, voidedAt: now, voidReason: trimmed, updatedAt: now });
}

export function isOverdue(bill: VendorBillProps, asOf: Date): boolean {
  return bill.dueAt !== null && bill.dueAt < asOf && isOpen(bill);
}

/** Whole days past due at `asOf` (0 when not yet due). */
export function daysOverdue(bill: VendorBillProps, asOf: Date): number {
  return bill.dueAt === null ? 0 : Math.max(wholeDaysBetween(bill.dueAt, asOf), 0);
}

export type DueReminderStage = 'due_soon' | 'overdue';

/**
 * Which reminder a bill needs at `asOf`: overdue once it is past due, due soon within
 * `dueSoonDays` of the due date; each stage only once.
 */
export function dueReminderStage(
  bill: VendorBillProps,
  asOf: Date,
  dueSoonDays: number,
): DueReminderStage | null {
  if (bill.dueAt === null || !isOpen(bill)) return null;
  if (bill.dueAt < asOf) return bill.overdueRemindedAt === null ? 'overdue' : null;
  const soon = wholeDaysBetween(asOf, bill.dueAt) < dueSoonDays;
  return soon && bill.dueSoonRemindedAt === null ? 'due_soon' : null;
}

export function markReminded(
  bill: VendorBillProps,
  stage: DueReminderStage,
  at: Date,
): VendorBillProps {
  return stage === 'overdue'
    ? { ...bill, overdueRemindedAt: at }
    : { ...bill, dueSoonRemindedAt: at };
}
