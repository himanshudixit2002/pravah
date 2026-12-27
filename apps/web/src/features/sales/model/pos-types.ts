import { type MoneyJson } from '@pravah/kernel';
import { z } from 'zod';
import { DiscountSchema, IdempotencyKeySchema, MoneySchema, QuantitySchema } from './inputs';
import { type InvoiceView, type PaymentMethod, type PaymentView, PAYMENT_METHODS } from './types';

/**
 * The POS side of the sales module: checkout, the receipt and the cash drawer session. Mirrors
 * `PosCheckoutInput`, `PosReceiptDto` and `CashCloseDto` of the sales contracts.
 */
const Uuid = z.uuid();

export const TENDER_METHODS = ['cash', 'upi', 'card'] as const satisfies readonly PaymentMethod[];
export type TenderMethod = (typeof TENDER_METHODS)[number];

export const PosLineInputSchema = z.object({
  id: Uuid.optional(),
  variantId: Uuid,
  quantity: QuantitySchema,
  discount: DiscountSchema.nullable().optional(),
});

export const TenderInputSchema = z.object({
  method: z.enum(PAYMENT_METHODS),
  amount: MoneySchema.refine((m) => BigInt(m.amount) > 0n, 'AMOUNT_NOT_POSITIVE'),
  tendered: MoneySchema.nullable().optional(),
  reference: z.string().trim().max(100).nullable().optional(),
});

export const PosCheckoutInputSchema = z.object({
  invoiceId: Uuid.optional(),
  branchId: Uuid,
  cashSessionId: Uuid,
  customerId: Uuid.nullable().optional(),
  lines: z.array(PosLineInputSchema).min(1).max(200),
  billDiscount: DiscountSchema.nullable().optional(),
  codes: z.array(z.string().trim().min(3).max(40)).max(5),
  tenders: z.array(TenderInputSchema).max(10),
  idempotencyKey: IdempotencyKeySchema,
  notes: z.string().max(500).nullable().optional(),
});
export type PosCheckoutInput = z.input<typeof PosCheckoutInputSchema>;

export const OpenCashSessionInputSchema = z.object({
  branchId: Uuid,
  openingFloat: MoneySchema.refine((m) => BigInt(m.amount) >= 0n, 'AMOUNT_NEGATIVE'),
  notes: z.string().max(500).nullable().optional(),
});
export type OpenCashSessionInput = z.input<typeof OpenCashSessionInputSchema>;

export const CloseCashSessionInputSchema = z.object({
  sessionId: Uuid,
  counted: z
    .array(
      z.object({
        method: z.enum(PAYMENT_METHODS),
        amount: MoneySchema.refine((m) => BigInt(m.amount) >= 0n, 'AMOUNT_NEGATIVE'),
      }),
    )
    .max(10),
  notes: z.string().max(500).nullable().optional(),
  expectedVersion: z.number().int().positive(),
});
export type CloseCashSessionInput = z.input<typeof CloseCashSessionInputSchema>;

export interface MethodAmount {
  readonly method: PaymentMethod | 'credit';
  readonly amount: MoneyJson;
}

export interface CashSessionView {
  readonly id: string;
  readonly branchId: string;
  readonly status: 'open' | 'closed';
  readonly openingFloat: MoneyJson;
  readonly openedAt: string;
  readonly closedAt: string | null;
  readonly expected: readonly MethodAmount[];
  readonly counted: readonly MethodAmount[];
  readonly variance: readonly MethodAmount[];
  readonly varianceTotal: MoneyJson | null;
  readonly notes: string | null;
  readonly version: number;
}

export interface PosReceiptView {
  readonly invoice: InvoiceView;
  readonly payments: readonly PaymentView[];
  readonly change: MoneyJson;
  readonly outstanding: MoneyJson;
  readonly qr: { readonly token: string; readonly link: string };
}
