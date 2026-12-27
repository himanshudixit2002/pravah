import {
  Money,
  Percentage,
  err,
  ok,
  type DomainError,
  type Quantity,
  type Result,
} from '@pravah/kernel';
import { allocateByWeights } from './allocation';
import { type Cart, type CartDiscount, type CartLine } from './cart';
import { CartErrors } from './cart-errors';
import { estimateLineTax } from './tax-estimate';

export interface PricedLine {
  readonly lineId: string;
  /** Quantity times unit price. */
  readonly gross: Money;
  readonly lineDiscount: Money;
  /** This line's share of the bill discount and the discount codes. */
  readonly billDiscount: Money;
  readonly taxable: Money;
  readonly tax: Money;
  readonly total: Money;
}

export interface CartTotals {
  readonly lines: readonly PricedLine[];
  /** Sum of line gross amounts. */
  readonly subtotal: Money;
  /** Line discounts, the bill discount and discount codes together. */
  readonly discountTotal: Money;
  readonly taxableTotal: Money;
  readonly taxTotal: Money;
  /** To the nearest rupee, half up (what Indian invoices print). */
  readonly roundOff: Money;
  readonly grandTotal: Money;
  /** Vouchers taken as payment: they settle part of the bill instead of reducing it. */
  readonly voucherTenders: Money;
  /** What is left to collect by cash, UPI or card. */
  readonly payable: Money;
}

const MAX_BASIS_POINTS = 10_000;

/** Quantity (thousandths) times unit price, half-up to the paisa: the sales module's `grossOf`. */
export function grossOf(unitPrice: Money, quantity: Quantity): Money {
  return unitPrice.multiplyRational(quantity.scaled, 1000n);
}

/** What a discount takes off `base`; a flat amount above the base is refused, never clamped. */
export function discountAmount(
  discount: CartDiscount | null,
  base: Money,
): Result<Money, DomainError> {
  if (discount === null) return ok(Money.zero(base.currency));
  if (discount.kind === 'percent') {
    const valid =
      Number.isInteger(discount.basisPoints) &&
      discount.basisPoints >= 0 &&
      discount.basisPoints <= MAX_BASIS_POINTS;
    if (!valid) return err(CartErrors.DiscountInvalid());
    return ok(base.percentage(Percentage.fromBasisPoints(discount.basisPoints)));
  }
  if (discount.amount.isNegative()) return err(CartErrors.DiscountInvalid());
  if (discount.amount.greaterThan(base)) return err(CartErrors.DiscountTooLarge());
  return ok(discount.amount);
}

function checkLine(line: CartLine): DomainError | null {
  if (line.quantity.scaled <= 0n) return CartErrors.QuantityInvalid({ lineId: line.id });
  if (line.unitPrice.isNegative()) return CartErrors.PriceInvalid({ lineId: line.id });
  return null;
}

/**
 * Prices the bill like the sales module: each line's discount first, then the bill discount and
 * discount codes shared across lines by their net amounts (largest remainder, so no paisa is lost),
 * GST per line (`estimateLineTax`), the total rounded to the rupee, and vouchers taken as payment
 * subtracted last. Every amount is kernel `Money`.
 */
export function priceCart(cart: Cart): Result<CartTotals, DomainError> {
  const zero = Money.zero(cart.currency);
  if (cart.lines.length === 0) return err(CartErrors.Empty());
  const bases: { line: CartLine; gross: Money; lineDiscount: Money }[] = [];
  for (const line of cart.lines) {
    const problem = checkLine(line);
    if (problem !== null) return err(problem);
    const gross = grossOf(line.unitPrice, line.quantity);
    const lineDiscount = discountAmount(line.discount, gross);
    if (!lineDiscount.ok) return err(lineDiscount.error.withDetails({ lineId: line.id }));
    bases.push({ line, gross, lineDiscount: lineDiscount.value });
  }
  const nets = bases.map((base) => base.gross.subtract(base.lineDiscount));
  const netTotal = Money.sum(nets, cart.currency);
  const billPart = discountAmount(cart.billDiscount, netTotal);
  if (!billPart.ok) return billPart;
  const codeDiscounts = cart.codes
    .filter((code) => code.treatment === 'discount_allowed')
    .map((code) => code.amount);
  const billTotal = Money.sum([billPart.value, ...codeDiscounts], cart.currency);
  if (billTotal.greaterThan(netTotal)) return err(CartErrors.DiscountsExceedBill());
  const shares = allocateByWeights(
    billTotal,
    nets.map((net) => net.amount),
  );

  const lines: PricedLine[] = bases.map((base, index) => {
    const share = shares[index] ?? zero;
    const net = base.gross.subtract(base.lineDiscount).subtract(share);
    const tax = estimateLineTax({
      net,
      rateBasisPoints: base.line.taxRateBasisPoints,
      cessBasisPoints: base.line.cessBasisPoints,
      inclusive: base.line.priceIncludesTax,
    });
    return {
      lineId: base.line.id,
      gross: base.gross,
      lineDiscount: base.lineDiscount,
      billDiscount: share,
      taxable: tax.taxable,
      tax: tax.tax,
      total: tax.total,
    };
  });

  const sum = (pick: (line: PricedLine) => Money) => Money.sum(lines.map(pick), cart.currency);
  const taxableTotal = sum((line) => line.taxable);
  const taxTotal = sum((line) => line.tax);
  const beforeRounding = taxableTotal.add(taxTotal);
  const grandTotal = beforeRounding.roundToMajor('HALF_UP');
  const voucherTenders = Money.sum(
    cart.codes
      .filter((code) => code.treatment === 'promotional_expense')
      .map((code) => code.amount),
    cart.currency,
  );
  if (voucherTenders.greaterThan(grandTotal)) return err(CartErrors.VoucherExceedsBill());
  return ok({
    lines,
    subtotal: sum((line) => line.gross),
    discountTotal: sum((line) => line.lineDiscount.add(line.billDiscount)),
    taxableTotal,
    taxTotal,
    roundOff: grandTotal.subtract(beforeRounding),
    grandTotal,
    voucherTenders,
    payable: grandTotal.subtract(voucherTenders),
  });
}
