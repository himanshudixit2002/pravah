import { createInMemoryBillingPlans } from '@pravah/billing-plans';
import { createInMemoryCatalog } from '@pravah/catalog';
import { createInMemoryCustomers } from '@pravah/customers';
import { InMemoryEventBus } from '@pravah/events';
import { asId, type ActorContext } from '@pravah/kernel';
import { createOrganizationsTestKit, type OrganizationsTestKit } from '@pravah/organizations';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createModuleSampleDataSeeder,
  loadSampleData,
  SAMPLE_CUSTOMERS,
  SAMPLE_PRODUCTS,
} from '../sample-data';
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

let kit: OrganizationsTestKit;
let billing: ReturnType<typeof createInMemoryBillingPlans>;

beforeEach(() => {
  kit = createOrganizationsTestKit({ now: '2026-10-26T10:00:00.000Z' });
  billing = createInMemoryBillingPlans({
    clock: kit.clock,
    ids: kit.ids,
    publisher: new InMemoryEventBus(),
  });
});

async function ownerContext(ownerId: ReturnType<OrganizationsTestKit['newUser']>, slug: string) {
  const mine = await kit.module.queries.listMyOrganizations.execute(kit.userContext(ownerId));
  const org = mine.ok ? mine.value.find((candidate) => candidate.slug === slug) : undefined;
  if (!org) throw new Error(`no organization ${slug}`);
  return kit.memberContext(asId<'OrganizationId'>(org.organizationId), ownerId, '*');
}

async function createBusiness(trial = true): Promise<{ ctx: ActorContext; deps: StepDeps }> {
  const owner = kit.newUser({ email: 'asha@example.com' });
  const created = await createBusinessFlow(
    {
      organizations: kit.module,
      billing,
      ctx: kit.userContext(owner),
      organizationContext: (slug) => ownerContext(owner, slug),
    },
    {
      planCode: 'starter',
      trial,
      trialPlanCode: trial ? 'pro' : null,
      businessType: 'food_beverage',
      categoryKeys: ['cafe', 'bakery'],
      displayName: 'Chai Point',
      legalName: 'Chai Point Foods LLP',
      slug: 'chai-point',
    },
  );
  if (!created.ok) throw new Error(created.error.code);
  expect(created.value).toEqual({ slug: 'chai-point' });
  const ctx = await ownerContext(owner, 'chai-point');
  return { ctx, deps: { organizations: kit.module, ctx } };
}

async function checklistKeys(ctx: ActorContext): Promise<string[]> {
  const checklist = await kit.module.queries.getOnboardingChecklist.execute(ctx);
  if (!checklist.ok) throw new Error(checklist.error.code);
  return checklist.value.steps.filter((s) => s.completedAt !== null).map((s) => s.key);
}

describe('createBusinessFlow', () => {
  it('creates the organization, starts the plan with the trial and records two steps', async () => {
    const { ctx } = await createBusiness();
    const org = await kit.module.queries.getOrganization.execute(ctx);
    expect(org.ok && org.value).toMatchObject({
      slug: 'chai-point',
      displayName: 'Chai Point',
      legalName: 'Chai Point Foods LLP',
      businessType: 'food_beverage',
      categoryKeys: ['cafe', 'bakery'],
      status: 'onboarding',
    });
    const subscription = await billing.getSubscription.execute({}, ctx);
    expect(subscription.ok && subscription.value.subscription.trialEndsAt).toBeTruthy();
    expect(await checklistKeys(ctx)).toEqual(['business_type', 'profile']);
  });

  it('starts the free plan without a trial when none was asked for', async () => {
    const { ctx } = await createBusiness(false);
    const subscription = await billing.getSubscription.execute({}, ctx);
    expect(subscription.ok && subscription.value.subscription).toMatchObject({
      planCode: 'starter',
      trialEndsAt: null,
    });
  });

  it('refuses a slug that is taken', async () => {
    await createBusiness();
    const other = kit.newUser({ email: 'ravi@example.com' });
    const result = await createBusinessFlow(
      {
        organizations: kit.module,
        billing,
        ctx: kit.userContext(other),
        organizationContext: (slug) => ownerContext(other, slug),
      },
      {
        planCode: 'starter',
        trial: false,
        trialPlanCode: null,
        businessType: 'retail',
        categoryKeys: [],
        displayName: 'Another Chai Point',
        legalName: '',
        slug: 'chai-point',
      },
    );
    expect(result.ok ? null : result.error.code).toBe('ORG_SLUG_TAKEN');
  });
});

describe('organization steps', () => {
  it('edits the business type and profile after creation', async () => {
    const { ctx, deps } = await createBusiness();
    const before = await kit.module.queries.getOrganization.execute(ctx);
    if (!before.ok) throw new Error(before.error.code);
    const business = await updateBusinessFlow(deps, {
      businessType: 'retail',
      categoryKeys: ['grocery'],
      expectedVersion: before.value.version,
    });
    expect(business).toEqual({ ok: true, value: { activated: false } });
    const middle = await kit.module.queries.getOrganization.execute(ctx);
    if (!middle.ok) throw new Error(middle.error.code);
    const profile = await updateProfileFlow(deps, {
      displayName: 'Sharma Kirana',
      legalName: '',
      expectedVersion: middle.value.version,
    });
    expect(profile.ok).toBe(true);
    const after = await kit.module.queries.getOrganization.execute(ctx);
    expect(after.ok && after.value).toMatchObject({
      businessType: 'retail',
      categoryKeys: ['grocery'],
      displayName: 'Sharma Kirana',
    });
  });

  it('saves the logo and brand colour', async () => {
    const { ctx, deps } = await createBusiness();
    const logoFileId = '00000000-0000-4000-8000-0000000000aa';
    const result = await saveBrandingFlow(deps, { logoFileId, brandColor: '#2A9684' });
    expect(result.ok).toBe(true);
    const org = await kit.module.queries.getOrganization.execute(ctx);
    expect(org.ok && org.value).toMatchObject({ logoFileId, brandColor: '#2A9684' });
    expect(await checklistKeys(ctx)).toContain('branding');
  });

  it('stores GSTIN with its state and PAN read from it', async () => {
    const { ctx, deps } = await createBusiness();
    expect((await saveTaxFlow(deps, { gstin: '27ABCDE1234F1Z5', pan: '' })).ok).toBe(true);
    const settings = await kit.module.queries.getSettings.execute(ctx);
    expect(settings.ok && settings.value.tax).toMatchObject({
      gstin: '27ABCDE1234F1Z5',
      pan: 'ABCDE1234F',
      stateCode: '27',
    });
    expect(await checklistKeys(ctx)).toContain('tax_details');
  });

  it('saves the address and pin, takes the state for GST and activates the business', async () => {
    const { ctx, deps } = await createBusiness();
    const result = await saveAddressFlow(deps, {
      line1: 'Shop 4, FC Road',
      line2: '',
      city: 'Pune',
      stateCode: '27',
      postalCode: '411004',
      latitude: 18.5204,
      longitude: 73.8567,
    });
    expect(result).toEqual({ ok: true, value: { activated: true } });
    const branches = await kit.module.queries.listBranches.execute(ctx);
    expect(branches.ok && branches.value[0]).toMatchObject({
      address: {
        line1: 'Shop 4, FC Road',
        line2: null,
        city: 'Pune',
        state: 'Maharashtra',
        stateCode: '27',
        postalCode: '411004',
        country: 'IN',
      },
      latitude: 18.5204,
      longitude: 73.8567,
    });
    const settings = await kit.module.queries.getSettings.execute(ctx);
    expect(settings.ok && settings.value.tax.stateCode).toBe('27');
    const org = await kit.module.queries.getOrganization.execute(ctx);
    expect(org.ok && org.value.status).toBe('active');
  });

  it('keeps the GSTIN state when the address is elsewhere', async () => {
    const { ctx, deps } = await createBusiness();
    await saveTaxFlow(deps, { gstin: '27ABCDE1234F1Z5', pan: '' });
    await saveAddressFlow(deps, {
      line1: 'MG Road',
      line2: '',
      city: 'Bengaluru',
      stateCode: '29',
      postalCode: '560001',
      latitude: null,
      longitude: null,
    });
    const settings = await kit.module.queries.getSettings.execute(ctx);
    expect(settings.ok && settings.value.tax.stateCode).toBe('27');
  });

  it('saves weekly opening hours on the default branch', async () => {
    const { ctx, deps } = await createBusiness();
    const openingHours = {
      weekly: {
        mon: [{ open: '09:00', close: '21:00' }],
        sat: [{ open: '10:00', close: '14:00' }],
      },
      holidays: [],
    };
    expect((await saveHoursFlow(deps, { openingHours })).ok).toBe(true);
    const branches = await kit.module.queries.listBranches.execute(ctx);
    expect(branches.ok && branches.value[0]?.openingHours).toEqual(openingHours);
    expect(await checklistKeys(ctx)).toContain('opening_hours');
  });

  it('refuses closing before opening', async () => {
    const { deps } = await createBusiness();
    const result = await saveHoursFlow(deps, {
      openingHours: { weekly: { mon: [{ open: '21:00', close: '09:00' }] }, holidays: [] },
    });
    expect(result.ok ? null : result.error.code).toBe('VALIDATION_FAILED');
  });

  it('creates the first product in the catalog and records it', async () => {
    const { ctx, deps } = await createBusiness();
    const catalog = createInMemoryCatalog({ clock: kit.clock, ids: kit.ids });
    const result = await createFirstProductFlow(
      { ...deps, catalog },
      {
        name: 'Masala chai',
        type: 'product',
        priceMinor: '3000',
        taxRateBasisPoints: 500,
        isTaxInclusive: true,
        hsnSac: '2101',
        idempotencyKey: 'first-product-test',
      },
    );
    if (!result.ok) throw new Error(result.error.code);
    expect(result.value.name).toBe('Masala chai');
    const product = await catalog.getProduct.execute({ productId: result.value.productId }, ctx);
    expect(product.ok && product.value.variants[0]?.pricing.selling).toEqual({
      amount: '3000',
      currency: 'INR',
    });
    expect(await checklistKeys(ctx)).toContain('first_product');
  });
});

describe('loadSampleData', () => {
  it('seeds sample products and customers once', async () => {
    const { ctx } = await createBusiness();
    const catalog = createInMemoryCatalog({ clock: kit.clock, ids: kit.ids });
    const customers = createInMemoryCustomers({ clock: kit.clock, ids: kit.ids });
    const input = {
      organizations: kit.module,
      seeder: createModuleSampleDataSeeder({ catalog, customers }),
      ctx,
      organizationId: String(ctx.organizationId),
      businessType: 'food_beverage' as const,
    };
    const first = await loadSampleData(input);
    expect(first).toEqual({
      ok: true,
      value: {
        products: SAMPLE_PRODUCTS.food_beverage.length,
        customers: SAMPLE_CUSTOMERS.length,
      },
    });
    const listed = await catalog.listProducts.execute({}, ctx);
    expect(listed.ok && listed.value.items.map((item) => item.name)).toContain('Masala chai');

    const second = await loadSampleData(input);
    expect(second.ok ? null : second.error.code).toBe('ORG_SAMPLE_DATA_ALREADY_LOADED');
  });
});
