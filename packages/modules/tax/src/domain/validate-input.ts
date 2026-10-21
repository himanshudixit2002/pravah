import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { TaxErrors } from './errors';
import { isValidRateBasisPoints } from './rates';
import { isIndianStateCode, isPlaceOfSupplyCode } from './state-codes';
import { type TaxInput, type TaxLineInput } from './tax-types';

/**
 * Checks every regime shares: known state codes, unique line ids, one currency, non-negative amounts and
 * quantities, rates within 0..100%. Regime-specific rules (slabs, cess eligibility) live in the calculator.
 */
export function validateTaxInput(input: TaxInput): Result<void, DomainError> {
  if (!isIndianStateCode(input.supplierStateCode)) {
    return err(
      TaxErrors.InvalidStateCode({ field: 'supplierStateCode', code: input.supplierStateCode }),
    );
  }
  if (!isPlaceOfSupplyCode(input.placeOfSupplyStateCode)) {
    return err(
      TaxErrors.InvalidStateCode({
        field: 'placeOfSupplyStateCode',
        code: input.placeOfSupplyStateCode,
      }),
    );
  }
  const seen = new Set<string>();
  const currency = input.lines[0]?.taxableAmountOrPrice.currency;
  for (const line of input.lines) {
    if (seen.has(line.lineId)) return err(TaxErrors.DuplicateLine({ lineId: line.lineId }));
    seen.add(line.lineId);
    const lineCheck = validateLine(line, currency?.code ?? null);
    if (!lineCheck.ok) return lineCheck;
  }
  return ok();
}

function validateLine(line: TaxLineInput, currencyCode: string | null): Result<void, DomainError> {
  const amount = line.taxableAmountOrPrice;
  if (currencyCode !== null && amount.currency.code !== currencyCode) {
    return err(
      TaxErrors.CurrencyMismatch({
        lineId: line.lineId,
        expected: currencyCode,
        got: amount.currency.code,
      }),
    );
  }
  if (amount.isNegative())
    return err(TaxErrors.NegativeAmount({ lineId: line.lineId, field: 'amount' }));
  if (line.quantity.isNegative()) {
    return err(TaxErrors.NegativeAmount({ lineId: line.lineId, field: 'quantity' }));
  }
  if (!isValidRateBasisPoints(line.rateBasisPoints)) {
    return err(TaxErrors.InvalidRate({ lineId: line.lineId, field: 'rateBasisPoints' }));
  }
  if (!isValidRateBasisPoints(line.cessBasisPoints)) {
    return err(TaxErrors.InvalidRate({ lineId: line.lineId, field: 'cessBasisPoints' }));
  }
  if (line.cessPerUnit !== undefined) {
    if (line.cessPerUnit.currency.code !== amount.currency.code) {
      return err(
        TaxErrors.CurrencyMismatch({
          lineId: line.lineId,
          expected: amount.currency.code,
          got: line.cessPerUnit.currency.code,
        }),
      );
    }
    if (line.cessPerUnit.isNegative()) {
      return err(TaxErrors.NegativeAmount({ lineId: line.lineId, field: 'cessPerUnit' }));
    }
  }
  return ok();
}
