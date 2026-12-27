import { FixedClock } from '@pravah/kernel';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { messages, renderWithIntl } from '../test-utils';
import { VerifyCodeForm } from './verify-code-form';

const actions = vi.hoisted(() => ({ verifyCode: vi.fn(), resendCode: vi.fn() }));
vi.mock('../server/actions', () => actions);

const t = messages.auth.verify;
const NOW = Date.parse('2026-10-26T10:00:00.000Z');

beforeEach(() => {
  actions.verifyCode.mockReset().mockResolvedValue({ ok: true, data: undefined });
  actions.resendCode.mockReset().mockResolvedValue({ ok: true, data: { sentAt: NOW } });
});

function renderForm(sentAt: number) {
  return renderWithIntl(
    <VerifyCodeForm
      channel="sms"
      purpose="sign-in"
      sentAt={sentAt}
      clock={new FixedClock(new Date(NOW))}
    />,
  );
}

describe('VerifyCodeForm', () => {
  it('submits by itself once a pasted code fills every box', async () => {
    const user = userEvent.setup();
    renderForm(NOW);
    const boxes = screen.getAllByRole('textbox');
    expect(boxes).toHaveLength(6);
    await user.click(boxes[0] ?? document.body);
    await user.paste('123456');
    await waitFor(() => expect(actions.verifyCode).toHaveBeenCalledWith({ code: '123456' }));
    expect(boxes.map((box) => (box as HTMLInputElement).value).join('')).toBe('123456');
  });

  it('types digit by digit across the boxes and ignores letters', async () => {
    const user = userEvent.setup();
    renderForm(NOW);
    const [first] = screen.getAllByRole('textbox');
    await user.click(first ?? document.body);
    await user.keyboard('12a34');
    expect(
      screen
        .getAllByRole('textbox')
        .map((box) => (box as HTMLInputElement).value)
        .join(''),
    ).toBe('1234');
    expect(actions.verifyCode).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: t.submit }));
    expect(await screen.findByText(messages.auth.validation.CODE_INVALID)).toBeInTheDocument();
  });

  it('shows a wrong code as a form error', async () => {
    actions.verifyCode.mockResolvedValue({
      ok: false,
      error: {
        code: 'IDENTITY_OTP_INVALID',
        message: messages.errors.IDENTITY_OTP_INVALID,
        fieldErrors: {},
      },
    });
    const user = userEvent.setup();
    renderForm(NOW);
    await user.click(screen.getAllByRole('textbox')[0] ?? document.body);
    await user.paste('654321');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      messages.errors.IDENTITY_OTP_INVALID,
    );
  });

  it('counts down before a new code can be sent', async () => {
    renderForm(NOW - 12_000);
    const resend = await screen.findByRole('button', { name: /Send a new code in 18s/ });
    expect(resend).toBeDisabled();
  });

  it('sends a new code once the cooldown is over and says so', async () => {
    const user = userEvent.setup();
    renderForm(NOW - 45_000);
    await user.click(await screen.findByRole('button', { name: t.resend }));
    await waitFor(() => expect(actions.resendCode).toHaveBeenCalledWith({}));
    expect(await screen.findByText(t.resent)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Send a new code in 30s/ })).toBeDisabled();
  });

  it('offers a way back to choose another number', () => {
    renderForm(NOW);
    expect(screen.getByRole('link', { name: t.changeTarget })).toHaveAttribute(
      'href',
      '/sign-in?method=phone',
    );
  });
});
