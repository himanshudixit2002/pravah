import {
  CommonErrors,
  asId,
  err,
  ok,
  type AsyncResult,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { Branch } from '../../domain/branch';
import { OrganizationErrors } from '../../domain/errors';
import { Membership } from '../../domain/membership';
import { Organization, type OrganizationProps } from '../../domain/organization';
import {
  type OrganizationCreation,
  type OrganizationDraft,
  type OrganizationRepository,
  type OrganizationSummary,
  type PublicProfile,
} from '../../domain/ports';
import { defaultSections } from '../../domain/settings';
import { Slug } from '../../domain/slug';
import { type InMemoryOrganizationsDatabase } from './database';

export class InMemoryOrganizationRepository implements OrganizationRepository {
  constructor(private readonly db: InMemoryOrganizationsDatabase) {}

  create(draft: OrganizationDraft): AsyncResult<OrganizationCreation> {
    const now = this.db.clock.now();
    const slug = Slug.create(draft.slug);
    if (!slug.ok) return Promise.resolve(slug);
    const exists = [...this.db.organizations.values()].some((o) => o.slug === slug.value.value);
    if (exists)
      return Promise.resolve(err(CommonErrors.Conflict({ constraint: 'organizations_slug_key' })));
    const organization = Organization.create({
      id: this.db.ids.next<'OrganizationId'>(),
      slug: slug.value,
      displayName: draft.displayName,
      legalName: draft.legalName,
      planCode: draft.planCode,
      businessType: draft.businessType,
      categoryKeys: draft.categoryKeys,
      timezone: draft.timezone,
      stateCode: draft.stateCode,
      ownerUserId: draft.ownerUserId,
      now,
    });
    if (!organization.ok) return Promise.resolve(organization);
    const branch = Branch.create({
      id: this.db.ids.next<'BranchId'>(),
      organizationId: organization.value.id,
      name: 'Main',
      code: 'MAIN',
      isDefault: true,
      now,
    });
    if (!branch.ok) return Promise.resolve(branch);
    const owner = this.db.systemRole('owner');
    const membership = Membership.rehydrate({
      id: this.db.ids.next(),
      organizationId: organization.value.id,
      userId: draft.ownerUserId,
      roleId: owner.id,
      branchIds: null,
      status: 'active',
      title: null,
      joinedAt: now,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    this.db.organizations.set(organization.value.id, organization.value.props);
    this.db.branches.set(branch.value.id, branch.value.props);
    this.db.memberships.set(membership.id, membership.props);
    this.db.settings.set(organization.value.id, {
      organizationId: organization.value.id,
      sections: draft.settings,
      sampleDataLoadedAt: null,
      version: 1,
    });
    this.db.onboarding.set(
      organization.value.id,
      draft.onboardingStepKeys.map((key) => ({ key, completedAt: null, data: {} })),
    );
    return Promise.resolve(ok({ organization: organization.value, defaultBranch: branch.value }));
  }

  findById(id: OrganizationId): AsyncResult<Organization | null> {
    const row = this.db.organizations.get(id);
    return Promise.resolve(ok(row ? Organization.rehydrate(row) : null));
  }

  findBySlug(slug: string): AsyncResult<Organization | null> {
    const row = [...this.db.organizations.values()].find((o) => o.slug === slug.toLowerCase());
    return Promise.resolve(ok(row ? Organization.rehydrate(row) : null));
  }

  slugExists(slug: string): AsyncResult<boolean> {
    return Promise.resolve(
      ok([...this.db.organizations.values()].some((o) => o.slug === slug.toLowerCase())),
    );
  }

  save(organization: Organization): AsyncResult<Organization> {
    const current = this.db.organizations.get(organization.id);
    if (!current)
      return Promise.resolve(err(CommonErrors.NotFound({ organizationId: organization.id })));
    if (current.version !== organization.version) {
      return Promise.resolve(
        err(CommonErrors.Conflict({ record: 'organization', actual: current.version })),
      );
    }
    const next = {
      ...organization.props,
      version: current.version + 1,
      updatedAt: this.db.clock.now(),
    };
    this.db.organizations.set(organization.id, next);
    return Promise.resolve(ok(Organization.rehydrate(next)));
  }

  markVerified(id: OrganizationId, at: Date): AsyncResult<Organization> {
    return this.patch(id, (current) => ({ verifiedAt: current.verifiedAt ?? at }));
  }

  setPlanCode(id: OrganizationId, planCode: string): AsyncResult<Organization> {
    return this.patch(id, () => ({ planCode }));
  }

  /** Mirrors `org_set_verified` / `org_set_plan_code`: no version check, the worker always wins. */
  private patch(
    id: OrganizationId,
    change: (current: OrganizationProps) => Partial<OrganizationProps>,
  ): AsyncResult<Organization> {
    const current = this.db.organizations.get(id);
    if (!current)
      return Promise.resolve(err(OrganizationErrors.OrganizationNotFound({ organizationId: id })));
    const next: OrganizationProps = {
      ...current,
      ...change(current),
      version: current.version + 1,
      updatedAt: this.db.clock.now(),
    };
    this.db.organizations.set(id, next);
    return Promise.resolve(ok(Organization.rehydrate(next)));
  }

  listForUser(userId: UserId): AsyncResult<readonly OrganizationSummary[]> {
    const out: OrganizationSummary[] = [];
    for (const m of this.db.memberships.values()) {
      if (m.userId !== userId || m.status !== 'active') continue;
      const org = this.db.organizations.get(m.organizationId);
      const role = this.db.roles.get(m.roleId);
      if (!org || !role) continue;
      out.push({
        organizationId: asId<'OrganizationId'>(org.id),
        slug: org.slug,
        displayName: org.displayName,
        logoFileId: org.logoFileId,
        status: org.status,
        planCode: org.planCode,
        roleKey: role.key,
        membershipId: m.id,
      });
    }
    out.sort((a, b) => a.displayName.localeCompare(b.displayName));
    return Promise.resolve(ok(out));
  }

  getPublicProfile(slug: string): AsyncResult<PublicProfile | null> {
    const org = [...this.db.organizations.values()].find((o) => o.slug === slug.toLowerCase());
    if (org?.status !== 'active') return Promise.resolve(ok(null));
    const settings = this.db.settings.get(org.id);
    const branches = [...this.db.branches.values()]
      .filter((b) => b.organizationId === org.id && b.isActive && b.deletedAt === null)
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
    return Promise.resolve(
      ok({
        id: org.id,
        slug: org.slug,
        displayName: org.displayName,
        story: org.story,
        businessType: org.businessType,
        categoryKeys: org.categoryKeys,
        logoFileId: org.logoFileId,
        brandColor: org.brandColor,
        contact: org.contact,
        isVerified: org.verifiedAt !== null,
        timezone: org.timezone,
        delivery: settings?.sections.delivery ?? defaultSections().delivery,
        branches: branches.map((b) => ({
          id: b.id,
          name: b.name,
          code: b.code,
          address: b.address,
          latitude: b.latitude,
          longitude: b.longitude,
          phone: b.phone,
          openingHours: b.openingHours,
        })),
      }),
    );
  }
}
