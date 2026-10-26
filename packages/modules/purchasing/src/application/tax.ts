import {
  Money,
  err,
  ok,
  type AsyncResult,
  type DomainError,
  type OrganizationId,
  type Quantity,
  type Result,
} from '@pravah/kernel';
import { type TaxCalculator } from '@pravah/tax';
import { PurchasingErrors } from '../domain/errors';
import { type BusinessProfileSource } from '../domain/ports';
import { taxApplies, type TaxBreakupEntry, type TaxContext } from '../domain/taxes';
import { type SupplyType } from '../domain/types';
import { chargesGst, type VendorProps } from '../domain/vendor';

export interface TaxableLine {
  readonly lineId: string;
  /** The taxable value, or the tax-inclusive amount when `inclusive`. */
  readonly amount: Money;
  readonly quantity: Quantity;
  readonly rateBasisPoints: number;
  readonly cessBasisPoints: number;
  readonly supplyType: SupplyType;
  readonly inclusive?: boolean | undefined;
}

export interface TaxedLine {
  readonly lineId: string;
  readonly taxableAmount: Money;
  readonly taxAmount: Money;
}

export interface TaxComputation {
  readonly lines: readonly TaxedLine[];
  readonly breakup: readonly TaxBreakupEntry[];
}

/**
 * GST of purchase lines through the tax module's calculator: line rounding (a vendor's invoice taxes
 * each line), no rupee round-off (totals must equal the lines for accounting). A vendor that charges
 * no GST and no reverse charge means no tax at all, without asking the calculator.
 */
export function computeTaxes(
  calculator: TaxCalculator,
  context: TaxContext,
  lines: readonly TaxableLine[],
  currency: string,
): Result<TaxComputation, DomainError> {
  if (!taxApplies(context) || lines.length === 0) {
    return ok({
      lines: lines.map((l) => ({
        lineId: l.lineId,
        taxableAmount: l.amount,
        taxAmount: Money.zero(currency),
      })),
      breakup: [],
    });
  }
  if (context.supplierStateCode === null || context.placeOfSupplyStateCode === null)
    return err(PurchasingErrors.StateCodeRequired());
  const result = calculator.calculate({
    supplierStateCode: context.supplierStateCode,
    placeOfSupplyStateCode: context.placeOfSupplyStateCode,
    isComposition: false,
    reverseCharge: context.reverseCharge,
    rounding: 'line',
    roundTotal: false,
    lines: lines.map((l) => ({
      lineId: l.lineId,
      taxableAmountOrPrice: l.amount,
      quantity: l.quantity,
      rateBasisPoints: BigInt(l.rateBasisPoints),
      cessBasisPoints: BigInt(l.cessBasisPoints),
      isInclusive: l.inclusive ?? false,
      supplyType: l.supplyType,
    })),
  });
  if (!result.ok) return result;
  const byId = new Map(result.value.lines.map((l) => [l.lineId, l]));
  const taxed: TaxedLine[] = [];
  for (const line of lines) {
    const computed = byId.get(line.lineId);
    if (computed === undefined)
      return err(PurchasingErrors.TotalsMismatch({ lineId: line.lineId }));
    taxed.push({
      lineId: line.lineId,
      taxableAmount: computed.taxableAmount,
      taxAmount: computed.taxAmount,
    });
  }
  // NONE rows (exempt, non-GST) stay: the GST ledger reads nil-rated vs exempt from the breakup.
  const breakup = result.value.breakup.map((b) => ({
    taxType: b.taxType,
    rateBasisPoints: b.rateBasisPoints,
    taxableAmount: b.taxableAmount,
    taxAmount: b.taxAmount,
  }));
  return ok({ lines: taxed, breakup });
}

export interface TaxContextOptions {
  readonly reverseCharge: boolean;
  readonly placeOfSupplyStateCode?: string | undefined;
  readonly supplierStateCode?: string | undefined;
  /** Expenses without a vendor: GST applies when a rate is given. */
  readonly chargesGstWithoutVendor?: boolean | undefined;
}

/**
 * The tax situation of a document: the business's state is the place of supply, the vendor's state
 * (or the business's, when the vendor has none) the supplier's. Only registered vendors charge GST;
 * reverse charge makes the business compute it itself.
 */
export async function resolveTaxContext(
  business: BusinessProfileSource,
  organizationId: OrganizationId,
  vendor: VendorProps | null,
  options: TaxContextOptions,
): AsyncResult<TaxContext> {
  const profile = await business.profile(organizationId);
  if (!profile.ok) return profile;
  const placeOfSupply = options.placeOfSupplyStateCode ?? profile.value.stateCode;
  const supplier = options.supplierStateCode ?? vendor?.stateCode ?? placeOfSupply;
  const context: TaxContext = {
    supplierStateCode: supplier,
    placeOfSupplyStateCode: placeOfSupply,
    chargesGst: vendor === null ? (options.chargesGstWithoutVendor ?? false) : chargesGst(vendor),
    reverseCharge: options.reverseCharge,
  };
  if (taxApplies(context) && (placeOfSupply === null || supplier === null))
    return err(PurchasingErrors.StateCodeRequired());
  return ok(context);
}
