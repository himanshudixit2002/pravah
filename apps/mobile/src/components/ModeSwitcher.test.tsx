import { screen, userEvent } from '@testing-library/react-native';
import { renderWithProviders } from '../test-utils/render';
import { ModeSwitcher } from './ModeSwitcher';

describe('ModeSwitcher', () => {
  it('shows the active mode as selected and reports a switch to business', async () => {
    const onChange = jest.fn();
    await renderWithProviders(
      <ModeSwitcher mode="customer" businessAvailable onChange={onChange} />,
    );
    const user = userEvent.setup();

    expect(screen.getByRole('tab', { name: 'Customer' })).toBeSelected();
    expect(screen.getByRole('tab', { name: 'Business' })).not.toBeSelected();
    await user.press(screen.getByRole('tab', { name: 'Business' }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('business');
  });

  it('does not report the mode that is already active', async () => {
    const onChange = jest.fn();
    await renderWithProviders(
      <ModeSwitcher mode="business" businessAvailable onChange={onChange} />,
    );

    await userEvent.setup().press(screen.getByRole('tab', { name: 'Business' }));

    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps business mode disabled without a membership and says how to get it', async () => {
    const onChange = jest.fn();
    await renderWithProviders(
      <ModeSwitcher mode="customer" businessAvailable={false} onChange={onChange} />,
    );
    const business = screen.getByRole('tab', { name: 'Business' });

    expect(business).toBeDisabled();
    await userEvent.setup().press(business);

    expect(onChange).not.toHaveBeenCalled();
    expect(
      screen.getByText('Business mode appears once you join or create a business.'),
    ).toBeOnTheScreen();
  });

  it('renders in Hindi', async () => {
    await renderWithProviders(
      <ModeSwitcher mode="customer" businessAvailable onChange={jest.fn()} />,
      'hi-IN',
    );

    expect(screen.getByRole('tab', { name: 'ग्राहक' })).toBeSelected();
    expect(screen.getByRole('tab', { name: 'व्यवसाय' })).toBeOnTheScreen();
  });
});
