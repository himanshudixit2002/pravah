import { UserRegistered, type EventPublisher } from '@pravah/events';
import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type Clock,
  type IdGenerator,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type AuthUser } from '../../domain/auth';
import { IdentityErrors } from '../../domain/errors';
import {
  type RegisterProfileInput,
  type RegisterProfileOutcome,
  type UserPreferencesRepository,
  type UserProfileRepository,
} from '../../domain/ports';
import { DEFAULT_PREFERENCES, type UserPreferences } from '../../domain/preferences';
import { UserProfile, defaultDisplayName } from '../../domain/user-profile';
import { type InMemorySessionRegistry } from './in-memory-session-registry';

export interface InMemoryUserProfileRepositoryDeps {
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly publisher: EventPublisher;
  /** When present, finalising a deletion revokes the user's sessions like the SQL function does. */
  readonly sessions?: InMemorySessionRegistry | undefined;
}

/**
 * One store for profiles and preferences (they are one row in Postgres too). `syncFromAuthUser`
 * plays the role of the `auth.users` triggers so the in-memory world behaves like the database.
 */
export class InMemoryUserProfileRepository
  implements UserProfileRepository, UserPreferencesRepository
{
  private readonly rows = new Map<UserId, UserProfile>();

  constructor(private readonly deps: InMemoryUserProfileRepositoryDeps) {}

  seed(profile: UserProfile): void {
    this.rows.set(profile.id, profile);
  }

  all(): readonly UserProfile[] {
    return [...this.rows.values()];
  }

  /** Mirrors `handle_new_user` / `handle_user_updated`: creates or refreshes the contact columns. */
  syncFromAuthUser(user: AuthUser): void {
    const contact = {
      email: user.email,
      phone: user.phone,
      emailVerifiedAt: user.emailVerifiedAt,
      phoneVerifiedAt: user.phoneVerifiedAt,
    };
    const existing = this.rows.get(user.id);
    if (existing !== undefined) {
      this.rows.set(user.id, existing.syncContact(contact));
      return;
    }
    const created = UserProfile.create({
      id: user.id,
      displayName: defaultDisplayName(user.email, user.phone),
      ...contact,
      now: this.deps.clock.now(),
    });
    if (created.ok) this.rows.set(user.id, created.value);
  }

  findById(userId: UserId): AsyncResult<UserProfile | null> {
    return Promise.resolve(ok(this.rows.get(userId) ?? null));
  }

  async register(input: RegisterProfileInput): AsyncResult<RegisterProfileOutcome> {
    const now = this.deps.clock.now();
    const existing = this.rows.get(input.userId);
    if (existing?.isRegistered) return ok({ profile: existing, created: false });
    const base: Result<UserProfile> =
      existing === undefined
        ? UserProfile.create({
            id: input.userId,
            displayName: input.displayName,
            email: input.email,
            phone: input.phone,
            preferences: input.preferences,
            now,
          })
        : existing.rename(input.displayName, now);
    if (!base.ok) return base;
    const withPrefs = base.value.updatePreferences(input.preferences, now);
    if (!withPrefs.ok) return withPrefs;
    const profile = withPrefs.value.markRegistered(input.method, now);
    this.rows.set(profile.id, this.bump(profile, existing));
    await this.deps.publisher.publish([
      UserRegistered.create(
        {
          userId: input.userId,
          email: profile.props.email,
          phone: profile.props.phone,
          method: input.method,
        },
        { id: this.deps.ids.next(), occurredAt: now, actorId: input.userId },
      ),
    ]);
    return ok({ profile: this.rows.get(profile.id) ?? profile, created: true });
  }

  save(profile: UserProfile): AsyncResult<UserProfile> {
    return Promise.resolve(this.persist(profile));
  }

  scheduleDeletion(profile: UserProfile): AsyncResult<UserProfile> {
    return Promise.resolve(this.persist(profile));
  }

  cancelDeletion(profile: UserProfile): AsyncResult<UserProfile> {
    return Promise.resolve(this.persist(profile));
  }

  listDueForDeletion(now: Date, limit: number): AsyncResult<readonly UserProfile[]> {
    const due = [...this.rows.values()]
      .filter((p) => {
        const at = p.deletionScheduledFor;
        return p.status === 'deletion_scheduled' && at !== null && at.getTime() <= now.getTime();
      })
      .sort(
        (a, b) =>
          (a.props.deletionRequestedAt?.getTime() ?? 0) -
          (b.props.deletionRequestedAt?.getTime() ?? 0),
      )
      .slice(0, limit);
    return Promise.resolve(ok(due));
  }

  finalizeDeletion(profile: UserProfile): AsyncResult<UserProfile> {
    const saved = this.persist(profile);
    if (saved.ok) this.deps.sessions?.revokeAll(profile.id);
    return Promise.resolve(saved);
  }

  getPreferences(userId: UserId): AsyncResult<UserPreferences> {
    return Promise.resolve(ok(this.rows.get(userId)?.props.preferences ?? DEFAULT_PREFERENCES));
  }

  savePreferences(userId: UserId, preferences: UserPreferences): AsyncResult<UserPreferences> {
    const stored = this.rows.get(userId);
    if (stored === undefined)
      return Promise.resolve(err(IdentityErrors.ProfileNotFound({ userId })));
    const updated = stored.updatePreferences(preferences, this.deps.clock.now());
    if (!updated.ok) return Promise.resolve(updated);
    const saved = this.persist(updated.value);
    return Promise.resolve(saved.ok ? ok(saved.value.props.preferences) : saved);
  }

  private persist(profile: UserProfile): Result<UserProfile> {
    const stored = this.rows.get(profile.id);
    if (stored === undefined) return err(IdentityErrors.ProfileNotFound({ userId: profile.id }));
    if (stored.props.version !== profile.props.version) {
      return err(
        CommonErrors.Conflict({ expected: profile.props.version, actual: stored.props.version }),
      );
    }
    const next = this.bump(profile, stored);
    this.rows.set(profile.id, next);
    return ok(next);
  }

  /** Emulates the `bump_version` / `set_updated_at` triggers. */
  private bump(profile: UserProfile, previous: UserProfile | undefined): UserProfile {
    return UserProfile.rehydrate({
      ...profile.props,
      version: previous === undefined ? 1 : previous.props.version + 1,
      updatedAt: this.deps.clock.now(),
    });
  }
}
