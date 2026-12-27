import { err, Money, ok, type CustomerId, type DomainError, type Result } from '@pravah/kernel';
import { type CollectionMode, type GatewayProvider, type PaymentMethod } from './constants';
import { PaymentErrors } from './errors';
import { type PaymentId } from './ids';
import { paymentCapturedEvent, paymentFailedEvent } from './payment-events';
import { type PaymentIntent } from './payment-intent';
import { type PaymentProps } from './payment-props';
import { isSettledStatus, paymentStateMachine, type PaymentEvent } from './payment-status';
import { type PendingEvent } from './pending-event';
import { refundableAmount, refundTotals, type RefundProps } from './refund';
import { requestRefund, settleRefund, type RefundRequest, type RefundSettlement } from './refunds';

export interface PaymentTransition {
  readonly payment: Payment;
  readonly events: readonly PendingEvent[];
  /** False for duplicates and stale events: nothing to persist, nothing to publish. */
  readonly changed: boolean;
  /** The refund a refund request created or a settlement touched. */
  readonly refund: RefundProps | null;
}

export interface AuthorizedFact {
  readonly gatewayPaymentId: string;
  readonly method: PaymentMethod;
  readonly at: Date;
}

export interface CapturedFact {
  readonly gatewayPaymentId: string;
  readonly amount: Money;
  readonly fee: Money | null;
  readonly tax: Money | null;
  readonly method: PaymentMethod;
  readonly at: Date;
}

export interface FailedFact {
  readonly gatewayPaymentId: string | null;
  readonly reason: string;
  readonly at: Date;
}

export interface NewPayment {
  readonly id: PaymentId;
  readonly intent: PaymentIntent;
  readonly provider: GatewayProvider;
  readonly collectionMode: CollectionMode | null;
  readonly gatewayOrderId: string | null;
  readonly at: Date;
}

/**
 * The payment aggregate: `created -> authorized -> captured | failed`, refunds, cancellation.
 * Every method is pure and returns the next state plus the events to publish. Webhooks are the only
 * source of status (ADR-0009): a client callback never moves a payment.
 */
export class Payment {
  private constructor(readonly props: PaymentProps) {}

  static rehydrate(props: PaymentProps): Payment {
    return new Payment(props);
  }

  static create(input: NewPayment): Payment {
    const { intent } = input;
    return new Payment({
      id: input.id,
      organizationId: intent.organizationId,
      flow: intent.flow,
      referenceType: intent.referenceType,
      referenceId: intent.referenceId,
      customerId: intent.customerId,
      provider: input.provider,
      collectionMode: intent.flow === 'platform_billing' ? null : input.collectionMode,
      gatewayOrderId: input.gatewayOrderId,
      gatewayPaymentId: null,
      status: 'created',
      amount: intent.amount,
      fee: null,
      tax: null,
      method: null,
      idempotencyKey: intent.idempotencyKey,
      description: intent.description,
      metadata: intent.metadata,
      authorizedAt: null,
      capturedAt: null,
      failedAt: null,
      failureReason: null,
      refunds: [],
      version: 1,
      createdAt: input.at,
      updatedAt: input.at,
    });
  }

  get id(): PaymentId {
    return this.props.id;
  }

  get status(): PaymentProps['status'] {
    return this.props.status;
  }

  /** Money returned so far (processed refunds only). */
  refunded(): Money {
    return refundTotals(this.props.refunds, this.props.amount.currency.code).processed;
  }

  /** What a new refund may still take: amount minus processed and pending refunds. */
  refundable(): Money {
    return this.props.status === 'captured'
      ? refundableAmount(this.props.amount, this.props.refunds)
      : Money.zero(this.props.amount.currency);
  }

  authorize(fact: AuthorizedFact): Result<PaymentTransition, DomainError> {
    const { status, gatewayPaymentId } = this.props;
    const sameAttempt = status === 'authorized' && gatewayPaymentId === fact.gatewayPaymentId;
    if (sameAttempt || !paymentStateMachine.canTransition(status, 'authorize')) {
      return ok(this.unchanged());
    }
    return ok(
      this.next('authorize', fact.at, {
        gatewayPaymentId: fact.gatewayPaymentId,
        method: fact.method,
        authorizedAt: fact.at,
      }),
    );
  }

  capture(fact: CapturedFact): Result<PaymentTransition, DomainError> {
    const { status, gatewayPaymentId, amount } = this.props;
    if (isSettledStatus(status)) {
      return gatewayPaymentId === fact.gatewayPaymentId
        ? ok(this.unchanged())
        : err(
            PaymentErrors.DoubleCapture({
              paymentId: this.id,
              captured: gatewayPaymentId,
              received: fact.gatewayPaymentId,
            }),
          );
    }
    if (!fact.amount.currency.equals(amount.currency) || !fact.amount.equals(amount)) {
      return err(
        PaymentErrors.AmountMismatch({
          paymentId: this.id,
          expected: amount.toJSON(),
          received: fact.amount.toJSON(),
        }),
      );
    }
    const step = this.next('capture', fact.at, {
      gatewayPaymentId: fact.gatewayPaymentId,
      fee: fact.fee,
      tax: fact.tax,
      method: fact.method,
      capturedAt: fact.at,
      failureReason: null,
    });
    const event = paymentCapturedEvent(step.payment.props);
    return ok({ ...step, events: event === null ? [] : [event] });
  }

  fail(fact: FailedFact): Result<PaymentTransition, DomainError> {
    const { status, gatewayPaymentId } = this.props;
    const attempt = fact.gatewayPaymentId;
    const duplicate = status === 'failed' && attempt !== null && attempt === gatewayPaymentId;
    // Another attempt failing while one is authorized does not undo the authorization.
    const otherAttempt =
      status === 'authorized' && attempt !== null && attempt !== gatewayPaymentId;
    if (duplicate || otherAttempt || !paymentStateMachine.canTransition(status, 'fail')) {
      return ok(this.unchanged());
    }
    const step = this.next('fail', fact.at, {
      gatewayPaymentId: attempt ?? gatewayPaymentId,
      failedAt: fact.at,
      failureReason: fact.reason,
    });
    return ok({ ...step, events: [paymentFailedEvent(step.payment.props)] });
  }

  /** Abandons an open order (expired or cancelled link). Settled or authorized payments stay. */
  cancel(at: Date): PaymentTransition {
    return paymentStateMachine.canTransition(this.props.status, 'cancel')
      ? this.next('cancel', at, {})
      : this.unchanged();
  }

  requestRefund(request: RefundRequest): Result<PaymentTransition, DomainError> {
    return requestRefund(this, request);
  }

  settleRefund(settlement: RefundSettlement): Result<PaymentTransition, DomainError> {
    return settleRefund(this, settlement);
  }

  /** `CustomerMerged`: payments of a retired duplicate move to the survivor (ADR-0075). */
  reassignCustomer(survivor: CustomerId, losers: readonly CustomerId[]): Payment {
    if (this.props.customerId === null || !losers.includes(this.props.customerId)) return this;
    return new Payment({ ...this.props, customerId: survivor, version: this.props.version + 1 });
  }

  /** Applies a status event plus field changes; callers checked the transition is allowed. */
  next(event: PaymentEvent, at: Date, changes: Partial<PaymentProps>): PaymentTransition {
    const status = paymentStateMachine.transition(this.props.status, event);
    if (!status.ok) {
      throw new Error(`payment ${this.id}: ${event} is not allowed from ${this.props.status}`);
    }
    return {
      payment: new Payment({
        ...this.props,
        ...changes,
        status: status.value,
        version: this.props.version + 1,
        updatedAt: at,
      }),
      events: [],
      changed: true,
      refund: null,
    };
  }

  /** A copy with other fields changed and the version bumped (refund bookkeeping). */
  with(changes: Partial<PaymentProps>, at: Date): Payment {
    return new Payment({
      ...this.props,
      ...changes,
      version: this.props.version + 1,
      updatedAt: at,
    });
  }

  unchanged(refund: RefundProps | null = null): PaymentTransition {
    return { payment: this, events: [], changed: false, refund };
  }
}
