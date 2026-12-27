import { UNIT_CODES } from '@pravah/kernel';
import { z } from 'zod';
import { PAYMENT_METHODS } from '../domain/payment-record';
import { SUPPLY_TYPES, TAX_HEADS } from '../domain/line';

export const UuidSchema = z.uuid();
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
export const IsoDateSchema = z.iso.date();
export const VersionSchema = z.number().int().positive();
export const StateCodeSchema = z.string().regex(/^\d{2}$/, 'two-digit GST state code');
export const HsnSacSchema = z.string().regex(/^\d{4,8}$/, '4 to 8 digits');
/** Client-chosen retry key: the same key never performs the same mutation twice. */
export const IdempotencyKeySchema = z.string().trim().min(8).max(100);
export const PaymentMethodSchema = z.enum(PAYMENT_METHODS);
export const SupplyTypeSchema = z.enum(SUPPLY_TYPES);
export const TaxHeadSchema = z.enum(TAX_HEADS);
export const CurrencySchema = z.string().regex(/^[A-Z]{3}$/);
export const BasisPointsSchema = z.number().int().min(0).max(10_000);

/** Money in contracts: minor units as an integer string plus the ISO code (CONVENTIONS §5). */
export const MoneyDtoSchema = z.object({
  amount: z.string().regex(/^-?\d{1,18}$/, 'minor units as an integer string'),
  currency: CurrencySchema,
});
export type MoneyDto = z.infer<typeof MoneyDtoSchema>;

export const PositiveMoneySchema = MoneyDtoSchema.refine((m) => BigInt(m.amount) > 0n, {
  message: 'must be greater than zero',
});
export const NonNegativeMoneySchema = MoneyDtoSchema.refine((m) => BigInt(m.amount) >= 0n, {
  message: 'cannot be negative',
});

/** Quantities travel as decimal strings with at most three decimals ("1.5" kg). */
export const QuantityDtoSchema = z.object({
  value: z.string().regex(/^\d{1,9}(\.\d{1,3})?$/, 'up to three decimals'),
  unit: z.enum(UNIT_CODES),
});
export type QuantityDto = z.infer<typeof QuantityDtoSchema>;

export const DiscountSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('percent'), basisPoints: BasisPointsSchema }),
  z.object({ kind: z.literal('flat'), amount: NonNegativeMoneySchema }),
]);
export type DiscountDto = z.infer<typeof DiscountSchema>;

export const TaxComponentDtoSchema = z.object({
  taxType: TaxHeadSchema,
  rateBasisPoints: z.string(),
  ratePercent: z.string(),
  amount: MoneyDtoSchema,
});

export const BreakupRowDtoSchema = z.object({
  taxType: TaxHeadSchema,
  rateBasisPoints: z.string(),
  ratePercent: z.string(),
  taxableAmount: MoneyDtoSchema,
  taxAmount: MoneyDtoSchema,
});

export const AddressDtoSchema = z.object({
  line1: z.string().max(200),
  line2: z.string().max(200).nullable(),
  city: z.string().max(100),
  stateCode: z.string().max(2).nullable(),
  pincode: z.string().max(20).nullable(),
  country: z.string().length(2),
});

export const CustomerSnapshotDtoSchema = z.object({
  name: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  gstin: z.string().nullable(),
  address: AddressDtoSchema.nullable(),
});

export const PageInputSchema = z.object({
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z.string().max(500).nullable().optional(),
});

export function pageDtoSchema<S extends z.ZodType>(item: S) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}
