import { MoneySchema, QuantitySchema, UuidSchema } from '@pravah/events';
import { Currency, Money, Quantity, isUnitCode } from '@pravah/kernel';
import { z } from 'zod';
import { type Locale, type Localized, pickLocalized } from '../../domain/locale';
import { type ParamsSchema } from '../../domain/templates';

/** Money in template params: minor units as a string plus a known ISO code. */
export const MoneyParamSchema = MoneySchema.refine((m) => Currency.isKnown(m.currency), {
  message: 'unknown currency',
});
export type MoneyParam = z.infer<typeof MoneyParamSchema>;

export const QuantityParamSchema = QuantitySchema.refine((q) => isUnitCode(q.unit), {
  message: 'unknown unit',
});
export type QuantityParam = z.infer<typeof QuantityParamSchema>;

export const NonEmptyString = z.string().trim().min(1).max(500);
export const IdParam = UuidSchema;

/** "₹500" / "₹1,200.50": symbol, Indian grouping, no trailing .00. */
export function formatMoney(money: MoneyParam, locale: Locale): string {
  return Money.fromJSON({ amount: money.amount, currency: money.currency }).format({
    locale,
    trimZeroFraction: true,
  });
}

/** "12 pcs". */
export function formatQuantity(quantity: QuantityParam): string {
  return isUnitCode(quantity.unit)
    ? Quantity.fromScaled(quantity.scaled, quantity.unit).toString()
    : `${quantity.scaled} ${quantity.unit}`;
}

/** Picks the string for a locale. Keeps template bodies readable: `t(locale, { 'en-IN': ..., 'hi-IN': ... })`. */
export function t(locale: Locale, strings: Localized<string>): string {
  return pickLocalized(strings, locale);
}

/** Types a Zod schema as the domain's `ParamsSchema` so `defineTemplate` infers the params type. */
export function params<S extends z.ZodType>(schema: S): ParamsSchema<z.output<S>> {
  return schema;
}
