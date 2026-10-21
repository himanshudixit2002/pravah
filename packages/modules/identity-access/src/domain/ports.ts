import { type AsyncResult, type UserId } from '@pravah/kernel';
import {
  type AuthSession,
  type AuthUser,
  type MfaFactor,
  type OtpChannel,
  type SignOutScope,
  type TotpEnrollment,
} from './auth';
import { type DataExportJob } from './data-export-job';
import { type UserPreferences } from './preferences';
import {
  type DataExportJobId,
  type FileId,
  type Platform,
  type SessionId,
  type SignInMethod,
} from './types';
import { type UserProfile } from './user-profile';
import { type UserSession } from './user-session';

// ---------------------------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------------------------

export type PasswordCredentials =
  | { readonly email: string; readonly password: string }
  | { readonly phone: string; readonly password: string };

export interface SignUpInput {
  readonly credentials: PasswordCredentials;
  readonly displayName?: string | undefined;
  readonly emailRedirectTo?: string | undefined;
  readonly captchaToken?: string | undefined;
}

export interface SignUpOutcome {
  readonly user: AuthUser;
  /** Null when the provider requires email confirmation before the first session. */
  readonly session: AuthSession | null;
}

export interface MagicLinkInput {
  readonly email: string;
  readonly redirectTo?: string | undefined;
  readonly captchaToken?: string | undefined;
}

export interface PhoneOtpInput {
  readonly phone: string;
  readonly channel?: OtpChannel | undefined;
  readonly captchaToken?: string | undefined;
}

export type VerifyOtpInput =
  | { readonly phone: string; readonly token: string; readonly type: 'sms' }
  | { readonly email: string; readonly token: string; readonly type: 'email' | 'magiclink' };

export interface OAuthStart {
  /** Where to send the browser; the provider redirects back with a code the app exchanges. */
  readonly url: string;
}

/**
 * Everything the apps need from the identity provider. Credentials, OTPs and TOTP secrets pass
 * through here and are never stored by this module.
 */
export interface AuthGateway {
  signUpWithPassword(input: SignUpInput): AsyncResult<SignUpOutcome>;
  signInWithPassword(credentials: PasswordCredentials): AsyncResult<AuthSession>;
  sendMagicLink(input: MagicLinkInput): AsyncResult<void>;
  sendPhoneOtp(input: PhoneOtpInput): AsyncResult<void>;
  verifyOtp(input: VerifyOtpInput): AsyncResult<AuthSession>;
  signInWithGoogle(input: { redirectTo: string }): AsyncResult<OAuthStart>;
  signOut(scope?: SignOutScope): AsyncResult<void>;
  getSession(): AsyncResult<AuthSession | null>;
  refreshSession(refreshToken?: string): AsyncResult<AuthSession>;
  enrollTotp(friendlyName?: string): AsyncResult<TotpEnrollment>;
  /** Challenge + verify in one step; the returned session carries the elevated assurance level. */
  verifyTotp(input: { factorId: string; code: string }): AsyncResult<AuthSession>;
  listFactors(): AsyncResult<readonly MfaFactor[]>;
  unenrollFactor(factorId: string): AsyncResult<void>;
}

/** Service-role operations used by workers only (never from a client). */
export interface AuthAdminGateway {
  /** Soft-deletes the auth user so the anonymised profile tombstone survives. */
  deleteUser(userId: UserId): AsyncResult<void>;
}

// ---------------------------------------------------------------------------------------------
// Profiles and preferences
// ---------------------------------------------------------------------------------------------

export interface RegisterProfileInput {
  readonly userId: UserId;
  readonly displayName: string;
  readonly method: SignInMethod;
  readonly email: string | null;
  readonly phone: string | null;
  readonly preferences: UserPreferences;
}

export interface RegisterProfileOutcome {
  readonly profile: UserProfile;
  /** True the first time only; adapters append `UserRegistered` exactly then. */
  readonly created: boolean;
}

export interface UserProfileRepository {
  findById(userId: UserId): AsyncResult<UserProfile | null>;
  /** Idempotent: completes the row the auth trigger created (or inserts it) and appends `UserRegistered` once. */
  register(input: RegisterProfileInput): AsyncResult<RegisterProfileOutcome>;
  /**
   * Persists editable fields with optimistic concurrency on `version`; returns
   * `CommonErrors.Conflict` on mismatch. Lifecycle columns are not written here.
   */
  save(profile: UserProfile): AsyncResult<UserProfile>;
  /** Persists a `requestDeletion` transition the use case already validated; SQL re-checks the state. */
  scheduleDeletion(profile: UserProfile): AsyncResult<UserProfile>;
  cancelDeletion(profile: UserProfile): AsyncResult<UserProfile>;
  /** Worker: profiles whose grace period ended before `now`. */
  listDueForDeletion(now: Date, limit: number): AsyncResult<readonly UserProfile[]>;
  /** Worker: persists the anonymised profile and revokes the user's sessions in the same write. */
  finalizeDeletion(profile: UserProfile): AsyncResult<UserProfile>;
}

export interface UserPreferencesRepository {
  /** Defaults when the user never saved any (or has no profile row yet). */
  getPreferences(userId: UserId): AsyncResult<UserPreferences>;
  savePreferences(userId: UserId, preferences: UserPreferences): AsyncResult<UserPreferences>;
}

// ---------------------------------------------------------------------------------------------
// Sessions and devices
// ---------------------------------------------------------------------------------------------

export interface RecordLoginInput {
  readonly userId: UserId;
  readonly supabaseSessionId: string;
  readonly deviceLabel: string | null;
  readonly platform: Platform;
  readonly userAgent: string | null;
  readonly ipAddress: string | null;
}

export interface RecordLoginOutcome {
  readonly session: UserSession;
  readonly isNewDevice: boolean;
}

export interface SessionRegistry {
  /** Upserts by (user, supabase session); appends `NewLoginDetected` atomically when `isNewDevice`. */
  recordLogin(input: RecordLoginInput): AsyncResult<RecordLoginOutcome>;
  findById(sessionId: SessionId, userId: UserId): AsyncResult<UserSession | null>;
  findBySupabaseSessionId(
    userId: UserId,
    supabaseSessionId: string,
  ): AsyncResult<UserSession | null>;
  listForUser(
    userId: UserId,
    options: { readonly includeRevoked: boolean },
  ): AsyncResult<readonly UserSession[]>;
  revoke(sessionId: SessionId, userId: UserId): AsyncResult<UserSession>;
  /** Revokes every active session except the one identified by `keepSupabaseSessionId`; returns the count. */
  revokeOthers(userId: UserId, keepSupabaseSessionId: string | null): AsyncResult<number>;
}

/**
 * Where the apps keep the provider session: cookies on web, SecureStore on mobile. Shaped like the
 * storage adapter supabase-js accepts so it can be passed straight to the client.
 */
export interface SessionStorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

// ---------------------------------------------------------------------------------------------
// Privacy: data export and platform admin lookup
// ---------------------------------------------------------------------------------------------

export interface DataExportJobRepository {
  findById(jobId: DataExportJobId): AsyncResult<DataExportJob | null>;
  findPendingForUser(userId: UserId): AsyncResult<DataExportJob | null>;
  listForUser(userId: UserId, limit: number): AsyncResult<readonly DataExportJob[]>;
  /** Returns the existing pending job instead of inserting a second one. */
  request(job: DataExportJob): AsyncResult<DataExportJob>;
  /** Worker-side status transitions. */
  update(job: DataExportJob): AsyncResult<DataExportJob>;
  /** Worker: oldest queued jobs first. */
  listQueued(limit: number): AsyncResult<readonly DataExportJob[]>;
}

/** A module contributes its own rows for a user to the export. Keys are module names. */
export interface UserDataContributor {
  readonly key: string;
  collect(userId: UserId): AsyncResult<unknown>;
}

export interface UserDataExport {
  readonly userId: UserId;
  readonly generatedAt: string;
  readonly sections: Readonly<Record<string, unknown>>;
}

/** Registry other modules add contributors to at composition time. */
export interface UserDataExporter {
  register(contributor: UserDataContributor): void;
  contributorKeys(): readonly string[];
  build(userId: UserId): AsyncResult<UserDataExport>;
}

/** Puts a finished export somewhere the user can download it (files module in production). */
export interface ExportFileStore {
  store(input: {
    readonly userId: UserId;
    readonly jobId: DataExportJobId;
    readonly content: string;
    readonly contentType: 'application/json';
  }): AsyncResult<FileId>;
}

export interface PlatformAdminLookup {
  isPlatformAdmin(userId: UserId): AsyncResult<boolean>;
}
