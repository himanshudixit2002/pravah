import { z } from 'zod';

/** Shared payload building blocks. Money is always minor units as a string plus an ISO code. */
export const MoneySchema = z.object({
  amount: z.string().regex(/^-?\d+$/, 'minor units as an integer string'),
  currency: z.string().length(3),
});
export type MoneyJson = z.infer<typeof MoneySchema>;

export const QuantitySchema = z.object({
  scaled: z.string().regex(/^-?\d+$/),
  unit: z.string().min(1),
});

export const UuidSchema = z.uuid();
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
export const BasisPointsSchema = z.string().regex(/^-?\d+$/);

export const TaxTypeSchema = z.enum(['CGST', 'SGST', 'IGST', 'CESS', 'VAT', 'NONE']);
export const TaxBreakupLineSchema = z.object({
  taxType: TaxTypeSchema,
  rateBasisPoints: BasisPointsSchema,
  taxableAmount: MoneySchema,
  taxAmount: MoneySchema,
});

export const PaymentMethodSchema = z.enum([
  'cash',
  'upi',
  'card',
  'netbanking',
  'wallet',
  'bank_transfer',
  'cheque',
  'credit',
  'other',
]);
