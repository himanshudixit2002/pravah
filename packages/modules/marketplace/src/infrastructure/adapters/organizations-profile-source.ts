import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import {
  type Branch,
  type BranchRepository,
  type OrganizationRepository,
} from '@pravah/organizations';
import { type BusinessProfile, type ProfileBranch } from '../../domain/directory-entry';
import { type BusinessProfileSource } from '../../domain/ports';

function toProfileBranch(branch: Branch): ProfileBranch {
  const p = branch.props;
  return {
    id: p.id,
    name: p.name,
    isDefault: p.isDefault,
    isActive: p.isActive && p.deletedAt === null,
    address: { ...p.address },
    latitude: p.latitude,
    longitude: p.longitude,
    phone: p.phone,
    weeklyHours: p.openingHours.weekly,
    holidays: p.openingHours.holidays,
  };
}

/**
 * The organizations module's aggregates as a listing profile (the in-memory refresh path; on
 * Supabase `marketplace_refresh_business` reads the same tables in SQL).
 */
export class OrganizationsProfileSource implements BusinessProfileSource {
  constructor(
    private readonly organizations: Pick<OrganizationRepository, 'findById'>,
    private readonly branches: Pick<BranchRepository, 'list'>,
  ) {}

  async get(organizationId: OrganizationId): AsyncResult<BusinessProfile | null> {
    const found = await this.organizations.findById(organizationId);
    if (!found.ok) return found;
    if (found.value === null) return ok(null);
    const branches = await this.branches.list(organizationId, { includeInactive: true });
    if (!branches.ok) return branches;
    const o = found.value.props;
    const stamps = [
      o.updatedAt.getTime(),
      ...branches.value.map((b) => b.props.updatedAt.getTime()),
    ];
    return ok({
      organizationId: o.id,
      slug: o.slug,
      displayName: o.displayName,
      story: o.story,
      status: o.status,
      isDeleted: false,
      categoryKeys: o.categoryKeys,
      logoFileId: o.logoFileId,
      brandColor: o.brandColor,
      timezone: o.timezone,
      stateCode: o.stateCode,
      contact: { ...o.contact, socialLinks: { ...o.contact.socialLinks } },
      verified: o.verifiedAt !== null,
      joinedAt: o.createdAt,
      updatedAt: new Date(Math.max(...stamps)),
      branches: branches.value.map(toProfileBranch),
    });
  }
}
