import { CommonErrors, Email, Phone, err, ok, type Result, type UserId } from '@pravah/kernel';
import { IdentityErrors } from './errors';
import { DEFAULT_PREFERENCES, type UserPreferences } from './preferences';
import {
  deletionScheduledFor,
  transitionProfile,
  type ProfileEvent,
  type ProfileStatus,
} from './profile-lifecycle';
import { type FileId, type SignInMethod } from './types';

export const DISPLAY_NAME_MAX_LENGTH = 80;

export type ConsentKey = 'marketing' | 'account_deletion';

/** Append-only record of consent changes; required for DPDP-style accountability. */
export interface ConsentLogEntry {
  readonly key: ConsentKey;
  readonly granted: boolean;
  readonly at: string;
  /** Where the change came from: 'profile_settings', 'signup', 'support', ... */
  readonly source: string;
}

export interface UserProfileProps {
  readonly id: UserId;
  readonly displayName: string;
  readonly avatarFileId: FileId | null;
  /** Denormalised from auth.users so other modules can match contacts without reading the auth schema. */
  readonly email: string | null;
  readonly phone: string | null;
  readonly emailVerifiedAt: Date | null;
  readonly phoneVerifiedAt: Date | null;
  readonly preferences: UserPreferences;
  readonly marketingConsent: boolean;
  readonly consentLog: readonly ConsentLogEntry[];
  /** Null until `RegisterUser` ran; the auth trigger creates the row before that. */
  readonly registeredAt: Date | null;
  readonly registrationMethod: SignInMethod | null;
  readonly deletionRequestedAt: Date | null;
  readonly deletedAt: Date | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface NewUserProfileInput {
  readonly id: UserId;
  readonly displayName: string;
  readonly email?: string | null;
  readonly phone?: string | null;
  readonly emailVerifiedAt?: Date | null;
  readonly phoneVerifiedAt?: Date | null;
  readonly preferences?: Partial<UserPreferences>;
  readonly now: Date;
}

/** "ravi" from ravi@example.com, the masked phone, or a neutral fallback: never empty. */
export function defaultDisplayName(email: string | null, phone: string | null): string {
  if (email !== null) {
    const parsed = Email.create(email);
    if (parsed.ok) return parsed.value.localPart.slice(0, DISPLAY_NAME_MAX_LENGTH);
  }
  if (phone !== null) {
    const parsed = Phone.create(phone);
    if (parsed.ok) return parsed.value.masked();
  }
  return 'New user';
}

export function validateDisplayName(raw: string): Result<string> {
  const value = raw.trim().replace(/\s+/g, ' ');
  if (value.length === 0 || value.length > DISPLAY_NAME_MAX_LENGTH) {
    return err(
      CommonErrors.ValidationFailed({
        field: 'displayName',
        reason: `1 to ${DISPLAY_NAME_MAX_LENGTH} characters`,
      }),
    );
  }
  return ok(value);
}

/** Immutable aggregate: every mutation returns a new instance (or an error). */
export class UserProfile {
  private constructor(readonly props: UserProfileProps) {}

  static create(input: NewUserProfileInput): Result<UserProfile> {
    const name = validateDisplayName(input.displayName);
    if (!name.ok) return name;
    return ok(
      new UserProfile({
        id: input.id,
        displayName: name.value,
        avatarFileId: null,
        email: input.email ?? null,
        phone: input.phone ?? null,
        emailVerifiedAt: input.emailVerifiedAt ?? null,
        phoneVerifiedAt: input.phoneVerifiedAt ?? null,
        preferences: { ...DEFAULT_PREFERENCES, ...input.preferences },
        marketingConsent: false,
        consentLog: [],
        registeredAt: null,
        registrationMethod: null,
        deletionRequestedAt: null,
        deletedAt: null,
        version: 1,
        createdAt: input.now,
        updatedAt: input.now,
      }),
    );
  }

  static rehydrate(props: UserProfileProps): UserProfile {
    return new UserProfile(props);
  }

  get id(): UserId {
    return this.props.id;
  }

  get status(): ProfileStatus {
    if (this.props.deletedAt !== null) return 'deleted';
    if (this.props.deletionRequestedAt !== null) return 'deletion_scheduled';
    return 'active';
  }

  get isRegistered(): boolean {
    return this.props.registeredAt !== null;
  }

  /** When the scheduled deletion becomes final, or null when none is scheduled. */
  get deletionScheduledFor(): Date | null {
    return this.props.deletionRequestedAt === null
      ? null
      : deletionScheduledFor(this.props.deletionRequestedAt);
  }

  private with(patch: Partial<UserProfileProps>): UserProfile {
    return new UserProfile({ ...this.props, ...patch });
  }

  private requireAlive(): Result<void> {
    return this.props.deletedAt === null ? ok() : err(IdentityErrors.AccountDeleted());
  }

  private transition(event: ProfileEvent): Result<ProfileStatus> {
    return transitionProfile(this.status, event);
  }

  /** Marks the profile as registered once; later calls are no-ops so RegisterUser is idempotent. */
  markRegistered(method: SignInMethod, now: Date): UserProfile {
    if (this.isRegistered) return this;
    return this.with({ registeredAt: now, registrationMethod: method, updatedAt: now });
  }

  rename(displayName: string, now: Date): Result<UserProfile> {
    const alive = this.requireAlive();
    if (!alive.ok) return alive;
    const name = validateDisplayName(displayName);
    if (!name.ok) return name;
    return ok(this.with({ displayName: name.value, updatedAt: now }));
  }

  setAvatar(fileId: FileId | null, now: Date): Result<UserProfile> {
    const alive = this.requireAlive();
    if (!alive.ok) return alive;
    return ok(this.with({ avatarFileId: fileId, updatedAt: now }));
  }

  /** Changing consent always appends to the log, even when the value is unchanged, so the trail is complete. */
  setMarketingConsent(granted: boolean, now: Date, source: string): Result<UserProfile> {
    const alive = this.requireAlive();
    if (!alive.ok) return alive;
    return ok(
      this.with({
        marketingConsent: granted,
        consentLog: [
          ...this.props.consentLog,
          { key: 'marketing', granted, at: now.toISOString(), source },
        ],
        updatedAt: now,
      }),
    );
  }

  updatePreferences(preferences: UserPreferences, now: Date): Result<UserProfile> {
    const alive = this.requireAlive();
    if (!alive.ok) return alive;
    return ok(this.with({ preferences, updatedAt: now }));
  }

  /** Called when auth.users changes (email/phone update or confirmation). */
  syncContact(contact: {
    email: string | null;
    phone: string | null;
    emailVerifiedAt: Date | null;
    phoneVerifiedAt: Date | null;
  }): UserProfile {
    return this.with(contact);
  }

  requestDeletion(now: Date, source = 'account_settings'): Result<UserProfile> {
    const next = this.transition('request_deletion');
    if (!next.ok) return next;
    return ok(
      this.with({
        deletionRequestedAt: now,
        consentLog: [
          ...this.props.consentLog,
          { key: 'account_deletion', granted: true, at: now.toISOString(), source },
        ],
        updatedAt: now,
      }),
    );
  }

  cancelDeletion(now: Date, source = 'account_settings'): Result<UserProfile> {
    const next = this.transition('cancel_deletion');
    if (!next.ok) return next;
    return ok(
      this.with({
        deletionRequestedAt: null,
        consentLog: [
          ...this.props.consentLog,
          { key: 'account_deletion', granted: false, at: now.toISOString(), source },
        ],
        updatedAt: now,
      }),
    );
  }

  /** Grace period elapsed: anonymise. Contact details are cleared so lookups can no longer match. */
  finalizeDeletion(now: Date): Result<UserProfile> {
    const next = this.transition('finalize_deletion');
    if (!next.ok) return next;
    const due = this.deletionScheduledFor;
    if (due !== null && due.getTime() > now.getTime()) {
      return err(
        CommonErrors.InvalidStateTransition({
          reason: 'grace period not over',
          scheduledFor: due.toISOString(),
        }),
      );
    }
    return ok(
      this.with({
        displayName: 'Deleted user',
        avatarFileId: null,
        email: null,
        phone: null,
        emailVerifiedAt: null,
        phoneVerifiedAt: null,
        marketingConsent: false,
        deletedAt: now,
        updatedAt: now,
      }),
    );
  }
}
