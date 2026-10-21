import { z } from 'zod';
import { ONBOARDING_STEP_KEYS } from '../domain/onboarding';
import { SLUG_MAX_LENGTH, SLUG_MIN_LENGTH } from '../domain/slug';
import {
  DISPLAY_NAME_MAX,
  DISPLAY_NAME_MIN,
  MAX_CATEGORY_KEYS,
  MAX_VERIFICATION_DOCUMENTS,
  PERMISSION_KEY_PATTERN,
  ROLE_KEY_PATTERN,
  STORY_MAX,
} from '../domain/validation';
import {
  AddressSchema,
  BranchCodeSchema,
  ContactPatchSchema,
  GstinSchema,
  HexColorSchema,
  OpeningHoursSchema,
  StateCodeSchema,
  UuidSchema,
  VersionSchema,
} from './common';

const DisplayNameSchema = z.string().trim().min(DISPLAY_NAME_MIN).max(DISPLAY_NAME_MAX);
const CategoryKeysSchema = z.array(z.string().trim().min(1).max(60)).max(MAX_CATEGORY_KEYS);
const BranchIdsSchema = z.array(UuidSchema).max(100).nullable();

export const CreateOrganizationInputSchema = z.object({
  displayName: DisplayNameSchema,
  slug: z.string().trim().toLowerCase().min(SLUG_MIN_LENGTH).max(SLUG_MAX_LENGTH),
  legalName: z.string().trim().min(1).max(200).optional(),
  planCode: z.string().min(1).max(40).default('starter'),
  businessType: z.string().min(2).max(40).default('retail'),
  categoryKeys: CategoryKeysSchema.default([]),
  timezone: z.string().min(1).max(60).default('Asia/Kolkata'),
  stateCode: StateCodeSchema.nullable().default(null),
});
export type CreateOrganizationInput = z.input<typeof CreateOrganizationInputSchema>;

export const UpdateProfileInputSchema = z.object({
  expectedVersion: VersionSchema,
  displayName: DisplayNameSchema.optional(),
  legalName: z.string().trim().min(1).max(200).optional(),
  businessType: z.string().min(2).max(40).optional(),
  categoryKeys: CategoryKeysSchema.optional(),
  story: z.string().max(STORY_MAX).nullable().optional(),
  logoFileId: UuidSchema.nullable().optional(),
  brandColor: HexColorSchema.nullable().optional(),
  contact: ContactPatchSchema.optional(),
});
export type UpdateProfileInput = z.input<typeof UpdateProfileInputSchema>;

export const CompleteOnboardingStepInputSchema = z.object({
  stepKey: z.enum(ONBOARDING_STEP_KEYS as [string, ...string[]]),
  data: z.record(z.string(), z.unknown()).default({}),
});
export type CompleteOnboardingStepInput = z.input<typeof CompleteOnboardingStepInputSchema>;

const BranchFieldsSchema = z.object({
  name: z.string().trim().min(1).max(120),
  address: AddressSchema.optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  phone: z.string().max(20).nullable().optional(),
  email: z.email().nullable().optional(),
  openingHours: OpeningHoursSchema.optional(),
  gstin: GstinSchema.nullable().optional(),
});

export const CreateBranchInputSchema = BranchFieldsSchema.extend({ code: BranchCodeSchema });
export type CreateBranchInput = z.input<typeof CreateBranchInputSchema>;

export const UpdateBranchInputSchema = BranchFieldsSchema.partial().extend({
  branchId: UuidSchema,
  expectedVersion: VersionSchema,
});
export type UpdateBranchInput = z.input<typeof UpdateBranchInputSchema>;

export const BranchRefInputSchema = z.object({
  branchId: UuidSchema,
  expectedVersion: VersionSchema,
});
export type BranchRefInput = z.input<typeof BranchRefInputSchema>;

export const InviteMemberInputSchema = z
  .object({
    email: z.email().optional(),
    phone: z.string().min(6).max(20).optional(),
    roleId: UuidSchema,
    branchIds: BranchIdsSchema.default(null),
  })
  .refine((v) => v.email !== undefined || v.phone !== undefined, {
    message: 'Provide an email address or a phone number',
    path: ['email'],
  });
export type InviteMemberInput = z.input<typeof InviteMemberInputSchema>;

export const AcceptInviteInputSchema = z.object({ token: z.string().min(16).max(128) });
export type AcceptInviteInput = z.input<typeof AcceptInviteInputSchema>;

export const RevokeInviteInputSchema = z.object({ inviteId: UuidSchema });
export type RevokeInviteInput = z.input<typeof RevokeInviteInputSchema>;

/** `expectedVersion` is optional: the SQL function re-checks the owner rules on the live row anyway. */
export const ChangeMemberRoleInputSchema = z.object({
  memberId: UuidSchema,
  roleId: UuidSchema,
  expectedVersion: VersionSchema.optional(),
});
export type ChangeMemberRoleInput = z.input<typeof ChangeMemberRoleInputSchema>;

export const SetMemberBranchesInputSchema = z.object({
  memberId: UuidSchema,
  branchIds: BranchIdsSchema,
  expectedVersion: VersionSchema,
});
export type SetMemberBranchesInput = z.input<typeof SetMemberBranchesInputSchema>;

export const MemberRefInputSchema = z.object({
  memberId: UuidSchema,
  expectedVersion: VersionSchema,
});
export type MemberRefInput = z.input<typeof MemberRefInputSchema>;

export const RemoveMemberInputSchema = z.object({
  memberId: UuidSchema,
  expectedVersion: VersionSchema.optional(),
});
export type RemoveMemberInput = z.input<typeof RemoveMemberInputSchema>;

const PermissionKeysSchema = z.array(z.string().regex(PERMISSION_KEY_PATTERN)).min(1).max(200);

export const CreateCustomRoleInputSchema = z.object({
  key: z.string().trim().toLowerCase().regex(ROLE_KEY_PATTERN),
  name: z.string().trim().min(2).max(60),
  description: z.string().max(300).nullable().default(null),
  permissions: PermissionKeysSchema,
});
export type CreateCustomRoleInput = z.input<typeof CreateCustomRoleInputSchema>;

export const UpdateCustomRoleInputSchema = z.object({
  roleId: UuidSchema,
  expectedVersion: VersionSchema,
  name: z.string().trim().min(2).max(60).optional(),
  description: z.string().max(300).nullable().optional(),
  permissions: PermissionKeysSchema.optional(),
});
export type UpdateCustomRoleInput = z.input<typeof UpdateCustomRoleInputSchema>;

export const DeleteCustomRoleInputSchema = z.object({ roleId: UuidSchema });
export type DeleteCustomRoleInput = z.input<typeof DeleteCustomRoleInputSchema>;

export const RequestVerificationInputSchema = z.object({
  documentFileIds: z.array(UuidSchema).min(1).max(MAX_VERIFICATION_DOCUMENTS),
  notes: z.string().max(1000).nullable().default(null),
});
export type RequestVerificationInput = z.input<typeof RequestVerificationInputSchema>;

/** The owner retypes the slug: closing an account is not a misclick action. */
export const RequestClosureInputSchema = z.object({ confirmSlug: z.string().trim().toLowerCase() });
export type RequestClosureInput = z.input<typeof RequestClosureInputSchema>;

export const CompleteClosureInputSchema = z.object({
  requestId: UuidSchema,
  exportFileId: UuidSchema,
});
export type CompleteClosureInput = z.input<typeof CompleteClosureInputSchema>;

export const SlugInputSchema = z.object({
  slug: z.string().trim().toLowerCase().min(1).max(SLUG_MAX_LENGTH),
});
export type SlugInput = z.input<typeof SlugInputSchema>;

export const OrganizationIdInputSchema = z.object({ organizationId: UuidSchema });
export type OrganizationIdInput = z.input<typeof OrganizationIdInputSchema>;
