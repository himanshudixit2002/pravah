import { z } from 'zod';
import { CLOSURE_STATUSES } from '../domain/closure-request';
import { INVITE_STATUSES } from '../domain/invite';
import { MEMBERSHIP_STATUSES } from '../domain/membership';
import { ORGANIZATION_STATUSES } from '../domain/organization-status';
import { VERIFICATION_STATUSES } from '../domain/verification-request';
import {
  AddressSchema,
  ContactSchema,
  IsoDateTimeSchema,
  OpeningHoursSchema,
  UuidSchema,
  VersionSchema,
} from './common';
import { DeliverySettingsSchema } from './settings';

export const OrganizationDtoSchema = z.object({
  id: UuidSchema,
  slug: z.string(),
  displayName: z.string(),
  legalName: z.string(),
  status: z.enum(ORGANIZATION_STATUSES),
  planCode: z.string(),
  businessType: z.string(),
  categoryKeys: z.array(z.string()),
  story: z.string().nullable(),
  gstin: z.string().nullable(),
  pan: z.string().nullable(),
  stateCode: z.string().nullable(),
  timezone: z.string(),
  currency: z.string(),
  locale: z.string(),
  fiscalYearStartMonth: z.number().int(),
  logoFileId: z.string().nullable(),
  brandColor: z.string().nullable(),
  contact: ContactSchema,
  verifiedAt: IsoDateTimeSchema.nullable(),
  ownerUserId: UuidSchema,
  closureRequestedAt: IsoDateTimeSchema.nullable(),
  version: VersionSchema,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type OrganizationDto = z.infer<typeof OrganizationDtoSchema>;

export const BranchDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  name: z.string(),
  code: z.string(),
  isDefault: z.boolean(),
  isActive: z.boolean(),
  address: AddressSchema,
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  openingHours: OpeningHoursSchema,
  gstin: z.string().nullable(),
  version: VersionSchema,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type BranchDto = z.infer<typeof BranchDtoSchema>;

export const RoleDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema.nullable(),
  key: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  isSystem: z.boolean(),
  permissions: z.array(z.string()),
  version: VersionSchema,
});
export type RoleDto = z.infer<typeof RoleDtoSchema>;

/** Identity details (name, avatar) come from identity-access; this DTO carries the seat only. */
export const MemberDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  userId: UuidSchema,
  roleId: UuidSchema,
  roleKey: z.string(),
  roleName: z.string(),
  branchIds: z.array(UuidSchema).nullable(),
  status: z.enum(MEMBERSHIP_STATUSES),
  title: z.string().nullable(),
  joinedAt: IsoDateTimeSchema,
  version: VersionSchema,
});
export type MemberDto = z.infer<typeof MemberDtoSchema>;

/** The token never leaves the server: invites are delivered by the notifications module. */
export const InviteDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  email: z.string().nullable(),
  phone: z.string().nullable(),
  roleId: UuidSchema,
  branchIds: z.array(UuidSchema).nullable(),
  status: z.enum(INVITE_STATUSES),
  expiresAt: IsoDateTimeSchema,
  invitedBy: UuidSchema.nullable(),
  acceptedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type InviteDto = z.infer<typeof InviteDtoSchema>;

export const OnboardingStepDtoSchema = z.object({
  key: z.string(),
  title: z.string(),
  required: z.boolean(),
  completedAt: IsoDateTimeSchema.nullable(),
  data: z.record(z.string(), z.unknown()),
});

export const OnboardingChecklistDtoSchema = z.object({
  steps: z.array(OnboardingStepDtoSchema),
  isComplete: z.boolean(),
  progress: z.object({
    completed: z.number().int(),
    total: z.number().int(),
    percent: z.number().int(),
    requiredRemaining: z.array(z.string()),
  }),
});
export type OnboardingChecklistDto = z.infer<typeof OnboardingChecklistDtoSchema>;

export const PublicBranchDtoSchema = z.object({
  id: UuidSchema,
  name: z.string(),
  code: z.string(),
  address: AddressSchema,
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  phone: z.string().nullable(),
  openingHours: OpeningHoursSchema,
});

export const PublicProfileDtoSchema = z.object({
  id: UuidSchema,
  slug: z.string(),
  displayName: z.string(),
  story: z.string().nullable(),
  businessType: z.string(),
  categoryKeys: z.array(z.string()),
  logoFileId: z.string().nullable(),
  brandColor: z.string().nullable(),
  contact: ContactSchema,
  isVerified: z.boolean(),
  timezone: z.string(),
  delivery: DeliverySettingsSchema,
  branches: z.array(PublicBranchDtoSchema),
});
export type PublicProfileDto = z.infer<typeof PublicProfileDtoSchema>;

export const OrganizationSummaryDtoSchema = z.object({
  organizationId: UuidSchema,
  slug: z.string(),
  displayName: z.string(),
  logoFileId: z.string().nullable(),
  status: z.enum(ORGANIZATION_STATUSES),
  planCode: z.string(),
  roleKey: z.string(),
  membershipId: UuidSchema,
});
export type OrganizationSummaryDto = z.infer<typeof OrganizationSummaryDtoSchema>;

export const VerificationRequestDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  status: z.enum(VERIFICATION_STATUSES),
  documentFileIds: z.array(UuidSchema),
  notes: z.string().nullable(),
  requestedBy: UuidSchema.nullable(),
  decidedBy: UuidSchema.nullable(),
  decidedAt: IsoDateTimeSchema.nullable(),
  reason: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
});
export type VerificationRequestDto = z.infer<typeof VerificationRequestDtoSchema>;

export const ClosureRequestDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  requestedBy: UuidSchema,
  status: z.enum(CLOSURE_STATUSES),
  exportFileId: UuidSchema.nullable(),
  scheduledFor: IsoDateTimeSchema,
  completedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type ClosureRequestDto = z.infer<typeof ClosureRequestDtoSchema>;

export const PermissionDtoSchema = z.object({
  key: z.string(),
  groupKey: z.string(),
  description: z.string(),
});
export type PermissionDto = z.infer<typeof PermissionDtoSchema>;

/** What `buildActorContext` needs from a membership. */
export const ResolvedMembershipDtoSchema = z.object({
  membershipId: UuidSchema,
  roleKey: z.string(),
  permissions: z.union([z.literal('*'), z.array(z.string())]),
  branchIds: z.array(UuidSchema).nullable(),
  status: z.enum(MEMBERSHIP_STATUSES),
});
export type ResolvedMembershipDto = z.infer<typeof ResolvedMembershipDtoSchema>;

export const CreateOrganizationOutputSchema = z.object({
  organization: OrganizationDtoSchema,
  defaultBranch: BranchDtoSchema,
});
export type CreateOrganizationOutput = z.infer<typeof CreateOrganizationOutputSchema>;

export const AcceptInviteOutputSchema = z.object({
  organizationId: UuidSchema,
  member: MemberDtoSchema,
});
export type AcceptInviteOutput = z.infer<typeof AcceptInviteOutputSchema>;

export const CompleteOnboardingStepOutputSchema = z.object({
  checklist: OnboardingChecklistDtoSchema,
  activated: z.boolean(),
});
export type CompleteOnboardingStepOutput = z.infer<typeof CompleteOnboardingStepOutputSchema>;
