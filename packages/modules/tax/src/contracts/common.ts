import { Currency, Money, Quantity, isUnitCode, type UnitCode } from '@pravah/kernel';
import { z } from 'zod';
import { SUPPLY_CATEGORIES } from '../domain/gst-ledger';
import { ROUNDING_POLICIES, SUPPLY_TYPES, TAX_LOCALES, TAX_TYPES } from '../domain/tax-types';

/**
 * Money crosses process boundaries as minor units in a string plus an ISO code (CONVENTIONS 5). The
 * code must be a registered currency: `Money` throws on an unknown one, and a bad request is a
 * validation failure, not a crash.
 */
export const MoneyDtoSchema = z.object({
  amount: z.string().regex(/^-?\d+$/, 'minor units as an integer string'),
  currency: z
    .string()
    .length(3)
    .refine((code) => Currency.isKnown(code), 'unknown currency'),
});
export type MoneyDto = z.infer<typeof MoneyDtoSchema>;

export const QuantityDtoSchema = z.object({
  scaled: z.string().regex(/^-?\d+$/, 'value times 1000 as an integer string'),
  unit: z.string().min(1).max(16),
});
export type QuantityDto = z.infer<typeof QuantityDtoSchema>;

/** Rates travel as whole basis points: 18% is 1800. */
export const BasisPointsSchema = z.number().int().min(0).max(10_000);
export const TaxTypeSchema = z.enum(TAX_TYPES);
export const SupplyTypeSchema = z.enum(SUPPLY_TYPES);
export const SupplyCategorySchema = z.enum(SUPPLY_CATEGORIES);
export const RoundingPolicySchema = z.enum(ROUNDING_POLICIES);
export const TaxLocaleSchema = z.enum(TAX_LOCALES);
export const StateCodeSchema = z.string().regex(/^\d{2}$/, 'two-digit GST state code');
export const HsnCodeSchema = z
  .string()
  .transform((s) => s.replace(/\s+/g, ''))
  .pipe(z.string().regex(/^\d{2,8}$/, 'HSN/SAC codes are 2 to 8 digits'));
export const PeriodSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'period must be YYYY-MM');
export const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD');
export const CountryCodeSchema = z
  .string()
  .length(2)
  .transform((s) => s.toUpperCase());

export function moneyToDto(money: Money): MoneyDto {
  return money.toJSON();
}

export function moneyFromDto(dto: MoneyDto): Money {
  return Money.fromJSON(dto);
}

export function quantityToDto(quantity: Quantity): QuantityDto {
  return quantity.toJSON();
}

/** Unknown units become the generic `unit`; the calculator only needs the scaled value. */
export function quantityFromDto(dto: QuantityDto): Quantity {
  const unit: UnitCode = isUnitCode(dto.unit) ? dto.unit : 'unit';
  return Quantity.fromScaled(dto.scaled, unit);
}
