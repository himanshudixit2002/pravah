import { Money, Quantity } from '@pravah/kernel';
import { emptyCart, type Cart, type CartItem, type CartLine } from './cart';

/** Rupees to `Money` for readable tests: `inr('99.99')`. */
export function inr(major: string): Money {
  return Money.fromMajor(major, 'INR');
}

/** A catalog-like item; override what the test is about. */
export function anItem(overrides: Partial<CartItem> = {}): CartItem {
  return {
    productId: 'product-tea',
    variantId: 'variant-tea',
    name: 'Masala tea 250 g',
    sku: 'TEA-250',
    hsnSac: '0902',
    unit: 'pcs',
    unitPrice: inr('100'),
    taxRateBasisPoints: 1800,
    cessBasisPoints: 0,
    priceIncludesTax: false,
    ...overrides,
  };
}

export function aLine(id: string, overrides: Partial<CartLine> = {}): CartLine {
  return {
    ...anItem(),
    id,
    quantity: Quantity.of(1, 'pcs'),
    discount: null,
    ...overrides,
  };
}

export function cartWith(lines: readonly CartLine[], overrides: Partial<Cart> = {}): Cart {
  return { ...emptyCart(), lines, ...overrides };
}
