import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/features/company/shared/test-utils';
import { AccountClosureCard } from './account-closure-card';

const actions = vi.hoisted(() => ({
  requestClosure: vi.fn(),
  cancelClosure: vi.fn(),
}));
vi.mock('../actions', () => actions);

const props = {
  orgSlug: 'chai-point',
  organizationName: 'Chai Point',
  timeZone: 'Asia/Kolkata',
  scheduledFor: null,
  graceDays: 30,
  canClose: true,
};

describe('AccountClosureCard', () => {
  beforeEach(() => {
    actions.requestClosure.mockReset();
    actions.cancelClosure.mockReset();
  });

  it('asks twice and only accepts the exact business address', async () => {
    actions.requestClosure.mockResolvedValue({ ok: true, data: {} });
    const user = userEvent.setup();
    renderWithIntl(<AccountClosureCard {...props} />);

    await user.click(screen.getByRole('button', { name: 'Close account…' }));
    expect(screen.getByRole('dialog', { name: 'Close Chai Point?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    const confirm = screen.getByRole('button', { name: 'Close account' });
    expect(confirm).toBeDisabled();
    await user.type(screen.getByLabelText('Business address'), 'chai-poin');
    expect(confirm).toBeDisabled();
    await user.type(screen.getByLabelText('Business address'), 't');
    expect(confirm).toBeEnabled();
    await user.click(confirm);

    await waitFor(() =>
      expect(actions.requestClosure).toHaveBeenCalledWith({
        orgSlug: 'chai-point',
        confirmSlug: 'chai-point',
      }),
    );
  });

  it('offers to keep the account while a closure is scheduled', async () => {
    actions.cancelClosure.mockResolvedValue({ ok: true, data: {} });
    const user = userEvent.setup();
    renderWithIntl(<AccountClosureCard {...props} scheduledFor="2026-11-25T06:30:00.000Z" />);
    expect(screen.getByText(/Chai Point closes on 25 Nov 2026/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Keep my account' }));
    await waitFor(() =>
      expect(actions.cancelClosure).toHaveBeenCalledWith({ orgSlug: 'chai-point' }),
    );
  });

  it('explains why members without the permission cannot close', () => {
    renderWithIntl(<AccountClosureCard {...props} canClose={false} />);
    expect(screen.getByRole('button', { name: 'Close account…' })).toBeDisabled();
    expect(screen.getByText('Only the owner can close the account.')).toBeInTheDocument();
  });
});
