import { Money } from '@pravah/kernel';
import { screen, userEvent } from '@testing-library/react-native';
import { renderWithProviders } from '@/test-utils/render';
import { inr } from '../cart/test-fixtures';
import { type TenderPlan } from '../cart/tenders';
import { PaymentPanel, type PaymentPanelProps } from './PaymentPanel';

// Icon fonts are native assets Jest cannot load; a host element stands in for the glyph.
jest.mock('@expo/vector-icons/Ionicons', () => 'Ionicons');

let sequence = 0;

async function renderPanel(overrides: Partial<PaymentPanelProps> = {}) {
  const onComplete = jest.fn<void, [TenderPlan]>();
  await renderWithProviders(
    <PaymentPanel
      grandTotal={inr('236')}
      voucherTotal={Money.zero('INR')}
      hasCustomer={false}
      locale="en-IN"
      newId={() => {
        sequence += 1;
        return `tender-${sequence}`;
      }}
      completing={false}
      blockedReason={null}
      onComplete={onComplete}
      {...overrides}
    />,
  );
  return onComplete;
}

describe('PaymentPanel (split payments)', () => {
  it('takes the whole bill in cash and shows the change to give back', async () => {
    const onComplete = await renderPanel();
    const user = userEvent.setup();

    await user.press(screen.getByTestId('payment-add-cash'));
    await user.type(screen.getByLabelText('Cash received'), '500');

    expect(screen.getByTestId('payment-due')).toHaveTextContent('₹0.00');
    expect(screen.getByText('Change to give: ₹264.00')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Complete sale' }));

    expect(onComplete).toHaveBeenCalledTimes(1);
    const plan = onComplete.mock.calls[0]?.[0];
    expect(plan?.change).toEqual(inr('264'));
    expect(plan?.settled).toEqual(inr('236'));
    expect(plan?.tenders).toHaveLength(1);
  });

  it('splits the bill across cash and UPI, pre-filling what is still due', async () => {
    const onComplete = await renderPanel();
    const user = userEvent.setup();

    await user.press(screen.getByTestId('payment-add-cash'));
    const cashAmount = screen.getByTestId('tender-cash-amount');
    await user.clear(cashAmount);
    await user.type(cashAmount, '100');
    expect(screen.getByTestId('payment-due')).toHaveTextContent('₹136.00');

    await user.press(screen.getByTestId('payment-add-upi'));
    expect(screen.getByTestId('tender-upi-amount')).toHaveDisplayValue('136');
    await user.press(screen.getByRole('button', { name: 'Complete sale' }));

    const plan = onComplete.mock.calls[0]?.[0];
    expect(plan?.tenders.map((tender) => tender.method)).toEqual(['cash', 'upi']);
    expect(plan?.outstanding).toEqual(inr('0'));
  });

  it('refuses a split that adds up to more than the bill', async () => {
    const onComplete = await renderPanel();
    const user = userEvent.setup();

    await user.press(screen.getByTestId('payment-add-card'));
    await user.press(screen.getByTestId('payment-add-upi'));
    const upiAmount = screen.getByTestId('tender-upi-amount');
    await user.clear(upiAmount);
    await user.type(upiAmount, '10');

    expect(screen.getByRole('alert')).toHaveTextContent(/Payments add up to more than the bill/);
    expect(screen.getByRole('button', { name: 'Complete sale' })).toBeDisabled();
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('leaves a remainder unpaid only when the customer is named', async () => {
    await renderPanel();
    const user = userEvent.setup();
    await user.press(screen.getByTestId('payment-add-upi'));
    const upiAmount = screen.getByTestId('tender-upi-amount');
    await user.clear(upiAmount);
    await user.type(upiAmount, '200');

    expect(screen.getByRole('alert')).toHaveTextContent(
      /Add the customer before leaving part of the bill unpaid/,
    );
  });

  it('records a credit remainder for a named customer', async () => {
    const onComplete = await renderPanel({ hasCustomer: true });
    const user = userEvent.setup();
    await user.press(screen.getByTestId('payment-add-upi'));
    const upiAmount = screen.getByTestId('tender-upi-amount');
    await user.clear(upiAmount);
    await user.type(upiAmount, '200');

    expect(screen.getByText("₹36.00 stays on the customer's account")).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Complete sale' }));
    expect(onComplete.mock.calls[0]?.[0].outstanding).toEqual(inr('36'));
  });

  it('counts vouchers taken as payment and explains a blocked sale', async () => {
    await renderPanel({
      voucherTotal: inr('36'),
      blockedReason: 'You are offline. Sales need a connection.',
    });

    expect(screen.getByTestId('payment-due')).toHaveTextContent('₹200.00');
    expect(screen.getByText('You are offline. Sales need a connection.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Complete sale' })).toBeDisabled();
  });
});
