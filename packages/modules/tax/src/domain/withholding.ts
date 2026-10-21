import { Money, ok, type DomainError, type Result } from '@pravah/kernel';
import { type WithholdingResult } from './tax-types';

/** What a withholding rule can look at: the document totals and who the parties are. */
export interface WithholdingInput {
  readonly taxableTotal: Money;
  readonly taxTotal: Money;
  readonly grandTotal: Money;
  readonly supplierStateCode: string;
  readonly placeOfSupplyStateCode: string;
  readonly reverseCharge: boolean;
}

/**
 * Port: TDS (deducted by the payer, sections 194C/194J/51 of the GST Act for government buyers) and TCS
 * (collected by the supplier, section 206C(1H) / 52 for e-commerce operators) on top of GST.
 * TODO(later-tds-tcs): real rules need the counterparty's PAN status, cumulative turnover and the section
 * thresholds; until then the no-op adapter keeps the shape in every result.
 */
export interface WithholdingCalculator {
  calculate(input: WithholdingInput): Result<WithholdingResult, DomainError>;
}

/** Default: nothing is deducted or collected. */
export class NoOpWithholdingCalculator implements WithholdingCalculator {
  calculate(input: WithholdingInput): Result<WithholdingResult, DomainError> {
    const currency = input.grandTotal.currency;
    return ok({ tds: Money.zero(currency), tcs: Money.zero(currency) });
  }
}
