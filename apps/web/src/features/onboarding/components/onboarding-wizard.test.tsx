import { defaultPlans, toPlanDto } from '@pravah/billing-plans';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { messages, renderWithIntl } from '@/features/auth/test-utils';
import { stepStates } from '../lib/steps';
import { type WizardView } from '../lib/view';
import { OnboardingWizard } from './onboarding-wizard';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const actions = vi.hoisted(() => ({
  checkSlugAvailability: vi.fn(),
  createBusiness: vi.fn(),
  updateBusiness: vi.fn(),
  updateProfile: vi.fn(),
  saveBranding: vi.fn(),
  saveTaxDetails: vi.fn(),
  saveAddress: vi.fn(),
  saveOpeningHours: vi.fn(),
  createFirstProduct: vi.fn(),
  loadSampleDataAction: vi.fn(),
}));
vi.mock('../server/actions', () => actions);

const t = messages.onboarding;
const PLANS = defaultPlans().map(toPlanDto);

const setupView: WizardView = {
  phase: 'setup',
  current: 'plan',
  states: stepStates({ checklist: null, sampleDataLoaded: false }),
  percent: 0,
  plans: PLANS,
  preselectedPlan: null,
  organization: null,
  branch: null,
  tax: null,
  subscription: null,
  sampleDataLoaded: false,
};

const done = (keys: readonly string[]) => ({
  steps: keys.map((key) => ({ key, completedAt: '2026-10-26T10:00:00.000Z' })),
});

const organizationView: WizardView = {
  ...setupView,
  phase: 'organization',
  current: 'tax_details',
  states: stepStates({ checklist: done(['business_type', 'profile']), sampleDataLoaded: false }),
  percent: 20,
  organization: {
    slug: 'chai-point',
    displayName: 'Chai Point',
    legalName: '',
    businessType: 'food_beverage',
    categoryKeys: ['cafe'],
    logoFileId: null,
    logoUrl: null,
    brandColor: null,
    version: 3,
    active: false,
  },
  tax: { gstin: null, pan: null },
};

function renderWizard(view: WizardView) {
  return renderWithIntl(<OnboardingWizard view={view} storefrontPrefix="localhost:3000/b/" />);
}

beforeEach(() => {
  router.push.mockReset();
  for (const action of Object.values(actions)) action.mockReset();
  actions.checkSlugAvailability.mockResolvedValue({ ok: true, data: { status: 'available' } });
  actions.createBusiness.mockResolvedValue({ ok: true, data: undefined });
  actions.saveTaxDetails.mockResolvedValue({ ok: true, data: undefined });
});

describe('OnboardingWizard', () => {
  it('walks plan → business type → profile in the browser and creates the business', async () => {
    const user = userEvent.setup();
    renderWizard(setupView);
    expect(screen.getByRole('heading', { level: 2, name: t.steps.plan.title })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: t.nav.continue }));
    expect(
      screen.getByRole('heading', { level: 2, name: t.steps.business_type.title }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: t.nav.continue }));
    expect(
      await screen.findByText(messages.onboarding.validation.TYPE_REQUIRED),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('radio', { name: new RegExp(t.business.types.food_beverage) }),
    );
    await user.click(screen.getByRole('checkbox', { name: t.business.categories.cafe }));
    await user.click(screen.getByRole('button', { name: t.nav.continue }));
    expect(
      await screen.findByRole('heading', { level: 2, name: t.steps.profile.title }),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText(t.profile.displayName), 'Chai Point');
    expect(screen.getByLabelText(t.profile.slug)).toHaveValue('chai-point');
    expect(await screen.findByText(t.profile.slugAvailable)).toBeInTheDocument();
    expect(actions.checkSlugAvailability).toHaveBeenCalledWith({ slug: 'chai-point' });

    await user.click(screen.getByRole('button', { name: t.profile.create }));
    await waitFor(() =>
      expect(actions.createBusiness).toHaveBeenCalledWith({
        planCode: 'starter',
        trial: true,
        businessType: 'food_beverage',
        categoryKeys: ['cafe'],
        displayName: 'Chai Point',
        legalName: '',
        slug: 'chai-point',
      }),
    );
  });

  it('goes back without losing what was chosen', async () => {
    const user = userEvent.setup();
    renderWizard(setupView);
    await user.click(screen.getByRole('button', { name: t.nav.continue }));
    await user.click(screen.getByRole('radio', { name: new RegExp(t.business.types.services) }));
    await user.click(screen.getByRole('button', { name: t.nav.continue }));
    await screen.findByRole('heading', { level: 2, name: t.steps.profile.title });
    await user.click(screen.getByRole('button', { name: t.nav.back }));
    expect(
      screen.getByRole('radio', { name: new RegExp(t.business.types.services) }),
    ).toHaveAttribute('aria-checked', 'true');
  });

  it('keeps later steps closed until the business exists', () => {
    renderWizard(setupView);
    const checklist = screen.getByRole('navigation', { name: t.progress.label });
    expect(
      within(checklist).queryByRole('button', { name: new RegExp(t.steps.address.title) }),
    ).toBeNull();
  });

  it('moves between saved steps through the URL once the business exists', async () => {
    const user = userEvent.setup();
    renderWizard(organizationView);
    expect(await screen.findByLabelText(t.tax.gstin)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: t.nav.skip }));
    expect(router.push).toHaveBeenLastCalledWith('/onboarding?org=chai-point&step=address');

    await user.click(screen.getByRole('button', { name: t.nav.back }));
    expect(router.push).toHaveBeenLastCalledWith('/onboarding?org=chai-point&step=branding');

    const checklist = screen.getByRole('navigation', { name: t.progress.label });
    await user.click(
      within(checklist).getByRole('button', { name: new RegExp(t.steps.opening_hours.title) }),
    );
    expect(router.push).toHaveBeenLastCalledWith('/onboarding?org=chai-point&step=opening_hours');
  });

  it('saves a step through its action with the organization', async () => {
    const user = userEvent.setup();
    renderWizard(organizationView);
    await user.type(await screen.findByLabelText(t.tax.gstin), '27abcde1234f1z5');
    expect(screen.getByLabelText(t.tax.pan)).toHaveValue('ABCDE1234F');
    await user.click(screen.getByRole('button', { name: t.nav.save }));
    await waitFor(() =>
      expect(actions.saveTaxDetails).toHaveBeenCalledWith({
        gstin: '27ABCDE1234F1Z5',
        pan: 'ABCDE1234F',
        orgSlug: 'chai-point',
      }),
    );
  });

  it('shows a save error on the step form', async () => {
    actions.saveTaxDetails.mockResolvedValue({
      ok: false,
      error: { code: 'CONFLICT', message: messages.errors.CONFLICT, fieldErrors: {} },
    });
    const user = userEvent.setup();
    renderWizard(organizationView);
    await user.click(await screen.findByRole('button', { name: t.nav.save }));
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.errors.CONFLICT);
  });
});
