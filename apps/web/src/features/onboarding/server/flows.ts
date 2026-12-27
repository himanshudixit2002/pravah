import 'server-only';
import { type BillingPlansModule } from '@pravah/billing-plans';
import { type CatalogModule } from '@pravah/catalog';
import { CommonErrors, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  type Address,
  type BranchDto,
  type OrganizationsModule,
  type UpdateBranchInput,
} from '@pravah/organizations';
import { stateName } from '@pravah/tax';
import { panOfGstin, stateCodeOfGstin } from '../lib/tax-ids';
import { type CreateBusinessInput } from '../schemas';

/**
 * The wizard's writes, one flow per step. Each runs the organizations (and catalog, billing)
 * use cases with the request's context, then marks the checklist step done, so the dashboard
 * checklist and the organization's activation (after the required steps) stay in the module.
 */

export interface StepDeps {
  readonly organizations: OrganizationsModule;
  /** An active member's context for the organization being set up (`organization.manage`). */
  readonly ctx: ActorContext;
}

export interface StepOutcome {
  /** This step completed the last required one: the organization is now active. */
  readonly activated: boolean;
}

async function completeStep(
  deps: StepDeps,
  stepKey: string,
  data: Readonly<Record<string, unknown>> = {},
): AsyncResult<StepOutcome> {
  const done = await deps.organizations.useCases.completeOnboardingStep.execute(
    { stepKey, data },
    deps.ctx,
  );
  if (!done.ok) return done;
  return ok({ activated: done.value.activated });
}

export interface CreateBusinessDeps {
  readonly organizations: OrganizationsModule;
  readonly billing: Pick<BillingPlansModule, 'startSubscription'>;
  /** The signed-in user (no organization yet). */
  readonly ctx: ActorContext;
  /** The owner's context for the new organization (membership resolved after creation). */
  readonly organizationContext: (slug: string) => Promise<ActorContext>;
}

/**
 * The profile step's submit: creates the organization (owner membership, default branch, settings
 * and checklist in one transaction), starts the chosen plan with the optional trial, then records
 * the business-type and profile steps. A billing failure is logged, not fatal: billing-plans'
 * `OrganizationCreated` handler guarantees a subscription anyway.
 */
export async function createBusinessFlow(
  deps: CreateBusinessDeps,
  input: CreateBusinessInput & { readonly trialPlanCode: string | null },
): AsyncResult<{ readonly slug: string }> {
  const created = await deps.organizations.useCases.createOrganization.execute(
    {
      displayName: input.displayName,
      slug: input.slug,
      ...(input.legalName ? { legalName: input.legalName } : {}),
      planCode: input.planCode,
      businessType: input.businessType,
      categoryKeys: input.categoryKeys,
    },
    deps.ctx,
  );
  if (!created.ok) return created;
  const { slug } = created.value.organization;
  const ctx = await deps.organizationContext(slug);
  const subscription = await deps.billing.startSubscription.execute(
    { planCode: input.planCode, trialPlanCode: input.trialPlanCode },
    ctx,
  );
  if (!subscription.ok) {
    ctx.logger.warn('subscription not started at registration', {
      code: subscription.error.code,
      planCode: input.planCode,
    });
  }
  const steps = { organizations: deps.organizations, ctx };
  const business = await completeStep(steps, 'business_type', {
    businessType: input.businessType,
    categoryKeys: input.categoryKeys,
  });
  if (!business.ok) return business;
  const profile = await completeStep(steps, 'profile', { displayName: input.displayName });
  if (!profile.ok) return profile;
  return ok({ slug });
}

export async function updateBusinessFlow(
  deps: StepDeps,
  input: {
    readonly businessType: string;
    readonly categoryKeys: readonly string[];
    readonly expectedVersion: number;
  },
): AsyncResult<StepOutcome> {
  const updated = await deps.organizations.useCases.updateProfile.execute(
    {
      expectedVersion: input.expectedVersion,
      businessType: input.businessType,
      categoryKeys: [...input.categoryKeys],
    },
    deps.ctx,
  );
  if (!updated.ok) return updated;
  return completeStep(deps, 'business_type', {
    businessType: input.businessType,
    categoryKeys: input.categoryKeys,
  });
}

export async function updateProfileFlow(
  deps: StepDeps,
  input: {
    readonly displayName: string;
    readonly legalName: string;
    readonly expectedVersion: number;
  },
): AsyncResult<StepOutcome> {
  const updated = await deps.organizations.useCases.updateProfile.execute(
    {
      expectedVersion: input.expectedVersion,
      displayName: input.displayName,
      ...(input.legalName ? { legalName: input.legalName } : {}),
    },
    deps.ctx,
  );
  if (!updated.ok) return updated;
  return completeStep(deps, 'profile', { displayName: input.displayName });
}

export async function saveBrandingFlow(
  deps: StepDeps,
  input: { readonly logoFileId: string | null; readonly brandColor: string },
): AsyncResult<StepOutcome> {
  const organization = await deps.organizations.queries.getOrganization.execute(deps.ctx);
  if (!organization.ok) return organization;
  const updated = await deps.organizations.useCases.updateProfile.execute(
    {
      expectedVersion: organization.value.version,
      logoFileId: input.logoFileId,
      brandColor: input.brandColor === '' ? null : input.brandColor,
    },
    deps.ctx,
  );
  if (!updated.ok) return updated;
  return completeStep(deps, 'branding', {
    hasLogo: input.logoFileId !== null,
    hasColor: input.brandColor !== '',
  });
}

/**
 * GSTIN and PAN go into the tax settings section; the registration state follows the GSTIN (the
 * organizations rule: a GSTIN starts with the state code) and a PAN missing from the form is read
 * out of the GSTIN.
 */
export async function saveTaxFlow(
  deps: StepDeps,
  input: { readonly gstin: string; readonly pan: string },
): AsyncResult<StepOutcome> {
  const settings = await deps.organizations.queries.getSettings.execute(deps.ctx);
  if (!settings.ok) return settings;
  const gstin = input.gstin === '' ? null : input.gstin;
  const pan = input.pan === '' ? (gstin ? panOfGstin(gstin) : null) : input.pan;
  const stateCode = gstin ? stateCodeOfGstin(gstin) : settings.value.tax.stateCode;
  const updated = await deps.organizations.useCases.updateSettings.execute(
    {
      section: 'tax',
      value: { ...settings.value.tax, gstin, pan, stateCode },
      expectedVersion: settings.value.version,
    },
    deps.ctx,
  );
  if (!updated.ok) return updated;
  return completeStep(deps, 'tax_details', { hasGstin: gstin !== null, hasPan: pan !== null });
}

async function defaultBranch(deps: StepDeps): AsyncResult<BranchDto> {
  const branches = await deps.organizations.queries.listBranches.execute(deps.ctx);
  if (!branches.ok) return branches;
  const branch = branches.value.find((candidate) => candidate.isDefault) ?? branches.value[0];
  return branch ? ok(branch) : err(CommonErrors.NotFound({ record: 'default branch' }));
}

export interface AddressInput {
  readonly line1: string;
  readonly line2: string;
  readonly city: string;
  readonly stateCode: string;
  readonly postalCode: string;
  readonly latitude: number | null;
  readonly longitude: number | null;
}

/**
 * The default branch's address and map pin. Without a GSTIN the tax settings take the address's
 * state as the registration state, so GST place-of-supply works from the first invoice.
 */
export async function saveAddressFlow(
  deps: StepDeps,
  input: AddressInput,
): AsyncResult<StepOutcome> {
  const branch = await defaultBranch(deps);
  if (!branch.ok) return branch;
  const address: Address = {
    line1: input.line1,
    line2: input.line2 === '' ? null : input.line2,
    city: input.city,
    state: stateName(input.stateCode),
    stateCode: input.stateCode,
    postalCode: input.postalCode,
    country: 'IN',
  };
  const updated = await deps.organizations.useCases.updateBranch.execute(
    {
      branchId: branch.value.id,
      expectedVersion: branch.value.version,
      address,
      latitude: input.latitude,
      longitude: input.longitude,
    },
    deps.ctx,
  );
  if (!updated.ok) return updated;
  const settings = await deps.organizations.queries.getSettings.execute(deps.ctx);
  if (!settings.ok) return settings;
  if (settings.value.tax.gstin === null && settings.value.tax.stateCode !== input.stateCode) {
    const tax = await deps.organizations.useCases.updateSettings.execute(
      {
        section: 'tax',
        value: { ...settings.value.tax, stateCode: input.stateCode },
        expectedVersion: settings.value.version,
      },
      deps.ctx,
    );
    if (!tax.ok) return tax;
  }
  return completeStep(deps, 'address', {
    city: input.city,
    stateCode: input.stateCode,
    hasPin: input.latitude !== null,
  });
}

/** The weekly hours as `UpdateBranch` takes them (validated again by the organizations contract). */
export type BranchHours = NonNullable<UpdateBranchInput['openingHours']>;

export async function saveHoursFlow(
  deps: StepDeps,
  input: { readonly openingHours: BranchHours },
): AsyncResult<StepOutcome> {
  const branch = await defaultBranch(deps);
  if (!branch.ok) return branch;
  const updated = await deps.organizations.useCases.updateBranch.execute(
    {
      branchId: branch.value.id,
      expectedVersion: branch.value.version,
      openingHours: input.openingHours,
    },
    deps.ctx,
  );
  if (!updated.ok) return updated;
  return completeStep(deps, 'opening_hours', {
    openDays: Object.keys(input.openingHours.weekly ?? {}).length,
  });
}

export interface FirstProductInput {
  readonly name: string;
  readonly type: 'product' | 'service';
  readonly priceMinor: string;
  readonly taxRateBasisPoints: number;
  readonly isTaxInclusive: boolean;
  readonly hsnSac: string;
  /** Makes a double-submitted form create one product. */
  readonly idempotencyKey: string;
}

/** A first catalog entry through the catalog's `CreateProduct` (plan limits apply). */
export async function createFirstProductFlow(
  deps: StepDeps & { readonly catalog: Pick<CatalogModule, 'createProduct'> },
  input: FirstProductInput,
): AsyncResult<StepOutcome & { readonly productId: string; readonly name: string }> {
  const product = await deps.catalog.createProduct.execute(
    {
      type: input.type,
      name: input.name,
      unit: input.type === 'service' ? 'unit' : 'pcs',
      tax: {
        hsnSac: input.hsnSac === '' ? null : input.hsnSac,
        taxRateBasisPoints: input.taxRateBasisPoints,
        isTaxInclusive: input.isTaxInclusive,
      },
      variants: [
        { isDefault: true, pricing: { selling: { amount: input.priceMinor, currency: 'INR' } } },
      ],
      idempotencyKey: input.idempotencyKey,
    },
    deps.ctx,
  );
  if (!product.ok) return product;
  const done = await completeStep(deps, 'first_product', { productId: product.value.id });
  if (!done.ok) return done;
  return ok({ ...done.value, productId: product.value.id, name: product.value.name });
}
