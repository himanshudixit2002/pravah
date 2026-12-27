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
import { type DeliveryAddress } from './address';
import { type DeliverySlot } from './delivery-slot';
import { OrderErrors } from './errors';
import {
  newFulfilment,
  type CourierDetails,
  type DeliveryOtpState,
  type Fulfilment,
  type ProofOfDelivery,
} from './fulfilment';
import { type OrderDraft } from './order-draft';
import { orderPlacedEvent, proofCapturedEvent, statusChangedEvent } from './order-events';
import { checkTransition } from './order-status';
import { EventCollector, type PendingEvent } from './pending-event';
import { type OrderTotals, type PricedLine } from './pricing';
import { type Actor } from './timeline';
import {
  type ActorKind,
  type InvoiceId,
  type OrderAction,
  type OrderId,
  type OrderLineId,
  type OrderStatus,
  type PaymentId,
  type PaymentMode,
  type PaymentStatus,
  type StockIssuer,
} from './types';

export interface OrderLine extends PricedLine {
  readonly id: OrderLineId;
  readonly lineNo: number;
}

/** When the order reached each status (`null` until it does). */
export interface OrderTimestamps {
  readonly placedAt: Date;
  readonly confirmedAt: Date | null;
  readonly packedAt: Date | null;
  readonly shippedAt: Date | null;
  readonly outForDeliveryAt: Date | null;
  readonly deliveredAt: Date | null;
  readonly cancelledAt: Date | null;
  readonly returnedAt: Date | null;
}

export interface OrderProps {
  readonly id: OrderId;
  readonly organizationId: OrganizationId;
  readonly branchId: BranchId | null;
  readonly number: string;
  readonly customerId: CustomerId;
  /** The platform user who placed the order: the customer-side RLS key. */
  readonly userId: UserId;
  readonly status: OrderStatus;
  readonly paymentMode: PaymentMode;
  readonly paymentStatus: PaymentStatus;
  readonly fulfilment: Fulfilment;
  readonly deliveryAddress: DeliveryAddress | null;
  readonly deliverySlot: DeliverySlot | null;
  readonly lines: readonly OrderLine[];
  readonly totals: OrderTotals;
  readonly currency: string;
  readonly refunded: Money;
  readonly invoiceId: InvoiceId | null;
  readonly paymentId: PaymentId | null;
  readonly stockIssuedBy: StockIssuer | null;
  readonly notes: string | null;
  readonly cancelReason: string | null;
  readonly cancelledBy: ActorKind | null;
  readonly returnWindowDays: number;
  readonly timestamps: OrderTimestamps;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface PlacementIdentity {
  readonly id: OrderId;
  readonly number: string;
  readonly customerId: CustomerId;
  readonly lineIds: readonly OrderLineId[];
  readonly placedAt: Date;
}

export interface CapturedPayment {
  readonly paymentId: PaymentId;
  readonly amount: Money;
  readonly capturedAt: Date;
}

/** Everything a repository needs to persist one status change (`orders_transition`). */
export interface StatusChange {
  readonly from: OrderStatus;
  readonly to: OrderStatus;
  readonly action: OrderAction;
  readonly actor: Actor;
  readonly at: Date;
  readonly note: string | null;
  readonly courier: CourierDetails | null;
  readonly assigneeUserId: UserId | null;
  readonly cancelReason: string | null;
  readonly paymentCollected: boolean;
  readonly payment: CapturedPayment | null;
}

type ChangeDetails = Partial<
  Pick<StatusChange, 'courier' | 'assigneeUserId' | 'cancelReason' | 'paymentCollected' | 'payment'>
>;

const TIMESTAMP_OF: Readonly<Partial<Record<OrderStatus, keyof OrderTimestamps>>> = {
  confirmed: 'confirmedAt',
  packed: 'packedAt',
  shipped: 'shippedAt',
  out_for_delivery: 'outForDeliveryAt',
  delivered: 'deliveredAt',
  cancelled: 'cancelledAt',
  returned: 'returnedAt',
};

/** Statuses in which proof of delivery (or an OTP) may be taken: the parcel is with the deliverer. */
export function proofWindow(method: Fulfilment['method']): readonly OrderStatus[] {
  return method === 'pickup' ? ['packed'] : ['shipped', 'out_for_delivery'];
}

/**
 * A storefront order: lines frozen from catalog snapshots, an explicit lifecycle
 * (`orderStatusMachine` + `checkTransition`), fulfilment, payment and invoice links. Methods return
 * the change to persist and collect the events the repository publishes with the write (ADR-0051).
 */
export class Order {
  private readonly events = new EventCollector();

  private constructor(private state: OrderProps) {}

  static place(draft: OrderDraft, identity: PlacementIdentity): Order {
    const at = identity.placedAt;
    if (identity.lineIds.length !== draft.lines.length) {
      throw new RangeError('Order.place needs exactly one line id per draft line');
    }
    const lines: OrderLine[] = [];
    draft.lines.forEach((line, index) => {
      const id = identity.lineIds[index];
      if (id === undefined)
        throw new RangeError('Order.place needs exactly one line id per draft line');
      lines.push({ ...line, id, lineNo: index + 1 });
    });
    const order = new Order({
      id: identity.id,
      organizationId: draft.organizationId,
      branchId: draft.branchId,
      number: identity.number,
      customerId: identity.customerId,
      userId: draft.userId,
      status: 'placed',
      paymentMode: draft.paymentMode,
      paymentStatus: 'unpaid',
      fulfilment: newFulfilment(draft.method),
      deliveryAddress: draft.deliveryAddress,
      deliverySlot: draft.deliverySlot,
      lines,
      totals: draft.totals,
      currency: draft.currency,
      refunded: Money.zero(draft.currency),
      invoiceId: null,
      paymentId: null,
      stockIssuedBy: null,
      notes: draft.notes,
      cancelReason: null,
      cancelledBy: null,
      returnWindowDays: draft.returnWindowDays,
      timestamps: {
        placedAt: at,
        confirmedAt: null,
        packedAt: null,
        shippedAt: null,
        outForDeliveryAt: null,
        deliveredAt: null,
        cancelledAt: null,
        returnedAt: null,
      },
      version: 1,
      createdAt: at,
      updatedAt: at,
    });
    order.events.record(orderPlacedEvent(order.state));
    order.events.record(statusChangedEvent(order.state, null, at, null));
    return order;
  }

  static rehydrate(props: OrderProps): Order {
    return new Order(props);
  }

  get props(): OrderProps {
    return this.state;
  }

  get id(): OrderId {
    return this.state.id;
  }

  get status(): OrderStatus {
    return this.state.status;
  }

  pullEvents(): PendingEvent[] {
    return this.events.pull();
  }

  /** Whether `action` is allowed now, without changing anything (e.g. before booking a courier). */
  check(action: OrderAction, actor: Actor): Result<OrderStatus, DomainError> {
    return checkTransition(this.transitionContext(actor), action);
  }

  confirm(actor: Actor, at: Date, note: string | null = null): Result<StatusChange, DomainError> {
    return this.move('confirm', actor, at, note);
  }

  /** The worker's path for online payments: record the capture and confirm in one change. */
  confirmWithPayment(payment: CapturedPayment, actor: Actor): Result<StatusChange, DomainError> {
    const before = this.state;
    const paid = this.recordPayment(payment);
    if (!paid.ok) return paid;
    const change = this.move('confirm', actor, payment.capturedAt, null, { payment });
    if (!change.ok) this.state = before;
    return change;
  }

  pack(actor: Actor, at: Date, note: string | null = null): Result<StatusChange, DomainError> {
    return this.move('pack', actor, at, note);
  }

  /** Hands a delivery order to a courier: the method becomes `courier`, tracking is stored. */
  ship(
    courier: CourierDetails,
    actor: Actor,
    at: Date,
    note: string | null = null,
  ): Result<StatusChange, DomainError> {
    return this.move('ship', actor, at, note, { courier });
  }

  /**
   * From packed: own staff head out (method becomes `own_delivery`, an assignee is required).
   * From shipped: the courier's out-for-delivery update (no assignee).
   */
  startDelivery(
    assigneeUserId: UserId | null,
    actor: Actor,
    at: Date,
    note: string | null = null,
  ): Result<StatusChange, DomainError> {
    if (this.state.status === 'packed' && assigneeUserId === null) {
      return err(OrderErrors.AssigneeRequired());
    }
    const assignee = this.state.status === 'packed' ? assigneeUserId : null;
    return this.move('start_delivery', actor, at, note, { assigneeUserId: assignee });
  }

  deliver(
    actor: Actor,
    at: Date,
    options: { readonly paymentCollected: boolean; readonly requireProof: boolean },
    note: string | null = null,
  ): Result<StatusChange, DomainError> {
    const f = this.state.fulfilment;
    if (options.requireProof && f.method === 'own_delivery' && f.proof === null) {
      return err(OrderErrors.ProofRequired());
    }
    const collects = options.paymentCollected && this.state.paymentMode !== 'pay_online';
    return this.move('deliver', actor, at, note, { paymentCollected: collects });
  }

  cancel(actor: Actor, reason: string, at: Date): Result<StatusChange, DomainError> {
    return this.move('cancel', actor, at, reason, { cancelReason: reason });
  }

  /** Completing a return moves a delivered order to `returned`. */
  markReturned(actor: Actor, at: Date, note: string | null): Result<StatusChange, DomainError> {
    return this.move('return', actor, at, note);
  }

  /** Records an online capture; repeating the same payment is a no-op, another one a conflict. */
  recordPayment(payment: CapturedPayment): Result<'recorded' | 'unchanged', DomainError> {
    if (this.state.paymentId === payment.paymentId) return ok('unchanged');
    if (this.state.paymentStatus !== 'unpaid') {
      return err(OrderErrors.AlreadyPaid({ paymentId: this.state.paymentId }));
    }
    this.state = { ...this.state, paymentStatus: 'paid', paymentId: payment.paymentId };
    return ok('recorded');
  }

  /** Adds a refund; the status becomes refunded once the paid total is back with the customer. */
  recordRefund(amount: Money): Result<void, DomainError> {
    if (this.state.paymentStatus === 'unpaid') return err(OrderErrors.NotPaid());
    const refunded = this.state.refunded.add(amount);
    const full = refunded.greaterThanOrEqual(this.state.totals.total);
    this.state = {
      ...this.state,
      refunded,
      paymentStatus: full ? 'refunded' : 'partially_refunded',
    };
    return ok();
  }

  /** Links the invoice raised for this order; the same id again changes nothing. */
  linkInvoice(
    invoiceId: InvoiceId,
    issuedStock: boolean,
  ): Result<'linked' | 'unchanged', DomainError> {
    if (this.state.invoiceId === invoiceId) return ok('unchanged');
    if (this.state.invoiceId !== null) {
      return err(OrderErrors.InvoiceMismatch({ invoiceId: this.state.invoiceId }));
    }
    const stockIssuedBy = this.state.stockIssuedBy ?? (issuedStock ? 'invoice' : null);
    this.state = { ...this.state, invoiceId, stockIssuedBy };
    return ok('linked');
  }

  /** The stock left with the delivery itself (no invoice had issued it). */
  markStockIssuedByOrder(): void {
    if (this.state.stockIssuedBy === null) this.state = { ...this.state, stockIssuedBy: 'order' };
  }

  checkProofWindow(): Result<void, DomainError> {
    const f = this.state.fulfilment;
    if (!proofWindow(f.method).includes(this.state.status)) {
      return err(OrderErrors.ProofNotAllowed({ status: this.state.status }));
    }
    if (f.proof !== null) return err(OrderErrors.ProofAlreadyCaptured());
    return ok();
  }

  captureProof(proof: ProofOfDelivery): Result<void, DomainError> {
    const allowed = this.checkProofWindow();
    if (!allowed.ok) return allowed;
    this.state = { ...this.state, fulfilment: { ...this.state.fulfilment, proof } };
    this.events.record(proofCapturedEvent(this.state, proof));
    return ok();
  }

  issueOtp(otp: DeliveryOtpState): Result<void, DomainError> {
    const allowed = this.checkProofWindow();
    if (!allowed.ok) return allowed;
    this.state = { ...this.state, fulfilment: { ...this.state.fulfilment, otp } };
    return ok();
  }

  /** The last moment a return may be requested, or null when returns do not apply. */
  returnDeadline(): Date | null {
    const delivered = this.state.timestamps.deliveredAt;
    if (delivered === null || this.state.returnWindowDays <= 0) return null;
    return new Date(delivered.getTime() + this.state.returnWindowDays * 86_400_000);
  }

  checkReturnable(now: Date): Result<void, DomainError> {
    if (this.state.status !== 'delivered') {
      return err(OrderErrors.ReturnNotAllowed({ status: this.state.status }));
    }
    const deadline = this.returnDeadline();
    if (deadline === null || now.getTime() > deadline.getTime()) {
      return err(OrderErrors.ReturnWindowClosed({ deadline: deadline?.toISOString() ?? null }));
    }
    return ok();
  }

  private transitionContext(actor: Actor) {
    return {
      status: this.state.status,
      method: this.state.fulfilment.method,
      paymentMode: this.state.paymentMode,
      paymentStatus: this.state.paymentStatus,
      actor: actor.kind,
    };
  }

  private move(
    action: OrderAction,
    actor: Actor,
    at: Date,
    note: string | null,
    details: ChangeDetails = {},
  ): Result<StatusChange, DomainError> {
    const from = this.state.status;
    const to = checkTransition(this.transitionContext(actor), action);
    if (!to.ok) return to;
    const change: StatusChange = {
      from,
      to: to.value,
      action,
      actor,
      at,
      note,
      courier: details.courier ?? null,
      assigneeUserId: details.assigneeUserId ?? null,
      cancelReason: details.cancelReason ?? null,
      paymentCollected: details.paymentCollected ?? false,
      payment: details.payment ?? null,
    };
    this.state = applyChange(this.state, change);
    this.events.record(statusChangedEvent(this.state, from, at, note));
    return ok(change);
  }
}

function applyChange(state: OrderProps, change: StatusChange): OrderProps {
  const key = TIMESTAMP_OF[change.to];
  const timestamps =
    key === undefined ? state.timestamps : { ...state.timestamps, [key]: change.at };
  let fulfilment = state.fulfilment;
  if (change.courier !== null) {
    fulfilment = { ...fulfilment, method: 'courier', ...change.courier, dispatchedAt: change.at };
  }
  if (change.assigneeUserId !== null) {
    fulfilment = {
      ...fulfilment,
      method: 'own_delivery',
      assigneeUserId: change.assigneeUserId,
      dispatchedAt: change.at,
    };
  }
  const collected = change.paymentCollected && state.paymentStatus === 'unpaid';
  return {
    ...state,
    status: change.to,
    timestamps,
    fulfilment,
    paymentStatus: collected ? 'paid' : state.paymentStatus,
    cancelReason: change.cancelReason ?? state.cancelReason,
    cancelledBy: change.to === 'cancelled' ? change.actor.kind : state.cancelledBy,
    updatedAt: change.at,
  };
}
