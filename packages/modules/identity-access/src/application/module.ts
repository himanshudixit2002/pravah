import { type IdGenerator } from '@pravah/kernel';
import {
  type AuthAdminGateway,
  type AuthGateway,
  type DataExportJobRepository,
  type ExportFileStore,
  type PlatformAdminLookup,
  type SessionRegistry,
  type UserDataExporter,
  type UserPreferencesRepository,
  type UserProfileRepository,
} from '../domain/ports';
import { EnrollTotpUseCase } from './auth/enroll-totp';
import { GetCurrentSessionQuery } from './auth/get-current-session';
import { ListMfaFactorsQuery } from './auth/list-mfa-factors';
import { RefreshSessionUseCase } from './auth/refresh-session';
import { SendMagicLinkUseCase } from './auth/send-magic-link';
import { SendPhoneOtpUseCase } from './auth/send-phone-otp';
import { SignInWithPasswordUseCase } from './auth/sign-in-with-password';
import { SignOutUseCase } from './auth/sign-out';
import { SignUpWithPasswordUseCase } from './auth/sign-up-with-password';
import { StartGoogleSignInUseCase } from './auth/start-google-sign-in';
import { UnenrollMfaFactorUseCase } from './auth/unenroll-mfa-factor';
import { VerifyOtpUseCase } from './auth/verify-otp';
import { VerifyTotpUseCase } from './auth/verify-totp';
import { BuildUserExportQuery } from './build-user-export';
import { CancelAccountDeletionUseCase } from './cancel-account-deletion';
import { FinalizeAccountDeletionsUseCase } from './finalize-account-deletions';
import { GetDataExportJobQuery } from './get-data-export-job';
import { GetPreferencesQuery } from './get-preferences';
import { GetProfileQuery } from './get-profile';
import { IsPlatformAdminQuery } from './is-platform-admin';
import { ListDataExportJobsQuery } from './list-data-export-jobs';
import { ListSessionsUseCase } from './list-sessions';
import { ProcessDataExportJobUseCase } from './process-data-export-job';
import { RecordLoginUseCase } from './record-login';
import { RegisterUserUseCase } from './register-user';
import { RequestAccountDeletionUseCase } from './request-account-deletion';
import { RequestDataExportUseCase } from './request-data-export';
import { RevokeOtherSessionsUseCase } from './revoke-other-sessions';
import { RevokeSessionUseCase } from './revoke-session';
import { UpdatePreferencesUseCase } from './update-preferences';
import { UpdateProfileUseCase } from './update-profile';

/** Every adapter the module needs. Composition roots supply Supabase or in-memory implementations. */
export interface IdentityAccessDeps {
  readonly auth: AuthGateway;
  readonly authAdmin: AuthAdminGateway;
  readonly profiles: UserProfileRepository;
  readonly preferences: UserPreferencesRepository;
  readonly sessions: SessionRegistry;
  readonly exportJobs: DataExportJobRepository;
  readonly exporter: UserDataExporter;
  readonly exportFiles: ExportFileStore;
  readonly platformAdmins: PlatformAdminLookup;
  readonly ids: IdGenerator;
}

/** The wired use cases and queries, grouped the way the apps call them. */
export interface IdentityAccessModule {
  readonly auth: {
    readonly signUpWithPassword: SignUpWithPasswordUseCase;
    readonly signInWithPassword: SignInWithPasswordUseCase;
    readonly sendMagicLink: SendMagicLinkUseCase;
    readonly sendPhoneOtp: SendPhoneOtpUseCase;
    readonly verifyOtp: VerifyOtpUseCase;
    readonly startGoogleSignIn: StartGoogleSignInUseCase;
    readonly signOut: SignOutUseCase;
    readonly getCurrentSession: GetCurrentSessionQuery;
    readonly refreshSession: RefreshSessionUseCase;
    readonly enrollTotp: EnrollTotpUseCase;
    readonly verifyTotp: VerifyTotpUseCase;
    readonly listMfaFactors: ListMfaFactorsQuery;
    readonly unenrollMfaFactor: UnenrollMfaFactorUseCase;
  };
  readonly registerUser: RegisterUserUseCase;
  readonly recordLogin: RecordLoginUseCase;
  readonly listSessions: ListSessionsUseCase;
  readonly revokeSession: RevokeSessionUseCase;
  readonly revokeOtherSessions: RevokeOtherSessionsUseCase;
  readonly getProfile: GetProfileQuery;
  readonly updateProfile: UpdateProfileUseCase;
  readonly getPreferences: GetPreferencesQuery;
  readonly updatePreferences: UpdatePreferencesUseCase;
  readonly requestDataExport: RequestDataExportUseCase;
  readonly getDataExportJob: GetDataExportJobQuery;
  readonly listDataExportJobs: ListDataExportJobsQuery;
  readonly buildUserExport: BuildUserExportQuery;
  readonly processDataExportJob: ProcessDataExportJobUseCase;
  readonly requestAccountDeletion: RequestAccountDeletionUseCase;
  readonly cancelAccountDeletion: CancelAccountDeletionUseCase;
  readonly finalizeAccountDeletions: FinalizeAccountDeletionsUseCase;
  readonly isPlatformAdmin: IsPlatformAdminQuery;
}

export function createIdentityAccessModule(deps: IdentityAccessDeps): IdentityAccessModule {
  return {
    auth: {
      signUpWithPassword: new SignUpWithPasswordUseCase(deps.auth),
      signInWithPassword: new SignInWithPasswordUseCase(deps.auth),
      sendMagicLink: new SendMagicLinkUseCase(deps.auth),
      sendPhoneOtp: new SendPhoneOtpUseCase(deps.auth),
      verifyOtp: new VerifyOtpUseCase(deps.auth),
      startGoogleSignIn: new StartGoogleSignInUseCase(deps.auth),
      signOut: new SignOutUseCase(deps.auth, deps.sessions),
      getCurrentSession: new GetCurrentSessionQuery(deps.auth),
      refreshSession: new RefreshSessionUseCase(deps.auth),
      enrollTotp: new EnrollTotpUseCase(deps.auth),
      verifyTotp: new VerifyTotpUseCase(deps.auth),
      listMfaFactors: new ListMfaFactorsQuery(deps.auth),
      unenrollMfaFactor: new UnenrollMfaFactorUseCase(deps.auth),
    },
    registerUser: new RegisterUserUseCase(deps.profiles),
    recordLogin: new RecordLoginUseCase(deps.sessions),
    listSessions: new ListSessionsUseCase(deps.sessions),
    revokeSession: new RevokeSessionUseCase(deps.sessions),
    revokeOtherSessions: new RevokeOtherSessionsUseCase(deps.auth, deps.sessions),
    getProfile: new GetProfileQuery(deps.profiles),
    updateProfile: new UpdateProfileUseCase(deps.profiles),
    getPreferences: new GetPreferencesQuery(deps.preferences),
    updatePreferences: new UpdatePreferencesUseCase(deps.preferences),
    requestDataExport: new RequestDataExportUseCase(deps.exportJobs, deps.ids),
    getDataExportJob: new GetDataExportJobQuery(deps.exportJobs),
    listDataExportJobs: new ListDataExportJobsQuery(deps.exportJobs),
    buildUserExport: new BuildUserExportQuery(deps.exporter),
    processDataExportJob: new ProcessDataExportJobUseCase(
      deps.exportJobs,
      deps.exporter,
      deps.exportFiles,
    ),
    requestAccountDeletion: new RequestAccountDeletionUseCase(deps.profiles),
    cancelAccountDeletion: new CancelAccountDeletionUseCase(deps.profiles),
    finalizeAccountDeletions: new FinalizeAccountDeletionsUseCase(deps.profiles, deps.authAdmin),
    isPlatformAdmin: new IsPlatformAdminQuery(deps.platformAdmins),
  };
}
