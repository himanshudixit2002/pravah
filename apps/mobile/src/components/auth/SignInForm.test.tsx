import { IdentityErrors } from '@pravah/identity-access';
import { err, ok } from '@pravah/kernel';
import { screen, userEvent } from '@testing-library/react-native';
import { renderWithProviders } from '../../test-utils/render';
import { SignInForm } from './SignInForm';

describe('SignInForm', () => {
  it('rejects an incomplete phone number without calling the server', async () => {
    const onSubmit = jest.fn(() => Promise.resolve(ok()));
    await renderWithProviders(<SignInForm onSubmit={onSubmit} />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Mobile number'), '98765');
    await user.press(screen.getByRole('button', { name: 'Send code' }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('Enter a valid 10-digit mobile number.')).toBeOnTheScreen();
  });

  it('sends the code to the phone number in E.164 form', async () => {
    const onSubmit = jest.fn(() => Promise.resolve(ok()));
    await renderWithProviders(<SignInForm onSubmit={onSubmit} />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Mobile number'), '98765 43210');
    await user.press(screen.getByRole('button', { name: 'Send code' }));

    expect(onSubmit).toHaveBeenCalledWith('phone', '+919876543210');
    expect(screen.queryByText('Enter a valid 10-digit mobile number.')).not.toBeOnTheScreen();
  });

  it('switches to email and normalises the address', async () => {
    const onSubmit = jest.fn(() => Promise.resolve(ok()));
    await renderWithProviders(<SignInForm onSubmit={onSubmit} />);
    const user = userEvent.setup();

    await user.press(screen.getByRole('tab', { name: 'Email' }));
    await user.type(screen.getByLabelText('Email address'), '  Ravi.Kumar@Example.COM ');
    await user.press(screen.getByRole('button', { name: 'Send code' }));

    expect(onSubmit).toHaveBeenCalledWith('email', 'ravi.kumar@example.com');
  });

  it('refuses a malformed email address', async () => {
    const onSubmit = jest.fn(() => Promise.resolve(ok()));
    await renderWithProviders(<SignInForm onSubmit={onSubmit} initialChannel="email" />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Email address'), 'ravi@');
    await user.press(screen.getByRole('button', { name: 'Send code' }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('Enter a valid email address.')).toBeOnTheScreen();
  });

  it('shows the translated server error with its code', async () => {
    const onSubmit = jest.fn(() => Promise.resolve(err(IdentityErrors.RateLimited())));
    await renderWithProviders(<SignInForm onSubmit={onSubmit} />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Mobile number'), '9876543210');
    await user.press(screen.getByRole('button', { name: 'Send code' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Too many attempts/);
    expect(alert).toHaveTextContent(/IDENTITY_RATE_LIMITED/);
  });
});
