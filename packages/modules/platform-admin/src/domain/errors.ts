import { defineError } from '@pravah/kernel';

/**
 * Stable error codes of the platform-admin context. SQL functions raise `'<CODE>: message'` and the
 * Supabase adapters map the leading code back to these factories, so one list serves both sides.
 */
export const PlatformAdminErrors = {
  ReasonRequired: defineError('ADMIN_REASON_REQUIRED', 'Give a reason of at least 3 characters'),
  BusinessNotFound: defineError('ADMIN_BUSINESS_NOT_FOUND', 'Business not found'),
  BusinessClosed: defineError('ADMIN_BUSINESS_CLOSED', 'This business is closed'),
  VerificationNotFound: defineError(
    'ADMIN_VERIFICATION_NOT_FOUND',
    'Verification request not found',
  ),
  VerificationAlreadyDecided: defineError(
    'ADMIN_VERIFICATION_ALREADY_DECIDED',
    'This verification request was already decided',
  ),
  UserNotFound: defineError('ADMIN_USER_NOT_FOUND', 'User not found'),
  AlreadyPlatformAdmin: defineError(
    'ADMIN_ALREADY_PLATFORM_ADMIN',
    'This user is already a platform admin',
  ),
  NotPlatformAdmin: defineError('ADMIN_NOT_PLATFORM_ADMIN', 'This user is not a platform admin'),
  CannotRevokeSelf: defineError(
    'ADMIN_CANNOT_REVOKE_SELF',
    'Ask another platform admin to revoke your access',
  ),
  LastPlatformAdmin: defineError(
    'ADMIN_LAST_PLATFORM_ADMIN',
    'At least one platform admin must remain',
  ),
  SettingUnknown: defineError('ADMIN_SETTING_UNKNOWN', 'Unknown platform setting'),
  SettingInvalid: defineError('ADMIN_SETTING_INVALID', 'This value is not valid for the setting'),
  CategoryNotFound: defineError('ADMIN_CATEGORY_NOT_FOUND', 'Category not found'),
  CategoryExists: defineError('ADMIN_CATEGORY_EXISTS', 'A category with this key already exists'),
  CategoryCycle: defineError('ADMIN_CATEGORY_CYCLE', 'A category cannot be placed under itself'),
  CategoryTooDeep: defineError('ADMIN_CATEGORY_TOO_DEEP', 'Categories nest at most three levels'),
  CategoryOrderMismatch: defineError(
    'ADMIN_CATEGORY_ORDER_MISMATCH',
    'List every sibling category exactly once',
  ),
  ModerationCaseNotFound: defineError('ADMIN_MODERATION_CASE_NOT_FOUND', 'Report not found'),
  ModerationAlreadyDecided: defineError(
    'ADMIN_MODERATION_ALREADY_DECIDED',
    'This report was already decided',
  ),
  ModerationActionFailed: defineError(
    'ADMIN_MODERATION_ACTION_FAILED',
    'The owning module could not apply the moderation decision',
  ),
  ReportRateLimited: defineError(
    'ADMIN_REPORT_RATE_LIMITED',
    'You have sent too many reports; try again later',
  ),
  ReportDuplicate: defineError('ADMIN_REPORT_DUPLICATE', 'You already reported this'),
  RiskSignalNotFound: defineError('ADMIN_RISK_SIGNAL_NOT_FOUND', 'Risk signal not found'),
  RiskSignalResolved: defineError(
    'ADMIN_RISK_SIGNAL_RESOLVED',
    'This risk signal was already resolved',
  ),
  BlocklistValueInvalid: defineError(
    'ADMIN_BLOCKLIST_VALUE_INVALID',
    'This value is not a valid phone, email, device, IP address or user id',
  ),
  BlocklistEntryExists: defineError(
    'ADMIN_BLOCKLIST_ENTRY_EXISTS',
    'This value is already on the blocklist',
  ),
  BlocklistEntryNotFound: defineError(
    'ADMIN_BLOCKLIST_ENTRY_NOT_FOUND',
    'Blocklist entry not found',
  ),
  ConsentRequired: defineError(
    'ADMIN_CONSENT_REQUIRED',
    'Record the consent reference the user gave before viewing as them',
  ),
  SelfImpersonation: defineError('ADMIN_SELF_IMPERSONATION', 'You cannot view as yourself'),
  ImpersonationTargetInvalid: defineError(
    'ADMIN_IMPERSONATION_TARGET_INVALID',
    'The user is not an active member of an active business',
  ),
  ImpersonationTokenInvalid: defineError(
    'ADMIN_IMPERSONATION_TOKEN_INVALID',
    'This view-as session is not valid',
  ),
  ImpersonationExpired: defineError('ADMIN_IMPERSONATION_EXPIRED', 'This view-as session expired'),
  ImpersonationEnded: defineError('ADMIN_IMPERSONATION_ENDED', 'This view-as session has ended'),
  JobRunNotFound: defineError('ADMIN_JOB_RUN_NOT_FOUND', 'Job run not found'),
  JobRunFinished: defineError('ADMIN_JOB_RUN_FINISHED', 'This job run has already finished'),
  EventNotFound: defineError('ADMIN_EVENT_NOT_FOUND', 'Outbox event not found'),
  EventNotFailed: defineError(
    'ADMIN_EVENT_NOT_FAILED',
    'Only undelivered events with an error can be retried',
  ),
} as const;

export type PlatformAdminErrorCode =
  (typeof PlatformAdminErrors)[keyof typeof PlatformAdminErrors]['code'];
