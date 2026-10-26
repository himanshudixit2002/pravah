import { Money, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { sumMoney } from './amounts';
import { PurchasingErrors } from './errors';

/** Tax heads of a breakup row (the events catalog's `TaxTypeSchema`). */
export const TAX_TYPES = ['CGST', 'SGST', 'IGST', 'CESS', 'VAT', 'NONE'] as const;
export type TaxType = (typeof TAX_TYPES)[number];

/** One row of a document's tax breakup: a (head, rate) group across its lines. */
export interface TaxBreakupEntry {
  readonly taxType: TaxType;
  /** The head's own rate in whole basis points (CGST at 9% is 900). */
  readonly rateBasisPoints: bigint;
  readonly taxableAmount: Money;
  readonly taxAmount: Money;
}

export interface TaxedAmounts {
  readonly taxableAmount: Money;
  readonly taxAmount: Money;
}

/**
 * Where the tax of a purchase document comes from (computed by the tax module's calculator). The
 * state codes are known whenever tax applies; an untaxed document may lack them.
 */
export interface TaxContext {
  /** The vendor's GST state; the business's own state when the vendor has none. */
  readonly supplierStateCode: string | null;
  /** The business's GST state (the recipient's location for goods and most services). */
  readonly placeOfSupplyStateCode: string | null;
  /** False for composition, unregistered and overseas vendors: their bills carry no GST. */
  readonly chargesGst: boolean;
  /** Tax is computed but the business pays it to the government, not to the vendor. */
  readonly reverseCharge: boolean;
}

export interface DocumentTotals {
  readonly subtotal: Money;
  readonly taxTotal: Money;
  readonly total: Money;
  /** What the vendor is owed: the total, or only the taxable value under reverse charge. */
  readonly amountPayable: Money;
}

/**
 * Totals of a purchase document. No rupee round-off: accounting credits payables with exactly
 * `subtotal + taxTotal` (or `subtotal` under reverse charge), so the journal always balances.
 */
export function documentTotals(
  lines: readonly TaxedAmounts[],
  currency: string,
  reverseCharge: boolean,
): DocumentTotals {
  const subtotal = sumMoney(
    lines.map((l) => l.taxableAmount),
    currency,
  );
  const taxTotal = sumMoney(
    lines.map((l) => l.taxAmount),
    currency,
  );
  const total = subtotal.add(taxTotal);
  return { subtotal, taxTotal, total, amountPayable: reverseCharge ? subtotal : total };
}

/** What a part of a document (a debit note, a payment) takes off the payable. */
export function payableShare(amounts: TaxedAmounts, reverseCharge: boolean): Money {
  return reverseCharge ? amounts.taxableAmount : amounts.taxableAmount.add(amounts.taxAmount);
}

/**
 * The invariants every consumer relies on: one currency, no negative amounts, the breakup adds up
 * to the lines' tax, and the totals are what `documentTotals` says. The SQL functions check the
 * same sums before they store a document.
 */
export function checkTaxConsistency(
  lines: readonly TaxedAmounts[],
  breakup: readonly TaxBreakupEntry[],
  totals: DocumentTotals,
  reverseCharge: boolean,
): Result<void, DomainError> {
  const currency = totals.total.currency.code;
  const all = [
    ...lines.flatMap((l) => [l.taxableAmount, l.taxAmount]),
    ...breakup.flatMap((b) => [b.taxableAmount, b.taxAmount]),
  ];
  if (all.some((m) => m.currency.code !== currency))
    return err(PurchasingErrors.CurrencyMismatch({ currency }));
  if (all.some((m) => m.isNegative()))
    return err(PurchasingErrors.TotalsMismatch({ reason: 'negative amount' }));
  const expected = documentTotals(lines, currency, reverseCharge);
  const breakupTax = sumMoney(
    breakup.map((b) => b.taxAmount),
    currency,
  );
  const consistent =
    expected.subtotal.equals(totals.subtotal) &&
    expected.taxTotal.equals(totals.taxTotal) &&
    expected.total.equals(totals.total) &&
    expected.amountPayable.equals(totals.amountPayable) &&
    (breakup.length === 0 ? totals.taxTotal.isZero() : breakupTax.equals(totals.taxTotal));
  return consistent ? ok() : err(PurchasingErrors.TotalsMismatch());
}

/** Whether the calculator has anything to compute: a registered vendor or reverse charge. */
export function taxApplies(context: TaxContext): boolean {
  return context.chargesGst || context.reverseCharge;
}

export function zeroTotals(currency: string): DocumentTotals {
  const zero = Money.zero(currency);
  return { subtotal: zero, taxTotal: zero, total: zero, amountPayable: zero };
}
