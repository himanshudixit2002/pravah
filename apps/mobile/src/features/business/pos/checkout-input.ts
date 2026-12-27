import { type Cart, type CartDiscount } from '../cart/cart';
import { type CartTotals } from '../cart/pricing';
import { type TenderPlan } from '../cart/tenders';
import { quantityString } from '../data/format';
import {
  type DiscountJson,
  type InvoiceLineInput,
  type IssueInvoiceInput,
  type PosCheckoutInput,
} from '../data/gateways/sales';

/** The sales module's discount wire format: basis points or minor units as integer strings. */
export function discountJson(discount: CartDiscount | null): DiscountJson | null {
  if (discount === null) return null;
  return discount.kind === 'percent'
    ? { kind: 'percent', value: String(discount.basisPoints) }
    : { kind: 'flat', value: discount.amount.amount.toString() };
}

export function invoiceLines(cart: Cart): InvoiceLineInput[] {
  return cart.lines.map((line) => ({
    productId: line.productId,
    variantId: line.variantId,
    description: line.name,
    hsnSac: line.hsnSac,
    unit: line.unit,
    quantity: quantityString(line.quantity),
    unitPrice: line.unitPrice.toJSON(),
    taxRateBasisPoints: line.taxRateBasisPoints,
    cessBasisPoints: line.cessBasisPoints,
    priceIncludesTax: line.priceIncludesTax,
    discount: discountJson(line.discount),
  }));
}

function trimmedNote(note: string): string | null {
  const trimmed = note.trim();
  return trimmed === '' ? null : trimmed;
}

/** A quick invoice: the bill as drafted, issued unpaid (payment follows by link or at the counter). */
export function issueInvoiceInput(
  cart: Cart,
  branchId: string,
  idempotencyKey: string,
): IssueInvoiceInput {
  return {
    idempotencyKey,
    branchId,
    customerId: cart.customer?.id ?? null,
    lines: invoiceLines(cart),
    billDiscount: discountJson(cart.billDiscount),
    note: trimmedNote(cart.note),
  };
}

/**
 * A counter sale for `PosCheckout`: lines, discounts, codes, the split payment and the counter's
 * own grand total, which the server compares with its pricing (a mismatch refuses the sale rather
 * than charging a different amount than the customer was told).
 */
export function posCheckoutInput(input: {
  readonly cart: Cart;
  readonly totals: CartTotals;
  readonly plan: TenderPlan;
  readonly branchId: string;
  readonly idempotencyKey: string;
}): PosCheckoutInput {
  const { cart, totals, plan } = input;
  return {
    ...issueInvoiceInput(cart, input.branchId, input.idempotencyKey),
    codes: cart.codes.map((code) => ({
      code: code.code,
      kind: code.kind,
      amount: code.amount.toJSON(),
      treatment: code.treatment,
      reservationId: code.reservationId,
    })),
    tenders: plan.tenders.map((tender) => ({
      method: tender.method,
      amount: tender.amount.toJSON(),
      tendered: tender.tendered?.toJSON() ?? null,
      reference: tender.reference,
    })),
    expectedGrandTotal: totals.grandTotal.toJSON(),
  };
}
