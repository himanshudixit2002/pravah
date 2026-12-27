import { defaultPlans, toPlanDto } from '@pravah/billing-plans';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { messages, renderWithIntl } from '@/features/auth/test-utils';
import { PlanStep } from './plan-step';

const PLANS = defaultPlans().map(toPlanDto);
const t = messages.onboarding;

describe('PlanStep', () => {
  it('shows one card per plan with INR prices and the main limits', () => {
    renderWithIntl(
      <PlanStep plans={PLANS} value={{ planCode: '', trial: true }} onSubmit={vi.fn()} />,
    );
    const cards = screen.getAllByRole('radio');
    expect(cards).toHaveLength(3);
    expect(cards[0]).toHaveAccessibleName(/^Starter/);
    expect(screen.getByText(t.plan.free)).toBeInTheDocument();
    expect(screen.getByText('₹999/month')).toBeInTheDocument();
    expect(screen.getByText('or ₹9,990/year')).toBeInTheDocument();
    expect(screen.getByText(t.plan.recommended)).toBeInTheDocument();
    expect(cards[0]).toHaveAttribute('aria-checked', 'true');
  });

  it('selects a plan and submits it with the trial choice', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    renderWithIntl(
      <PlanStep plans={PLANS} value={{ planCode: '', trial: true }} onSubmit={onSubmit} />,
    );

    await user.click(screen.getByRole('radio', { name: /^Growth/ }));
    expect(screen.getByRole('radio', { name: /^Growth/ })).toHaveAttribute('aria-checked', 'true');
    const trial = screen.getByRole('switch', { name: /14-day Pro trial/ });
    expect(trial).toBeChecked();
    await user.click(trial);
    await user.click(screen.getByRole('button', { name: t.nav.continue }));
    expect(onSubmit).toHaveBeenCalledWith({ planCode: 'growth', trial: false });
  });

  it('offers no trial when the top plan itself is chosen', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    renderWithIntl(
      <PlanStep plans={PLANS} value={{ planCode: 'starter', trial: true }} onSubmit={onSubmit} />,
    );
    expect(screen.getByRole('switch')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /^Pro/ }));
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: t.nav.continue }));
    expect(onSubmit).toHaveBeenCalledWith({ planCode: 'pro', trial: false });
  });

  it('opens the feature and limit comparison on demand', async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <PlanStep plans={PLANS} value={{ planCode: '', trial: false }} onSubmit={vi.fn()} />,
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: t.plan.compare }));
    const table = screen.getByRole('table');
    expect(table).toHaveTextContent(t.plan.features.lucky_draws);
    expect(table).toHaveTextContent(t.plan.unlimited);
  });

  it('shows an empty state when the plans could not be loaded', () => {
    renderWithIntl(
      <PlanStep plans={[]} value={{ planCode: '', trial: false }} onSubmit={vi.fn()} />,
    );
    expect(screen.getByText(t.plan.emptyTitle)).toBeInTheDocument();
  });
});
