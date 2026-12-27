import { z } from 'zod';
import { type PaymentMethod } from '../../domain/constants';

/**
 * Zod schemas for the Razorpay entities the adapter reads, in API responses and webhook payloads.
 * Only the fields we use are required; everything else passes through untouched.
 */

/** Razorpay sends empty notes as `[]` (a PHP quirk) and values as strings or numbers. */
export const RazorpayNotesSchema = z
  .union([
    z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
    z.array(z.unknown()),
  ])
  .optional()
  .transform((notes): Record<string, string> => {
    if (notes === undefined || Array.isArray(notes)) return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(notes)) {
      if (value !== null) out[key] = String(value);
    }
    return out;
  });

export const RazorpayPaymentSchema = z.object({
  id: z.string().min(1),
  amount: z.number().int().nonnegative(),
  currency: z.string().length(3),
  status: z.string(),
  order_id: z.string().nullable().optional(),
  method: z.string().nullable().optional(),
  amount_refunded: z.number().int().nonnegative().nullable().optional(),
  fee: z.number().int().nullable().optional(),
  tax: z.number().int().nullable().optional(),
  notes: RazorpayNotesSchema,
  error_description: z.string().nullable().optional(),
  error_reason: z.string().nullable().optional(),
  created_at: z.number().int(),
});
export type RazorpayPayment = z.infer<typeof RazorpayPaymentSchema>;

export const RazorpayRefundSchema = z.object({
  id: z.string().min(1),
  amount: z.number().int().positive(),
  currency: z.string().length(3),
  payment_id: z.string().min(1),
  status: z.string(),
  notes: RazorpayNotesSchema,
  created_at: z.number().int(),
});
export type RazorpayRefund = z.infer<typeof RazorpayRefundSchema>;

export const RazorpayOrderSchema = z.object({
  id: z.string().min(1),
  amount: z.number().int().positive(),
  currency: z.string().length(3),
  status: z.string(),
  receipt: z.string().nullable().optional(),
  notes: RazorpayNotesSchema,
});
export type RazorpayOrder = z.infer<typeof RazorpayOrderSchema>;

export const RazorpayPaymentLinkSchema = z.object({
  id: z.string().min(1),
  amount: z.number().int().positive(),
  currency: z.string().length(3),
  status: z.string(),
  short_url: z.string().nullable().optional(),
  expire_by: z.number().int().nullable().optional(),
  notes: RazorpayNotesSchema,
});
export type RazorpayPaymentLink = z.infer<typeof RazorpayPaymentLinkSchema>;

export const RazorpaySubscriptionSchema = z.object({
  id: z.string().min(1),
  plan_id: z.string().min(1),
  status: z.string(),
  short_url: z.string().nullable().optional(),
  current_start: z.number().int().nullable().optional(),
  current_end: z.number().int().nullable().optional(),
  notes: RazorpayNotesSchema,
});
export type RazorpaySubscription = z.infer<typeof RazorpaySubscriptionSchema>;

export const RazorpayTransferSchema = z.object({
  id: z.string().min(1),
  source: z.string().nullable().optional(),
  recipient: z.string().min(1),
  amount: z.number().int().positive(),
  currency: z.string().length(3),
  status: z.string().nullable().optional(),
  processed_at: z.number().int().nullable().optional(),
  notes: RazorpayNotesSchema,
  error: z
    .object({
      description: z.string().nullable().optional(),
      reason: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
});
export type RazorpayTransfer = z.infer<typeof RazorpayTransferSchema>;

export const RazorpaySettlementSchema = z.object({
  id: z.string().min(1),
  amount: z.number().int(),
  fees: z.number().int().nullable().optional(),
  tax: z.number().int().nullable().optional(),
  status: z.string(),
  utr: z.string().nullable().optional(),
  created_at: z.number().int(),
});
export type RazorpaySettlement = z.infer<typeof RazorpaySettlementSchema>;

export function collectionOf<T extends z.ZodType>(item: T) {
  return z.object({ count: z.number().int().optional(), items: z.array(item) });
}

/** Razorpay methods mapped onto the catalog's payment methods. */
export function toPaymentMethod(raw: string | null | undefined): PaymentMethod {
  switch (raw ?? '') {
    case 'upi':
      return 'upi';
    case 'card':
    case 'emi':
      return 'card';
    case 'netbanking':
      return 'netbanking';
    case 'wallet':
      return 'wallet';
    case 'bank_transfer':
    case 'nach':
      return 'bank_transfer';
    case 'cardless_emi':
    case 'paylater':
      return 'credit';
    default:
      return 'other';
  }
}

export function fromUnix(seconds: number): Date {
  return new Date(seconds * 1000);
}

export function toUnix(date: Date): number {
  return Math.floor(date.getTime() / 1000);
}
