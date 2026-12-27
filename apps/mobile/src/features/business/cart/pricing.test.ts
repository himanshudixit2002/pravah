import { Quantity } from '@pravah/kernel';
import { type AppliedCode } from './cart';
import { priceCart } from './pricing';
import { aLine, cartWith, inr } from './test-fixtures';

function code(overrides: Partial<AppliedCode>): AppliedCode {
  return {
    code: 'DIWALI50',
    kind: 'coupon',
    amount: inr('50'),
    treatment: 'discount_allowed',
    campaignName: null,
    reservationId: null,
    ...overrides,
  };
}

function totalsOf(cart: Parameters<typeof priceCart>[0]) {
  const priced = priceCart(cart);
  if (!priced.ok) throw new Error(priced.error.code);
  return priced.value;
}

describe('priceCart', () => {
  it('adds 18% GST as CGST and SGST halves on a tax-exclusive line', () => {
    const totals = totalsOf(cartWith([aLine('a', { quantity: Quantity.of(2) })]));

    expect(totals.subtotal).toEqual(inr('200'));
    expect(totals.taxableTotal).toEqual(inr('200'));
    expect(totals.taxTotal).toEqual(inr('36'));
    expect(totals.grandTotal).toEqual(inr('236'));
    expect(totals.roundOff).toEqual(inr('0'));
    expect(totals.payable).toEqual(inr('236'));
  });

  it('backs the taxable value out of a tax-inclusive price', () => {
    const totals = totalsOf(
      cartWith([aLine('a', { unitPrice: inr('118'), priceIncludesTax: true })]),
    );

    expect(totals.taxableTotal).toEqual(inr('100'));
    expect(totals.taxTotal).toEqual(inr('18'));
    expect(totals.grandTotal).toEqual(inr('118'));
  });

  it('rounds each GST half to the paisa and the bill to the rupee', () => {
    const totals = totalsOf(
      cartWith([aLine('a', { unitPrice: inr('99.99'), taxRateBasisPoints: 500 })]),
    );

    // 2.49975 rounds half up to 2.50 for each half: 99.99 + 5.00 = 104.99, billed as 105.
    expect(totals.taxTotal).toEqual(inr('5'));
    expect(totals.roundOff).toEqual(inr('0.01'));
    expect(totals.grandTotal).toEqual(inr('105'));
  });

  it('adds ad valorem cess on top of GST', () => {
    const totals = totalsOf(
      cartWith([
        aLine('a', { unitPrice: inr('1000'), taxRateBasisPoints: 2800, cessBasisPoints: 1200 }),
      ]),
    );

    expect(totals.taxTotal).toEqual(inr('400'));
    expect(totals.grandTotal).toEqual(inr('1400'));
  });

  it('prices fractional quantities exactly', () => {
    const totals = totalsOf(
      cartWith([
        aLine('a', {
          unit: 'kg',
          unitPrice: inr('40'),
          quantity: Quantity.of('1.5', 'kg'),
          taxRateBasisPoints: 0,
        }),
      ]),
    );

    expect(totals.subtotal).toEqual(inr('60'));
    expect(totals.grandTotal).toEqual(inr('60'));
  });

  it('applies a percentage line discount before tax', () => {
    const totals = totalsOf(
      cartWith([
        aLine('a', { unitPrice: inr('200'), discount: { kind: 'percent', basisPoints: 1000 } }),
      ]),
    );

    expect(totals.discountTotal).toEqual(inr('20'));
    expect(totals.taxableTotal).toEqual(inr('180'));
    expect(totals.grandTotal).toEqual(inr('212'));
  });

  it('refuses a flat line discount larger than the line', () => {
    const priced = priceCart(
      cartWith([aLine('a', { discount: { kind: 'flat', amount: inr('100.01') } })]),
    );

    expect(priced.ok).toBe(false);
    if (!priced.ok) expect(priced.error.code).toBe('BUSINESS_CART_DISCOUNT_TOO_LARGE');
  });

  it('refuses a percentage above 100', () => {
    const priced = priceCart(
      cartWith([aLine('a', { discount: { kind: 'percent', basisPoints: 10_001 } })]),
    );

    expect(priced.ok).toBe(false);
    if (!priced.ok) expect(priced.error.code).toBe('BUSINESS_CART_DISCOUNT_INVALID');
  });

  it('shares a bill discount across lines by their net amounts', () => {
    const totals = totalsOf(
      cartWith(
        [
          aLine('a', { unitPrice: inr('300'), taxRateBasisPoints: 0 }),
          aLine('b', { unitPrice: inr('100'), taxRateBasisPoints: 0, variantId: 'other' }),
        ],
        { billDiscount: { kind: 'flat', amount: inr('10') } },
      ),
    );

    expect(totals.lines.map((line) => line.billDiscount)).toEqual([inr('7.50'), inr('2.50')]);
    expect(totals.grandTotal).toEqual(inr('390'));
  });

  it('never loses a paisa when a discount does not divide evenly', () => {
    const lines = ['a', 'b', 'c'].map((id) =>
      aLine(id, { variantId: id, unitPrice: inr('10'), taxRateBasisPoints: 0 }),
    );
    const totals = totalsOf(cartWith(lines, { billDiscount: { kind: 'flat', amount: inr('1') } }));

    expect(totals.lines.map((line) => line.billDiscount)).toEqual([
      inr('0.34'),
      inr('0.33'),
      inr('0.33'),
    ]);
    expect(totals.discountTotal).toEqual(inr('1'));
  });

  it('treats a discount code as a pre-tax reduction', () => {
    const totals = totalsOf(
      cartWith([aLine('a', { unitPrice: inr('500') })], { codes: [code({})] }),
    );

    expect(totals.taxableTotal).toEqual(inr('450'));
    expect(totals.taxTotal).toEqual(inr('81'));
    expect(totals.grandTotal).toEqual(inr('531'));
    expect(totals.payable).toEqual(inr('531'));
  });

  it('counts a voucher taken as payment against what is left to collect, not the bill', () => {
    const totals = totalsOf(
      cartWith([aLine('a', { unitPrice: inr('500') })], {
        codes: [code({ kind: 'voucher', treatment: 'promotional_expense', amount: inr('100') })],
      }),
    );

    expect(totals.grandTotal).toEqual(inr('590'));
    expect(totals.voucherTenders).toEqual(inr('100'));
    expect(totals.payable).toEqual(inr('490'));
  });

  it('refuses discounts worth more than the bill', () => {
    const priced = priceCart(
      cartWith([aLine('a', { unitPrice: inr('40') })], { codes: [code({ amount: inr('50') })] }),
    );

    expect(priced.ok).toBe(false);
    if (!priced.ok) expect(priced.error.code).toBe('BUSINESS_CART_DISCOUNTS_EXCEED_BILL');
  });

  it('refuses vouchers worth more than the bill', () => {
    const priced = priceCart(
      cartWith([aLine('a', { unitPrice: inr('40'), taxRateBasisPoints: 0 })], {
        codes: [code({ treatment: 'promotional_expense', amount: inr('41') })],
      }),
    );

    expect(priced.ok).toBe(false);
    if (!priced.ok) expect(priced.error.code).toBe('BUSINESS_CART_VOUCHER_EXCEEDS_BILL');
  });

  it('asks for an item on an empty bill', () => {
    const priced = priceCart(cartWith([]));

    expect(priced.ok).toBe(false);
    if (!priced.ok) expect(priced.error.code).toBe('BUSINESS_CART_EMPTY');
  });
});
