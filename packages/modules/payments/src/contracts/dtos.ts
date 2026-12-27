import { z } from 'zod';
import {
  CollectionModeSchema,
  GatewayAccountStatusSchema,
  GatewayProviderSchema,
  GatewaySubscriptionStatusSchema,
  IsoDateTimeSchema,
  MismatchKindSchema,
  MoneyDtoSchema,
  pageDtoSchema,
  PaymentFlowSchema,
  PaymentLinkStatusSchema,
  PaymentMethodSchema,
  PaymentReferenceTypeSchema,
  PaymentStatusSchema,
  ReconciliationRunStatusSchema,
  RefundStatusSchema,
  TransferStatusSchema,
  WebhookEventStatusSchema,
  WebhookOutcomeSchema,
} from './common';

export const RefundDtoSchema = z.object({
  id: z.uuid(),
  paymentId: z.uuid(),
  gatewayRefundId: z.string().nullable(),
  amount: MoneyDtoSchema,
  status: RefundStatusSchema,
  reason: z.string(),
  failureReason: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
  processedAt: IsoDateTimeSchema.nullable(),
});
export type RefundDto = z.infer<typeof RefundDtoSchema>;

export const PaymentDtoSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  flow: PaymentFlowSchema,
  referenceType: PaymentReferenceTypeSchema,
  referenceId: z.uuid(),
  customerId: z.uuid().nullable(),
  provider: GatewayProviderSchema,
  collectionMode: CollectionModeSchema.nullable(),
  gatewayOrderId: z.string().nullable(),
  gatewayPaymentId: z.string().nullable(),
  status: PaymentStatusSchema,
  amount: MoneyDtoSchema,
  refunded: MoneyDtoSchema,
  refundable: MoneyDtoSchema,
  fee: MoneyDtoSchema.nullable(),
  tax: MoneyDtoSchema.nullable(),
  method: PaymentMethodSchema.nullable(),
  description: z.string().nullable(),
  failureReason: z.string().nullable(),
  capturedAt: IsoDateTimeSchema.nullable(),
  failedAt: IsoDateTimeSchema.nullable(),
  refunds: z.array(RefundDtoSchema),
  version: z.number().int().min(1),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type PaymentDto = z.infer<typeof PaymentDtoSchema>;

export const PaymentPageDtoSchema = pageDtoSchema(PaymentDtoSchema);
export type PaymentPageDto = z.infer<typeof PaymentPageDtoSchema>;

export const RefundResultDtoSchema = z.object({
  payment: PaymentDtoSchema,
  refund: RefundDtoSchema,
});
export type RefundResultDto = z.infer<typeof RefundResultDtoSchema>;

/** What Razorpay Checkout (web) and the native SDK (mobile) open; public data only. */
export const CheckoutDescriptorDtoSchema = z.object({
  provider: GatewayProviderSchema,
  keyId: z.string(),
  orderId: z.string(),
  amount: MoneyDtoSchema,
  currency: z.string().length(3),
  name: z.string(),
  description: z.string(),
  prefill: z.object({
    name: z.string().nullable(),
    email: z.string().nullable(),
    contact: z.string().nullable(),
  }),
  notes: z.record(z.string(), z.string()),
  themeColor: z.string(),
});
export type CheckoutDescriptorDto = z.infer<typeof CheckoutDescriptorDtoSchema>;

export const PaymentOrderDtoSchema = z.object({
  payment: PaymentDtoSchema,
  checkout: CheckoutDescriptorDtoSchema,
  created: z.boolean(),
});
export type PaymentOrderDto = z.infer<typeof PaymentOrderDtoSchema>;

export const PaymentLinkDtoSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  invoiceId: z.uuid(),
  paymentId: z.uuid(),
  provider: GatewayProviderSchema,
  gatewayLinkId: z.string(),
  shortUrl: z.string(),
  amount: MoneyDtoSchema,
  status: PaymentLinkStatusSchema,
  expiresAt: IsoDateTimeSchema.nullable(),
  paidAt: IsoDateTimeSchema.nullable(),
  cancelledAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type PaymentLinkDto = z.infer<typeof PaymentLinkDtoSchema>;

export const PaymentLinkResultDtoSchema = z.object({
  link: PaymentLinkDtoSchema,
  created: z.boolean(),
});
export type PaymentLinkResultDto = z.infer<typeof PaymentLinkResultDtoSchema>;

export const UpiQrDtoSchema = z.object({
  intent: z.string(),
  payeeVpa: z.string(),
  payeeName: z.string(),
  amount: MoneyDtoSchema.nullable(),
});
export type UpiQrDto = z.infer<typeof UpiQrDtoSchema>;

export const WebhookResultDtoSchema = z.object({
  status: WebhookOutcomeSchema,
  httpStatus: z.number().int(),
  eventId: z.uuid().nullable(),
  paymentId: z.uuid().nullable(),
  errorCode: z.string().nullable(),
});
export type WebhookResultDto = z.infer<typeof WebhookResultDtoSchema>;

export const SimulationResultDtoSchema = z.object({
  webhook: WebhookResultDtoSchema,
  payment: PaymentDtoSchema,
});
export type SimulationResultDto = z.infer<typeof SimulationResultDtoSchema>;

export const WebhookEventDtoSchema = z.object({
  id: z.uuid(),
  provider: GatewayProviderSchema,
  providerEventId: z.string(),
  eventType: z.string(),
  payload: z.unknown(),
  signatureValid: z.boolean(),
  status: WebhookEventStatusSchema,
  attempts: z.number().int().min(0),
  organizationId: z.uuid().nullable(),
  paymentId: z.uuid().nullable(),
  receivedAt: IsoDateTimeSchema,
  processedAt: IsoDateTimeSchema.nullable(),
  processingError: z.string().nullable(),
});
export type WebhookEventDto = z.infer<typeof WebhookEventDtoSchema>;

export const WebhookEventPageDtoSchema = pageDtoSchema(WebhookEventDtoSchema);
export type WebhookEventPageDto = z.infer<typeof WebhookEventPageDtoSchema>;

export const GatewayAccountDtoSchema = z.object({
  organizationId: z.uuid(),
  provider: GatewayProviderSchema,
  mode: CollectionModeSchema,
  status: GatewayAccountStatusSchema,
  linkedAccountId: z.string().nullable(),
  connected: z.boolean(),
  bankDetails: z
    .object({ ifsc: z.string(), accountLast4: z.string(), beneficiaryName: z.string() })
    .nullable(),
  upiVpa: z.string().nullable(),
  payeeName: z.string().nullable(),
  rejectionReason: z.string().nullable(),
  activatedAt: IsoDateTimeSchema.nullable(),
  version: z.number().int().min(1),
  updatedAt: IsoDateTimeSchema,
});
export type GatewayAccountDto = z.infer<typeof GatewayAccountDtoSchema>;

export const TransferDtoSchema = z.object({
  id: z.uuid(),
  paymentId: z.uuid(),
  linkedAccountId: z.string(),
  gatewayTransferId: z.string().nullable(),
  amount: MoneyDtoSchema,
  platformFee: MoneyDtoSchema,
  status: TransferStatusSchema,
  processedAt: IsoDateTimeSchema.nullable(),
  failureReason: z.string().nullable(),
});
export type TransferDto = z.infer<typeof TransferDtoSchema>;

export const AutopayDtoSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  billingSubscriptionId: z.uuid(),
  gatewaySubscriptionId: z.string(),
  amount: MoneyDtoSchema,
  status: GatewaySubscriptionStatusSchema,
  shortUrl: z.string().nullable(),
  currentEnd: IsoDateTimeSchema.nullable(),
  cancelledAt: IsoDateTimeSchema.nullable(),
});
export type AutopayDto = z.infer<typeof AutopayDtoSchema>;

export const ReconciliationRunDtoSchema = z.object({
  id: z.uuid(),
  runDate: z.string(),
  provider: GatewayProviderSchema,
  status: ReconciliationRunStatusSchema,
  gatewayCount: z.number().int(),
  ledgerCount: z.number().int(),
  gatewayTotal: MoneyDtoSchema,
  ledgerTotal: MoneyDtoSchema,
  mismatches: z.number().int(),
  error: z.string().nullable(),
  startedAt: IsoDateTimeSchema,
  finishedAt: IsoDateTimeSchema.nullable(),
});
export type ReconciliationRunDto = z.infer<typeof ReconciliationRunDtoSchema>;

export const ReconciliationRunPageDtoSchema = pageDtoSchema(ReconciliationRunDtoSchema);
export type ReconciliationRunPageDto = z.infer<typeof ReconciliationRunPageDtoSchema>;

export const MismatchDtoSchema = z.object({
  id: z.uuid(),
  runId: z.uuid(),
  organizationId: z.uuid().nullable(),
  kind: MismatchKindSchema,
  gatewayPaymentId: z.string().nullable(),
  paymentId: z.uuid().nullable(),
  gatewayAmount: MoneyDtoSchema.nullable(),
  ledgerAmount: MoneyDtoSchema.nullable(),
  details: z.record(z.string(), z.string()),
  createdAt: IsoDateTimeSchema,
});
export type MismatchDto = z.infer<typeof MismatchDtoSchema>;

export const MismatchPageDtoSchema = pageDtoSchema(MismatchDtoSchema);
export type MismatchPageDto = z.infer<typeof MismatchPageDtoSchema>;

export const SettlementDtoSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid().nullable(),
  provider: GatewayProviderSchema,
  providerSettlementId: z.string(),
  amount: MoneyDtoSchema,
  fees: MoneyDtoSchema,
  tax: MoneyDtoSchema,
  status: z.string(),
  utr: z.string().nullable(),
  settledAt: IsoDateTimeSchema,
  paymentCount: z.number().int().min(0),
});
export type SettlementDto = z.infer<typeof SettlementDtoSchema>;

export const SettlementPageDtoSchema = pageDtoSchema(SettlementDtoSchema);
export type SettlementPageDto = z.infer<typeof SettlementPageDtoSchema>;

export const ReconciliationResultDtoSchema = z.object({
  run: ReconciliationRunDtoSchema,
  settlementsSynced: z.number().int().min(0),
});
export type ReconciliationResultDto = z.infer<typeof ReconciliationResultDtoSchema>;

export const RetryParkedResultDtoSchema = z.object({
  attempted: z.number().int().min(0),
  processed: z.number().int().min(0),
  stillParked: z.number().int().min(0),
});
export type RetryParkedResultDto = z.infer<typeof RetryParkedResultDtoSchema>;
