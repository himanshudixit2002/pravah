import { Money, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { allocateByWeights } from './allocation';
import { discountAmount, type Discount } from './discount';
import { SalesErrors } from './errors';
import { LINE_LIMITS, validateLine, type LineInput, type PricedLine } from './line';
import {
  type BreakupRow,
  type DocumentKind,
  type TaxComputation,
  type TaxRequestLine,
} from './tax-computation';

/** A line with its amounts before tax: gross, line discount, share of bill discounts, net. */
export interface PreparedLine {
  readonly input: LineInput;
  readonly lineNo: number;
  readonly gross: Money;
  readonly lineDiscount: Money;
  readonly billDiscount: Money;
  /** What the tax engine receives: gross minus both discounts. */
  readonly net: Money;
}

export interface PricingInput {
  readonly lines: readonly LineInput[];
  readonly billDiscount: Discount | null;
  /** Further pre-supply reductions applied to the whole bill (coupons, vouchers: ADR-0012). */
  readonly extraDiscounts: readonly Money[];
  readonly currency: string;
}

export interface DocumentTotals {
  /** Sum of line gross amounts (in each price's own terms). */
  readonly subtotal: Money;
  /** Sum of line and bill discounts (in each price's own terms). */
  readonly discountTotal: Money;
  readonly taxableTotal: Money;
  readonly taxTotal: Money;
  readonly roundOff: Money;
  /** What the customer pays the business: taxable + tax (taxable only under reverse charge) + round-off. */
  readonly grandTotal: Money;
  readonly breakup: readonly BreakupRow[];
  readonly amountInWords: string;
  readonly documentKind: DocumentKind;
  readonly isInterState: boolean;
}

export interface PricedDocument {
  readonly lines: readonly PricedLine[];
  readonly totals: DocumentTotals;
}

/** Quantity (three decimals) times unit price, rounded half-up to the paisa. */
export function grossOf(line: Pick<LineInput, 'unitPrice' | 'quantity'>): Money {
  return line.unitPrice.multiplyRational(line.quantity.scaled, 1000n);
}

/**
 * First pass: validates the lines, applies each line's discount, then shares the bill discount and
 * any extra (coupon/voucher) discounts across lines by their net amounts (largest remainder), so
 * every rupee of discount reduces some line's taxable value and nothing is lost to rounding.
 */
export function prepareLines(input: PricingInput): Result<PreparedLine[], DomainError> {
  if (input.lines.length === 0) return err(SalesErrors.InvoiceEmpty());
  if (input.lines.length > LINE_LIMITS.maxLines) {
    return err(SalesErrors.LineInvalid({ reason: 'at most 200 lines' }));
  }
  const ids = new Set(input.lines.map((l) => l.id));
  if (ids.size !== input.lines.length) {
    return err(SalesErrors.LineInvalid({ reason: 'line ids must be unique' }));
  }
  const base: { line: LineInput; gross: Money; lineDiscount: Money }[] = [];
  for (const raw of input.lines) {
    const line = validateLine(raw, input.currency);
    if (!line.ok) return line;
    const gross = grossOf(line.value);
    const lineDiscount = discountAmount(line.value.discount, gross);
    if (!lineDiscount.ok) return err(lineDiscount.error.withDetails({ lineId: raw.id }));
    base.push({ line: line.value, gross, lineDiscount: lineDiscount.value });
  }
  const nets = base.map((b) => b.gross.subtract(b.lineDiscount));
  const netTotal = Money.sum(nets, input.currency);
  const billPart = discountAmount(input.billDiscount, netTotal);
  if (!billPart.ok) return billPart;
  for (const extra of input.extraDiscounts) {
    if (extra.currency.code !== input.currency || extra.isNegative()) {
      return err(SalesErrors.DiscountInvalid({ reason: 'invalid extra discount' }));
    }
  }
  const billTotal = Money.sum([billPart.value, ...input.extraDiscounts], input.currency);
  if (billTotal.greaterThan(netTotal)) {
    return err(SalesErrors.DiscountInvalid({ reason: 'discounts exceed the bill' }));
  }
  const shares = allocateByWeights(
    billTotal,
    nets.map((n) => n.amount),
  );
  return ok(
    base.map((b, i) => {
      const share = shares[i] ?? Money.zero(input.currency);
      return {
        input: b.line,
        lineNo: i + 1,
        gross: b.gross,
        lineDiscount: b.lineDiscount,
        billDiscount: share,
        net: b.gross.subtract(b.lineDiscount).subtract(share),
      };
    }),
  );
}

/** The tax engine's input lines, one per prepared line. */
export function taxRequestLines(prepared: readonly PreparedLine[]): TaxRequestLine[] {
  return prepared.map((p) => ({
    lineId: p.input.id,
    amount: p.net,
    quantity: p.input.quantity,
    rateBasisPoints: p.input.taxRateBasisPoints,
    cessBasisPoints: p.input.cessBasisPoints,
    isInclusive: p.input.priceIncludesTax,
    supplyType: p.input.supplyType,
    hsnSac: p.input.hsnSac,
  }));
}

/** Second pass: merges the engine's per-line taxes into priced lines and totals. */
export function finishPricing(
  prepared: readonly PreparedLine[],
  computation: TaxComputation,
  reverseCharge: boolean,
  currency: string,
): Result<PricedDocument, DomainError> {
  const byId = new Map(computation.lines.map((l) => [l.lineId, l]));
  const lines: PricedLine[] = [];
  for (const p of prepared) {
    const taxed = byId.get(p.input.id);
    if (taxed === undefined) {
      return err(SalesErrors.TotalsInvalid({ reason: 'tax engine dropped a line', lineId: p.input.id }));
    }
    lines.push({
      ...p.input,
      lineNo: p.lineNo,
      gross: p.gross,
      discountAmount: p.lineDiscount.add(p.billDiscount),
      taxable: taxed.taxable,
      taxes: taxed.taxes,
      tax: taxed.tax,
      total: taxed.total,
    });
  }
  const totals: DocumentTotals = {
    subtotal: Money.sum(
      lines.map((l) => l.gross),
      currency,
    ),
    discountTotal: Money.sum(
      lines.map((l) => l.discountAmount),
      currency,
    ),
    taxableTotal: computation.taxableTotal,
    taxTotal: computation.taxTotal,
    roundOff: computation.roundOff,
    grandTotal: computation.grandTotal,
    breakup: computation.breakup,
    amountInWords: computation.amountInWords,
    documentKind: computation.documentKind,
    isInterState: computation.isInterState,
  };
  const doc = { lines, totals };
  const checked = verifyTotals(doc, reverseCharge);
  return checked.ok ? ok(doc) : checked;
}

/** What one line adds to the amount payable: its total, or only its taxable value under reverse charge. */
export function payableOf(line: Pick<PricedLine, 'taxable' | 'total'>, reverseCharge: boolean): Money {
  return reverseCharge ? line.taxable : line.total;
}

/**
 * The invariants an issued document must satisfy (the SQL functions re-check them):
 * grandTotal = Σ line payable + roundOff, taxableTotal = Σ taxable, taxTotal = Σ line tax =
 * Σ breakup tax, every line total = taxable + tax, subtotal = Σ gross, discountTotal = Σ discounts.
 */
export function verifyTotals(doc: PricedDocument, reverseCharge: boolean): Result<void, DomainError> {
  const { lines, totals } = doc;
  const currency = totals.grandTotal.currency;
  const fail = (reason: string) => err(SalesErrors.TotalsInvalid({ reason }));
  for (const l of lines) {
    if (!l.taxable.add(l.tax).equals(l.total)) return fail(`line ${l.lineNo} total`);
    const components = Money.sum(
      l.taxes.map((t) => t.amount),
      currency,
    );
    if (!components.equals(l.tax)) return fail(`line ${l.lineNo} tax components`);
    if (l.taxable.isNegative() || l.tax.isNegative()) return fail(`line ${l.lineNo} negative`);
  }
  const sum = (pick: (l: PricedLine) => Money) => Money.sum(lines.map(pick), currency);
  if (!sum((l) => l.taxable).equals(totals.taxableTotal)) return fail('taxable total');
  if (!sum((l) => l.tax).equals(totals.taxTotal)) return fail('tax total');
  const breakupTax = Money.sum(
    totals.breakup.map((b) => b.tax),
    currency,
  );
  if (!breakupTax.equals(totals.taxTotal)) return fail('breakup');
  if (!sum((l) => l.gross).equals(totals.subtotal)) return fail('subtotal');
  if (!sum((l) => l.discountAmount).equals(totals.discountTotal)) return fail('discount total');
  const payable = sum((l) => payableOf(l, reverseCharge));
  if (!payable.add(totals.roundOff).equals(totals.grandTotal)) return fail('grand total');
  if (totals.grandTotal.isNegative()) return fail('negative total');
  return ok();
}
