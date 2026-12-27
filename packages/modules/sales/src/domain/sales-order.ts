import {
  CommonErrors,
  err,
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { validateContent, type CommercialContent } from './commercial';
import { SalesErrors } from './errors';
import { type QuotationId, type SalesOrderId } from './ids';
import { defineStateMachine } from './state-machine';

export const SALES_ORDER_STATUSES = ['draft', 'confirmed', 'fulfilled', 'cancelled'] as const;
export type SalesOrderStatus = (typeof SALES_ORDER_STATUSES)[number];
export type SalesOrderEvent = 'confirm' | 'fulfil' | 'cancel';

/** draft → confirmed → fulfilled | cancelled (a draft can be cancelled too). */
export const salesOrderMachine = defineStateMachine<SalesOrderStatus, SalesOrderEvent>({
  draft: { confirm: 'confirmed', cancel: 'cancelled' },
  confirmed: { fulfil: 'fulfilled', cancel: 'cancelled' },
  fulfilled: {},
  cancelled: {},
});

export interface SalesOrderProps extends CommercialContent {
  readonly id: SalesOrderId;
  readonly organizationId: OrganizationId;
  readonly number: string | null;
  readonly fiscalYear: string | null;
  readonly status: SalesOrderStatus;
  readonly currency: string;
  readonly quotationId: QuotationId | null;
  readonly invoiceId: string | null;
  readonly confirmedAt: Date | null;
  readonly fulfilledAt: Date | null;
  readonly cancelledAt: Date | null;
  readonly cancelReason: string | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly createdBy: UserId | null;
}

export interface NewSalesOrder extends CommercialContent {
  readonly id: SalesOrderId;
  readonly organizationId: OrganizationId;
  readonly currency: string;
  readonly quotationId: QuotationId | null;
  readonly now: Date;
  readonly actorId: UserId | null;
}

/** A confirmed commitment to supply; invoiced when fulfilled. */
export class SalesOrder {
  private constructor(private props: SalesOrderProps) {}

  static create(input: NewSalesOrder): Result<SalesOrder, DomainError> {
    const valid = validateContent(input);
    if (!valid.ok) return valid;
    const { now, actorId, ...content } = input;
    return ok(
      new SalesOrder({
        ...content,
        number: null,
        fiscalYear: null,
        status: 'draft',
        invoiceId: null,
        confirmedAt: null,
        fulfilledAt: null,
        cancelledAt: null,
        cancelReason: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
        createdBy: actorId,
      }),
    );
  }

  static rehydrate(props: SalesOrderProps): SalesOrder {
    return new SalesOrder({ ...props });
  }

  get id(): SalesOrderId {
    return this.props.id;
  }
  get status(): SalesOrderStatus {
    return this.props.status;
  }
  get version(): number {
    return this.props.version;
  }

  snapshot(): SalesOrderProps {
    return { ...this.props };
  }

  confirm(number: string, fiscalYear: string, now: Date): Result<void, DomainError> {
    return this.move('confirm', now, { number, fiscalYear, confirmedAt: now });
  }

  /** Marks the order delivered/invoiced; `invoiceId` links the invoice it became, when any. */
  fulfil(invoiceId: string | null, now: Date): Result<void, DomainError> {
    if (invoiceId !== null && this.props.invoiceId !== null && this.props.invoiceId !== invoiceId) {
      return err(SalesErrors.AlreadyConverted({ invoiceId: this.props.invoiceId }));
    }
    return this.move('fulfil', now, { fulfilledAt: now, invoiceId: invoiceId ?? this.props.invoiceId });
  }

  cancel(reason: string, now: Date): Result<void, DomainError> {
    const text = reason.trim();
    if (text.length < 3) return err(CommonErrors.ValidationFailed({ field: 'reason' }));
    return this.move('cancel', now, { cancelledAt: now, cancelReason: text });
  }

  private move(event: SalesOrderEvent, now: Date, patch: Partial<SalesOrderProps>): Result<void, DomainError> {
    const next = salesOrderMachine.transition(this.props.status, event);
    if (!next.ok) return next;
    this.props = { ...this.props, ...patch, status: next.value, updatedAt: now };
    return ok();
  }
}
