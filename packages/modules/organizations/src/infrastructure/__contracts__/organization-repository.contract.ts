import { type ContractSuite } from '@pravah/testing';
import { asId, type UserId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { ONBOARDING_STEP_KEYS } from '../../domain/onboarding';
import { type OrganizationDraft, type OrganizationRepository } from '../../domain/ports';
import { defaultSections } from '../../domain/settings';

export interface OrganizationRepositoryFixture {
  readonly repository: OrganizationRepository;
  /** A user that exists in the adapter's auth store. */
  readonly ownerUserId: UserId;
}

function draft(slug: string, ownerUserId: UserId, name = 'Chai Point'): OrganizationDraft {
  return {
    slug,
    displayName: name,
    legalName: `${name} Pvt Ltd`,
    planCode: 'starter',
    businessType: 'retail',
    categoryKeys: ['food'],
    timezone: 'Asia/Kolkata',
    stateCode: '27',
    ownerUserId,
    settings: defaultSections({ stateCode: '27' }),
    onboardingStepKeys: ONBOARDING_STEP_KEYS,
  };
}

/** Behaviour every OrganizationRepository adapter must share. */
export const organizationRepositoryContract: ContractSuite<OrganizationRepositoryFixture> = (
  factory,
) => {
  it('creates an organization with its default branch and finds it by id and slug', async () => {
    const { repository, ownerUserId } = await factory();
    const created = await repository.create(draft('chai-point', ownerUserId));
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const { organization, defaultBranch } = created.value;
    expect(organization.status).toBe('onboarding');
    expect(organization.props.slug).toBe('chai-point');
    expect(organization.props.ownerUserId).toBe(ownerUserId);
    expect(defaultBranch.props.isDefault).toBe(true);
    expect(defaultBranch.props.code).toBe('MAIN');
    expect(defaultBranch.props.organizationId).toBe(organization.id);

    const byId = await repository.findById(organization.id);
    expect(byId.ok && byId.value?.id).toBe(organization.id);
    const bySlug = await repository.findBySlug('chai-point');
    expect(bySlug.ok && bySlug.value?.id).toBe(organization.id);
    expect(await repository.slugExists('chai-point')).toEqual({ ok: true, value: true });
    expect(await repository.slugExists('nobody-here')).toEqual({ ok: true, value: false });
  });

  it('refuses a duplicate slug', async () => {
    const { repository, ownerUserId } = await factory();
    expect((await repository.create(draft('dup-slug', ownerUserId))).ok).toBe(true);
    const again = await repository.create(draft('dup-slug', ownerUserId, 'Other Shop'));
    expect(again.ok).toBe(false);
  });

  it('saves with optimistic concurrency', async () => {
    const { repository, ownerUserId } = await factory();
    const created = await repository.create(draft('save-me', ownerUserId));
    if (!created.ok) throw new Error('setup');
    const org = created.value.organization;
    const stale = created.value.organization;
    expect(org.updateProfile({ story: 'We brew' }).ok).toBe(true);
    const saved = await repository.save(org);
    expect(saved.ok && saved.value.version).toBe(org.version + 1);
    expect(saved.ok && saved.value.props.story).toBe('We brew');
    const conflict = await repository.save(stale);
    expect(!conflict.ok && conflict.error.code).toBe('CONFLICT');
  });

  it('lists the organizations of a user with the role they hold', async () => {
    const { repository, ownerUserId } = await factory();
    const created = await repository.create(draft('listed-org', ownerUserId));
    if (!created.ok) throw new Error('setup');
    const list = await repository.listForUser(ownerUserId);
    expect(list.ok).toBe(true);
    if (!list.ok) return;
    const row = list.value.find((s) => s.organizationId === created.value.organization.id);
    expect(row?.roleKey).toBe('owner');
    expect(row?.slug).toBe('listed-org');
    expect(
      await repository.listForUser(
        asId<'UserId'>('00000000-0000-4000-8000-0000000000ff') as UserId,
      ),
    ).toEqual({
      ok: true,
      value: [],
    });
  });

  it('stamps verification and mirrors the plan outside the profile save', async () => {
    const { repository, ownerUserId } = await factory();
    const created = await repository.create(draft('worker-writes', ownerUserId));
    if (!created.ok) throw new Error('setup');
    const id = created.value.organization.id;
    const first = new Date('2026-05-01T00:00:00.000Z');
    const verified = await repository.markVerified(id, first);
    expect(verified.ok && verified.value.isVerified).toBe(true);
    const again = await repository.markVerified(id, new Date('2026-06-01T00:00:00.000Z'));
    expect(again.ok && again.value.props.verifiedAt?.toISOString()).toBe(first.toISOString());
    const planned = await repository.setPlanCode(id, 'growth');
    expect(planned.ok && planned.value.props.planCode).toBe('growth');
    const stored = await repository.findById(id);
    expect(stored.ok && stored.value?.props.planCode).toBe('growth');
    expect(stored.ok && stored.value?.props.verifiedAt?.toISOString()).toBe(first.toISOString());
    const missing = await repository.setPlanCode(
      asId<'OrganizationId'>('00000000-0000-4000-8000-0000000000ff'),
      'growth',
    );
    expect(!missing.ok && missing.error.code).toBe('ORG_NOT_FOUND');
  });

  it('exposes a public profile only for active organizations', async () => {
    const { repository, ownerUserId } = await factory();
    const created = await repository.create(draft('not-yet-public', ownerUserId));
    if (!created.ok) throw new Error('setup');
    expect(await repository.getPublicProfile('not-yet-public')).toEqual({ ok: true, value: null });
    expect(await repository.getPublicProfile('missing')).toEqual({ ok: true, value: null });
  });
};
