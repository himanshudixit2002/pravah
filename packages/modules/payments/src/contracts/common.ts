import { PaymentFlowSchema, PaymentMethodSchema, PaymentReferenceTypeSchema } from '@pravah/events';
import { z } from 'zod';
import {
  COLLECTION_MODES,
  GATEWAY_ACCOUNT_STATUSES,
  GATEWAY_PROVIDERS,
  GATEWAY_SUBSCRIPTION_STATUSES,
  IDEMPOTENCY_KEY_PATTERN,
  MAX_CALLER_NOTES,
  MAX_NOTE_LENGTH,
  MISMATCH_KINDS,
  NOTE_KEY_PATTERN,
  PAYMENT_LINK_STATUSES,
  PAYMENT_STATUSES,
  RECONCILIATION_RUN_STATUSES,
  REFUND_STATUSES,
  TRANSFER_STATUSES,
  WEBHOOK_EVENT_STATUSES,
} from '../domain/constants';
import { WEBHOOK_OUTCOMES } from '../domain/webhook-event';

/** Money crosses process boundaries as minor units in a string plus an ISO code (CONVENTIONS 5). */
export const MoneyDtoSchema = z.object({
  amount: z.string().regex(/^-?\d+$/, 'minor units as an integer string'),
  currency: z.string().regex(/^[A-Z]{3}$/, 'ISO 4217 code'),
});
export type MoneyDto = z.infer<typeof MoneyDtoSchema>;

/** An amount someone asks to collect or refund: positive minor units. */
export const AmountInputSchema = z.object({
  amount: z.string().regex(/^[1-9]\d{0,15}$/, 'positive minor units as an integer string'),
  currency: z.string().regex(/^[A-Z]{3}$/, 'ISO 4217 code'),
});
export type AmountInput = z.infer<typeof AmountInputSchema>;

export { PaymentFlowSchema, PaymentMethodSchema, PaymentReferenceTypeSchema };
export const GatewayProviderSchema = z.enum(GATEWAY_PROVIDERS);
export const CollectionModeSchema = z.enum(COLLECTION_MODES);
export const PaymentStatusSchema = z.enum(PAYMENT_STATUSES);
export const RefundStatusSchema = z.enum(REFUND_STATUSES);
export const GatewayAccountStatusSchema = z.enum(GATEWAY_ACCOUNT_STATUSES);
export const PaymentLinkStatusSchema = z.enum(PAYMENT_LINK_STATUSES);
export const TransferStatusSchema = z.enum(TRANSFER_STATUSES);
export const GatewaySubscriptionStatusSchema = z.enum(GATEWAY_SUBSCRIPTION_STATUSES);
export const WebhookEventStatusSchema = z.enum(WEBHOOK_EVENT_STATUSES);
export const WebhookOutcomeSchema = z.enum(WEBHOOK_OUTCOMES);
export const MismatchKindSchema = z.enum(MISMATCH_KINDS);
export const ReconciliationRunStatusSchema = z.enum(RECONCILIATION_RUN_STATUSES);

export const IdempotencyKeySchema = z
  .string()
  .regex(IDEMPOTENCY_KEY_PATTERN, '8-128 letters, digits, dots, dashes, colons or underscores');

export const NotesSchema = z
  .record(z.string().regex(NOTE_KEY_PATTERN), z.string().max(MAX_NOTE_LENGTH))
  .refine((notes) => Object.keys(notes).length <= MAX_CALLER_NOTES, {
    message: `at most ${MAX_CALLER_NOTES} keys`,
  });

export const PageInputSchema = z.object({
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z.string().min(1).max(500).nullable().optional(),
});

export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
export const RunDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');

export function pageDtoSchema<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}
