import { type BranchId, type OrganizationId, type UserId } from '@pravah/kernel';
import { z } from 'zod';
import { type BranchProps } from '../../domain/branch';
import { INVITE_STATUSES, type InviteProps } from '../../domain/invite';
import { MEMBERSHIP_STATUSES, type MembershipProps } from '../../domain/membership';
import { type OrganizationProps } from '../../domain/organization';
import { ORGANIZATION_STATUSES } from '../../domain/organization-status';
import { type RoleProps } from '../../domain/role';
import { AddressSchema, ContactSchema, OpeningHoursSchema } from '../../contracts/common';

/** Postgres timestamps arrive in several ISO spellings; parse leniently into a Date. */
export const TimestampSchema = z
  .string()
  .transform((s) => new Date(s))
  .refine((d) => !Number.isNaN(d.getTime()), 'invalid timestamp');
export const NullableTimestamp = TimestampSchema.nullable();
export const Uuid = z.uuid();

export const OrganizationRowSchema = z.object({
  id: Uuid,
  slug: z.string(),
  display_name: z.string(),
  legal_name: z.string(),
  status: z.enum(ORGANIZATION_STATUSES),
  plan_code: z.string(),
  business_type: z.string(),
  category_keys: z.array(z.string()),
  story: z.string().nullable(),
  gstin: z.string().nullable(),
  pan: z.string().nullable(),
  state_code: z.string().nullable(),
  timezone: z.string(),
  currency: z.string(),
  locale: z.string(),
  fiscal_year_start_month: z.number().int(),
  logo_file_id: z.string().nullable(),
  brand_color: z.string().nullable(),
  contact: ContactSchema,
  verified_at: NullableTimestamp,
  owner_user_id: Uuid,
  closure_requested_at: NullableTimestamp.default(null),
  version: z.number().int(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
  deleted_at: NullableTimestamp.default(null),
});
export type OrganizationRow = z.output<typeof OrganizationRowSchema>;

export function toOrganizationProps(row: OrganizationRow): OrganizationProps {
  return {
    id: row.id as OrganizationId,
    slug: row.slug,
    displayName: row.display_name,
    legalName: row.legal_name,
    status: row.status,
    planCode: row.plan_code,
    businessType: row.business_type,
    categoryKeys: row.category_keys,
    story: row.story,
    gstin: row.gstin,
    pan: row.pan,
    stateCode: row.state_code,
    timezone: row.timezone,
    currency: row.currency,
    locale: row.locale,
    fiscalYearStartMonth: row.fiscal_year_start_month,
    logoFileId: row.logo_file_id,
    brandColor: row.brand_color,
    contact: row.contact,
    verifiedAt: row.verified_at,
    ownerUserId: row.owner_user_id as UserId,
    closureRequestedAt: row.closure_requested_at,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Columns `save` may write; status, plan, verification, owner and slug are set by SQL functions / handlers only. */
export function toOrganizationUpdate(p: OrganizationProps): Record<string, unknown> {
  return {
    display_name: p.displayName,
    legal_name: p.legalName,
    business_type: p.businessType,
    category_keys: [...p.categoryKeys],
    story: p.story,
    gstin: p.gstin,
    pan: p.pan,
    state_code: p.stateCode,
    timezone: p.timezone,
    currency: p.currency,
    locale: p.locale,
    fiscal_year_start_month: p.fiscalYearStartMonth,
    logo_file_id: p.logoFileId,
    brand_color: p.brandColor,
    contact: p.contact,
  };
}

export const BranchRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  name: z.string(),
  code: z.string(),
  is_default: z.boolean(),
  is_active: z.boolean(),
  address: AddressSchema,
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  opening_hours: OpeningHoursSchema,
  gstin: z.string().nullable(),
  version: z.number().int(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
  deleted_at: NullableTimestamp.default(null),
});
export type BranchRow = z.output<typeof BranchRowSchema>;

export function toBranchProps(row: BranchRow): BranchProps {
  return {
    id: row.id as BranchId,
    organizationId: row.organization_id as OrganizationId,
    name: row.name,
    code: row.code,
    isDefault: row.is_default,
    isActive: row.is_active,
    address: row.address,
    latitude: row.latitude,
    longitude: row.longitude,
    phone: row.phone,
    email: row.email,
    openingHours: row.opening_hours,
    gstin: row.gstin,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export function toBranchUpdate(p: BranchProps): Record<string, unknown> {
  return {
    name: p.name,
    is_active: p.isActive,
    address: p.address,
    latitude: p.latitude,
    longitude: p.longitude,
    phone: p.phone,
    email: p.email,
    opening_hours: p.openingHours,
    gstin: p.gstin,
  };
}

export const RoleRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid.nullable(),
  key: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  is_system: z.boolean(),
  permissions: z.array(z.string()),
  version: z.number().int(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type RoleRow = z.output<typeof RoleRowSchema>;

export function toRoleProps(row: RoleRow): RoleProps {
  return {
    id: row.id,
    organizationId: row.organization_id as OrganizationId | null,
    key: row.key,
    name: row.name,
    description: row.description,
    isSystem: row.is_system,
    permissions: row.permissions,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const MembershipRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  user_id: Uuid,
  role_id: Uuid,
  branch_ids: z.array(Uuid).nullable(),
  status: z.enum(MEMBERSHIP_STATUSES),
  title: z.string().nullable(),
  joined_at: TimestampSchema,
  version: z.number().int(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type MembershipRow = z.output<typeof MembershipRowSchema>;

export function toMembershipProps(row: MembershipRow): MembershipProps {
  return {
    id: row.id,
    organizationId: row.organization_id as OrganizationId,
    userId: row.user_id as UserId,
    roleId: row.role_id,
    branchIds: row.branch_ids as BranchId[] | null,
    status: row.status,
    title: row.title,
    joinedAt: row.joined_at,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const InviteRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  email: z.string().nullable(),
  phone: z.string().nullable(),
  role_id: Uuid,
  branch_ids: z.array(Uuid).nullable(),
  token: z.string(),
  status: z.enum(INVITE_STATUSES),
  expires_at: TimestampSchema,
  invited_by: Uuid.nullable(),
  accepted_user_id: Uuid.nullable(),
  accepted_at: NullableTimestamp,
  created_at: TimestampSchema,
});
export type InviteRow = z.output<typeof InviteRowSchema>;

export function toInviteProps(row: InviteRow): InviteProps {
  return {
    id: row.id,
    organizationId: row.organization_id as OrganizationId,
    email: row.email,
    phone: row.phone,
    roleId: row.role_id,
    branchIds: row.branch_ids as BranchId[] | null,
    token: row.token,
    status: row.status,
    expiresAt: row.expires_at,
    invitedBy: row.invited_by as UserId | null,
    acceptedUserId: row.accepted_user_id as UserId | null,
    acceptedAt: row.accepted_at,
    createdAt: row.created_at,
  };
}
