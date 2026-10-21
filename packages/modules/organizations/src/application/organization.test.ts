import { asId, type OrganizationId } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import { REQUIRED_ONBOARDING_STEP_KEYS } from '../domain/onboarding';
import { createOrganizationsTestKit, type OrganizationsTestKit } from '../infrastructure/test-kit';

const GHOST_ORG = asId<'OrganizationId'>('11111111-1111-4111-8111-111111111111') as OrganizationId;

describe('CreateOrganizationUseCase', () => {
  let kit: OrganizationsTestKit;
  beforeEach(() => {
    kit = createOrganizationsTestKit();
  });

  it('creates the tenant with default branch, settings, checklist and events', async () => {
    const owner = kit.newUser();
    const r = await kit.module.useCases.createOrganization.execute(
      {
        displayName: 'Chai Point',
        slug: 'Chai-Point',
        categoryKeys: ['food'],
        stateCode: '27',
        timezone: 'Asia/Kolkata',
      },
      kit.userContext(owner),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.organization).toMatchObject({
      slug: 'chai-point',
      status: 'onboarding',
      ownerUserId: owner,
      legalName: 'Chai Point',
      planCode: 'starter',
    });
    expect(r.value.defaultBranch).toMatchObject({
      code: 'MAIN',
      isDefault: true,
      organizationId: r.value.organization.id,
    });
    expect(kit.bus.published.map((e) => e.name)).toEqual(['OrganizationCreated', 'BranchCreated']);
    expect(kit.bus.published[0]?.organizationId).toBe(r.value.organization.id);
    expect(kit.bus.published[0]?.actorId).toBe(owner);
    const orgId = asId<'OrganizationId'>(r.value.organization.id) as OrganizationId;
    expect(kit.db.settings.get(orgId)?.version).toBe(1);
    expect(kit.db.settings.get(orgId)?.sections.tax.stateCode).toBe('27');
    expect(kit.db.onboarding.get(orgId)).toHaveLength(10);
    const member = [...kit.db.memberships.values()].find((m) => m.organizationId === orgId);
    expect(member?.userId).toBe(owner);
    expect(member?.roleId).toBe(kit.db.systemRole('owner').id);
  });

  it('refuses unauthenticated callers, invalid input, reserved and taken slugs', async () => {
    const owner = kit.newUser();
    const create = kit.module.useCases.createOrganization;
    const first = await create.execute(
      { displayName: 'X Y', slug: 'xy-shop' },
      kit.userContext(owner),
    );
    expect(first.ok).toBe(true);
    const unauth = await create.execute(
      { displayName: 'X Y', slug: 'xy-shop-2' },
      { ...kit.userContext(owner), actorId: null },
    );
    expect(!unauth.ok && unauth.error.code).toBe('UNAUTHENTICATED');
    const invalid = await create.execute(
      { displayName: '', slug: 'ok-slug' },
      kit.userContext(owner),
    );
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
    const reserved = await create.execute(
      { displayName: 'Admin Shop', slug: 'admin' },
      kit.userContext(owner),
    );
    expect(!reserved.ok && reserved.error.code).toBe('ORG_SLUG_RESERVED');
    const badSlug = await create.execute(
      { displayName: 'Shop', slug: 'has space' },
      kit.userContext(owner),
    );
    expect(!badSlug.ok && badSlug.error.code).toBe('ORG_SLUG_INVALID');
    const categoryKeys = Array.from({ length: 11 }, (_, i) => `c${i}`);
    const tooMany = await create.execute(
      { displayName: 'Shop', slug: 'cats-shop', categoryKeys },
      kit.userContext(owner),
    );
    expect(!tooMany.ok && tooMany.error.code).toBe('VALIDATION_FAILED');
    const taken = await create.execute(
      { displayName: 'Other', slug: 'XY-SHOP' },
      kit.userContext(kit.newUser()),
    );
    expect(!taken.ok && taken.error.code).toBe('ORG_SLUG_TAKEN');
  });
});

describe('UpdateProfileUseCase', () => {
  let kit: OrganizationsTestKit;
  beforeEach(() => {
    kit = createOrganizationsTestKit();
  });

  it('updates under optimistic concurrency and permission', async () => {
    const org = await kit.seedOrganization();
    const update = kit.module.useCases.updateProfile;
    const updated = await update.execute(
      { expectedVersion: 1, story: 'Since 1998', contact: { phone: '+919876543210' } },
      org.ownerCtx,
    );
    expect(updated.ok && updated.value.story).toBe('Since 1998');
    expect(updated.ok && updated.value.version).toBe(2);
    const stale = await update.execute({ expectedVersion: 1, story: 'Stale' }, org.ownerCtx);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const viewer = kit.memberContext(org.organizationId, kit.newUser(), ['team.view']);
    const forbidden = await update.execute({ expectedVersion: 2, story: 'x' }, viewer);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const invalid = await update.execute({ expectedVersion: 2, brandColor: 'red' }, org.ownerCtx);
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
    const noOrg = await update.execute({ expectedVersion: 2 }, kit.userContext(org.ownerUserId));
    expect(!noOrg.ok && noOrg.error.code).toBe('FORBIDDEN');
    const anon = await update.execute({ expectedVersion: 2 }, { ...org.ownerCtx, actorId: null });
    expect(!anon.ok && anon.error.code).toBe('UNAUTHENTICATED');
    const ghost = kit.memberContext(GHOST_ORG, org.ownerUserId, '*');
    const missing = await update.execute({ expectedVersion: 2 }, ghost);
    expect(!missing.ok && missing.error.code).toBe('ORG_NOT_FOUND');
  });
});

describe('Settings, onboarding and sample data', () => {
  let kit: OrganizationsTestKit;
  beforeEach(() => {
    kit = createOrganizationsTestKit();
  });

  it('updates a section, writes tax details through and detects version conflicts', async () => {
    const org = await kit.seedOrganization();
    const update = kit.module.useCases.updateSettings;
    const tax = await update.execute(
      {
        section: 'tax',
        expectedVersion: 1,
        value: {
          gstin: '27aapfu0939f1zv',
          pan: 'aapfu0939f',
          stateCode: null,
          compositionScheme: false,
          roundingMode: 'line',
        },
      },
      org.ownerCtx,
    );
    expect(tax.ok && tax.value.version).toBe(2);
    expect(tax.ok && tax.value.tax).toMatchObject({ gstin: '27AAPFU0939F1ZV', stateCode: '27' });
    expect(kit.db.organizations.get(org.organizationId)?.gstin).toBe('27AAPFU0939F1ZV');
    const locale = await update.execute(
      {
        section: 'locale',
        expectedVersion: 2,
        value: {
          currency: 'INR',
          locale: 'hi-IN',
          timezone: 'Asia/Kolkata',
          dateFormat: 'dd/MM/yyyy',
        },
      },
      org.ownerCtx,
    );
    expect(locale.ok).toBe(true);
    expect(kit.db.organizations.get(org.organizationId)?.locale).toBe('hi-IN');
    const fiscal = await update.execute(
      { section: 'fiscal', expectedVersion: 3, value: { startMonth: 1 } },
      org.ownerCtx,
    );
    expect(fiscal.ok).toBe(true);
    expect(kit.db.organizations.get(org.organizationId)?.fiscalYearStartMonth).toBe(1);
    const stale = await update.execute(
      { section: 'fiscal', expectedVersion: 1, value: { startMonth: 4 } },
      org.ownerCtx,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const invalid = await update.execute(
      { section: 'fiscal', expectedVersion: 4, value: { startMonth: 13 } },
      org.ownerCtx,
    );
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
    const domainInvalid = await update.execute(
      {
        section: 'tax',
        expectedVersion: 4,
        value: {
          gstin: '27AAPFU0939F1ZV',
          pan: null,
          stateCode: '29',
          compositionScheme: false,
          roundingMode: 'line',
        },
      },
      org.ownerCtx,
    );
    expect(!domainInvalid.ok && domainInvalid.error.code).toBe('VALIDATION_FAILED');
    const viewer = kit.memberContext(org.organizationId, kit.newUser(), ['team.view']);
    const forbidden = await update.execute(
      { section: 'fiscal', expectedVersion: 4, value: { startMonth: 4 } },
      viewer,
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const settings = await kit.module.queries.getSettings.execute(org.ownerCtx);
    expect(settings.ok && settings.value.version).toBe(4);
  });

  it('completes onboarding steps and activates the organization when the required ones are done', async () => {
    const org = await kit.seedOrganization();
    const complete = kit.module.useCases.completeOnboardingStep;
    const first = await complete.execute(
      { stepKey: 'branding', data: { color: '#fff' } },
      org.ownerCtx,
    );
    expect(first.ok && first.value.activated).toBe(false);
    expect(first.ok && first.value.checklist.progress.completed).toBe(1);
    const results = [];
    for (const key of REQUIRED_ONBOARDING_STEP_KEYS) {
      results.push(await complete.execute({ stepKey: key }, org.ownerCtx));
    }
    const last = results[results.length - 1];
    expect(results.every((r) => r.ok)).toBe(true);
    expect(last?.ok && last.value.activated).toBe(true);
    expect(last?.ok && last.value.checklist.isComplete).toBe(true);
    expect(kit.db.organizations.get(org.organizationId)?.status).toBe('active');
    const again = await complete.execute({ stepKey: 'profile' }, org.ownerCtx);
    expect(again.ok && again.value.activated).toBe(false);
    const unknown = await complete.execute({ stepKey: 'nope' }, org.ownerCtx);
    expect(!unknown.ok && unknown.error.code).toBe('VALIDATION_FAILED');
    const direct = await kit.deps.onboarding.completeStep(
      org.organizationId,
      'ghost_step',
      {},
      kit.clock.now(),
    );
    expect(!direct.ok && direct.error.code).toBe('ORG_ONBOARDING_STEP_UNKNOWN');
    const checklist = await kit.module.queries.getOnboardingChecklist.execute(org.ownerCtx);
    expect(checklist.ok && checklist.value.progress.completed).toBe(4);
    const viewer = kit.memberContext(org.organizationId, kit.newUser(), ['team.view']);
    const forbidden = await complete.execute({ stepKey: 'profile' }, viewer);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
  });

  it('marks sample data loaded exactly once', async () => {
    const org = await kit.seedOrganization();
    const mark = kit.module.useCases.markSampleDataLoaded;
    const first = await mark.execute({}, org.ownerCtx);
    expect(first.ok && first.value.sampleDataLoadedAt).toBe(kit.clock.now().toISOString());
    const second = await mark.execute({}, org.ownerCtx);
    expect(!second.ok && second.error.code).toBe('ORG_SAMPLE_DATA_ALREADY_LOADED');
    expect(kit.bus.published).toHaveLength(2);
    const forbidden = await mark.execute(
      {},
      kit.memberContext(org.organizationId, kit.newUser(), []),
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const extra = await mark.execute({ nope: 1 } as never, org.ownerCtx);
    expect(!extra.ok && extra.error.code).toBe('VALIDATION_FAILED');
  });
});
