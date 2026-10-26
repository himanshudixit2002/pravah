import {
  CancelAccountDeletionUseCase,
  EnrollTotpUseCase,
  GetCurrentSessionQuery,
  GetDataExportJobQuery,
  GetPreferencesQuery,
  GetProfileQuery,
  IsPlatformAdminQuery,
  ListDataExportJobsQuery,
  ListMfaFactorsQuery,
  ListSessionsUseCase,
  RecordLoginUseCase,
  RefreshSessionUseCase,
  RegisterUserUseCase,
  RequestAccountDeletionUseCase,
  RequestDataExportUseCase,
  RevokeOtherSessionsUseCase,
  RevokeSessionUseCase,
  SendMagicLinkUseCase,
  SendPhoneOtpUseCase,
  SignOutUseCase,
  SupabaseAuthGateway,
  SupabaseDataExportJobRepository,
  SupabasePlatformAdminLookup,
  SupabaseSessionRegistry,
  SupabaseUserProfileRepository,
  UnenrollMfaFactorUseCase,
  UpdatePreferencesUseCase,
  UpdateProfileUseCase,
  VerifyOtpUseCase,
  VerifyTotpUseCase,
  type AuthClientLike,
  type AuthGateway,
  type DataExportJobRepository,
  type IdentityClient,
  type PlatformAdminLookup,
  type SessionRegistry,
  type UserPreferencesRepository,
  type UserProfileRepository,
} from '@pravah/identity-access';
import { type Clock, type IdGenerator } from '@pravah/kernel';

/**
 * identity-access as the app calls it. The module's own `createIdentityAccessModule` also wires
 * worker jobs (export processing, deletion finalisation) that need the service role and an admin
 * auth client; a device never holds those, so the app builds the client-callable use cases only.
 */
export interface IdentityAccessAdapters {
  readonly auth: AuthGateway;
  readonly profiles: UserProfileRepository & UserPreferencesRepository;
  readonly sessions: SessionRegistry;
  readonly exportJobs: DataExportJobRepository;
  readonly platformAdmins: PlatformAdminLookup;
  readonly ids: IdGenerator;
}

export interface IdentityAccessWiring {
  readonly auth: {
    readonly sendPhoneOtp: SendPhoneOtpUseCase;
    readonly sendEmailOtp: SendMagicLinkUseCase;
    readonly verifyOtp: VerifyOtpUseCase;
    readonly verifyTotp: VerifyTotpUseCase;
    readonly enrollTotp: EnrollTotpUseCase;
    readonly listMfaFactors: ListMfaFactorsQuery;
    readonly unenrollMfaFactor: UnenrollMfaFactorUseCase;
    readonly getCurrentSession: GetCurrentSessionQuery;
    readonly refreshSession: RefreshSessionUseCase;
    readonly signOut: SignOutUseCase;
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
  readonly requestAccountDeletion: RequestAccountDeletionUseCase;
  readonly cancelAccountDeletion: CancelAccountDeletionUseCase;
  readonly isPlatformAdmin: IsPlatformAdminQuery;
}

export function wireIdentityAccess(adapters: IdentityAccessAdapters): IdentityAccessWiring {
  const { auth, profiles, sessions, exportJobs, platformAdmins, ids } = adapters;
  return {
    auth: {
      sendPhoneOtp: new SendPhoneOtpUseCase(auth),
      // Supabase's email OTP and magic link are one request; the app enters the 6-digit code.
      sendEmailOtp: new SendMagicLinkUseCase(auth),
      verifyOtp: new VerifyOtpUseCase(auth),
      verifyTotp: new VerifyTotpUseCase(auth),
      enrollTotp: new EnrollTotpUseCase(auth),
      listMfaFactors: new ListMfaFactorsQuery(auth),
      unenrollMfaFactor: new UnenrollMfaFactorUseCase(auth),
      getCurrentSession: new GetCurrentSessionQuery(auth),
      refreshSession: new RefreshSessionUseCase(auth),
      signOut: new SignOutUseCase(auth, sessions),
    },
    registerUser: new RegisterUserUseCase(profiles),
    recordLogin: new RecordLoginUseCase(sessions),
    listSessions: new ListSessionsUseCase(sessions),
    revokeSession: new RevokeSessionUseCase(sessions),
    revokeOtherSessions: new RevokeOtherSessionsUseCase(auth, sessions),
    getProfile: new GetProfileQuery(profiles),
    updateProfile: new UpdateProfileUseCase(profiles),
    getPreferences: new GetPreferencesQuery(profiles),
    updatePreferences: new UpdatePreferencesUseCase(profiles),
    requestDataExport: new RequestDataExportUseCase(exportJobs, ids),
    getDataExportJob: new GetDataExportJobQuery(exportJobs),
    listDataExportJobs: new ListDataExportJobsQuery(exportJobs),
    requestAccountDeletion: new RequestAccountDeletionUseCase(profiles),
    cancelAccountDeletion: new CancelAccountDeletionUseCase(profiles),
    isPlatformAdmin: new IsPlatformAdminQuery(platformAdmins),
  };
}

export interface SupabaseIdentityOptions {
  /** The app's supabase-js client (user session, RLS). */
  readonly client: IdentityClient & { readonly auth: AuthClientLike };
  readonly clock: Clock;
  readonly ids: IdGenerator;
}

/** Supabase adapters for the client-callable surface; the session itself lives in SecureStore. */
export function supabaseIdentityAdapters(options: SupabaseIdentityOptions): IdentityAccessAdapters {
  return {
    auth: new SupabaseAuthGateway(options.client.auth, {
      clock: options.clock,
      totpIssuer: 'Pravah',
    }),
    profiles: new SupabaseUserProfileRepository(options.client),
    sessions: new SupabaseSessionRegistry(options.client),
    exportJobs: new SupabaseDataExportJobRepository(options.client),
    platformAdmins: new SupabasePlatformAdminLookup(options.client),
    ids: options.ids,
  };
}
