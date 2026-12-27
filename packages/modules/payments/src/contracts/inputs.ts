import { z } from 'zod';
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_LINK_EXPIRY_DAYS,
  MAX_REASON_LENGTH,
} from '../domain/constants';
import {
  AmountInputSchema,
  GatewayProviderSchema,
  IdempotencyKeySchema,
  MismatchKindSchema,
  NotesSchema,
  PageInputSchema,
  PaymentFlowSchema,
  PaymentMethodSchema,
  PaymentReferenceTypeSchema,
  PaymentStatusSchema,
  RunDateSchema,
  WebhookEventStatusSchema,
} from './common';

export const CheckoutPrefillInputSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  email: z.email().optional(),
  contact: z
    .string()
    .regex(/^\+?\d{10,15}$/, 'phone digits with an optional +')
    .optional(),
});

/**
 * Server-side order creation. `amount` may be left out for invoices (the outstanding amount is
 * collected); orders and storefront checkouts must state it. `payer: 'customer'` is a signed-in
 * customer paying their own invoice.
 */
export const CreatePaymentOrderInputSchema = z.object({
  organizationId: z.uuid(),
  flow: PaymentFlowSchema,
  referenceType: PaymentReferenceTypeSchema,
  referenceId: z.uuid(),
  amount: AmountInputSchema.optional(),
  customerId: z.uuid().nullable().optional(),
  idempotencyKey: IdempotencyKeySchema,
  description: z.string().max(MAX_DESCRIPTION_LENGTH).optional(),
  prefill: CheckoutPrefillInputSchema.optional(),
  metadata: NotesSchema.optional(),
  payer: z.enum(['member', 'customer']).default('member'),
});
export type CreatePaymentOrderInput = z.input<typeof CreatePaymentOrderInputSchema>;

export const GetCheckoutDescriptorInputSchema = z.object({
  paymentId: z.uuid(),
  prefill: CheckoutPrefillInputSchema.optional(),
});
export type GetCheckoutDescriptorInput = z.input<typeof GetCheckoutDescriptorInputSchema>;

export const CreateInvoicePaymentLinkInputSchema = z.object({
  organizationId: z.uuid(),
  invoiceId: z.uuid(),
  amount: AmountInputSchema.optional(),
  idempotencyKey: IdempotencyKeySchema,
  expiresInDays: z.number().int().min(1).max(MAX_LINK_EXPIRY_DAYS).optional(),
  description: z.string().max(MAX_DESCRIPTION_LENGTH).optional(),
});
export type CreateInvoicePaymentLinkInput = z.input<typeof CreateInvoicePaymentLinkInputSchema>;

export const CancelPaymentLinkInputSchema = z.object({ linkId: z.uuid() });
export type CancelPaymentLinkInput = z.input<typeof CancelPaymentLinkInputSchema>;

export const ListPaymentLinksInputSchema = z.object({
  organizationId: z.uuid(),
  invoiceId: z.uuid(),
});
export type ListPaymentLinksInput = z.input<typeof ListPaymentLinksInputSchema>;

export const BuildUpiQrInputSchema = z.object({
  organizationId: z.uuid(),
  amount: AmountInputSchema.nullable().optional(),
  note: z.string().max(80).optional(),
  reference: z.string().max(35).optional(),
});
export type BuildUpiQrInput = z.input<typeof BuildUpiQrInputSchema>;

/** What a webhook endpoint hands over: the untouched body, the signature header and the event id. */
export const WebhookInputSchema = z.object({
  provider: GatewayProviderSchema,
  rawBody: z.string().min(2).max(1_000_000),
  signature: z.string().max(512).nullable(),
  eventId: z.string().min(1).max(200).nullable().optional(),
  /** Connected mode: the organization whose own account sent the webhook (from the endpoint path). */
  organizationId: z.uuid().nullable().optional(),
});
export type WebhookInput = z.input<typeof WebhookInputSchema>;

export const RefundInputSchema = z.object({
  paymentId: z.uuid(),
  amount: AmountInputSchema.optional(),
  reason: z.string().trim().min(1).max(MAX_REASON_LENGTH),
  idempotencyKey: IdempotencyKeySchema,
});
export type RefundInput = z.input<typeof RefundInputSchema>;

export const RunReconciliationInputSchema = z.object({
  runDate: RunDateSchema.optional(),
});
export type RunReconciliationInput = z.input<typeof RunReconciliationInputSchema>;

const BankAccountInputSchema = z.object({
  accountNumber: z.string().trim().min(9).max(24),
  ifsc: z.string().trim().min(11).max(11),
  beneficiaryName: z.string().trim().min(2).max(120),
});

const CollectionProfileFields = {
  upiVpa: z.string().trim().max(320).nullable().optional(),
  payeeName: z.string().trim().min(1).max(99).nullable().optional(),
};

/** Route: onboard a linked account. Connected (Pro): store the business's own keys in the vault. */
export const SetupCollectionsInputSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('route'),
    organizationId: z.uuid(),
    legalName: z.string().trim().min(2).max(200),
    email: z.email(),
    phone: z.string().regex(/^\+?\d{10,15}$/),
    businessType: z.string().trim().min(2).max(60),
    bankAccount: BankAccountInputSchema,
    ...CollectionProfileFields,
  }),
  z.object({
    mode: z.literal('connected'),
    organizationId: z.uuid(),
    keyId: z.string().trim().min(8).max(100),
    keySecret: z.string().trim().min(8).max(200),
    webhookSecret: z.string().trim().min(8).max(200),
    ...CollectionProfileFields,
  }),
]);
export type SetupCollectionsInput = z.input<typeof SetupCollectionsInputSchema>;
export type SetupCollectionsValues = z.output<typeof SetupCollectionsInputSchema>;

export const UpdateCollectionProfileInputSchema = z.object({
  organizationId: z.uuid(),
  expectedVersion: z.number().int().min(1),
  ...CollectionProfileFields,
});
export type UpdateCollectionProfileInput = z.input<typeof UpdateCollectionProfileInputSchema>;

export const OrganizationInputSchema = z.object({ organizationId: z.uuid() });
export type OrganizationInput = z.input<typeof OrganizationInputSchema>;

export const ListPaymentsInputSchema = PageInputSchema.extend({
  organizationId: z.uuid(),
  status: PaymentStatusSchema.optional(),
  flow: PaymentFlowSchema.optional(),
  referenceType: PaymentReferenceTypeSchema.optional(),
  referenceId: z.uuid().optional(),
  customerId: z.uuid().optional(),
});
export type ListPaymentsInput = z.input<typeof ListPaymentsInputSchema>;

export const ListMyPaymentsInputSchema = PageInputSchema;
export type ListMyPaymentsInput = z.input<typeof ListMyPaymentsInputSchema>;

export const GetPaymentInputSchema = z.object({ paymentId: z.uuid() });
export type GetPaymentInput = z.input<typeof GetPaymentInputSchema>;

export const ListMismatchesInputSchema = PageInputSchema.extend({
  runId: z.uuid().optional(),
  organizationId: z.uuid().optional(),
  kind: MismatchKindSchema.optional(),
});
export type ListMismatchesInput = z.input<typeof ListMismatchesInputSchema>;

export const ListReconciliationRunsInputSchema = PageInputSchema.extend({
  provider: GatewayProviderSchema.optional(),
});
export type ListReconciliationRunsInput = z.input<typeof ListReconciliationRunsInputSchema>;

export const ListWebhookEventsInputSchema = PageInputSchema.extend({
  provider: GatewayProviderSchema.optional(),
  status: WebhookEventStatusSchema.optional(),
  eventType: z.string().max(100).optional(),
});
export type ListWebhookEventsInput = z.input<typeof ListWebhookEventsInputSchema>;

export const ReplayWebhookEventInputSchema = z.object({ eventId: z.uuid() });
export type ReplayWebhookEventInput = z.input<typeof ReplayWebhookEventInputSchema>;

export const RetryParkedWebhooksInputSchema = z.object({
  limit: z.number().int().min(1).max(500).optional(),
});
export type RetryParkedWebhooksInput = z.input<typeof RetryParkedWebhooksInputSchema>;

export const SimulateMockPaymentInputSchema = z.object({
  paymentId: z.uuid(),
  outcome: z.enum(['captured', 'failed']),
  method: PaymentMethodSchema.default('upi'),
});
export type SimulateMockPaymentInput = z.input<typeof SimulateMockPaymentInputSchema>;

export const StartBillingAutopayInputSchema = z.object({
  organizationId: z.uuid(),
  billingSubscriptionId: z.uuid(),
  gatewayPlanId: z.string().trim().min(3).max(100),
  /** One cycle's charge (plan price with GST), as the gateway plan bills it. */
  amount: AmountInputSchema,
  totalCount: z.number().int().min(1).max(120),
});
export type StartBillingAutopayInput = z.input<typeof StartBillingAutopayInputSchema>;

export const CancelBillingAutopayInputSchema = z.object({
  organizationId: z.uuid(),
  atCycleEnd: z.boolean().default(true),
});
export type CancelBillingAutopayInput = z.input<typeof CancelBillingAutopayInputSchema>;

export const ListSettlementsInputSchema = PageInputSchema.extend({
  /** Null lists the platform account's settlements (platform admins only). */
  organizationId: z.uuid().nullable(),
});
export type ListSettlementsInput = z.input<typeof ListSettlementsInputSchema>;

export const CreateRouteTransferInputSchema = z.object({ paymentId: z.uuid() });
export type CreateRouteTransferInput = z.input<typeof CreateRouteTransferInputSchema>;
