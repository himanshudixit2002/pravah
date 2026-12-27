'use server';

import { CommonErrors, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { type OrganizationDto } from '@pravah/organizations';
import type { Route } from 'next';
import { RedirectType, redirect } from 'next/navigation';
import { z } from 'zod';
import { ROUTES } from '@/lib/routing/paths';
import { defineAction, type ActionContext } from '@/server/action';
import { requireSignedInActor } from '@/server/actor';
import { getPublicPlans } from '@/server/query';
import { canTrial, trialOffer } from '../lib/plans';
import { nextStepKey, type WizardStepKey } from '../lib/steps';
import { type SlugStatus } from '../lib/slug';
import { isBusinessType } from '../lib/taxonomy';
import { stepHref } from '../lib/view';
import {
  createModuleSampleDataSeeder,
  loadSampleData,
  type SampleDataSummary,
} from '../sample-data';
import {
  AddressStepSchema,
  BrandingStepSchema,
  CreateBusinessSchema,
  ProductStepSchema,
  SaveHoursSchema,
  TaxStepSchema,
  UpdateBusinessSchema,
  UpdateProfileSchema,
} from '../schemas';
import {
  createBusinessFlow,
  createFirstProductFlow,
  saveAddressFlow,
  saveBrandingFlow,
  saveHoursFlow,
  saveTaxFlow,
  updateBusinessFlow,
  updateProfileFlow,
  type StepDeps,
} from './flows';
import { checkSlug } from './slug-availability';

/**
 * The wizard's Server Actions. Each step validates with its schema, runs its flow with the
 * organization's context (resolved from the slug, so only its managers get through) and moves the
 * wizard on with a redirect, so the next step renders from fresh server data.
 */

type RedirectOnly = Promise<Result<never, DomainError>>;

const OrgSlugSchema = z.string().trim().min(1).max(60);

async function stepDeps(
  context: ActionContext,
  orgSlug: string,
): Promise<StepDeps & { readonly organization: OrganizationDto }> {
  const [container, actor] = await Promise.all([context.container(), context.orgActor(orgSlug)]);
  return {
    organizations: container.organizations,
    ctx: actor.ctx,
    organization: actor.organization,
  };
}

function goToStepAfter(step: WizardStepKey, orgSlug: string): never {
  // reason: `stepHref` builds a same-origin `/onboarding` URL.
  redirect(stepHref(nextStepKey(step) ?? 'finish', orgSlug) as Route, RedirectType.push);
}

/** Debounced from the profile step while the owner types the address of their page. */
export const checkSlugAvailability = defineAction(
  z.object({ slug: z.string().max(120) }),
  async ({ slug }, context): Promise<Result<{ readonly status: SlugStatus }, DomainError>> => {
    const { ctx } = await context.actor();
    if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
    const status = await checkSlug(slug);
    return status.ok ? ok({ status: status.value }) : status;
  },
  { name: 'onboarding.checkSlugAvailability' },
);

/** The profile step's submit before the business exists: creates it with the set-up choices. */
export const createBusiness = defineAction(
  CreateBusinessSchema,
  async (input, context): RedirectOnly => {
    // Signed in with any second factor answered (`requireUser` redirects otherwise).
    const [container, { ctx }, plans] = await Promise.all([
      context.container(),
      requireSignedInActor(ROUTES.onboarding),
      getPublicPlans(),
    ]);
    const offer = trialOffer(plans);
    const created = await createBusinessFlow(
      {
        organizations: container.organizations,
        billing: container.billing,
        ctx,
        organizationContext: async (slug) => (await context.orgActor(slug)).ctx,
      },
      {
        ...input,
        trialPlanCode:
          input.trial && canTrial(plans, input.planCode, offer) ? offer.planCode : null,
      },
    );
    if (!created.ok) return created;
    goToStepAfter('profile', created.value.slug);
  },
  { name: 'onboarding.createBusiness' },
);

export const updateBusiness = defineAction(
  UpdateBusinessSchema,
  async ({ orgSlug, ...input }, context): RedirectOnly => {
    const saved = await updateBusinessFlow(await stepDeps(context, orgSlug), input);
    if (!saved.ok) return saved;
    goToStepAfter('business_type', orgSlug);
  },
  { name: 'onboarding.updateBusiness' },
);

export const updateProfile = defineAction(
  UpdateProfileSchema,
  async ({ orgSlug, ...input }, context): RedirectOnly => {
    const saved = await updateProfileFlow(await stepDeps(context, orgSlug), input);
    if (!saved.ok) return saved;
    goToStepAfter('profile', orgSlug);
  },
  { name: 'onboarding.updateProfile' },
);

export const saveBranding = defineAction(
  BrandingStepSchema.extend({ orgSlug: OrgSlugSchema }),
  async ({ orgSlug, ...input }, context): RedirectOnly => {
    const saved = await saveBrandingFlow(await stepDeps(context, orgSlug), input);
    if (!saved.ok) return saved;
    goToStepAfter('branding', orgSlug);
  },
  { name: 'onboarding.saveBranding' },
);

export const saveTaxDetails = defineAction(
  TaxStepSchema.safeExtend({ orgSlug: OrgSlugSchema }),
  async ({ orgSlug, ...input }, context): RedirectOnly => {
    const saved = await saveTaxFlow(await stepDeps(context, orgSlug), input);
    if (!saved.ok) return saved;
    goToStepAfter('tax_details', orgSlug);
  },
  { name: 'onboarding.saveTaxDetails' },
);

export const saveAddress = defineAction(
  AddressStepSchema.safeExtend({ orgSlug: OrgSlugSchema }),
  async ({ orgSlug, ...input }, context): RedirectOnly => {
    const saved = await saveAddressFlow(await stepDeps(context, orgSlug), input);
    if (!saved.ok) return saved;
    goToStepAfter('address', orgSlug);
  },
  { name: 'onboarding.saveAddress' },
);

export const saveOpeningHours = defineAction(
  SaveHoursSchema.extend({ orgSlug: OrgSlugSchema }),
  async ({ orgSlug, openingHours }, context): RedirectOnly => {
    const saved = await saveHoursFlow(await stepDeps(context, orgSlug), { openingHours });
    if (!saved.ok) return saved;
    goToStepAfter('opening_hours', orgSlug);
  },
  { name: 'onboarding.saveOpeningHours' },
);

export const createFirstProduct = defineAction(
  ProductStepSchema.safeExtend({
    orgSlug: OrgSlugSchema,
    idempotencyKey: z.string().min(8).max(128),
  }),
  async ({ orgSlug, ...input }, context): RedirectOnly => {
    const [deps, container] = await Promise.all([stepDeps(context, orgSlug), context.container()]);
    const created = await createFirstProductFlow({ ...deps, catalog: container.catalog }, input);
    if (!created.ok) return created;
    goToStepAfter('first_product', orgSlug);
  },
  { name: 'onboarding.createFirstProduct' },
);

/** `LoadSampleData`: sample products and customers through the module use cases, once. */
export const loadSampleDataAction = defineAction(
  z.object({ orgSlug: OrgSlugSchema }),
  async ({ orgSlug }, context): Promise<Result<SampleDataSummary, DomainError>> => {
    const [deps, container] = await Promise.all([stepDeps(context, orgSlug), context.container()]);
    const { id, businessType } = deps.organization;
    return loadSampleData({
      organizations: deps.organizations,
      seeder: createModuleSampleDataSeeder(container),
      ctx: deps.ctx,
      organizationId: id,
      businessType: isBusinessType(businessType) ? businessType : 'retail',
    });
  },
  { name: 'onboarding.loadSampleData' },
);
