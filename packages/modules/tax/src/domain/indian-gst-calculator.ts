import {
  Currency,
  Money,
  divideRounded,
  err,
  ok,
  type DomainError,
  type Result,
} from '@pravah/kernel';
import { allocateByWeights } from './allocation';
import { amountInWords } from './amount-in-words';
import { TaxErrors } from './errors';
import { type TaxCalculator } from './ports';
import {
  applyHeadRate,
  headRate,
  rateInBasisPoints,
  ratePercentString,
  type HeadRate,
} from './rates';
import { isInterStateSupply } from './state-codes';
import {
  compareTaxTypes,
  type DocumentKind,
  type TaxBreakupLine,
  type TaxComponent,
  type TaxInput,
  type TaxLineInput,
  type TaxLineResult,
  type TaxResult,
  type TaxType,
} from './tax-types';
import { validateTaxInput } from './validate-input';
import { NoOpWithholdingCalculator, type WithholdingCalculator } from './withholding';

export const INDIA_COUNTRY_CODE = 'IN';

/** The quantity scale: `Quantity.scaled` is the value times 1000. */
const QUANTITY_FACTOR = 1000n;

interface Head {
  readonly taxType: TaxType;
  readonly rate: HeadRate;
}

/** One line after the per-line pass: amounts are mutable so invoice-level rounding can reassign them. */
interface WorkingLine {
  readonly input: TaxLineInput;
  readonly taxable: Money;
  readonly heads: readonly Head[];
  readonly amounts: bigint[];
  /** Specific (per-unit) cess, exact per line and never pooled. */
  readonly specificCess: bigint;
}

export interface IndianGstCalculatorOptions {
  readonly withholding?: WithholdingCalculator | undefined;
}

/**
 * Indian GST: CGST + SGST when the supplier's state is the place of supply, IGST otherwise (including
 * exports to '96'), compensation cess ad valorem and per unit, composition dealers and exempt/nil-rated/
 * non-GST supplies without tax, reverse charge, inclusive or exclusive prices, line or invoice rounding
 * and rupee rounding of the total. Exact bigint arithmetic throughout; every rounding is half-up to the paisa.
 */
export class IndianGstCalculator implements TaxCalculator {
  readonly countryCode = INDIA_COUNTRY_CODE;
  private readonly withholding: WithholdingCalculator;

  constructor(options: IndianGstCalculatorOptions = {}) {
    this.withholding = options.withholding ?? new NoOpWithholdingCalculator();
  }

  calculate(input: TaxInput): Result<TaxResult, DomainError> {
    const valid = validateTaxInput(input);
    if (!valid.ok) return valid;
    const currency = input.lines[0]?.taxableAmountOrPrice.currency ?? Currency.INR;
    const isInterState = isInterStateSupply(input.supplierStateCode, input.placeOfSupplyStateCode);
    const working: WorkingLine[] = [];
    for (const line of input.lines) {
      const prepared = prepareLine(line, isInterState, input.isComposition);
      if (!prepared.ok) return prepared;
      working.push(prepared.value);
    }
    if (input.rounding === 'invoice') poolByGroup(working);

    const lines = working.map(toLineResult);
    const breakup = buildBreakup(lines);
    const taxableTotal = Money.sum(
      lines.map((l) => l.taxableAmount),
      currency,
    );
    const taxTotal = Money.sum(
      lines.map((l) => l.taxAmount),
      currency,
    );
    const taxPayableByRecipient = input.reverseCharge ? taxTotal : Money.zero(currency);
    const subtotal = input.reverseCharge ? taxableTotal : taxableTotal.add(taxTotal);
    const grandTotal = input.roundTotal === false ? subtotal : subtotal.roundToMajor();
    const roundOff = grandTotal.subtract(subtotal);
    const withholding = this.withholding.calculate({
      taxableTotal,
      taxTotal,
      grandTotal,
      supplierStateCode: input.supplierStateCode,
      placeOfSupplyStateCode: input.placeOfSupplyStateCode,
      reverseCharge: input.reverseCharge,
    });
    if (!withholding.ok) return withholding;
    const words = amountInWords(grandTotal, input.locale ?? 'en');
    if (!words.ok) return words;
    return ok({
      documentKind: documentKindFor(input),
      isInterState,
      reverseCharge: input.reverseCharge,
      lines,
      breakup,
      taxableTotal,
      taxTotal,
      taxPayableByRecipient,
      subtotal,
      roundOff,
      grandTotal,
      withholding: withholding.value,
      totalInWords: words.value,
    });
  }
}

/** Composition dealers and suppliers of only untaxed goods issue a bill of supply, everyone else a tax invoice. */
function documentKindFor(input: TaxInput): DocumentKind {
  if (input.isComposition) return 'bill_of_supply';
  if (input.lines.length > 0 && input.lines.every((l) => l.supplyType !== 'taxable')) {
    return 'bill_of_supply';
  }
  return 'tax_invoice';
}

function gstHeads(rateBasisPoints: bigint, isInterState: boolean): Head[] {
  if (isInterState) return [{ taxType: 'IGST', rate: headRate(rateBasisPoints) }];
  return [
    { taxType: 'CGST', rate: headRate(rateBasisPoints, 2n) },
    { taxType: 'SGST', rate: headRate(rateBasisPoints, 2n) },
  ];
}

function prepareLine(
  line: TaxLineInput,
  isInterState: boolean,
  isComposition: boolean,
): Result<WorkingLine, DomainError> {
  const amount = line.taxableAmountOrPrice;
  const untaxed = isComposition || line.supplyType === 'exempt' || line.supplyType === 'non_gst';
  if (untaxed) {
    // Price and taxable value coincide: nothing to back out even when the price was quoted inclusive.
    const heads: Head[] = [{ taxType: 'NONE', rate: headRate(0n) }];
    return ok({ input: line, taxable: amount, heads, amounts: [0n], specificCess: 0n });
  }
  if (line.supplyType === 'nil_rated') {
    const heads = gstHeads(0n, isInterState);
    return ok({
      input: line,
      taxable: amount,
      heads,
      amounts: heads.map(() => 0n),
      specificCess: 0n,
    });
  }
  const heads = gstHeads(line.rateBasisPoints, isInterState);
  const specificCess =
    line.cessPerUnit === undefined
      ? 0n
      : divideRounded(line.cessPerUnit.amount * line.quantity.scaled, QUANTITY_FACTOR, 'HALF_UP');
  const hasCess = line.cessBasisPoints > 0n || specificCess > 0n;
  if (hasCess) heads.push({ taxType: 'CESS', rate: headRate(line.cessBasisPoints) });
  const cessIndex = hasCess ? heads.length - 1 : -1;

  if (!line.isInclusive) {
    const amounts = heads.map((h) => applyHeadRate(amount.amount, h.rate));
    if (cessIndex >= 0) amounts[cessIndex] = (amounts[cessIndex] ?? 0n) + specificCess;
    return ok({ input: line, taxable: amount, heads, amounts, specificCess });
  }

  // Inclusive: the quoted price carries the ad valorem taxes and the specific cess. Back out the taxable
  // value, then share the remainder across the heads by their rates so the line adds up to the price.
  const net = amount.amount - specificCess;
  if (net < 0n) {
    return err(
      TaxErrors.NegativeAmount({
        lineId: line.lineId,
        reason: 'specific cess exceeds the inclusive price',
      }),
    );
  }
  const divisor = 10_000n + line.rateBasisPoints + line.cessBasisPoints;
  const taxableMinor = divideRounded(net * 10_000n, divisor, 'HALF_UP');
  const pool = Money.of(net - taxableMinor, amount.currency);
  // Weights on a common denominator of 2: half-rate heads weigh their numerator, whole-rate heads twice it.
  const weights = heads.map((h) => h.rate.numeratorBasisPoints * (2n / h.rate.divisor));
  const amounts = allocateByWeights(pool, weights).map((m) => m.amount);
  if (cessIndex >= 0) amounts[cessIndex] = (amounts[cessIndex] ?? 0n) + specificCess;
  return ok({
    input: line,
    taxable: Money.of(taxableMinor, amount.currency),
    heads,
    amounts,
    specificCess,
  });
}

/**
 * Invoice-level rounding: each (type, rate) group is taxed once on the summed taxable value and the
 * result is shared back to the lines by taxable weight, so the breakup carries one rounding per group.
 */
function poolByGroup(lines: WorkingLine[]): void {
  const groups = new Map<string, { line: WorkingLine; headIndex: number }[]>();
  lines.forEach((line) => {
    line.heads.forEach((head, headIndex) => {
      if (head.taxType === 'NONE') return;
      const key = `${head.taxType}:${ratePercentString(head.rate)}`;
      const members = groups.get(key) ?? [];
      members.push({ line, headIndex });
      groups.set(key, members);
    });
  });
  for (const members of groups.values()) {
    const first = members[0];
    if (first === undefined) continue;
    const rate = first.line.heads[first.headIndex]?.rate ?? headRate(0n);
    const currency = first.line.taxable.currency;
    const sumTaxable = members.reduce((acc, m) => acc + m.line.taxable.amount, 0n);
    const groupTax = Money.of(applyHeadRate(sumTaxable, rate), currency);
    const shares = allocateByWeights(
      groupTax,
      members.map((m) => m.line.taxable.amount),
    );
    members.forEach((m, i) => {
      const isCess = m.line.heads[m.headIndex]?.taxType === 'CESS';
      m.line.amounts[m.headIndex] = (shares[i]?.amount ?? 0n) + (isCess ? m.line.specificCess : 0n);
    });
  }
}

function toLineResult(line: WorkingLine): TaxLineResult {
  const currency = line.taxable.currency;
  const taxes: TaxComponent[] = line.heads.map((head, i) => ({
    taxType: head.taxType,
    rateBasisPoints: rateInBasisPoints(head.rate),
    ratePercent: ratePercentString(head.rate),
    amount: Money.of(line.amounts[i] ?? 0n, currency),
  }));
  const taxAmount = Money.sum(
    taxes.map((t) => t.amount),
    currency,
  );
  return {
    lineId: line.input.lineId,
    supplyType: line.input.supplyType,
    hsnSac: line.input.hsnSac ?? null,
    quantity: line.input.quantity,
    taxableAmount: line.taxable,
    taxes,
    taxAmount,
    total: line.taxable.add(taxAmount),
  };
}

/** Groups components by (type, exact rate) across lines, ordered by tax head then rate. */
export function buildBreakup(lines: readonly TaxLineResult[]): TaxBreakupLine[] {
  const groups = new Map<string, TaxBreakupLine>();
  for (const line of lines) {
    for (const tax of line.taxes) {
      const key = `${tax.taxType}:${tax.ratePercent}`;
      const existing = groups.get(key);
      groups.set(key, {
        taxType: tax.taxType,
        rateBasisPoints: tax.rateBasisPoints,
        ratePercent: tax.ratePercent,
        taxableAmount: existing
          ? existing.taxableAmount.add(line.taxableAmount)
          : line.taxableAmount,
        taxAmount: existing ? existing.taxAmount.add(tax.amount) : tax.amount,
      });
    }
  }
  return [...groups.values()].sort(
    (a, b) =>
      compareTaxTypes(a.taxType, b.taxType) ||
      (a.rateBasisPoints < b.rateBasisPoints
        ? -1
        : a.rateBasisPoints > b.rateBasisPoints
          ? 1
          : 0) ||
      a.ratePercent.localeCompare(b.ratePercent),
  );
}
