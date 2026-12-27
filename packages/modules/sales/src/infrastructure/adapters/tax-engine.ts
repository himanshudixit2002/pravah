import { IndianGstCalculator, type TaxCalculator } from '@pravah/tax';
import { ok, type DomainError, type Result } from '@pravah/kernel';
import { type TaxEngine } from '../../domain/ports';
import { type TaxComputation, type TaxRequest } from '../../domain/tax-computation';

/**
 * `TaxEngine` over the tax module's `TaxCalculator` (India: `IndianGstCalculator`). The tax module
 * owns every rate, split and rounding rule; sales only maps shapes, so the breakup on an invoice is
 * exactly the one the GST ledger and accounting consume.
 */
export class TaxCalculatorEngine implements TaxEngine {
  constructor(private readonly calculator: TaxCalculator = new IndianGstCalculator()) {}

  compute(request: TaxRequest): Result<TaxComputation, DomainError> {
    const result = this.calculator.calculate({
      supplierStateCode: request.supplierStateCode,
      placeOfSupplyStateCode: request.placeOfSupplyStateCode,
      isComposition: request.isComposition,
      reverseCharge: request.reverseCharge,
      rounding: request.rounding,
      roundTotal: request.roundTotal,
      lines: request.lines.map((l) => ({
        lineId: l.lineId,
        taxableAmountOrPrice: l.amount,
        quantity: l.quantity,
        rateBasisPoints: l.rateBasisPoints,
        cessBasisPoints: l.cessBasisPoints,
        isInclusive: l.isInclusive,
        supplyType: l.supplyType,
        hsnSac: l.hsnSac ?? undefined,
      })),
    });
    if (!result.ok) return result;
    const r = result.value;
    return ok({
      documentKind: r.documentKind,
      isInterState: r.isInterState,
      lines: r.lines.map((l) => ({
        lineId: l.lineId,
        taxable: l.taxableAmount,
        taxes: l.taxes.map((t) => ({
          taxType: t.taxType,
          rateBasisPoints: t.rateBasisPoints,
          ratePercent: t.ratePercent,
          amount: t.amount,
        })),
        tax: l.taxAmount,
        total: l.total,
      })),
      breakup: r.breakup.map((b) => ({
        taxType: b.taxType,
        rateBasisPoints: b.rateBasisPoints,
        ratePercent: b.ratePercent,
        taxable: b.taxableAmount,
        tax: b.taxAmount,
      })),
      taxableTotal: r.taxableTotal,
      taxTotal: r.taxTotal,
      roundOff: r.roundOff,
      grandTotal: r.grandTotal,
      amountInWords: r.totalInWords,
    });
  }
}
