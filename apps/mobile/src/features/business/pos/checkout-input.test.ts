import { Money, Quantity } from '@pravah/kernel';
import { priceCart } from '../cart/pricing';
import { aLine, cartWith, inr } from '../cart/test-fixtures';
import { planTenders } from '../cart/tenders';
import { issueInvoiceInput, posCheckoutInput } from './checkout-input';

const cart = cartWith(
  [
    aLine('l1', { quantity: Quantity.of('1.5', 'kg'), unit: 'kg', unitPrice: inr('80') }),
    aLine('l2', { variantId: 'v2', discount: { kind: 'percent', basisPoints: 1000 } }),
  ],
  {
    billDiscount: { kind: 'flat', amount: inr('10') },
    customer: { id: 'customer-1', name: 'Asha Verma', phone: null },
    note: '  Deliver after 6 pm ',
  },
);

describe('checkout input', () => {
  it('sends quantities as decimal strings and money as minor units', () => {
    const input = issueInvoiceInput(cart, 'branch-1', 'idem-1');

    expect(input).toMatchObject({
      idempotencyKey: 'idem-1',
      branchId: 'branch-1',
      customerId: 'customer-1',
      billDiscount: { kind: 'flat', value: '1000' },
      note: 'Deliver after 6 pm',
    });
    expect(input.lines[0]).toMatchObject({
      quantity: '1.5',
      unit: 'kg',
      unitPrice: { amount: '8000', currency: 'INR' },
      discount: null,
    });
    expect(input.lines[1]?.discount).toEqual({ kind: 'percent', value: '1000' });
  });

  it('carries the split payment and the counter total for the server to compare', () => {
    const totals = priceCart(cart);
    if (!totals.ok) throw new Error(totals.error.code);
    const plan = planTenders({
      grandTotal: totals.value.grandTotal,
      tenders: [
        {
          id: 't1',
          method: 'cash',
          amount: inr('100'),
          tendered: inr('200'),
          reference: null,
        },
        {
          id: 't2',
          method: 'upi',
          amount: totals.value.grandTotal.subtract(inr('100')),
          tendered: null,
          reference: 'UTR123',
        },
      ],
      voucherTotal: Money.zero('INR'),
      hasCustomer: true,
    });
    if (!plan.ok) throw new Error(plan.error.code);

    const input = posCheckoutInput({
      cart,
      totals: totals.value,
      plan: plan.value,
      branchId: 'branch-1',
      idempotencyKey: 'idem-2',
    });

    expect(input.expectedGrandTotal).toEqual(totals.value.grandTotal.toJSON());
    expect(input.tenders).toEqual([
      {
        method: 'cash',
        amount: { amount: '10000', currency: 'INR' },
        tendered: { amount: '20000', currency: 'INR' },
        reference: null,
      },
      {
        method: 'upi',
        amount: totals.value.grandTotal.subtract(inr('100')).toJSON(),
        tendered: null,
        reference: 'UTR123',
      },
    ]);
    expect(input.codes).toEqual([]);
  });
});
