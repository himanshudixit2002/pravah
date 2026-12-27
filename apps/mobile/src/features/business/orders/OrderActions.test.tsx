import { screen, userEvent } from '@testing-library/react-native';
import { renderWithProviders } from '@/test-utils/render';
import { type OrderSummaryDto } from '../data/gateways/orders';
import { OrderActions } from './OrderActions';

type Facts = Pick<OrderSummaryDto, 'status' | 'fulfilmentMethod' | 'paymentMode' | 'paymentStatus'>;

function order(overrides: Partial<Facts>): Facts {
  return {
    status: 'placed',
    fulfilmentMethod: 'own_delivery',
    paymentMode: 'pay_on_delivery',
    paymentStatus: 'unpaid',
    ...overrides,
  };
}

async function renderActions(facts: Facts, onAction = jest.fn(), allowed = true) {
  await renderWithProviders(
    <OrderActions order={facts} allowed={allowed} busy={null} onAction={onAction} />,
  );
  return onAction;
}

describe('OrderActions', () => {
  it('offers confirm and cancel for a new order and reports the press', async () => {
    const onAction = await renderActions(order({}));

    expect(screen.getByRole('button', { name: 'Confirm order' })).toBeEnabled();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Confirm order' }));

    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'confirm', input: 'note' }),
    );
    expect(screen.getByRole('button', { name: 'Cancel order' })).toBeOnTheScreen();
  });

  it('keeps an unpaid online order unconfirmable and says why', async () => {
    const onAction = await renderActions(
      order({ paymentMode: 'pay_online', paymentStatus: 'unpaid' }),
    );

    const confirm = screen.getByRole('button', { name: 'Confirm order' });
    expect(confirm).toBeDisabled();
    expect(screen.getByText('Waiting for the online payment.')).toBeOnTheScreen();
    await userEvent.setup().press(confirm);
    expect(onAction).not.toHaveBeenCalled();
  });

  it('shows the next step for a packed order by fulfilment method', async () => {
    await renderActions(order({ status: 'packed', fulfilmentMethod: 'courier' }));
    expect(screen.getByRole('button', { name: 'Hand to courier' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Out for delivery' })).not.toBeOnTheScreen();
  });

  it('hands a packed pickup over at the counter', async () => {
    await renderActions(order({ status: 'packed', fulfilmentMethod: 'pickup' }));
    expect(screen.getByRole('button', { name: 'Mark handed over' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Hand to courier' })).not.toBeOnTheScreen();
  });

  it('asks for proof to finish a delivery and offers no cancel on the way', async () => {
    const onAction = await renderActions(order({ status: 'out_for_delivery' }));

    await userEvent.setup().press(screen.getByRole('button', { name: 'Mark delivered' }));

    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ input: 'proof' }));
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeOnTheScreen();
  });

  it('records a return after delivery and nothing for a cancelled order', async () => {
    await renderActions(order({ status: 'delivered' }));
    expect(screen.getByRole('button', { name: 'Record a return' })).toBeOnTheScreen();
  });

  it('says there is nothing left to do for a closed order', async () => {
    await renderActions(order({ status: 'cancelled' }));
    expect(screen.queryByRole('button')).not.toBeOnTheScreen();
    expect(screen.getByText('Nothing left to do for this order.')).toBeOnTheScreen();
  });

  it('shows no buttons to a member who cannot manage orders', async () => {
    await renderActions(order({}), jest.fn(), false);
    expect(screen.queryByRole('button')).not.toBeOnTheScreen();
    expect(screen.getByText('Your role can view orders but not update them.')).toBeOnTheScreen();
  });
});
