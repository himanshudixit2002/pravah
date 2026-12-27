import { Money, Percentage, type MoneyJson, type UnitCode } from '@pravah/kernel';
import { type TaxInputDto, type TaxResultDto } from '@pravah/tax';
import { type BreakupRowView, type SupplyType } from './types';

/**
 * Document line math for the invoice editor and the POS cart, the same two passes the sales module
 * runs when it prices a document (`packages/modules/sales/src/domain/pricing.ts`):
 *
 * 1. Before tax, in `Money` (bigint paise): gross = unit price × quantity (half-up to the paisa),
 *    the line discount, then the bill discount (and coupon/voucher discounts) shared across lines
 *    by their net amounts with the largest-remainder method, so not a paisa is lost.
 * 2. Tax: the tax module computes CGST/SGST/IGST/cess on each line's net amount (the editor's live
 *    preview calls its `CalculateTaxPreview`); `totalsFromPreview` merges the two.
 *
 * The module re-prices on save; this preview uses the same rules so the numbers match.
 */

export type DiscountInput =
  | { readonly kind: 'percent'; readonly basisPoints: number }
  | { readonly kind: 'flat'; readonly amount: Money };

export interface PricingLine {
  /** Stable key: the line id (or a local key for new lines). */
  readonly key: string;
  /** Decimal quantity as typed ("1.5"), at most three decimals. */
  readonly quantity: string;
  readonly unit: UnitCode;
  readonly unitPrice: Money;
  readonly priceIncludesTax: boolean;
  readonly discount: DiscountInput | null;
  readonly taxRateBasisPoints: number;
  readonly cessBasisPoints: number;
  readonly supplyType: SupplyType;
  readonly hsnSac: string | null;
}

export interface PreparedLine {
  readonly key: string;
  readonly quantityScaled: bigint;
  readonly gross: Money;
  readonly lineDiscount: Money;
  readonly billDiscount: Money;
  /** What the tax engine receives: gross minus both discounts. */
  readonly net: Money;
}

export type PricingIssueCode =
  | 'QUANTITY_INVALID'
  | 'PRICE_NEGATIVE'
  | 'PERCENT_TOO_HIGH'
  | 'DISCOUNT_EXCEEDS_AMOUNT'
  | 'BILL_DISCOUNT_EXCEEDS';

export interface PricingIssue {
  /** The line it belongs to, or `null` for the bill discount. */
  readonly key: string | null;
  readonly code: PricingIssueCode;
}

export interface PreparedDocument {
  readonly lines: readonly PreparedLine[];
  /** Σ gross. */
  readonly subtotal: Money;
  /** Σ line discounts + the bill share (coupons included). */
  readonly discountTotal: Money;
  /** Σ net: the taxable value before inclusive prices are split. */
  readonly netTotal: Money;
}

export type PrepareResult =
  | ({ readonly ok: true } & PreparedDocument)
  | { readonly ok: false; readonly issues: readonly PricingIssue[] };

const QUANTITY = /^\d{1,9}(\.\d{1,3})?$/;
const MAX_BASIS_POINTS = 10_000;

/** "1.5" → 1500n (value × 1000); `null` when it is not a positive quantity with ≤ 3 decimals. */
export function quantityScaled(value: string): bigint | null {
  const text = value.trim();
  if (!QUANTITY.test(text)) return null;
  const [whole = '0', fraction = ''] = text.split('.');
  const scaled = BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
  return scaled > 0n ? scaled : null;
}

/** Unit price × quantity, rounded half-up to the paisa (the module's `grossOf`). */
export function grossOf(unitPrice: Money, scaled: bigint): Money {
  return unitPrice.multiplyRational(scaled, 1000n);
}

/** What a discount takes off `base`; a flat discount above the base is refused, never clamped. */
export function discountAmount(
  discount: DiscountInput | null,
  base: Money,
): Money | 'PERCENT_TOO_HIGH' | 'DISCOUNT_EXCEEDS_AMOUNT' {
  if (discount === null) return Money.zero(base.currency);
  if (discount.kind === 'percent') {
    if (discount.basisPoints < 0 || discount.basisPoints > MAX_BASIS_POINTS) {
      return 'PERCENT_TOO_HIGH';
    }
    return base.percentage(Percentage.fromBasisPoints(discount.basisPoints));
  }
  if (discount.amount.isNegative() || discount.amount.greaterThan(base)) {
    return 'DISCOUNT_EXCEEDS_AMOUNT';
  }
  return discount.amount;
}

/**
 * Splits `pool` across non-negative `weights` with the largest-remainder method: shares add up to
 * the pool exactly, ties go to the earlier line, zero-weight lines get nothing (all-zero weights
 * share equally). Identical to the sales module's allocation.
 */
export function allocateByWeights(pool: Money, weights: readonly bigint[]): Money[] {
  if (weights.length === 0) return [];
  const total = weights.reduce((a, b) => a + b, 0n);
  const effective = total === 0n ? weights.map(() => 1n) : weights;
  const sum = total === 0n ? BigInt(weights.length) : total;
  const negative = pool.amount < 0n;
  const magnitude = negative ? -pool.amount : pool.amount;
  const shares = effective.map((w) => (magnitude * w) / sum);
  const remainders = effective.map((w, i) => ({ i, r: (magnitude * w) % sum }));
  let left = magnitude - shares.reduce((a, b) => a + b, 0n);
  remainders.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (const { i } of remainders) {
    if (left === 0n) break;
    if ((effective[i] ?? 0n) === 0n) continue;
    shares[i] = (shares[i] ?? 0n) + 1n;
    left -= 1n;
  }
  return shares.map((s) => Money.of(negative ? -s : s, pool.currency));
}

/**
 * First pass: gross, line discounts, and the bill discount plus `extraDiscounts` (coupons and
 * vouchers applied as price reductions) shared across lines. Every problem is reported per line.
 */
export function prepareLines(
  lines: readonly PricingLine[],
  billDiscount: DiscountInput | null,
  currency: string,
  extraDiscounts: readonly Money[] = [],
): PrepareResult {
  const issues: PricingIssue[] = [];
  const base: { line: PricingLine; scaled: bigint; gross: Money; lineDiscount: Money }[] = [];
  for (const line of lines) {
    const scaled = quantityScaled(line.quantity);
    if (scaled === null) {
      issues.push({ key: line.key, code: 'QUANTITY_INVALID' });
      continue;
    }
    if (line.unitPrice.isNegative()) {
      issues.push({ key: line.key, code: 'PRICE_NEGATIVE' });
      continue;
    }
    const gross = grossOf(line.unitPrice, scaled);
    const lineDiscount = discountAmount(line.discount, gross);
    if (typeof lineDiscount === 'string') {
      issues.push({ key: line.key, code: lineDiscount });
      continue;
    }
    base.push({ line, scaled, gross, lineDiscount });
  }
  if (issues.length > 0) return { ok: false, issues };

  const nets = base.map((entry) => entry.gross.subtract(entry.lineDiscount));
  const netBeforeBill = Money.sum(nets, currency);
  const billPart = discountAmount(billDiscount, netBeforeBill);
  if (typeof billPart === 'string') return { ok: false, issues: [{ key: null, code: billPart }] };
  const pool = Money.sum([billPart, ...extraDiscounts], currency);
  if (pool.greaterThan(netBeforeBill)) {
    return { ok: false, issues: [{ key: null, code: 'BILL_DISCOUNT_EXCEEDS' }] };
  }
  const shares = allocateByWeights(
    pool,
    nets.map((net) => net.amount),
  );
  const prepared = base.map((entry, index): PreparedLine => {
    const share = shares[index] ?? Money.zero(currency);
    return {
      key: entry.line.key,
      quantityScaled: entry.scaled,
      gross: entry.gross,
      lineDiscount: entry.lineDiscount,
      billDiscount: share,
      net: entry.gross.subtract(entry.lineDiscount).subtract(share),
    };
  });
  return {
    ok: true,
    lines: prepared,
    subtotal: Money.sum(
      prepared.map((line) => line.gross),
      currency,
    ),
    discountTotal: Money.sum(
      prepared.map((line) => line.lineDiscount.add(line.billDiscount)),
      currency,
    ),
    netTotal: Money.sum(
      prepared.map((line) => line.net),
      currency,
    ),
  };
}

export interface TaxContext {
  readonly supplierStateCode: string;
  readonly placeOfSupplyStateCode: string;
  readonly reverseCharge: boolean;
  readonly isComposition: boolean;
  /** The organization's GST rounding: per line or once per invoice. */
  readonly rounding: 'line' | 'invoice';
}

/** The tax module's preview input for prepared lines (amount = net, as sales' tax engine maps it). */
export function toTaxPreviewInput(
  lines: readonly PricingLine[],
  prepared: readonly PreparedLine[],
  context: TaxContext,
): TaxInputDto {
  const byKey = new Map(lines.map((line) => [line.key, line]));
  return {
    countryCode: 'IN',
    supplierStateCode: context.supplierStateCode,
    placeOfSupplyStateCode: context.placeOfSupplyStateCode,
    isComposition: context.isComposition,
    reverseCharge: context.reverseCharge,
    rounding: context.rounding,
    roundTotal: true,
    lines: prepared.map((entry) => {
      const line = byKey.get(entry.key);
      return {
        lineId: entry.key,
        taxableAmountOrPrice: entry.net.toJSON(),
        quantity: { scaled: entry.quantityScaled.toString(), unit: line?.unit ?? 'pcs' },
        rateBasisPoints: line?.supplyType === 'taxable' ? line.taxRateBasisPoints : 0,
        cessBasisPoints: line?.supplyType === 'taxable' ? line.cessBasisPoints : 0,
        isInclusive: line?.priceIncludesTax ?? false,
        supplyType: line?.supplyType ?? 'taxable',
        hsnSac: line?.hsnSac ?? null,
      };
    }),
  };
}

export interface LineTotals {
  readonly key: string;
  readonly gross: MoneyJson;
  readonly discount: MoneyJson;
  readonly taxable: MoneyJson;
  readonly tax: MoneyJson;
  readonly total: MoneyJson;
}

export interface DocumentTotalsPreview {
  readonly lines: readonly LineTotals[];
  readonly subtotal: MoneyJson;
  readonly discountTotal: MoneyJson;
  readonly taxableTotal: MoneyJson;
  readonly taxTotal: MoneyJson;
  readonly roundOff: MoneyJson;
  readonly grandTotal: MoneyJson;
  readonly breakup: readonly BreakupRowView[];
  readonly amountInWords: string;
  readonly documentKind: 'tax_invoice' | 'bill_of_supply';
  readonly isInterState: boolean;
}

/** Second pass: the tax module's result merged with the pre-tax amounts, ready to display. */
export function totalsFromPreview(
  prepared: PreparedDocument,
  preview: TaxResultDto,
): DocumentTotalsPreview {
  const taxedById = new Map(preview.lines.map((line) => [line.lineId, line]));
  return {
    lines: prepared.lines.map((line) => {
      const taxed = taxedById.get(line.key);
      const zero = Money.zero(line.net.currency).toJSON();
      return {
        key: line.key,
        gross: line.gross.toJSON(),
        discount: line.lineDiscount.add(line.billDiscount).toJSON(),
        taxable: taxed?.taxableAmount ?? line.net.toJSON(),
        tax: taxed?.taxAmount ?? zero,
        total: taxed?.total ?? line.net.toJSON(),
      };
    }),
    subtotal: prepared.subtotal.toJSON(),
    discountTotal: prepared.discountTotal.toJSON(),
    taxableTotal: preview.taxableTotal,
    taxTotal: preview.taxTotal,
    roundOff: preview.roundOff,
    grandTotal: preview.grandTotal,
    breakup: preview.breakup.map((row) => ({
      taxType: row.taxType,
      rateBasisPoints: String(row.rateBasisPoints),
      ratePercent: row.ratePercent,
      taxableAmount: row.taxableAmount,
      taxAmount: row.taxAmount,
    })),
    amountInWords: preview.totalInWords,
    documentKind: preview.documentKind,
    isInterState: preview.isInterState,
  };
}

/**
 * Totals without tax (shown while the preview is on its way, and when no GST applies): the
 * pre-tax amounts with tax at zero. Never presented as final: the editor marks it as estimating.
 */
export function totalsWithoutTax(prepared: PreparedDocument): DocumentTotalsPreview {
  const zero = Money.zero(prepared.subtotal.currency).toJSON();
  return {
    lines: prepared.lines.map((line) => ({
      key: line.key,
      gross: line.gross.toJSON(),
      discount: line.lineDiscount.add(line.billDiscount).toJSON(),
      taxable: line.net.toJSON(),
      tax: zero,
      total: line.net.toJSON(),
    })),
    subtotal: prepared.subtotal.toJSON(),
    discountTotal: prepared.discountTotal.toJSON(),
    taxableTotal: prepared.netTotal.toJSON(),
    taxTotal: zero,
    roundOff: zero,
    grandTotal: prepared.netTotal.toJSON(),
    breakup: [],
    amountInWords: '',
    documentKind: 'tax_invoice',
    isInterState: false,
  };
}
