/**
 * @pravah/identity-access public API. Other modules import only from this file.
 * Users, authentication adapters, sessions and devices, two-factor, login alerts, profile and
 * preferences, privacy controls (data export, account deletion), platform-admin lookup.
 */
export const MODULE_NAME = 'identity-access' as const;

// Domain ---------------------------------------------------------------------------------------
export { IdentityErrors } from './domain/errors';
export {
  LOCALES,
  PLATFORMS,
  SIGN_IN_METHODS,
  THEMES,
  isLocale,
  isPlatform,
  isSignInMethod,
  isTheme,
  type DataExportJobId,
  type FileId,
  type Locale,
  type Platform,
  type SessionId,
  type SignInMethod,
  type Theme,
} from './domain/types';
export {
  DEFAULT_PREFERENCES,
  applyPreferencesPatch,
  isValidTimezone,
  type PreferencesPatch,
  type UserPreferences,
} from './domain/preferences';
export {
  DELETION_GRACE_DAYS,
  PROFILE_TRANSITIONS,
  canTransitionProfile,
  deletionScheduledFor,
  transitionProfile,
  type ProfileEvent,
  type ProfileStatus,
} from './domain/profile-lifecycle';
export {
  DISPLAY_NAME_MAX_LENGTH,
  UserProfile,
  defaultDisplayName,
  validateDisplayName,
  type ConsentKey,
  type ConsentLogEntry,
  type NewUserProfileInput,
  type UserProfileProps,
} from './domain/user-profile';
export { requireVerifiedContact, type VerifiedContact } from './domain/verified-contact';
export {
  DEVICE_LABEL_MAX_LENGTH,
  SESSION_TRANSITIONS,
  UserSession,
  canTransitionSession,
  cleanDeviceLabel,
  transitionSession,
  type NewUserSessionInput,
  type SessionEvent,
  type SessionStatus,
  type UserSessionProps,
} from './domain/user-session';
export {
  NEW_DEVICE_WINDOW_DAYS,
  detectNewDevice,
  normalizeDeviceLabel,
  type NewDeviceCheck,
} from './domain/new-device';
export {
  DATA_EXPORT_TRANSITIONS,
  DataExportJob,
  PENDING_EXPORT_STATUSES,
  canTransitionExport,
  transitionExport,
  type DataExportEvent,
  type DataExportJobProps,
  type DataExportStatus,
} from './domain/data-export-job';
export type {
  AuthSession,
  AuthUser,
  MfaFactor,
  MfaFactorType,
  OtpChannel,
  OtpType,
  SignOutScope,
  TotpEnrollment,
} from './domain/auth';
export type {
  AuthAdminGateway,
  AuthGateway,
  DataExportJobRepository,
  ExportFileStore,
  MagicLinkInput as MagicLinkRequest,
  OAuthStart,
  PasswordCredentials,
  PhoneOtpInput as PhoneOtpRequest,
  PlatformAdminLookup,
  RecordLoginInput as RecordLoginCommand,
  RecordLoginOutcome,
  RegisterProfileInput,
  RegisterProfileOutcome,
  SessionRegistry,
  SessionStorageAdapter,
  SignUpInput,
  SignUpOutcome,
  UserDataContributor,
  UserDataExport,
  UserDataExporter,
  UserPreferencesRepository,
  UserProfileRepository,
  VerifyOtpInput as VerifyOtpRequest,
} from './domain/ports';

// Application ----------------------------------------------------------------------------------
export {
  buildActorContext,
  type BuildActorContextOptions,
  type MembershipSnapshot,
} from './application/build-actor-context';
export { requireSelfOrPlatformAdmin, requireServiceRole } from './application/access';
export {
  CompositeUserDataExporter,
  IDENTITY_EXPORT_SECTION,
  createIdentityAccessContributor,
} from './application/user-data-exporter';
export {
  createIdentityAccessModule,
  type IdentityAccessDeps,
  type IdentityAccessModule,
} from './application/module';
export { RegisterUserUseCase } from './application/register-user';
export { RecordLoginUseCase } from './application/record-login';
export { ListSessionsUseCase } from './application/list-sessions';
export { RevokeSessionUseCase } from './application/revoke-session';
export { RevokeOtherSessionsUseCase } from './application/revoke-other-sessions';
export { GetProfileQuery } from './application/get-profile';
export { UpdateProfileUseCase } from './application/update-profile';
export { GetPreferencesQuery } from './application/get-preferences';
export { UpdatePreferencesUseCase } from './application/update-preferences';
export { RequestDataExportUseCase } from './application/request-data-export';
export { GetDataExportJobQuery } from './application/get-data-export-job';
export { ListDataExportJobsQuery } from './application/list-data-export-jobs';
export { BuildUserExportQuery } from './application/build-user-export';
export { ProcessDataExportJobUseCase } from './application/process-data-export-job';
export { RequestAccountDeletionUseCase } from './application/request-account-deletion';
export { CancelAccountDeletionUseCase } from './application/cancel-account-deletion';
export { FinalizeAccountDeletionsUseCase } from './application/finalize-account-deletions';
export { IsPlatformAdminQuery } from './application/is-platform-admin';
export { SignUpWithPasswordUseCase } from './application/auth/sign-up-with-password';
export { SignInWithPasswordUseCase } from './application/auth/sign-in-with-password';
export { SendMagicLinkUseCase } from './application/auth/send-magic-link';
export { SendPhoneOtpUseCase } from './application/auth/send-phone-otp';
export { VerifyOtpUseCase } from './application/auth/verify-otp';
export { StartGoogleSignInUseCase } from './application/auth/start-google-sign-in';
export { SignOutUseCase } from './application/auth/sign-out';
export { GetCurrentSessionQuery } from './application/auth/get-current-session';
export { RefreshSessionUseCase } from './application/auth/refresh-session';
export { EnrollTotpUseCase } from './application/auth/enroll-totp';
export { VerifyTotpUseCase } from './application/auth/verify-totp';
export { ListMfaFactorsQuery } from './application/auth/list-mfa-factors';
export { UnenrollMfaFactorUseCase } from './application/auth/unenroll-mfa-factor';

// Contracts ------------------------------------------------------------------------------------
export {
  CaptchaTokenSchema,
  EmailSchema,
  LocaleSchema,
  OtpTokenSchema,
  PasswordSchema,
  PhoneSchema,
  PlatformSchema,
  SignInMethodSchema,
  ThemeSchema,
  TotpCodeSchema,
} from './contracts/common';
export { validateInput } from './contracts/validate';
export {
  AuthSessionDtoSchema,
  AuthUserDtoSchema,
  EnrollTotpInputSchema,
  GoogleSignInInputSchema,
  MagicLinkInputSchema,
  MfaFactorDtoSchema,
  OAuthStartDtoSchema,
  PhoneOtpInputSchema,
  RefreshSessionInputSchema,
  SignInWithPasswordInputSchema,
  SignOutInputSchema,
  SignUpOutcomeDtoSchema,
  SignUpWithPasswordInputSchema,
  TotpEnrollmentDtoSchema,
  UnenrollFactorInputSchema,
  VerifyOtpInputSchema,
  VerifyTotpInputSchema,
  type AuthSessionDto,
  type AuthUserDto,
  type EnrollTotpInput,
  type GoogleSignInInput,
  type MagicLinkInput,
  type MfaFactorDto,
  type OAuthStartDto,
  type PhoneOtpInput,
  type RefreshSessionInput,
  type SignInWithPasswordInput,
  type SignOutInput,
  type SignUpOutcomeDto,
  type SignUpWithPasswordInput,
  type TotpEnrollmentDto,
  type UnenrollFactorInput,
  type VerifyOtpInput,
  type VerifyTotpInput,
} from './contracts/auth';
export {
  AccountDeletionInputSchema,
  AccountDeletionOutputSchema,
  ConsentLogEntryDtoSchema,
  FinalizeAccountDeletionsInputSchema,
  FinalizeAccountDeletionsOutputSchema,
  IsPlatformAdminInputSchema,
  PreferencesDtoSchema,
  ProfileDtoSchema,
  ProfileStatusSchema,
  RegisterUserInputSchema,
  RegisterUserOutputSchema,
  UpdatePreferencesInputSchema,
  UpdateProfileInputSchema,
  type AccountDeletionInput,
  type AccountDeletionOutput,
  type ConsentLogEntryDto,
  type FinalizeAccountDeletionsInput,
  type FinalizeAccountDeletionsOutput,
  type IsPlatformAdminInput,
  type PreferencesDto,
  type ProfileDto,
  type RegisterUserInput,
  type RegisterUserOutput,
  type UpdatePreferencesInput,
  type UpdateProfileInput,
} from './contracts/profile';
export {
  ListSessionsInputSchema,
  RecordLoginInputSchema,
  RecordLoginOutputSchema,
  RevokeOtherSessionsInputSchema,
  RevokeOtherSessionsOutputSchema,
  RevokeSessionInputSchema,
  SessionDtoSchema,
  type ListSessionsInput,
  type RecordLoginInput,
  type RecordLoginOutput,
  type RevokeOtherSessionsInput,
  type RevokeOtherSessionsOutput,
  type RevokeSessionInput,
  type SessionDto,
} from './contracts/sessions';
export {
  BuildUserExportInputSchema,
  DataExportJobDtoSchema,
  DataExportStatusSchema,
  GetDataExportJobInputSchema,
  ListDataExportJobsInputSchema,
  ProcessDataExportJobInputSchema,
  UserDataExportDtoSchema,
  type BuildUserExportInput,
  type DataExportJobDto,
  type GetDataExportJobInput,
  type ListDataExportJobsInput,
  type ProcessDataExportJobInput,
  type UserDataExportDto,
} from './contracts/data-export';
export {
  toAuthSessionDto,
  toAuthUserDto,
  toDataExportJobDto,
  toMfaFactorDto,
  toPreferencesDto,
  toProfileDto,
  toSessionDto,
  toTotpEnrollmentDto,
} from './contracts/mappers';

// Infrastructure -------------------------------------------------------------------------------
export {
  createInMemoryIdentityAccess,
  type InMemoryIdentityAccess,
  type InMemoryIdentityAccessOptions,
} from './infrastructure/create-in-memory';
export {
  MOCK_FIXED_OTP,
  MockAuthGateway,
  type MockAuthGatewayOptions,
  type SeedUserInput,
} from './infrastructure/in-memory/mock-auth-gateway';
export { MockAuthAdminGateway } from './infrastructure/in-memory/mock-auth-admin-gateway';
export {
  InMemoryUserProfileRepository,
  type InMemoryUserProfileRepositoryDeps,
} from './infrastructure/in-memory/in-memory-user-profile-repository';
export {
  InMemorySessionRegistry,
  type InMemorySessionRegistryDeps,
} from './infrastructure/in-memory/in-memory-session-registry';
export { InMemoryDataExportJobRepository } from './infrastructure/in-memory/in-memory-data-export-job-repository';
export { InMemoryPlatformAdminLookup } from './infrastructure/in-memory/in-memory-platform-admin-lookup';
export { InMemorySessionStorage } from './infrastructure/in-memory/in-memory-session-storage';
export {
  InMemoryExportFileStore,
  type StoredExportFile,
} from './infrastructure/in-memory/in-memory-export-file-store';
export {
  SupabaseAuthGateway,
  type SupabaseAuthGatewayOptions,
} from './infrastructure/supabase/supabase-auth-gateway';
export { SupabaseAuthAdminGateway } from './infrastructure/supabase/supabase-auth-admin-gateway';
export { SupabaseUserProfileRepository } from './infrastructure/supabase/supabase-user-profile-repository';
export { SupabaseSessionRegistry } from './infrastructure/supabase/supabase-session-registry';
export { SupabaseDataExportJobRepository } from './infrastructure/supabase/supabase-data-export-job-repository';
export { SupabasePlatformAdminLookup } from './infrastructure/supabase/supabase-platform-admin-lookup';
export {
  asClientLike,
  type AuthAdminClientLike,
  type AuthClientLike,
  type IdentityClient,
  type SupabaseClientLike,
} from './infrastructure/supabase/client';
export { mapAuthError, mapPostgrestError } from './infrastructure/supabase/errors';
export { decodeJwtPayload, sessionIdFromTokens } from './infrastructure/supabase/jwt';
export {
  authGatewayContract,
  type AuthGatewayHarness,
} from './infrastructure/__contracts__/auth-gateway.contract';
export {
  sessionRegistryContract,
  type SessionRegistryHarness,
} from './infrastructure/__contracts__/session-registry.contract';
export {
  userProfileRepositoryContract,
  type UserProfileRepositoryHarness,
} from './infrastructure/__contracts__/user-profile-repository.contract';
