import { z } from 'zod';
import { defineEvent } from '../envelope';
import { IsoDateTimeSchema, MoneySchema, PaymentMethodSchema, UuidSchema } from '../schemas';

export const PaymentFlowSchema = z.enum(['platform_billing', 'business_collection']);
export const PaymentReferenceTypeSchema = z.enum([
  'invoice',
  'order',
  'subscription',
  'storefront_checkout',
]);

export const PaymentCaptured = defineEvent(
  'PaymentCaptured',
  1,
  z.object({
    organizationId: UuidSchema,
    paymentId: UuidSchema,
    provider: z.string(),
    providerPaymentId: z.string(),
    flow: PaymentFlowSchema,
    referenceType: PaymentReferenceTypeSchema,
    referenceId: UuidSchema,
    customerId: UuidSchema.nullable(),
    amount: MoneySchema,
    fee: MoneySchema.nullable(),
    tax: MoneySchema.nullable(),
    method: PaymentMethodSchema,
    capturedAt: IsoDateTimeSchema,
  }),
);

export const PaymentRefunded = defineEvent(
  'PaymentRefunded',
  1,
  z.object({
    organizationId: UuidSchema,
    paymentId: UuidSchema,
    refundId: UuidSchema,
    providerRefundId: z.string().nullable(),
    flow: PaymentFlowSchema,
    referenceType: PaymentReferenceTypeSchema,
    referenceId: UuidSchema,
    customerId: UuidSchema.nullable(),
    amount: MoneySchema,
    isPartial: z.boolean(),
    reason: z.string(),
    refundedAt: IsoDateTimeSchema,
  }),
);

export const PaymentFailed = defineEvent(
  'PaymentFailed',
  1,
  z.object({
    organizationId: UuidSchema,
    paymentId: UuidSchema,
    flow: PaymentFlowSchema,
    referenceType: PaymentReferenceTypeSchema,
    referenceId: UuidSchema,
    reason: z.string(),
    failedAt: IsoDateTimeSchema,
  }),
);

export const paymentEvents = { PaymentCaptured, PaymentRefunded, PaymentFailed } as const;
