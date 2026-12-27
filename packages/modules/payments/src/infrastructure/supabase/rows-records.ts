import { asId, Money } from '@pravah/kernel';
import { z } from 'zod';
import {
  COLLECTION_MODES,
  GATEWAY_ACCOUNT_STATUSES,
  GATEWAY_PROVIDERS,
  GATEWAY_SUBSCRIPTION_STATUSES,
  MISMATCH_KINDS,
  PAYMENT_LINK_STATUSES,
  RECONCILIATION_RUN_STATUSES,
  TRANSFER_STATUSES,
  WEBHOOK_EVENT_STATUSES,
} from '../../domain/constants';
import { type GatewayAccount } from '../../domain/gateway-account';
import { type GatewaySubscription } from '../../domain/gateway-subscription';
import { type PaymentLink } from '../../domain/payment-link';
import {
  type LedgerEntry,
  type ReconciliationMismatch,
  type ReconciliationRun,
} from '../../domain/reconciliation';
import { type Settlement } from '../../domain/settlement';
import { type Transfer } from '../../domain/transfer';
import { type WebhookEventRecord, type WebhookOutcome } from '../../domain/webhook-event';
import { MinorSchema, TimestampSchema } from './rows-payments';

const NullableTimestamp = TimestampSchema.nullable();
const Provider = z.enum(GATEWAY_PROVIDERS);

export const LinkRowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  invoice_id: z.uuid(),
  payment_id: z.uuid(),
  provider: Provider,
  gateway_link_id: z.string(),
  short_url: z.string(),
  amount_minor: MinorSchema,
  currency: z.string().length(3),
  status: z.enum(PAYMENT_LINK_STATUSES),
  expires_at: NullableTimestamp,
  paid_at: NullableTimestamp,
  cancelled_at: NullableTimestamp,
  created_at: TimestampSchema,
});

export function toLink(row: z.infer<typeof LinkRowSchema>): PaymentLink {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    invoiceId: asId(row.invoice_id),
    paymentId: asId(row.payment_id),
    provider: row.provider,
    gatewayLinkId: row.gateway_link_id,
    shortUrl: row.short_url,
    amount: Money.of(row.amount_minor, row.currency),
    status: row.status,
    expiresAt: row.expires_at,
    paidAt: row.paid_at,
    cancelledAt: row.cancelled_at,
    createdAt: row.created_at,
  };
}

export const AccountRowSchema = z.object({
  organization_id: z.uuid(),
  provider: Provider,
  mode: z.enum(COLLECTION_MODES),
  status: z.enum(GATEWAY_ACCOUNT_STATUSES),
  linked_account_id: z.string().nullable(),
  credentials_ref: z.string().nullable(),
  bank_details_masked: z
    .object({ ifsc: z.string(), accountLast4: z.string(), beneficiaryName: z.string() })
    .nullable(),
  upi_vpa: z.string().nullable(),
  payee_name: z.string().nullable(),
  rejection_reason: z.string().nullable(),
  activated_at: NullableTimestamp,
  version: z.number().int().min(1),
  updated_at: TimestampSchema,
});

export function toAccount(row: z.infer<typeof AccountRowSchema>): GatewayAccount {
  return {
    organizationId: asId(row.organization_id),
    provider: row.provider,
    mode: row.mode,
    status: row.status,
    linkedAccountId: row.linked_account_id,
    credentialsRef: row.credentials_ref,
    bankDetailsMasked: row.bank_details_masked,
    upiVpa: row.upi_vpa,
    payeeName: row.payee_name,
    rejectionReason: row.rejection_reason,
    activatedAt: row.activated_at,
    version: row.version,
    updatedAt: row.updated_at,
  };
}

export const TransferRowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  payment_id: z.uuid(),
  provider: Provider,
  linked_account_id: z.string(),
  gateway_transfer_id: z.string().nullable(),
  amount_minor: MinorSchema,
  platform_fee_minor: MinorSchema,
  currency: z.string().length(3),
  status: z.enum(TRANSFER_STATUSES),
  processed_at: NullableTimestamp,
  failure_reason: z.string().nullable(),
  created_at: TimestampSchema,
});

export function toTransfer(row: z.infer<typeof TransferRowSchema>): Transfer {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    paymentId: asId(row.payment_id),
    provider: row.provider,
    linkedAccountId: row.linked_account_id,
    gatewayTransferId: row.gateway_transfer_id,
    amount: Money.of(row.amount_minor, row.currency),
    platformFee: Money.of(row.platform_fee_minor, row.currency),
    status: row.status,
    processedAt: row.processed_at,
    failureReason: row.failure_reason,
    createdAt: row.created_at,
  };
}

export const SubscriptionRowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  billing_subscription_id: z.uuid(),
  provider: Provider,
  gateway_subscription_id: z.string(),
  gateway_plan_id: z.string(),
  amount_minor: MinorSchema,
  currency: z.string().length(3),
  status: z.enum(GATEWAY_SUBSCRIPTION_STATUSES),
  short_url: z.string().nullable(),
  current_start: NullableTimestamp,
  current_end: NullableTimestamp,
  cancelled_at: NullableTimestamp,
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});

export function toSubscription(row: z.infer<typeof SubscriptionRowSchema>): GatewaySubscription {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    billingSubscriptionId: asId(row.billing_subscription_id),
    provider: row.provider,
    gatewaySubscriptionId: row.gateway_subscription_id,
    gatewayPlanId: row.gateway_plan_id,
    amount: Money.of(row.amount_minor, row.currency),
    status: row.status,
    shortUrl: row.short_url,
    currentStart: row.current_start,
    currentEnd: row.current_end,
    cancelledAt: row.cancelled_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const EventRowSchema = z.object({
  id: z.uuid(),
  provider: Provider,
  provider_event_id: z.string(),
  event_type: z.string(),
  payload: z.unknown(),
  signature_valid: z.boolean(),
  status: z.enum(WEBHOOK_EVENT_STATUSES),
  attempts: z.number().int().min(0),
  organization_id: z.uuid().nullable(),
  payment_id: z.uuid().nullable(),
  received_at: TimestampSchema,
  processed_at: NullableTimestamp,
  processing_error: z.string().nullable(),
});

export function toEventRecord(row: z.infer<typeof EventRowSchema>): WebhookEventRecord {
  return {
    id: asId(row.id),
    provider: row.provider,
    providerEventId: row.provider_event_id,
    eventType: row.event_type,
    payload: row.payload,
    signatureValid: row.signature_valid,
    status: row.status,
    attempts: row.attempts,
    organizationId: row.organization_id === null ? null : asId(row.organization_id),
    paymentId: row.payment_id === null ? null : asId(row.payment_id),
    receivedAt: row.received_at,
    processedAt: row.processed_at,
    processingError: row.processing_error,
  };
}

export const OutcomeSchema = z
  .object({
    status: z.enum(['processed', 'duplicate', 'parked', 'ignored', 'rejected']),
    eventId: z.uuid(),
    paymentId: z.uuid().nullable(),
    errorCode: z.string().nullable(),
  })
  .transform((o): WebhookOutcome => ({
    status: o.status,
    eventId: asId(o.eventId),
    paymentId: o.paymentId === null ? null : asId(o.paymentId),
    errorCode: o.errorCode,
  }));

export const RunRowSchema = z.object({
  id: z.uuid(),
  run_date: z.string(),
  provider: Provider,
  status: z.enum(RECONCILIATION_RUN_STATUSES),
  gateway_count: z.number().int(),
  ledger_count: z.number().int(),
  gateway_total_minor: MinorSchema,
  ledger_total_minor: MinorSchema,
  currency: z.string().length(3),
  mismatches: z.number().int(),
  error: z.string().nullable(),
  started_at: TimestampSchema,
  finished_at: NullableTimestamp,
});

export function toRun(row: z.infer<typeof RunRowSchema>): ReconciliationRun {
  return {
    id: asId(row.id),
    runDate: row.run_date.slice(0, 10),
    provider: row.provider,
    status: row.status,
    gatewayCount: row.gateway_count,
    ledgerCount: row.ledger_count,
    gatewayTotal: Money.of(row.gateway_total_minor, row.currency),
    ledgerTotal: Money.of(row.ledger_total_minor, row.currency),
    mismatchCount: row.mismatches,
    error: row.error,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

export const MismatchRowSchema = z.object({
  id: z.uuid(),
  run_id: z.uuid(),
  organization_id: z.uuid().nullable(),
  kind: z.enum(MISMATCH_KINDS),
  gateway_payment_id: z.string().nullable(),
  payment_id: z.uuid().nullable(),
  gateway_amount_minor: MinorSchema.nullable(),
  ledger_amount_minor: MinorSchema.nullable(),
  currency: z.string().length(3),
  details: z.record(z.string(), z.string()),
  created_at: TimestampSchema,
});

export function toMismatch(row: z.infer<typeof MismatchRowSchema>): ReconciliationMismatch {
  const money = (minor: bigint | null) => (minor === null ? null : Money.of(minor, row.currency));
  return {
    id: asId(row.id),
    runId: asId(row.run_id),
    organizationId: row.organization_id === null ? null : asId(row.organization_id),
    kind: row.kind,
    gatewayPaymentId: row.gateway_payment_id,
    paymentId: row.payment_id === null ? null : asId(row.payment_id),
    gatewayAmount: money(row.gateway_amount_minor),
    ledgerAmount: money(row.ledger_amount_minor),
    details: row.details,
    createdAt: row.created_at,
  };
}

export const LedgerRowSchema = z.object({
  payment_id: z.uuid(),
  organization_id: z.uuid(),
  gateway_payment_id: z.string(),
  amount_minor: MinorSchema,
  currency: z.string().length(3),
  flow: z.enum(['platform_billing', 'business_collection']),
  reference_type: z.enum(['invoice', 'order', 'subscription', 'storefront_checkout']),
  captured_at: TimestampSchema,
  recorded_in_sales: z.boolean().nullable(),
});

export function toLedgerEntry(row: z.infer<typeof LedgerRowSchema>): LedgerEntry {
  return {
    paymentId: asId(row.payment_id),
    organizationId: asId(row.organization_id),
    gatewayPaymentId: row.gateway_payment_id,
    amount: Money.of(row.amount_minor, row.currency),
    flow: row.flow,
    referenceType: row.reference_type,
    capturedAt: row.captured_at,
    recordedInSales: row.recorded_in_sales,
  };
}

export const SettlementRowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid().nullable(),
  provider: Provider,
  provider_settlement_id: z.string(),
  amount_minor: MinorSchema,
  fees_minor: MinorSchema,
  tax_minor: MinorSchema,
  currency: z.string().length(3),
  status: z.string(),
  utr: z.string().nullable(),
  settled_at: TimestampSchema,
  gateway_payment_ids: z.array(z.string()),
});

export function toSettlement(row: z.infer<typeof SettlementRowSchema>): Settlement {
  return {
    id: asId(row.id),
    organizationId: row.organization_id === null ? null : asId(row.organization_id),
    provider: row.provider,
    providerSettlementId: row.provider_settlement_id,
    amount: Money.of(row.amount_minor, row.currency),
    fees: Money.of(row.fees_minor, row.currency),
    tax: Money.of(row.tax_minor, row.currency),
    status: row.status,
    utr: row.utr,
    settledAt: row.settled_at,
    gatewayPaymentIds: row.gateway_payment_ids,
  };
}
