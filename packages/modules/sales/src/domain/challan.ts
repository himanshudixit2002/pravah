import {
  CommonErrors,
  err,
  ok,
  type BranchId,
  type CustomerId,
  type DomainError,
  type Money,
  type OrganizationId,
  type Quantity,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type CustomerSnapshot } from './customer-snapshot';
import { type IsoDate } from './dates';
import { SalesErrors } from './errors';
import { type ChallanId } from './ids';
import { LINE_LIMITS } from './line';
import { defineStateMachine } from './state-machine';

export const CHALLAN_STATUSES = ['issued', 'delivered', 'cancelled'] as const;
export type ChallanStatus = (typeof CHALLAN_STATUSES)[number];
export type ChallanEvent = 'deliver' | 'cancel';

/** Why goods move without an invoice (CGST Rules, rule 55). */
export const CHALLAN_PURPOSES = [
  'supply_on_approval',
  'job_work',
  'delivery',
  'sales_return',
  'other',
] as const;
export type ChallanPurpose = (typeof CHALLAN_PURPOSES)[number];

/** A challan is numbered when it is created; then delivered or cancelled. */
export const challanMachine = defineStateMachine<ChallanStatus, ChallanEvent>({
  issued: { deliver: 'delivered', cancel: 'cancelled' },
  delivered: {},
  cancelled: {},
});

export interface ChallanLine {
  readonly id: string;
  readonly lineNo: number;
  readonly productId: string | null;
  readonly variantId: string | null;
  readonly description: string;
  readonly hsnSac: string | null;
  readonly quantity: Quantity;
  /** Declared value of the goods (e-way bills need it); null when not stated. */
  readonly value: Money | null;
}

export interface ChallanProps {
  readonly id: ChallanId;
  readonly organizationId: OrganizationId;
  readonly branchId: BranchId | null;
  readonly number: string | null;
  readonly fiscalYear: string | null;
  readonly status: ChallanStatus;
  readonly purpose: ChallanPurpose;
  readonly customerId: CustomerId | null;
  readonly customer: CustomerSnapshot | null;
  readonly sourceType: 'sales_order' | 'invoice' | null;
  readonly sourceId: string | null;
  readonly lines: readonly ChallanLine[];
  readonly notes: string | null;
  readonly issueDate: IsoDate | null;
  readonly deliveredAt: Date | null;
  readonly cancelledAt: Date | null;
  readonly cancelReason: string | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly createdBy: UserId | null;
}

export type NewChallan = Omit<
  ChallanProps,
  'number' | 'fiscalYear' | 'status' | 'issueDate' | 'deliveredAt' | 'cancelledAt' | 'cancelReason' | 'version' | 'updatedAt'
>;

/** A delivery challan: goods leave without an invoice (approval, job work, delivery first). */
export class DeliveryChallan {
  private constructor(private props: ChallanProps) {}

  static create(input: NewChallan): Result<DeliveryChallan, DomainError> {
    if (input.lines.length === 0) return err(SalesErrors.InvoiceEmpty());
    if (input.lines.length > LINE_LIMITS.maxLines) return err(SalesErrors.LineInvalid({ reason: 'too many lines' }));
    for (const line of input.lines) {
      if (line.description.trim().length === 0 || !line.quantity.isPositive()) {
        return err(SalesErrors.LineInvalid({ lineId: line.id }));
      }
      if (line.value?.isNegative()) {
        return err(SalesErrors.LineInvalid({ lineId: line.id, field: 'value' }));
      }
    }
    return ok(
      new DeliveryChallan({
        ...input,
        number: null,
        fiscalYear: null,
        status: 'issued',
        issueDate: null,
        deliveredAt: null,
        cancelledAt: null,
        cancelReason: null,
        version: 1,
        updatedAt: input.createdAt,
      }),
    );
  }

  static rehydrate(props: ChallanProps): DeliveryChallan {
    return new DeliveryChallan({ ...props });
  }

  get id(): ChallanId {
    return this.props.id;
  }
  get status(): ChallanStatus {
    return this.props.status;
  }

  snapshot(): ChallanProps {
    return { ...this.props };
  }

  assignNumber(number: string, fiscalYear: string, issueDate: IsoDate): void {
    this.props = { ...this.props, number, fiscalYear, issueDate };
  }

  markDelivered(now: Date): Result<void, DomainError> {
    return this.move('deliver', now, { deliveredAt: now });
  }

  cancel(reason: string, now: Date): Result<void, DomainError> {
    const text = reason.trim();
    if (text.length < 3) return err(CommonErrors.ValidationFailed({ field: 'reason' }));
    return this.move('cancel', now, { cancelledAt: now, cancelReason: text });
  }

  private move(event: ChallanEvent, now: Date, patch: Partial<ChallanProps>): Result<void, DomainError> {
    const next = challanMachine.transition(this.props.status, event);
    if (!next.ok) return next;
    this.props = { ...this.props, ...patch, status: next.value, updatedAt: now };
    return ok();
  }
}
