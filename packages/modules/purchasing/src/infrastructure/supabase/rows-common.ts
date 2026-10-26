import { Money, Quantity, isUnitCode, type UnitCode } from '@pravah/kernel';
import { z } from 'zod';
import { isoDate, type IsoDate } from '../../domain/dates';
import { TAX_TYPES, type DocumentTotals, type TaxBreakupEntry } from '../../domain/taxes';

/*
 * Rows arrive as PostgREST selects or as `to_jsonb(row)` from the SQL functions: both are the
 * snake_case row, bigint columns as JSON numbers (amounts are capped at 2^53 - 1) and timestamps as
 * ISO strings. Sort keys keep their raw string so keyset cursors repeat the exact value.
 */
export const Big = z
  .union([z.number().int(), z.string().regex(/^-?\d+$/)])
  .transform((v) => BigInt(v));
export const BigOrNull = Big.nullable();
export const Uuid = z.uuid();
export const Timestamp = z.string().min(10);
export const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const Unit = z.string().refine(isUnitCode, 'unknown unit');

export const instant = (raw: string): Date => new Date(raw);
export const instantOrNull = (raw: string | null): Date | null =>
  raw === null ? null : new Date(raw);
export const dateOrNull = (raw: string | null): IsoDate | null =>
  raw === null ? null : isoDate(raw);

export function money(minor: bigint, currency: string): Money {
  return Money.of(minor, currency);
}

export function quantity(scaled: bigint, unit: string): Quantity {
  return Quantity.fromScaled(scaled, unit as UnitCode);
}

export function quantityOrNull(scaled: bigint | null, unit: string | null): Quantity | null {
  return scaled === null ? null : quantity(scaled, unit ?? 'unit');
}

/** The stored breakup (the events catalog's shape, written by TypeScript). */
export const BreakupJson = z.array(
  z.object({
    taxType: z.enum(TAX_TYPES),
    rateBasisPoints: z.string().regex(/^\d+$/),
    taxableAmount: z.object({ amount: z.string().regex(/^\d+$/), currency: z.string().length(3) }),
    taxAmount: z.object({ amount: z.string().regex(/^\d+$/), currency: z.string().length(3) }),
  }),
);

export function toBreakup(rows: z.output<typeof BreakupJson>): TaxBreakupEntry[] {
  return rows.map((b) => ({
    taxType: b.taxType,
    rateBasisPoints: BigInt(b.rateBasisPoints),
    taxableAmount: Money.fromJSON(b.taxableAmount),
    taxAmount: Money.fromJSON(b.taxAmount),
  }));
}

export function breakupJson(entries: readonly TaxBreakupEntry[]) {
  return entries.map((e) => ({
    taxType: e.taxType,
    rateBasisPoints: e.rateBasisPoints.toString(),
    taxableAmount: e.taxableAmount.toJSON(),
    taxAmount: e.taxAmount.toJSON(),
  }));
}

export function totalsOf(
  subtotal: bigint,
  taxTotal: bigint,
  amountPayable: bigint,
  currency: string,
): DocumentTotals {
  return {
    subtotal: money(subtotal, currency),
    taxTotal: money(taxTotal, currency),
    total: money(subtotal + taxTotal, currency),
    amountPayable: money(amountPayable, currency),
  };
}

export const minor = (m: Money): string => m.amount.toString();
export const iso = (d: Date): string => d.toISOString();
export const isoOrNull = (d: Date | null): string | null => (d === null ? null : d.toISOString());
