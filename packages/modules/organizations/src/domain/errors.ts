import { defineError } from '@pravah/kernel';

/**
 * Stable error codes for the organizations context. SQL functions raise `'<CODE>: message'` and the
 * Supabase adapters map the leading code back to these factories, so one code list serves both sides.
 */
export const OrganizationErrors = {
  SlugInvalid: defineError('ORG_SLUG_INVALID', 'Use 3-60 lowercase letters, digits or hyphens'),
  SlugReserved: defineError('ORG_SLUG_RESERVED', 'This address is reserved'),
  SlugTaken: defineError('ORG_SLUG_TAKEN', 'This address is already in use'),
  OrganizationNotFound: defineError('ORG_NOT_FOUND', 'Organization not found'),
  OrganizationClosed: defineError('ORG_CLOSED', 'This organization is closed'),
  AlreadyVerified: defineError('ORG_ALREADY_VERIFIED', 'This organization is already verified'),
  VerificationPending: defineError(
    'ORG_VERIFICATION_PENDING',
    'A verification request is already under review',
  ),
  VerificationDocumentsRequired: defineError(
    'ORG_VERIFICATION_DOCUMENTS_REQUIRED',
    'Upload at least one document',
  ),
  VerificationRequestNotFound: defineError(
    'ORG_VERIFICATION_NOT_FOUND',
    'Verification request not found',
  ),
  ClosureAlreadyRequested: defineError(
    'ORG_CLOSURE_ALREADY_REQUESTED',
    'Account closure was already requested',
  ),
  ClosureRequestNotFound: defineError('ORG_CLOSURE_NOT_FOUND', 'Closure request not found'),
  SampleDataAlreadyLoaded: defineError(
    'ORG_SAMPLE_DATA_ALREADY_LOADED',
    'Sample data was already loaded',
  ),
  BranchNotFound: defineError('ORG_BRANCH_NOT_FOUND', 'Branch not found'),
  BranchCodeTaken: defineError('ORG_BRANCH_CODE_TAKEN', 'A branch with this code already exists'),
  DefaultBranchRequired: defineError(
    'ORG_DEFAULT_BRANCH_REQUIRED',
    'The default branch cannot be deactivated',
  ),
  RoleNotFound: defineError('ORG_ROLE_NOT_FOUND', 'Role not found'),
  RoleKeyTaken: defineError('ORG_ROLE_KEY_TAKEN', 'A role with this key already exists'),
  SystemRoleImmutable: defineError(
    'ORG_SYSTEM_ROLE_IMMUTABLE',
    'Built-in roles cannot be edited or deleted',
  ),
  RoleInUse: defineError('ORG_ROLE_IN_USE', 'Reassign members before deleting this role'),
  UnknownPermission: defineError('ORG_UNKNOWN_PERMISSION', 'Unknown permission key'),
  MemberNotFound: defineError('ORG_MEMBER_NOT_FOUND', 'Team member not found'),
  MemberAlreadyExists: defineError(
    'ORG_MEMBER_ALREADY_EXISTS',
    'This person is already a member of the organization',
  ),
  OwnerCannotBeRemoved: defineError(
    'ORG_OWNER_CANNOT_BE_REMOVED',
    'The account owner cannot be removed',
  ),
  LastOwnerRequired: defineError('ORG_LAST_OWNER_REQUIRED', 'At least one owner must remain'),
  InviteNotFound: defineError('ORG_INVITE_NOT_FOUND', 'Invitation not found'),
  InviteInvalid: defineError('INVITE_INVALID', 'This invitation is no longer valid'),
  InviteNotForUser: defineError(
    'INVITE_NOT_FOR_USER',
    'This invitation was sent to a different email or phone',
  ),
  InviteContactRequired: defineError(
    'ORG_INVITE_CONTACT_REQUIRED',
    'Provide an email address or a phone number',
  ),
  InviteAlreadyPending: defineError(
    'ORG_INVITE_ALREADY_PENDING',
    'An invitation for this contact is already pending',
  ),
  OnboardingStepUnknown: defineError('ORG_ONBOARDING_STEP_UNKNOWN', 'Unknown onboarding step'),
  SettingsSectionUnknown: defineError('ORG_SETTINGS_SECTION_UNKNOWN', 'Unknown settings section'),
} as const;

export type OrganizationErrorCode =
  (typeof OrganizationErrors)[keyof typeof OrganizationErrors]['code'];
