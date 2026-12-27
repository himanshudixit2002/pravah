import { Quantity } from '@pravah/kernel';
import {
  addItem,
  applyCode,
  emptyCart,
  itemCount,
  MAX_CART_LINES,
  normalizeCode,
  removeCode,
  setLineDiscount,
  setQuantity,
  type AppliedCode,
} from './cart';
import { anItem, inr } from './test-fixtures';

const voucher: AppliedCode = {
  code: 'GOLD-7XK2',
  kind: 'voucher',
  amount: inr('100'),
  treatment: 'promotional_expense',
  campaignName: 'Festive gold',
  reservationId: 'reservation-1',
};

describe('cart updates', () => {
  it('adds one more of a variant already on the bill instead of a second line', () => {
    let cart = addItem(emptyCart(), anItem(), 'l1');
    cart = addItem(cart, anItem(), 'l2');

    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0]?.quantity).toEqual(Quantity.of(2));
  });

  it('keeps a discounted line separate when the same variant is scanned again', () => {
    let cart = addItem(emptyCart(), anItem(), 'l1');
    cart = setLineDiscount(cart, 'l1', { kind: 'percent', basisPoints: 500 });
    cart = addItem(cart, anItem(), 'l2');

    expect(cart.lines.map((line) => line.id)).toEqual(['l1', 'l2']);
  });

  it('gives every manual item its own line', () => {
    const manual = anItem({ productId: null, variantId: null, name: 'Gift wrap' });
    let cart = addItem(emptyCart(), manual, 'l1');
    cart = addItem(cart, manual, 'l2');

    expect(cart.lines).toHaveLength(2);
  });

  it('removes a line when its quantity drops to zero', () => {
    const cart = setQuantity(addItem(emptyCart(), anItem(), 'l1'), 'l1', Quantity.of(0));

    expect(cart.lines).toHaveLength(0);
  });

  it('stops adding lines at the sales limit', () => {
    let cart = emptyCart();
    for (let index = 0; index < MAX_CART_LINES + 1; index += 1) {
      cart = addItem(cart, anItem({ variantId: `v${index}` }), `l${index}`);
    }

    expect(cart.lines).toHaveLength(MAX_CART_LINES);
  });

  it('applies a code once, whatever its case or spacing', () => {
    let cart = applyCode(emptyCart(), voucher);
    cart = applyCode(cart, { ...voucher, code: 'gold 7xk2', amount: inr('150') });

    expect(cart.codes).toHaveLength(1);
    expect(cart.codes[0]?.amount).toEqual(inr('150'));
    expect(removeCode(cart, 'GOLD7XK2').codes).toHaveLength(0);
    expect(normalizeCode(' gold-7xk2 ')).toBe('GOLD7XK2');
  });

  it('counts whole units per line and a fractional line as one item', () => {
    let cart = addItem(emptyCart(), anItem(), 'l1', Quantity.of(3));
    cart = addItem(
      cart,
      anItem({ variantId: 'rice', unit: 'kg' }),
      'l2',
      Quantity.of('1.25', 'kg'),
    );

    expect(itemCount(cart)).toBe(4);
  });
});
