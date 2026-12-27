import {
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
import { SalesErrors } from './errors';
import { type CashSessionId, type InvoiceId, type PaymentRecordId } from './ids';

/** Same vocabulary as the events catalog's `PaymentMethodSchema`. */
export const PAYMENT_METHODS = [
  'cash',
  'upi',
  'card',
  'netbanking',
  'wallet',
  'bank_transfer',
  'cheque',
  'credit',
  'other',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/**
 * `payment` settles an invoice; `advance` is money received before any invoice (invoice null);
 * `allocation` moves part of an advance onto an invoice; `voucher` is a promotional-expense
 * voucher accepted as tender at the POS (ADR-0012), which settles the invoice but is booked by
 * accounting from rewards' `VoucherRedeemed`, so it publishes no `InvoicePaymentRecorded`.
 */
export const PAYMENT_KINDS = ['payment', 'advance', 'allocation', 'voucher'] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];

export interface RefundEntry {
  readonly refundId: string;
  readonly amount: Money;
  readonly reason: string;
  readonly at: Date;
}

export interface PaymentRecordProps {
  readonly id: PaymentRecordId;
  readonly organizationId: OrganizationId;
  readonly invoiceId: InvoiceId | null;
  readonly customerId: CustomerId | null;
  readonly branchId: BranchId | null;
  readonly kind: PaymentKind;
  readonly method: PaymentMethod;
  readonly amount: Money;
  /** Cash handed over at the counter (≥ amount); the difference was given back as change. */
  readonly tendered: Money | null;
  readonly reference: string | null;
  readonly bankAccountId: string | null;
  readonly receivedAt: Date;
  /** The payments module's payment id for gateway collections: one record per gateway payment. */
  readonly gatewayPaymentId: string | null;
  readonly refunds: readonly RefundEntry[];
  /** For advances: how much was moved onto invoices. */
  readonly allocated: Money;
  /** For allocations: the advance they came from. */
  readonly sourcePaymentId: PaymentRecordId | null;
  readonly cashSessionId: CashSessionId | null;
  readonly idempotencyKey: string | null;
  readonly notes: string | null;
  readonly createdAt: Date;
  readonly createdBy: UserId | null;
}

export type PaymentStatus = 'recorded' | 'partially_refunded' | 'refunded';

/** A payment received against an invoice, or an advance held for later invoices. */
export class PaymentRecord {
  private constructor(private props: PaymentRecordProps) {}

  static create(props: PaymentRecordProps): Result<PaymentRecord, DomainError> {
    if (!props.amount.isPositive()) return err(SalesErrors.AmountInvalid());
    if ((props.kind === 'advance') !== (props.invoiceId === null)) {
      return err(SalesErrors.AmountInvalid({ reason: 'advances have no invoice; payments do' }));
    }
    if (props.kind === 'advance' && props.customerId === null) {
      return err(SalesErrors.CustomerNotFound({ reason: 'an advance needs a customer' }));
    }
    if (props.tendered !== null) {
      if (props.method !== 'cash' || props.tendered.lessThan(props.amount)) {
        return err(SalesErrors.TenderInvalid({ reason: 'cash tendered below the amount' }));
      }
    }
    return ok(new PaymentRecord({ ...props }));
  }

  static rehydrate(props: PaymentRecordProps): PaymentRecord {
    return new PaymentRecord({ ...props });
  }

  get id(): PaymentRecordId {
    return this.props.id;
  }
  get amount(): Money {
    return this.props.amount;
  }

  snapshot(): PaymentRecordProps {
    return { ...this.props };
  }

  refunded(): Money {
    return Money.sum(
      this.props.refunds.map((r) => r.amount),
      this.props.amount.currency,
    );
  }

  /** Amount still counted as received: amount less refunds. */
  net(): Money {
    return this.props.amount.subtract(this.refunded());
  }

  status(): PaymentStatus {
    const refunded = this.refunded();
    if (refunded.isZero()) return 'recorded';
    return refunded.equals(this.props.amount) ? 'refunded' : 'partially_refunded';
  }

  /** Change handed back for a cash tender. */
  change(): Money {
    return this.props.tendered === null
      ? Money.zero(this.props.amount.currency)
      : this.props.tendered.subtract(this.props.amount);
  }

  /** Records a refund once per refund id (a redelivered webhook changes nothing). */
  applyRefund(entry: RefundEntry): Result<{ applied: boolean }, DomainError> {
    if (this.props.refunds.some((r) => r.refundId === entry.refundId)) return ok({ applied: false });
    if (!entry.amount.isPositive()) return err(SalesErrors.AmountInvalid());
    if (entry.amount.greaterThan(this.net())) return err(SalesErrors.RefundExceedsPayment());
    this.props = { ...this.props, refunds: [...this.props.refunds, entry] };
    return ok({ applied: true });
  }

  /** What is left of an advance to allocate. */
  unallocated(): Money {
    return this.net().subtract(this.props.allocated);
  }

  allocate(amount: Money): Result<void, DomainError> {
    if (this.props.kind !== 'advance') return err(SalesErrors.PaymentNotFound({ reason: 'not an advance' }));
    if (!amount.isPositive()) return err(SalesErrors.AmountInvalid());
    if (amount.greaterThan(this.unallocated())) {
      return err(SalesErrors.AdvanceExceeded({ unallocated: this.unallocated().toJSON() }));
    }
    this.props = { ...this.props, allocated: this.props.allocated.add(amount) };
    return ok();
  }

  reassignCustomer(customerId: CustomerId): void {
    this.props = { ...this.props, customerId };
  }
}
