/**
 * Webhook bodies in Razorpay's documented shape (field names, unix timestamps, paise amounts, `[]`
 * for empty notes), used by the parser tests, the contract suites and the end-to-end tests.
 */
export interface FixtureOptions {
  readonly paymentId?: string;
  readonly orderId?: string | null;
  readonly amount?: number;
  readonly notes?: Record<string, string> | readonly never[];
  readonly createdAt?: number;
}

const ACCOUNT = 'acc_BFQ7uQEaa7j2z7';
const CREATED_AT = 1_775_034_060; // 2026-04-01T09:01:00Z

function paymentEntity(status: string, options: FixtureOptions = {}) {
  return {
    id: options.paymentId ?? 'pay_29QQoUBi66xm2f',
    entity: 'payment',
    amount: options.amount ?? 118_000,
    currency: 'INR',
    status,
    order_id: options.orderId === undefined ? 'order_9A33XWu170gUtm' : options.orderId,
    invoice_id: null,
    international: false,
    method: 'upi',
    amount_refunded: 0,
    refund_status: null,
    captured: status === 'captured',
    description: 'Invoice INV/2026-27/0042',
    card_id: null,
    bank: null,
    wallet: null,
    vpa: 'gaurav.kumar@exampleupi',
    email: 'gaurav.kumar@example.com',
    contact: '+919876543210',
    notes: options.notes ?? [],
    fee: status === 'captured' ? 2_360 : null,
    tax: status === 'captured' ? 360 : null,
    error_code: status === 'failed' ? 'BAD_REQUEST_ERROR' : null,
    error_description: status === 'failed' ? 'Payment was declined by the bank' : null,
    error_reason: status === 'failed' ? 'payment_failed' : null,
    created_at: (options.createdAt ?? CREATED_AT) - 30,
  };
}

function envelope(event: string, payload: Record<string, unknown>, createdAt = CREATED_AT) {
  return {
    entity: 'event',
    account_id: ACCOUNT,
    event,
    contains: Object.keys(payload),
    payload: Object.fromEntries(Object.entries(payload).map(([k, v]) => [k, { entity: v }])),
    created_at: createdAt,
  };
}

export function paymentCapturedFixture(options: FixtureOptions = {}) {
  return envelope(
    'payment.captured',
    { payment: paymentEntity('captured', options) },
    options.createdAt,
  );
}

export function paymentFailedFixture(options: FixtureOptions = {}) {
  return envelope(
    'payment.failed',
    { payment: paymentEntity('failed', options) },
    options.createdAt,
  );
}

export function refundProcessedFixture(
  options: FixtureOptions & { readonly refundId?: string; readonly refundAmount?: number } = {},
) {
  return envelope(
    'refund.processed',
    {
      refund: {
        id: options.refundId ?? 'rfnd_FP8QHiV938haTz',
        entity: 'refund',
        amount: options.refundAmount ?? 50_000,
        currency: 'INR',
        payment_id: options.paymentId ?? 'pay_29QQoUBi66xm2f',
        notes: options.notes ?? { reason: 'Damaged item' },
        receipt: null,
        acquirer_data: { rrn: '477225403937' },
        created_at: CREATED_AT + 3_600,
        batch_id: null,
        status: 'processed',
        speed_processed: 'normal',
        speed_requested: 'normal',
      },
      payment: paymentEntity('captured', options),
    },
    CREATED_AT + 3_660,
  );
}

export function subscriptionChargedFixture(
  options: FixtureOptions & { readonly subscriptionId?: string } = {},
) {
  return envelope('subscription.charged', {
    subscription: {
      id: options.subscriptionId ?? 'sub_8RlLljfA4AnDVx',
      entity: 'subscription',
      plan_id: 'plan_8kihN0YqhnF8a7',
      customer_id: 'cust_8RlLlj8xvJrT7O',
      status: 'active',
      current_start: CREATED_AT,
      current_end: CREATED_AT + 30 * 86_400,
      ended_at: null,
      quantity: 1,
      notes: options.notes ?? [],
      charge_at: CREATED_AT + 30 * 86_400,
      start_at: CREATED_AT,
      end_at: CREATED_AT + 365 * 86_400,
      auth_attempts: 0,
      total_count: 12,
      paid_count: 1,
      customer_notify: true,
      created_at: CREATED_AT - 86_400,
      expire_by: null,
      short_url: null,
      has_scheduled_changes: false,
      change_scheduled_at: null,
      remaining_count: 11,
    },
    payment: paymentEntity('captured', { ...options, orderId: null, notes: [] }),
  });
}

export function subscriptionStatusFixture(
  event: 'subscription.halted' | 'subscription.pending' | 'subscription.cancelled',
  options: { readonly subscriptionId?: string; readonly notes?: Record<string, string> } = {},
) {
  const status = event.slice('subscription.'.length);
  return envelope(event, {
    subscription: {
      id: options.subscriptionId ?? 'sub_8RlLljfA4AnDVx',
      entity: 'subscription',
      plan_id: 'plan_8kihN0YqhnF8a7',
      status,
      notes: options.notes ?? [],
      current_start: CREATED_AT,
      current_end: CREATED_AT + 30 * 86_400,
    },
  });
}

export function transferProcessedFixture(
  options: {
    readonly transferId?: string;
    readonly paymentId?: string;
    readonly amount?: number;
    readonly notes?: Record<string, string>;
  } = {},
) {
  return envelope('transfer.processed', {
    transfer: {
      id: options.transferId ?? 'trf_E9utgtfGTcpcmm',
      entity: 'transfer',
      status: 'processed',
      source: options.paymentId ?? 'pay_29QQoUBi66xm2f',
      recipient: 'acc_CPRsN1LkFccllA',
      amount: options.amount ?? 115_640,
      currency: 'INR',
      amount_reversed: 0,
      notes: options.notes ?? [],
      fees: 0,
      tax: 0,
      on_hold: false,
      on_hold_until: null,
      recipient_settlement_id: null,
      created_at: CREATED_AT + 120,
      linked_account_notes: [],
      processed_at: CREATED_AT + 180,
      error: {
        code: null,
        description: null,
        reason: null,
        field: null,
        step: null,
        id: null,
        source: null,
        metadata: null,
      },
    },
  });
}

export function paymentLinkPaidFixture(
  options: FixtureOptions & { readonly linkId?: string } = {},
) {
  return envelope('payment_link.paid', {
    payment_link: {
      id: options.linkId ?? 'plink_ExjpAUN3gVHrPJ',
      amount: options.amount ?? 118_000,
      amount_paid: options.amount ?? 118_000,
      currency: 'INR',
      status: 'paid',
      short_url: 'https://rzp.io/i/nxrHnLJ',
      reference_id: 'link-ref',
      notes: options.notes ?? [],
    },
    order: {
      id: 'order_FVZ95jKPZnUnsJ',
      amount: options.amount ?? 118_000,
      currency: 'INR',
      status: 'paid',
    },
    payment: paymentEntity('captured', { ...options, orderId: 'order_FVZ95jKPZnUnsJ', notes: [] }),
  });
}
