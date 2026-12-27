import { type Clock, type Money } from '@pravah/kernel';
import { type PaymentMethod } from '../../domain/constants';
import {
  type GatewayPayment,
  type GatewayPaymentLink,
  type GatewayRefund,
  type GatewaySubscriptionInfo,
  type GatewayTransfer,
} from '../../domain/gateway';
import { type GatewayNotes } from '../../domain/notes';

export interface MockOrder {
  readonly id: string;
  readonly amount: Money;
  readonly receipt: string;
  readonly notes: GatewayNotes;
  status: 'created' | 'attempted' | 'paid';
  readonly createdAt: Date;
}

export interface MockPaymentRecord {
  payment: GatewayPayment;
  linkId: string | null;
  subscriptionId: string | null;
}

/**
 * Everything the mock gateway "knows", with one counter per object kind so ids are deterministic
 * (`order_mock_000001`, `pay_mock_000001`, ...): tests and demos can predict them.
 */
export class MockGatewayState {
  readonly orders = new Map<string, MockOrder>();
  readonly payments = new Map<string, MockPaymentRecord>();
  readonly refunds = new Map<string, GatewayRefund & { notes: GatewayNotes }>();
  readonly links = new Map<string, GatewayPaymentLink & { notes: GatewayNotes }>();
  readonly subscriptions = new Map<string, GatewaySubscriptionInfo & { notes: GatewayNotes }>();
  readonly transfers = new Map<string, GatewayTransfer & { notes: GatewayNotes }>();
  readonly linkedAccounts = new Map<string, { status: 'pending' | 'active' | 'rejected' }>();
  private readonly counters = new Map<string, number>();

  /**
   * `uniqueSuffix` replaces the counters where ids must not repeat across processes (the Supabase
   * wiring builds a module per request, so every fresh mock would restart at `_000001`).
   */
  constructor(
    readonly clock: Clock,
    private readonly uniqueSuffix: (() => string) | null = null,
  ) {}

  nextId(prefix: string): string {
    if (this.uniqueSuffix !== null) return `${prefix}_mock_${this.uniqueSuffix()}`;
    const next = (this.counters.get(prefix) ?? 0) + 1;
    this.counters.set(prefix, next);
    return `${prefix}_mock_${next.toString().padStart(6, '0')}`;
  }

  /** Records a new payment attempt on an order (what the payer's checkout would do). */
  addPayment(input: {
    readonly orderId: string | null;
    readonly amount: Money;
    readonly status: 'captured' | 'failed';
    readonly method: PaymentMethod;
    readonly fee: Money | null;
    readonly tax: Money | null;
    readonly notes: GatewayNotes;
    readonly linkId?: string | null;
    readonly subscriptionId?: string | null;
  }): GatewayPayment {
    const now = this.clock.now();
    const payment: GatewayPayment = {
      gatewayPaymentId: this.nextId('pay'),
      gatewayOrderId: input.orderId,
      amount: input.amount,
      status: input.status,
      method: input.method,
      fee: input.fee,
      tax: input.tax,
      refunded: input.amount.subtract(input.amount),
      notes: input.notes,
      failureReason: input.status === 'failed' ? 'Payment was declined by the bank' : null,
      createdAt: now,
      capturedAt: input.status === 'captured' ? now : null,
    };
    this.payments.set(payment.gatewayPaymentId, {
      payment,
      linkId: input.linkId ?? null,
      subscriptionId: input.subscriptionId ?? null,
    });
    return payment;
  }
}
