import { screen } from '@testing-library/react-native';
import { renderWithProviders } from '@/test-utils/render';
import { DAY, iso, order } from '../testing/fixtures';
import { OrderStatusTimeline } from './OrderStatusTimeline';

const base = {
  placedAt: iso(-3 * DAY),
  confirmedAt: iso(-2 * DAY),
  packedAt: iso(-DAY),
  shippedAt: null,
  outForDeliveryAt: null,
  deliveredAt: null,
  cancelledAt: null,
  returnedAt: null,
};

describe('OrderStatusTimeline', () => {
  it('shows a delivery on its way: done steps, the active step, then what is left', async () => {
    await renderWithProviders(<OrderStatusTimeline order={order({ status: 'packed', timestamps: base })} />);

    expect(screen.getByLabelText(/^Order placed, Completed/)).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Confirmed by the business, Completed/)).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Packed, In progress/)).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Out for delivery, Pending$/)).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Delivered, Pending$/)).toBeOnTheScreen();
  });

  it('uses pickup wording for a pickup order', async () => {
    await renderWithProviders(
      <OrderStatusTimeline order={order({ status: 'packed', fulfilmentMethod: 'pickup', timestamps: base })} />,
    );

    expect(screen.getByLabelText(/^Ready for pickup, In progress/)).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Picked up, Pending$/)).toBeOnTheScreen();
    expect(screen.queryByLabelText(/^Out for delivery/)).not.toBeOnTheScreen();
  });

  it('marks a cancellation as stopped after the steps the order reached', async () => {
    await renderWithProviders(
      <OrderStatusTimeline
        order={order({
          status: 'cancelled',
          timestamps: { ...base, packedAt: null, cancelledAt: iso(-DAY) },
        })}
      />,
    );

    expect(screen.getByLabelText(/^Confirmed by the business, Completed/)).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Cancelled, Stopped/)).toBeOnTheScreen();
    expect(screen.queryByLabelText(/^Packed/)).not.toBeOnTheScreen();
  });

  it('speaks Hindi', async () => {
    await renderWithProviders(<OrderStatusTimeline order={order({ status: 'placed' })} />, 'hi-IN');

    expect(screen.getByLabelText(/^ऑर्डर दिया गया, जारी है/)).toBeOnTheScreen();
  });
});
