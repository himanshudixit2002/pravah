import { Currency, Money, ok, type DomainError, type Result } from '@pravah/kernel';
import { amountInWords } from './amount-in-words';
import { type TaxCalculator } from './ports';
import { type TaxInput, type TaxLineResult, type TaxResult } from './tax-types';
import { validateTaxInput } from './validate-input';

/**
 * A regime that charges nothing: every line's price is its taxable value, the breakup is empty and the
 * total is still rounded to the major unit. The placeholder for countries without a registered regime
 * and the simplest implementation of the shared calculator contract.
 */
export class NoTaxCalculator implements TaxCalculator {
  constructor(readonly countryCode = 'XX') {}

  calculate(input: TaxInput): Result<TaxResult, DomainError> {
    const valid = validateTaxInput(input);
    if (!valid.ok) return valid;
    const currency = input.lines[0]?.taxableAmountOrPrice.currency ?? Currency.INR;
    const lines: TaxLineResult[] = input.lines.map((line) => ({
      lineId: line.lineId,
      supplyType: line.supplyType,
      hsnSac: line.hsnSac ?? null,
      quantity: line.quantity,
      taxableAmount: line.taxableAmountOrPrice,
      taxes: [],
      taxAmount: Money.zero(currency),
      total: line.taxableAmountOrPrice,
    }));
    const taxableTotal = Money.sum(
      lines.map((l) => l.taxableAmount),
      currency,
    );
    const grandTotal = input.roundTotal === false ? taxableTotal : taxableTotal.roundToMajor();
    const words = amountInWords(grandTotal, input.locale ?? 'en');
    if (!words.ok) return words;
    return ok({
      documentKind: 'tax_invoice',
      isInterState: input.supplierStateCode !== input.placeOfSupplyStateCode,
      reverseCharge: input.reverseCharge,
      lines,
      breakup: [],
      taxableTotal,
      taxTotal: Money.zero(currency),
      taxPayableByRecipient: Money.zero(currency),
      subtotal: taxableTotal,
      roundOff: grandTotal.subtract(taxableTotal),
      grandTotal,
      withholding: { tds: Money.zero(currency), tcs: Money.zero(currency) },
      totalInWords: words.value,
    });
  }
}
