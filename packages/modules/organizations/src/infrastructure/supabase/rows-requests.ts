import { type BranchId, type OrganizationId, type UserId } from '@pravah/kernel';
import { z } from 'zod';
import { CLOSURE_STATUSES, type ClosureRequestProps } from '../../domain/closure-request';
import { ORGANIZATION_STATUSES } from '../../domain/organization-status';
import { type OrganizationSummary, type PublicProfile } from '../../domain/ports';
import {
  VERIFICATION_STATUSES,
  type VerificationRequestProps,
} from '../../domain/verification-request';
import { AddressSchema, ContactSchema, OpeningHoursSchema } from '../../contracts/common';
import { DeliverySettingsSchema } from '../../contracts/settings';
import { NullableTimestamp, TimestampSchema, Uuid } from './rows-tenancy';

/** Row schemas and mappers for requests, the permission catalog, the switcher and the public profile. */
export const VerificationRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  status: z.enum(VERIFICATION_STATUSES),
  document_file_ids: z.array(Uuid),
  notes: z.string().nullable(),
  requested_by: Uuid.nullable(),
  decided_by: Uuid.nullable(),
  decided_at: NullableTimestamp,
  reason: z.string().nullable(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type VerificationRow = z.output<typeof VerificationRowSchema>;

export function toVerificationProps(row: VerificationRow): VerificationRequestProps {
  return {
    id: row.id,
    organizationId: row.organization_id as OrganizationId,
    status: row.status,
    documentFileIds: row.document_file_ids,
    notes: row.notes,
    requestedBy: row.requested_by as UserId | null,
    decidedBy: row.decided_by as UserId | null,
    decidedAt: row.decided_at,
    reason: row.reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const ClosureRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  requested_by: Uuid,
  status: z.enum(CLOSURE_STATUSES),
  export_file_id: Uuid.nullable(),
  scheduled_for: TimestampSchema,
  completed_at: NullableTimestamp,
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type ClosureRow = z.output<typeof ClosureRowSchema>;

export function toClosureProps(row: ClosureRow): ClosureRequestProps {
  return {
    id: row.id,
    organizationId: row.organization_id as OrganizationId,
    requestedBy: row.requested_by as UserId,
    status: row.status,
    exportFileId: row.export_file_id,
    scheduledFor: row.scheduled_for,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const PermissionRowSchema = z.object({
  key: z.string(),
  group_key: z.string(),
  description: z.string(),
});

/** `organization_members` embedded with its role and organization (PostgREST resource embedding). */
export const SummaryRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  roles: z.object({ key: z.string() }),
  organizations: z.object({
    id: Uuid,
    slug: z.string(),
    display_name: z.string(),
    logo_file_id: z.string().nullable(),
    status: z.enum(ORGANIZATION_STATUSES),
    plan_code: z.string(),
    deleted_at: NullableTimestamp.default(null),
  }),
});

export function toSummary(row: z.output<typeof SummaryRowSchema>): OrganizationSummary {
  return {
    organizationId: row.organizations.id as OrganizationId,
    slug: row.organizations.slug,
    displayName: row.organizations.display_name,
    logoFileId: row.organizations.logo_file_id,
    status: row.organizations.status,
    planCode: row.organizations.plan_code,
    roleKey: row.roles.key,
    membershipId: row.id,
  };
}

/** Output of `org_public_profile(p_slug)`. */
export const PublicProfileRowSchema = z.object({
  id: Uuid,
  slug: z.string(),
  display_name: z.string(),
  story: z.string().nullable(),
  business_type: z.string(),
  category_keys: z.array(z.string()),
  logo_file_id: z.string().nullable(),
  brand_color: z.string().nullable(),
  contact: ContactSchema,
  is_verified: z.boolean(),
  timezone: z.string(),
  delivery: DeliverySettingsSchema,
  branches: z.array(
    z.object({
      id: Uuid,
      name: z.string(),
      code: z.string(),
      address: AddressSchema,
      latitude: z.number().nullable(),
      longitude: z.number().nullable(),
      phone: z.string().nullable(),
      opening_hours: OpeningHoursSchema,
    }),
  ),
});

export function toPublicProfile(row: z.output<typeof PublicProfileRowSchema>): PublicProfile {
  return {
    id: row.id as OrganizationId,
    slug: row.slug,
    displayName: row.display_name,
    story: row.story,
    businessType: row.business_type,
    categoryKeys: row.category_keys,
    logoFileId: row.logo_file_id,
    brandColor: row.brand_color,
    contact: row.contact,
    isVerified: row.is_verified,
    timezone: row.timezone,
    delivery: row.delivery,
    branches: row.branches.map((b) => ({
      id: b.id as BranchId,
      name: b.name,
      code: b.code,
      address: b.address,
      latitude: b.latitude,
      longitude: b.longitude,
      phone: b.phone,
      openingHours: b.opening_hours,
    })),
  };
}
