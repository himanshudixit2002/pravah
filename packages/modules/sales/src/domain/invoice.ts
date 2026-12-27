import {
  CommonErrors,
  Money,
  err,
  ok,
  type BranchId,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type CustomerSnapshot } from './customer-snapshot';
import { addDaysToInstant, type IsoDate } from './dates';
import { type Discount } from './discount';
import { SalesErrors } from './errors';
import { type InvoiceId } from './ids';
import {
  COLLECTIBLE_STATUSES,
  OPEN_STATUSES,
  moveInvoice,
  outstandingOf,
  settledStatus,
  type InvoiceStatus,
} from './invoice-status';
import { type PricedLine } from './line';
import { verifyTotals, type DocumentTotals, type PricedDocument } from './pricing';
import { type AppliedReward } from './redemption';
import { type RoundingPolicy } from './tax-computation';

export const INVOICE_SOURCE_TYPES = [
  'manual',
  'quotation',
  'sales_order',
  'order',
  'pos',
  'recurring',
  'proforma',
  'late_fee',
] as const;
export type InvoiceSourceType = (typeof INVOICE_SOURCE_TYPES)[number];

export interface InvoiceSource {
  readonly type: InvoiceSourceType;
  readonly id: string | null;
  /** Recurring run date or late-fee month: one invoice per source and period. */
  readonly period: string | null;
}

export interface InvoiceProps {
  readonly id: InvoiceId;
  readonly organizationId: OrganizationId;
  readonly branchId: BranchId | null;
  readonly number: string | null;
  readonly fiscalYear: string | null;
  readonly status: InvoiceStatus;
  readonly isProforma: boolean;
  readonly customerId: CustomerId | null;
  readonly customer: CustomerSnapshot | null;
  readonly placeOfSupplyStateCode: string;
  readonly supplierStateCode: string;
  readonly reverseCharge: boolean;
  readonly roundingPolicy: RoundingPolicy;
  readonly currency: string;
  readonly lines: readonly PricedLine[];
  readonly billDiscount: Discount | null;
  readonly totals: DocumentTotals;
  readonly paid: Money;
  readonly credited: Money;
  readonly writtenOff: Money;
  readonly issuedAt: Date | null;
  readonly issueDate: IsoDate | null;
  readonly dueAt: Date | null;
  readonly paymentTermsDays: number | null;
  readonly notes: string | null;
  readonly terms: string | null;
  readonly fingerprint: string | null;
  readonly qrSignature: string | null;
  readonly source: InvoiceSource;
  readonly appliedRewards: readonly AppliedReward[];
  readonly voidedAt: Date | null;
  readonly voidReason: string | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly createdBy: UserId | null;
}

/** The parts of a draft the editor controls; everything priced comes from `PricedDocument`. */
export interface DraftContent {
  readonly branchId: BranchId | null;
  readonly customerId: CustomerId | null;
  readonly customer: CustomerSnapshot | null;
  readonly placeOfSupplyStateCode: string;
  readonly supplierStateCode: string;
  readonly reverseCharge: boolean;
  readonly roundingPolicy: RoundingPolicy;
  readonly priced: PricedDocument;
  readonly billDiscount: Discount | null;
  readonly paymentTermsDays: number | null;
  readonly notes: string | null;
  readonly terms: string | null;
  readonly appliedRewards: readonly AppliedReward[];
}

export interface NewDraft extends DraftContent {
  readonly id: InvoiceId;
  readonly organizationId: OrganizationId;
  readonly currency: string;
  readonly isProforma: boolean;
  readonly source: InvoiceSource;
  readonly now: Date;
  readonly actorId: UserId | null;
}

export interface IssueFacts {
  readonly number: string;
  readonly fiscalYear: string;
  readonly issuedAt: Date;
  readonly issueDate: IsoDate;
  readonly fingerprint: string;
}

/** Money moved by an operation, and whether the invoice became settled by it. */
export interface SettlementChange {
  readonly from: InvoiceStatus;
  readonly to: InvoiceStatus;
  readonly becamePaid: boolean;
}

const MAX_TERMS_DAYS = 365;

function checkDraft(content: DraftContent): Result<void, DomainError> {
  if (content.priced.lines.length === 0) return err(SalesErrors.InvoiceEmpty());
  if (
    content.paymentTermsDays !== null &&
    (!Number.isInteger(content.paymentTermsDays) ||
      content.paymentTermsDays < 0 ||
      content.paymentTermsDays > MAX_TERMS_DAYS)
  ) {
    return err(CommonErrors.ValidationFailed({ field: 'paymentTermsDays', reason: '0-365 days' }));
  }
  return verifyTotals(content.priced, content.reverseCharge);
}

/**
 * The invoice aggregate. Drafts are freely editable; an issued invoice is immutable except for its
 * status and the money that settles it (payments, credit notes, write-off) and its void. Numbers,
 * fingerprints and stock movements are assigned by the issue unit of work (`sales_issue_invoice`).
 */
export class Invoice {
  private constructor(private props: InvoiceProps) {}

  static createDraft(input: NewDraft): Result<Invoice, DomainError> {
    const valid = checkDraft(input);
    if (!valid.ok) return valid;
    const zero = Money.zero(input.currency);
    return ok(
      new Invoice({
        id: input.id,
        organizationId: input.organizationId,
        branchId: input.branchId,
        number: null,
        fiscalYear: null,
        status: 'draft',
        isProforma: input.isProforma,
        customerId: input.customerId,
        customer: input.customer,
        placeOfSupplyStateCode: input.placeOfSupplyStateCode,
        supplierStateCode: input.supplierStateCode,
        reverseCharge: input.reverseCharge,
        roundingPolicy: input.roundingPolicy,
        currency: input.currency,
        lines: input.priced.lines,
        billDiscount: input.billDiscount,
        totals: input.priced.totals,
        paid: zero,
        credited: zero,
        writtenOff: zero,
        issuedAt: null,
        issueDate: null,
        dueAt: null,
        paymentTermsDays: input.paymentTermsDays,
        notes: input.notes,
        terms: input.terms,
        fingerprint: null,
        qrSignature: null,
        source: input.source,
        appliedRewards: input.appliedRewards,
        voidedAt: null,
        voidReason: null,
        version: 1,
        createdAt: input.now,
        updatedAt: input.now,
        createdBy: input.actorId,
      }),
    );
  }

  static rehydrate(props: InvoiceProps): Invoice {
    return new Invoice({ ...props });
  }

  get id(): InvoiceId {
    return this.props.id;
  }
  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }
  get status(): InvoiceStatus {
    return this.props.status;
  }
  get version(): number {
    return this.props.version;
  }
  get grandTotal(): Money {
    return this.props.totals.grandTotal;
  }

  snapshot(): InvoiceProps {
    return { ...this.props };
  }

  outstanding(): Money {
    return outstandingOf({ ...this.props, grandTotal: this.grandTotal });
  }

  /** Paid, credited or written off beyond the grand total: owed back to the customer. */
  refundDue(): Money {
    const over = this.props.paid
      .add(this.props.credited)
      .add(this.props.writtenOff)
      .subtract(this.grandTotal);
    return over.isPositive() ? over : Money.zero(this.props.currency);
  }

  isOpen(): boolean {
    return OPEN_STATUSES.includes(this.props.status);
  }

  isCollectible(): boolean {
    return COLLECTIBLE_STATUSES.includes(this.props.status);
  }

  replaceDraft(content: DraftContent, now: Date): Result<void, DomainError> {
    if (this.props.status !== 'draft') return err(SalesErrors.InvoiceNotDraft());
    const valid = checkDraft(content);
    if (!valid.ok) return valid;
    this.props = {
      ...this.props,
      ...content,
      lines: content.priced.lines,
      totals: content.priced.totals,
      updatedAt: now,
    };
    return ok();
  }

  /** Draft → issued with the facts the issue unit of work assigned. */
  markIssued(facts: IssueFacts): Result<void, DomainError> {
    if (this.props.isProforma) return err(SalesErrors.ProformaNotIssuable());
    if (this.props.status !== 'draft') return err(SalesErrors.InvoiceNotDraft());
    const moved = moveInvoice('draft', 'issued');
    if (!moved.ok) return moved;
    const dueAt =
      this.props.paymentTermsDays === null
        ? null
        : addDaysToInstant(facts.issuedAt, this.props.paymentTermsDays);
    this.props = { ...this.props, ...facts, status: moved.value, dueAt, updatedAt: facts.issuedAt };
    return ok();
  }

  /** Records a proforma number on a draft proforma (it never becomes a tax invoice itself). */
  assignProformaNumber(number: string, fiscalYear: string, now: Date): Result<void, DomainError> {
    if (!this.props.isProforma || this.props.status !== 'draft') {
      return err(SalesErrors.InvoiceNotDraft());
    }
    this.props = { ...this.props, number, fiscalYear, updatedAt: now };
    return ok();
  }

  applyPayment(amount: Money, now: Date): Result<SettlementChange, DomainError> {
    if (!this.isCollectible()) {
      return this.props.status === 'paid'
        ? err(SalesErrors.PaymentExceedsOutstanding({ outstanding: '0' }))
        : err(SalesErrors.InvoiceNotOpen({ status: this.props.status }));
    }
    if (!amount.isPositive()) return err(SalesErrors.AmountInvalid());
    if (amount.greaterThan(this.outstanding())) {
      return err(SalesErrors.PaymentExceedsOutstanding({ outstanding: this.outstanding().toJSON() }));
    }
    return this.settle({ paid: this.props.paid.add(amount) }, now);
  }

  /** A refund lowers what was paid; the status can move back from paid. */
  applyRefund(amount: Money, now: Date): Result<SettlementChange, DomainError> {
    if (!this.isOpen()) return err(SalesErrors.InvoiceNotOpen({ status: this.props.status }));
    if (!amount.isPositive()) return err(SalesErrors.AmountInvalid());
    if (amount.greaterThan(this.props.paid)) return err(SalesErrors.RefundExceedsPayment());
    return this.settle({ paid: this.props.paid.subtract(amount) }, now);
  }

  /**
   * The most credit notes can still take: the grand total (or the unrounded total when the invoice
   * was rounded down, so a full return always fits) less earlier credits and write-offs.
   */
  creditCapacity(): Money {
    const unrounded = this.grandTotal.subtract(this.props.totals.roundOff);
    const left = Money.max(this.grandTotal, unrounded)
      .subtract(this.props.credited)
      .subtract(this.props.writtenOff);
    return left.isNegative() ? Money.zero(this.props.currency) : left;
  }

  applyCredit(amount: Money, now: Date): Result<SettlementChange, DomainError> {
    if (!this.isOpen()) return err(SalesErrors.InvoiceNotOpen({ status: this.props.status }));
    if (!amount.isPositive()) return err(SalesErrors.AmountInvalid());
    if (amount.greaterThan(this.creditCapacity())) {
      return err(SalesErrors.CreditNoteExceedsInvoice({ capacity: this.creditCapacity().toJSON() }));
    }
    return this.settle({ credited: this.props.credited.add(amount) }, now);
  }

  /** Writes off the whole outstanding balance, which settles the invoice. */
  writeOff(now: Date): Result<SettlementChange & { amount: Money }, DomainError> {
    if (!this.isCollectible()) return err(SalesErrors.InvoiceNotOpen({ status: this.props.status }));
    const amount = this.outstanding();
    if (!amount.isPositive()) return err(SalesErrors.NothingOutstanding());
    const change = this.settle({ writtenOff: this.props.writtenOff.add(amount) }, now);
    return change.ok ? ok({ ...change.value, amount }) : change;
  }

  /** Issued (or still draft) invoices with nothing received are voided; the row stays forever. */
  void(reason: string, now: Date): Result<InvoiceStatus, DomainError> {
    const text = reason.trim();
    if (text.length < 3 || text.length > 500) {
      return err(CommonErrors.ValidationFailed({ field: 'reason', reason: '3-500 characters' }));
    }
    if (this.props.paid.isPositive()) return err(SalesErrors.InvoiceHasPayments());
    if (this.props.credited.isPositive() || this.props.writtenOff.isPositive()) {
      return err(SalesErrors.InvoiceHasCredits());
    }
    const from = this.props.status;
    const moved = moveInvoice(from, 'void');
    if (!moved.ok) return moved;
    this.props = { ...this.props, status: 'void', voidedAt: now, voidReason: text, updatedAt: now };
    return ok(from);
  }

  /** The overdue sweep: a collectible invoice past its due date. Returns whether it changed. */
  markOverdue(now: Date): boolean {
    if (this.props.status !== 'issued' && this.props.status !== 'partially_paid') return false;
    if (this.props.dueAt === null || this.props.dueAt.getTime() >= now.getTime()) return false;
    if (this.outstanding().isZero()) return false;
    this.props = { ...this.props, status: 'overdue', updatedAt: now };
    return true;
  }

  attachQrSignature(signature: string): void {
    this.props = { ...this.props, qrSignature: signature };
  }

  reassignCustomer(customerId: CustomerId, now: Date): void {
    this.props = { ...this.props, customerId, updatedAt: now };
  }

  bumpVersion(): void {
    this.props = { ...this.props, version: this.props.version + 1 };
  }

  private settle(
    patch: Partial<Pick<InvoiceProps, 'paid' | 'credited' | 'writtenOff'>>,
    now: Date,
  ): Result<SettlementChange, DomainError> {
    const next = { ...this.props, ...patch };
    const from = this.props.status;
    const to = settledStatus({
      grandTotal: this.grandTotal,
      paid: next.paid,
      credited: next.credited,
      writtenOff: next.writtenOff,
      dueAt: next.dueAt,
      now,
    });
    const moved = moveInvoice(from, to);
    if (!moved.ok) return moved;
    this.props = { ...next, status: moved.value, updatedAt: now };
    return ok({ from, to: moved.value, becamePaid: from !== 'paid' && moved.value === 'paid' });
  }
}
