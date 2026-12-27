import { asId, Money } from '@pravah/kernel';
import { z } from 'zod';
import {
  COLLECTION_MODES,
  GATEWAY_PROVIDERS,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  REFUND_STATUSES,
  type PaymentFlow,
  type PaymentReferenceType,
} from '../../domain/constants';
import { Payment } from '../../domain/payment';
import { type RefundProps } from '../../domain/refund';

/** bigint columns arrive as JSON numbers from `to_jsonb`; strings are accepted for safety. */
export const MinorSchema = z
  .union([z.number().int(), z.string().regex(/^-?\d+$/)])
  .transform((v) => BigInt(v));
export const TimestampSchema = z.string().transform((v, ctx) => {
  const at = new Date(v);
  if (Number.isNaN(at.getTime())) {
    ctx.addIssue({ code: 'custom', message: `invalid timestamp ${v}` });
    return z.NEVER;
  }
  return at;
});
const NullableTimestamp = TimestampSchema.nullable();
const NullableMinor = MinorSchema.nullable();

export const RefundRowSchema = z.object({
  id: z.uuid(),
  payment_id: z.uuid(),
  organization_id: z.uuid(),
  gateway_refund_id: z.string().nullable(),
  amount_minor: MinorSchema,
  currency: z.string().length(3),
  status: z.enum(REFUND_STATUSES),
  reason: z.string(),
  idempotency_key: z.string().nullable(),
  failure_reason: z.string().nullable(),
  created_by: z.uuid().nullable(),
  created_at: TimestampSchema,
  processed_at: NullableTimestamp,
});
export type RefundRow = z.infer<typeof RefundRowSchema>;

export const PaymentRowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  flow: z.enum(['platform_billing', 'business_collection']),
  reference_type: z.enum(['invoice', 'order', 'subscription', 'storefront_checkout']),
  reference_id: z.uuid(),
  customer_id: z.uuid().nullable(),
  provider: z.enum(GATEWAY_PROVIDERS),
  collection_mode: z.enum(COLLECTION_MODES).nullable(),
  gateway_order_id: z.string().nullable(),
  gateway_payment_id: z.string().nullable(),
  status: z.enum(PAYMENT_STATUSES),
  amount_minor: MinorSchema,
  currency: z.string().length(3),
  fee_minor: NullableMinor,
  tax_minor: NullableMinor,
  method: z.string().nullable(),
  idempotency_key: z.string(),
  description: z.string().nullable(),
  metadata: z.record(z.string(), z.string()),
  authorized_at: NullableTimestamp,
  captured_at: NullableTimestamp,
  failed_at: NullableTimestamp,
  failure_reason: z.string().nullable(),
  version: z.number().int().min(1),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
  refunds: z.array(RefundRowSchema).default([]),
});
export type PaymentRow = z.infer<typeof PaymentRowSchema>;

export function toRefundProps(row: RefundRow): RefundProps {
  return {
    id: asId(row.id),
    paymentId: asId(row.payment_id),
    organizationId: asId(row.organization_id),
    gatewayRefundId: row.gateway_refund_id,
    amount: Money.of(row.amount_minor, row.currency),
    status: row.status,
    reason: row.reason,
    idempotencyKey: row.idempotency_key,
    failureReason: row.failure_reason,
    createdBy: row.created_by === null ? null : asId(row.created_by),
    createdAt: row.created_at,
    processedAt: row.processed_at,
  };
}

export function toPayment(row: PaymentRow): Payment {
  const money = (minor: bigint | null) => (minor === null ? null : Money.of(minor, row.currency));
  return Payment.rehydrate({
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    flow: row.flow satisfies PaymentFlow,
    referenceType: row.reference_type satisfies PaymentReferenceType,
    referenceId: row.reference_id,
    customerId: row.customer_id === null ? null : asId(row.customer_id),
    provider: row.provider,
    collectionMode: row.collection_mode,
    gatewayOrderId: row.gateway_order_id,
    gatewayPaymentId: row.gateway_payment_id,
    status: row.status,
    amount: Money.of(row.amount_minor, row.currency),
    fee: money(row.fee_minor),
    tax: money(row.tax_minor),
    method: PAYMENT_METHODS.find((m) => m === row.method) ?? null,
    idempotencyKey: row.idempotency_key,
    description: row.description,
    metadata: row.metadata,
    authorizedAt: row.authorized_at,
    capturedAt: row.captured_at,
    failedAt: row.failed_at,
    failureReason: row.failure_reason,
    refunds: row.refunds.map(toRefundProps),
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

/** `payments_create_order` / `payments_create_link`'s envelope. */
export const CreatedPaymentSchema = z.object({ created: z.boolean(), payment: PaymentRowSchema });

/** `payments_record_refund` / `payments_settle_refund`'s envelope. */
export const RefundWriteSchema = z.object({
  changed: z.boolean(),
  refundId: z.uuid(),
  payment: PaymentRowSchema,
});

export const PaymentListSchema = z.array(PaymentRowSchema);
