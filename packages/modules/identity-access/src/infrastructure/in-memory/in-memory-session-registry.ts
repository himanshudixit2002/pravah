import { NewLoginDetected, type EventPublisher } from '@pravah/events';
import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type Clock,
  type IdGenerator,
  type UserId,
} from '@pravah/kernel';
import { detectNewDevice } from '../../domain/new-device';
import {
  type RecordLoginInput,
  type RecordLoginOutcome,
  type SessionRegistry,
} from '../../domain/ports';
import { type SessionId } from '../../domain/types';
import { UserSession } from '../../domain/user-session';

export interface InMemorySessionRegistryDeps {
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly publisher: EventPublisher;
}

/**
 * Test/demo registry. Mirrors `identity_record_login`: the write and the `NewLoginDetected` event
 * happen together, so use cases never publish this event themselves.
 */
export class InMemorySessionRegistry implements SessionRegistry {
  private readonly rows = new Map<SessionId, UserSession>();

  constructor(private readonly deps: InMemorySessionRegistryDeps) {}

  /** Test helper: insert a session as if it had been recorded earlier. */
  seed(session: UserSession): void {
    this.rows.set(session.id, session);
  }

  all(): readonly UserSession[] {
    return [...this.rows.values()];
  }

  async recordLogin(input: RecordLoginInput): AsyncResult<RecordLoginOutcome> {
    const now = this.deps.clock.now();
    const existing = this.forUser(input.userId);
    const same = existing.find((s) => s.props.supabaseSessionId === input.supabaseSessionId);
    if (same !== undefined) {
      const touched = same.touch({ now, ipAddress: input.ipAddress, userAgent: input.userAgent });
      this.rows.set(touched.id, touched);
      return ok({ session: touched, isNewDevice: false });
    }
    const isNewDevice = detectNewDevice(existing, {
      supabaseSessionId: input.supabaseSessionId,
      deviceLabel: input.deviceLabel,
      now,
    });
    const session = UserSession.create({ ...input, id: this.deps.ids.next<'SessionId'>(), now });
    this.rows.set(session.id, session);
    if (isNewDevice) {
      await this.deps.publisher.publish([
        NewLoginDetected.create(
          {
            userId: input.userId,
            sessionId: session.id,
            deviceLabel: session.props.deviceLabel,
            ipAddress: session.props.ipAddress,
            at: now.toISOString(),
          },
          { id: this.deps.ids.next(), occurredAt: now, actorId: input.userId },
        ),
      ]);
    }
    return ok({ session, isNewDevice });
  }

  findById(sessionId: SessionId, userId: UserId): AsyncResult<UserSession | null> {
    const session = this.rows.get(sessionId);
    return Promise.resolve(ok(session?.props.userId === userId ? session : null));
  }

  findBySupabaseSessionId(
    userId: UserId,
    supabaseSessionId: string,
  ): AsyncResult<UserSession | null> {
    const session = this.forUser(userId).find(
      (s) => s.props.supabaseSessionId === supabaseSessionId,
    );
    return Promise.resolve(ok(session ?? null));
  }

  listForUser(
    userId: UserId,
    options: { readonly includeRevoked: boolean },
  ): AsyncResult<readonly UserSession[]> {
    const sessions = this.forUser(userId)
      .filter((s) => options.includeRevoked || s.isActive)
      .sort((a, b) => b.props.lastSeenAt.getTime() - a.props.lastSeenAt.getTime());
    return Promise.resolve(ok(sessions));
  }

  revoke(sessionId: SessionId, userId: UserId): AsyncResult<UserSession> {
    const session = this.rows.get(sessionId);
    if (session?.props.userId !== userId) {
      return Promise.resolve(err(CommonErrors.NotFound({ sessionId })));
    }
    const revoked = session.revoke(this.deps.clock.now());
    if (!revoked.ok) return Promise.resolve(revoked);
    this.rows.set(sessionId, revoked.value);
    return Promise.resolve(ok(revoked.value));
  }

  revokeOthers(userId: UserId, keepSupabaseSessionId: string | null): AsyncResult<number> {
    const now = this.deps.clock.now();
    let count = 0;
    for (const session of this.forUser(userId)) {
      if (!session.isActive || session.props.supabaseSessionId === keepSupabaseSessionId) continue;
      const revoked = session.revoke(now);
      if (revoked.ok) {
        this.rows.set(session.id, revoked.value);
        count += 1;
      }
    }
    return Promise.resolve(ok(count));
  }

  /** Used by the profile repository when an account deletion is finalised. */
  revokeAll(userId: UserId): void {
    const now = this.deps.clock.now();
    for (const session of this.forUser(userId)) {
      const revoked = session.revoke(now);
      if (revoked.ok) this.rows.set(session.id, revoked.value);
    }
  }

  private forUser(userId: UserId): UserSession[] {
    return [...this.rows.values()].filter((s) => s.props.userId === userId);
  }
}
