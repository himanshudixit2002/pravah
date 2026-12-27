import 'server-only';
import { type PlanDto } from '@pravah/billing-plans';
import { hasPermission } from '@pravah/kernel';
import { OWNER_ROLE_KEY, type BranchDto, type OrganizationDto } from '@pravah/organizations';
import type { Route } from 'next';
import { redirect } from 'next/navigation';
import { ROUTES } from '@/lib/routing/paths';
import { dashboardBase } from '@/navigation/dashboard';
import { requireOrgActor, requireSignedInActor } from '@/server/actor';
import { getContainer } from '@/server/container';
import { getPublicFileUrl, getPublicPlans, QueryFailedError } from '@/server/query';
import {
  isReachable,
  isWizardStepKey,
  resumeStepKey,
  stepStates,
  type WizardStepKey,
} from '../lib/steps';
import { type WizardBranch, type WizardOrganization, type WizardView } from '../lib/view';

export interface LoadOnboardingParams {
  /** `?org=`: the organization being set up. */
  readonly org: string | null;
  /** `?step=`: the step to show. */
  readonly step: string | null;
  /** `?new=1`: start another business even if one is half set up. */
  readonly fresh: boolean;
  /** `?plan=`: preselected from a pricing link. */
  readonly plan: string | null;
}

const MANAGE = 'organization.manage';

/** Plans for the cards; the plan step shows an empty state when they cannot be read. */
async function plansOrEmpty(): Promise<readonly PlanDto[]> {
  try {
    return await getPublicPlans();
  } catch (error) {
    if (error instanceof QueryFailedError) return [];
    throw error;
  }
}

function chooseStep(requested: string | null, fallback: WizardStepKey, phase: WizardView['phase']) {
  return isWizardStepKey(requested) && isReachable(requested, phase) ? requested : fallback;
}

function toOrganization(org: OrganizationDto, logoUrl: string | null): WizardOrganization {
  return {
    slug: org.slug,
    displayName: org.displayName,
    legalName: org.legalName === org.displayName ? '' : org.legalName,
    businessType: org.businessType,
    categoryKeys: org.categoryKeys,
    logoFileId: org.logoFileId,
    logoUrl,
    brandColor: org.brandColor,
    version: org.version,
    active: org.status === 'active',
  };
}

function toBranch(branch: BranchDto | undefined): WizardBranch | null {
  if (!branch) return null;
  return {
    address: branch.address,
    latitude: branch.latitude,
    longitude: branch.longitude,
    openingHours: branch.openingHours,
  };
}

/**
 * Builds the wizard for this request. Without an organization: the set-up steps. With one: the
 * caller must be able to manage it (others go to its dashboard), and everything the steps edit is
 * read in parallel through the modules.
 */
export async function loadOnboarding(params: LoadOnboardingParams): Promise<WizardView> {
  const [signedIn, container, plans] = await Promise.all([
    requireSignedInActor(ROUTES.onboarding),
    getContainer(),
    plansOrEmpty(),
  ]);
  const preselectedPlan = plans.some((plan) => plan.code === params.plan) ? params.plan : null;
  let slug = params.org;
  if (!slug && !params.fresh) {
    const mine = await container.organizations.queries.listMyOrganizations.execute(signedIn.ctx);
    slug =
      (mine.ok ? mine.value : []).find(
        (org) => org.status === 'onboarding' && org.roleKey === OWNER_ROLE_KEY,
      )?.slug ?? null;
  }

  if (!slug) {
    const states = stepStates({ checklist: null, sampleDataLoaded: false });
    return {
      phase: 'setup',
      current: chooseStep(params.step, resumeStepKey(states, 'setup'), 'setup'),
      states,
      percent: 0,
      plans,
      preselectedPlan,
      organization: null,
      branch: null,
      tax: null,
      subscription: null,
      sampleDataLoaded: false,
    };
  }

  const actor = await requireOrgActor(slug);
  if (!hasPermission(actor.ctx, MANAGE)) redirect(dashboardBase(slug) as Route);
  const { organizations, billing } = container;
  const [checklist, settings, branches, subscription, logo] = await Promise.all([
    organizations.queries.getOnboardingChecklist.execute(actor.ctx),
    organizations.queries.getSettings.execute(actor.ctx),
    organizations.queries.listBranches.execute(actor.ctx),
    billing.getSubscription.execute({}, actor.ctx),
    actor.organization.logoFileId ? getPublicFileUrl(actor.organization.logoFileId) : null,
  ]);
  if (!checklist.ok) throw new QueryFailedError(checklist.error.code);
  if (!settings.ok) throw new QueryFailedError(settings.error.code);
  if (!branches.ok) throw new QueryFailedError(branches.error.code);

  const sampleDataLoaded = settings.value.sampleDataLoadedAt !== null;
  const states = stepStates({ checklist: checklist.value, sampleDataLoaded });
  return {
    phase: 'organization',
    current: chooseStep(params.step, resumeStepKey(states, 'organization'), 'organization'),
    states,
    percent: checklist.value.progress.percent,
    plans,
    preselectedPlan,
    organization: toOrganization(actor.organization, logo?.url ?? null),
    branch: toBranch(branches.value.find((branch) => branch.isDefault) ?? branches.value[0]),
    tax: { gstin: settings.value.tax.gstin, pan: settings.value.tax.pan },
    subscription: subscription.ok
      ? {
          planName: subscription.value.plan.name,
          trialEndsAt: subscription.value.subscription.trialEndsAt,
        }
      : null,
    sampleDataLoaded,
  };
}
