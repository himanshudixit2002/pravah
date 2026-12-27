import { Quantity } from '@pravah/kernel';
import { screen } from '@testing-library/react-native';
import { renderWithProviders } from '@/test-utils/render';
import { CartTotalsView } from './CartTotalsView';
import { priceCart } from './pricing';
import { aLine, cartWith, inr } from './test-fixtures';

describe('CartTotalsView (POS cart math on screen)', () => {
  it('shows subtotal, discounts, GST, round-off and the rupee total', async () => {
    const cart = cartWith(
      [
        aLine('l1', { unitPrice: inr('99.99'), taxRateBasisPoints: 500, quantity: Quantity.of(2) }),
        aLine('l2', {
          variantId: 'v2',
          unitPrice: inr('50'),
          discount: { kind: 'flat', amount: inr('5') },
        }),
      ],
      { billDiscount: { kind: 'percent', basisPoints: 1000 } },
    );
    const totals = priceCart(cart);
    if (!totals.ok) throw new Error(totals.error.code);
    await renderWithProviders(<CartTotalsView totals={totals} locale="en-IN" />);

    expect(screen.getByText('₹249.98')).toBeOnTheScreen();
    expect(screen.getByTestId('cart-totals-discounts')).toHaveTextContent(
      `Discounts-${totals.value.discountTotal.format({ locale: 'en-IN' })}`,
    );
    expect(screen.getByTestId('cart-totals-grand')).toHaveTextContent(
      `Total${totals.value.grandTotal.format({ locale: 'en-IN' })}`,
    );
    expect(totals.value.grandTotal.amount % 100n).toBe(0n);
  });

  it('shows vouchers taken as payment and what is left to collect', async () => {
    const totals = priceCart(
      cartWith([aLine('l1', { unitPrice: inr('500') })], {
        codes: [
          {
            code: 'GOLD7XK2',
            kind: 'voucher',
            amount: inr('100'),
            treatment: 'promotional_expense',
            campaignName: null,
            reservationId: null,
          },
        ],
      }),
    );
    if (!totals.ok) throw new Error(totals.error.code);
    await renderWithProviders(<CartTotalsView totals={totals} locale="en-IN" />);

    expect(screen.getByTestId('cart-totals-grand')).toHaveTextContent('Total₹590.00');
    expect(screen.getByTestId('cart-totals-payable')).toHaveTextContent('To collect₹490.00');
  });

  it('says why a bill cannot be priced, with the code', async () => {
    const totals = priceCart(
      cartWith([aLine('l1', { discount: { kind: 'flat', amount: inr('150') } })]),
    );
    await renderWithProviders(<CartTotalsView totals={totals} locale="en-IN" />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      /The discount is more than the amount it applies to\./,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/BUSINESS_CART_DISCOUNT_TOO_LARGE/);
  });

  it('renders in Hindi', async () => {
    const totals = priceCart(cartWith([aLine('l1')]));
    await renderWithProviders(<CartTotalsView totals={totals} locale="hi-IN" />, 'hi-IN');

    expect(screen.getByText('कुल')).toBeOnTheScreen();
    expect(screen.getByText('₹118.00')).toBeOnTheScreen();
  });
});
