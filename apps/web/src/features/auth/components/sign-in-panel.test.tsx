import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { messages, renderWithIntl } from '../test-utils';
import { SignInPanel } from './sign-in-panel';

const actions = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  sendSignInLink: vi.fn(),
  sendSignInCode: vi.fn(),
  startGoogleSignIn: vi.fn(),
}));

vi.mock('../server/actions', () => actions);

const t = messages.auth;
const ALL_PROVIDERS = { email: true, phone: true, google: true, signUp: true };

beforeEach(() => {
  for (const action of Object.values(actions)) {
    action.mockReset();
    action.mockResolvedValue({ ok: true, data: undefined });
  }
});

describe('SignInPanel', () => {
  it('validates the password form on the client before calling the server', async () => {
    const user = userEvent.setup();
    renderWithIntl(<SignInPanel next="/app/chai-point" providers={ALL_PROVIDERS} />);

    await user.click(screen.getByRole('button', { name: t.signIn.submit }));
    expect(await screen.findByText(t.validation.EMAIL_REQUIRED)).toBeInTheDocument();
    expect(screen.getByText(t.validation.PASSWORD_REQUIRED)).toBeInTheDocument();

    await user.type(screen.getByLabelText(t.fields.email), 'asha@');
    await user.click(screen.getByRole('button', { name: t.signIn.submit }));
    expect(await screen.findByText(t.validation.EMAIL_INVALID)).toBeInTheDocument();
    expect(actions.signInWithPassword).not.toHaveBeenCalled();
  });

  it('submits normalised credentials with the remember-device choice and next', async () => {
    const user = userEvent.setup();
    renderWithIntl(<SignInPanel next="/app/chai-point" providers={ALL_PROVIDERS} />);

    await user.type(screen.getByLabelText(t.fields.email), '  Asha@Example.com ');
    await user.type(
      screen.getByLabelText(t.fields.password, { selector: 'input' }),
      'chai-and-biscuits',
    );
    await user.click(screen.getByRole('checkbox', { name: t.signIn.rememberDevice }));
    await user.click(screen.getByRole('button', { name: t.signIn.submit }));

    await waitFor(() =>
      expect(actions.signInWithPassword).toHaveBeenCalledWith({
        email: 'asha@example.com',
        password: 'chai-and-biscuits',
        rememberDevice: false,
        next: '/app/chai-point',
      }),
    );
  });

  it('shows the translated server error on the form', async () => {
    actions.signInWithPassword.mockResolvedValue({
      ok: false,
      error: {
        code: 'IDENTITY_INVALID_CREDENTIALS',
        message: messages.errors.IDENTITY_INVALID_CREDENTIALS,
        fieldErrors: {},
      },
    });
    const user = userEvent.setup();
    renderWithIntl(<SignInPanel next={null} providers={ALL_PROVIDERS} />);
    await user.type(screen.getByLabelText(t.fields.email), 'asha@example.com');
    await user.type(
      screen.getByLabelText(t.fields.password, { selector: 'input' }),
      'wrong-password',
    );
    await user.click(screen.getByRole('button', { name: t.signIn.submit }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(messages.errors.IDENTITY_INVALID_CREDENTIALS);
  });

  it('switches between password, e-mail link and phone code', async () => {
    const user = userEvent.setup();
    renderWithIntl(<SignInPanel next={null} providers={ALL_PROVIDERS} />);

    await user.click(screen.getByRole('tab', { name: t.methods.emailLink }));
    expect(screen.getByText(t.magicLink.description)).toBeInTheDocument();
    expect(
      screen.queryByLabelText(t.fields.password, { selector: 'input' }),
    ).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(t.fields.email), 'asha@example.com');
    await user.click(screen.getByRole('button', { name: t.magicLink.submit }));
    await waitFor(() =>
      expect(actions.sendSignInLink).toHaveBeenCalledWith({
        email: 'asha@example.com',
        next: null,
      }),
    );

    await user.click(screen.getByRole('tab', { name: t.methods.phone }));
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByText(t.phoneCode.description)).toBeInTheDocument();
    await user.type(within(panel).getByRole('textbox', { name: t.fields.phone }), '98765 43210');
    await user.click(within(panel).getByRole('button', { name: t.phoneCode.submit }));
    await waitFor(() =>
      expect(actions.sendSignInCode).toHaveBeenCalledWith({ phone: '+919876543210', next: null }),
    );
  });

  it('explains disabled providers instead of failing', async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <SignInPanel
        next={null}
        providers={{ email: true, phone: false, google: false, signUp: true }}
        defaultMethod="phone"
      />,
    );
    expect(screen.getByText(t.phoneCode.unavailable)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t.phoneCode.submit })).toBeDisabled();

    const google = screen.getByRole('button', { name: t.google.continue });
    expect(google).toBeDisabled();
    await user.hover(google.parentElement ?? google);
    expect(await screen.findAllByText(t.google.unavailable)).not.toHaveLength(0);
    expect(actions.startGoogleSignIn).not.toHaveBeenCalled();
  });

  it('starts Google sign-in when it is configured', async () => {
    const user = userEvent.setup();
    renderWithIntl(<SignInPanel next="/account" providers={ALL_PROVIDERS} />);
    await user.click(screen.getByRole('button', { name: t.google.continue }));
    await waitFor(() =>
      expect(actions.startGoogleSignIn).toHaveBeenCalledWith({
        next: '/account',
        purpose: 'sign-in',
      }),
    );
  });
});
