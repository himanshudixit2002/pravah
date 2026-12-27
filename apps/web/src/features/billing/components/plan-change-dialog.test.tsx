import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/features/company/shared/test-utils';
import { PlanChangeDialog } from './plan-change-dialog';

const actions = vi.hoisted(() => ({ previewPlanChange: vi.fn(), changePlan: vi.fn() }));
vi.mock('../actions', () => actions);

const inr = (amount: string) => ({ amount, currency: 'INR' });

const props = {
  orgSlug: 'chai-point',
  currentPlanName: 'Growth',
  subscriptionVersion: 3,
  timeZone: 'Asia/Kolkata',
};

describe('PlanChangeDialog', () => {
  beforeEach(() => {
    actions.previewPlanChange.mockReset();
    actions.changePlan.mockReset();
  });

  it('previews the prorated upgrade before charging and confirms with the version', async () => {
    actions.previewPlanChange.mockResolvedValue({
      ok: true,
      data: {
        kind: 'upgrade',
        effectiveAt: '2026-10-26T06:30:00.000Z',
        proration: {
          totalDays: 30,
          remainingDays: 20,
          credit: inr('66600'),
          charge: inr('199933'),
          net: inr('133333'),
        },
        dueNow: inr('157333'),
      },
    });
    actions.changePlan.mockResolvedValue({ ok: true, data: { kind: 'upgrade' } });
    const onClose = vi.fn();
    const user = userEvent.setup();
    renderWithIntl(
      <PlanChangeDialog {...props} target={{ code: 'pro', name: 'Pro' }} onClose={onClose} />,
    );

    const dialog = await screen.findByRole('dialog', { name: 'Switch to Pro' });
    expect(await within(dialog).findByText('20 of 30 days left in this period')).toBeInTheDocument();
    expect(within(dialog).getByText('₹1,999.33')).toBeInTheDocument();
    expect(within(dialog).getByText('₹666.00')).toBeInTheDocument();
    expect(within(dialog).getByText('₹1,333.33')).toBeInTheDocument();
    expect(within(dialog).getByText('₹1,573.33')).toBeInTheDocument();
    expect(
      within(dialog).getByText('Pro starts now. You pay the difference for the rest of this period.'),
    ).toBeInTheDocument();
    expect(actions.previewPlanChange).toHaveBeenCalledWith({ orgSlug: 'chai-point', planCode: 'pro' });

    await user.click(within(dialog).getByRole('button', { name: 'Upgrade now' }));
    await waitFor(() =>
      expect(actions.changePlan).toHaveBeenCalledWith({
        orgSlug: 'chai-point',
        planCode: 'pro',
        expectedVersion: 3,
      }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('explains a downgrade happens at the end of the period, with nothing due now', async () => {
    actions.previewPlanChange.mockResolvedValue({
      ok: true,
      data: {
        kind: 'downgrade_scheduled',
        effectiveAt: '2026-11-20T18:30:00.000Z',
        proration: null,
        dueNow: null,
      },
    });
    renderWithIntl(
      <PlanChangeDialog {...props} target={{ code: 'starter', name: 'Starter' }} onClose={vi.fn()} />,
    );
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText(
        'You move to Starter on 21 Nov 2026. Until then you keep everything in Growth.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Schedule the change' })).toBeEnabled();
  });

  it('shows why a change is not possible and keeps confirm disabled', async () => {
    actions.previewPlanChange.mockResolvedValue({
      ok: false,
      error: { code: 'BILLING_SUBSCRIPTION_PAST_DUE', message: 'Settle the overdue invoice first.', fieldErrors: {} },
    });
    renderWithIntl(
      <PlanChangeDialog {...props} target={{ code: 'pro', name: 'Pro' }} onClose={vi.fn()} />,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Settle the overdue invoice first.');
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
  });
});
