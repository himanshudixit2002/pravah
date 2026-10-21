import { type Branch, type OpeningHours } from '../domain/branch';
import { type Weekday } from '../domain/validation';
import { type ClosureRequest } from '../domain/closure-request';
import { type Invite } from '../domain/invite';
import { type Membership } from '../domain/membership';
import { type OnboardingChecklist } from '../domain/onboarding';
import { type Organization } from '../domain/organization';
import { type OrganizationSummary, type PublicProfile } from '../domain/ports';
import { type PermissionDefinition, type Role } from '../domain/role';
import { type OrganizationSettings } from '../domain/settings';
import { type VerificationRequest } from '../domain/verification-request';
import {
  type BranchDto,
  type ClosureRequestDto,
  type InviteDto,
  type MemberDto,
  type OnboardingChecklistDto,
  type OrganizationDto,
  type OrganizationSummaryDto,
  type PermissionDto,
  type PublicProfileDto,
  type RoleDto,
  type VerificationRequestDto,
} from '../contracts/dtos';
import { type SettingsDto } from '../contracts/settings';

const iso = (d: Date): string => d.toISOString();

interface OpeningHoursDto {
  weekly: Partial<Record<Weekday, { open: string; close: string }[]>>;
  holidays: string[];
}

/** Deep copy into mutable arrays: DTOs are plain JSON for the wire, never shared with the domain. */
function copyHours(hours: OpeningHours): OpeningHoursDto {
  const weekly: OpeningHoursDto['weekly'] = {};
  for (const [day, ranges] of Object.entries(hours.weekly)) {
    weekly[day as Weekday] = ranges.map((r) => ({ open: r.open, close: r.close }));
  }
  return { weekly, holidays: [...hours.holidays] };
}
const isoOrNull = (d: Date | null): string | null => (d === null ? null : d.toISOString());

export function toOrganizationDto(organization: Organization): OrganizationDto {
  const p = organization.props;
  return {
    id: p.id,
    slug: p.slug,
    displayName: p.displayName,
    legalName: p.legalName,
    status: p.status,
    planCode: p.planCode,
    businessType: p.businessType,
    categoryKeys: [...p.categoryKeys],
    story: p.story,
    gstin: p.gstin,
    pan: p.pan,
    stateCode: p.stateCode,
    timezone: p.timezone,
    currency: p.currency,
    locale: p.locale,
    fiscalYearStartMonth: p.fiscalYearStartMonth,
    logoFileId: p.logoFileId,
    brandColor: p.brandColor,
    contact: { ...p.contact, socialLinks: { ...p.contact.socialLinks } },
    verifiedAt: isoOrNull(p.verifiedAt),
    ownerUserId: p.ownerUserId,
    closureRequestedAt: isoOrNull(p.closureRequestedAt),
    version: p.version,
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
  };
}

export function toBranchDto(branch: Branch): BranchDto {
  const p = branch.props;
  return {
    id: p.id,
    organizationId: p.organizationId,
    name: p.name,
    code: p.code,
    isDefault: p.isDefault,
    isActive: p.isActive,
    address: { ...p.address },
    latitude: p.latitude,
    longitude: p.longitude,
    phone: p.phone,
    email: p.email,
    openingHours: copyHours(p.openingHours),
    gstin: p.gstin,
    version: p.version,
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
  };
}

export function toRoleDto(role: Role): RoleDto {
  const p = role.props;
  return {
    id: p.id,
    organizationId: p.organizationId,
    key: p.key,
    name: p.name,
    description: p.description,
    isSystem: p.isSystem,
    permissions: [...p.permissions],
    version: p.version,
  };
}

export function toMemberDto(membership: Membership, role: Role): MemberDto {
  const p = membership.props;
  return {
    id: p.id,
    organizationId: p.organizationId,
    userId: p.userId,
    roleId: p.roleId,
    roleKey: role.key,
    roleName: role.props.name,
    branchIds: p.branchIds === null ? null : [...p.branchIds],
    status: p.status,
    title: p.title,
    joinedAt: iso(p.joinedAt),
    version: p.version,
  };
}

export function toInviteDto(invite: Invite): InviteDto {
  const p = invite.props;
  return {
    id: p.id,
    organizationId: p.organizationId,
    email: p.email,
    phone: p.phone,
    roleId: p.roleId,
    branchIds: p.branchIds === null ? null : [...p.branchIds],
    status: p.status,
    expiresAt: iso(p.expiresAt),
    invitedBy: p.invitedBy,
    acceptedAt: isoOrNull(p.acceptedAt),
    createdAt: iso(p.createdAt),
  };
}

export function toSettingsDto(settings: OrganizationSettings): SettingsDto {
  const p = settings.props;
  const sections = settings.sections();
  return {
    ...sections,
    delivery: { ...sections.delivery, serviceAreas: [...sections.delivery.serviceAreas] },
    organizationId: p.organizationId,
    sampleDataLoadedAt: isoOrNull(p.sampleDataLoadedAt),
    version: p.version,
  };
}

export function toChecklistDto(checklist: OnboardingChecklist): OnboardingChecklistDto {
  const progress = checklist.progress;
  return {
    steps: checklist.steps.map((s) => ({
      key: s.key,
      title: s.title,
      required: s.required,
      completedAt: isoOrNull(s.completedAt),
      data: { ...s.data },
    })),
    isComplete: checklist.isComplete,
    progress: { ...progress, requiredRemaining: [...progress.requiredRemaining] },
  };
}

export function toPublicProfileDto(profile: PublicProfile): PublicProfileDto {
  return {
    id: profile.id,
    slug: profile.slug,
    displayName: profile.displayName,
    story: profile.story,
    businessType: profile.businessType,
    categoryKeys: [...profile.categoryKeys],
    logoFileId: profile.logoFileId,
    brandColor: profile.brandColor,
    contact: { ...profile.contact, socialLinks: { ...profile.contact.socialLinks } },
    isVerified: profile.isVerified,
    timezone: profile.timezone,
    delivery: { ...profile.delivery, serviceAreas: [...profile.delivery.serviceAreas] },
    branches: profile.branches.map((b) => ({
      id: b.id,
      name: b.name,
      code: b.code,
      address: { ...b.address },
      latitude: b.latitude,
      longitude: b.longitude,
      phone: b.phone,
      openingHours: copyHours(b.openingHours),
    })),
  };
}

export function toSummaryDto(summary: OrganizationSummary): OrganizationSummaryDto {
  return { ...summary };
}

export function toVerificationDto(request: VerificationRequest): VerificationRequestDto {
  const p = request.props;
  return {
    id: p.id,
    organizationId: p.organizationId,
    status: p.status,
    documentFileIds: [...p.documentFileIds],
    notes: p.notes,
    requestedBy: p.requestedBy,
    decidedBy: p.decidedBy,
    decidedAt: isoOrNull(p.decidedAt),
    reason: p.reason,
    createdAt: iso(p.createdAt),
  };
}

export function toClosureDto(request: ClosureRequest): ClosureRequestDto {
  const p = request.props;
  return {
    id: p.id,
    organizationId: p.organizationId,
    requestedBy: p.requestedBy,
    status: p.status,
    exportFileId: p.exportFileId,
    scheduledFor: iso(p.scheduledFor),
    completedAt: isoOrNull(p.completedAt),
    createdAt: iso(p.createdAt),
  };
}

export function toPermissionDto(definition: PermissionDefinition): PermissionDto {
  return { ...definition };
}
