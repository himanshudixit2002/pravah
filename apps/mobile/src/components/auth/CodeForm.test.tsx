import { IdentityErrors } from '@pravah/identity-access';
import { err, ok } from '@pravah/kernel';
import { act, screen, userEvent } from '@testing-library/react-native';
import { renderWithProviders } from '../../test-utils/render';
import { CodeForm, RESEND_DELAY_MS } from './CodeForm';

function renderForm(props: Partial<Parameters<typeof CodeForm>[0]> = {}) {
  return renderWithProviders(
    <CodeForm
      label="6-digit code"
      submitLabel="Verify"
      submittingLabel="Verifying"
      onSubmit={() => Promise.resolve(ok())}
      {...props}
    />,
  );
}

describe('CodeForm', () => {
  it('submits by itself once six digits are entered', async () => {
    const onSubmit = jest.fn(() => Promise.resolve(ok()));
    await renderForm({ onSubmit });

    await userEvent.setup().type(screen.getByLabelText('6-digit code'), '123456');

    expect(onSubmit).toHaveBeenCalledWith('123456');
  });

  it('shows the translated error, clears the code and keeps the button disabled until complete', async () => {
    const onSubmit = jest.fn(() => Promise.resolve(err(IdentityErrors.OtpInvalid())));
    await renderForm({ onSubmit });

    await userEvent.setup().type(screen.getByLabelText('6-digit code'), '000000');

    expect(await screen.findByText('That code is not correct.')).toBeOnTheScreen();
    expect(screen.getByText('Error code: IDENTITY_OTP_INVALID')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Verify' })).toBeDisabled();
  });

  it('offers resending only after the delay', async () => {
    jest.useFakeTimers();
    const onResend = jest.fn(() => Promise.resolve(ok()));
    await renderForm({ onResend, sentAt: Date.now() });

    expect(screen.getByRole('button', { name: /Resend code in 30 s/ })).toBeDisabled();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(RESEND_DELAY_MS + 1000);
    });
    const resend = screen.getByRole('button', { name: 'Resend code' });
    expect(resend).toBeEnabled();
    jest.useRealTimers();

    await userEvent.setup().press(resend);
    expect(onResend).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('A new code is on its way.')).toBeOnTheScreen();
  });
});
