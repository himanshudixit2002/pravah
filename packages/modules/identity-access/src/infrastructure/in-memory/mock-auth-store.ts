import { err, ok, type Clock, type IdGenerator, type Result, type UserId } from '@pravah/kernel';
import { type AuthSession, type AuthUser } from '../../domain/auth';
import { IdentityErrors } from '../../domain/errors';

export interface MockUser {
  readonly id: UserId;
  email: string | null;
  phone: string | null;
  password: string | null;
  emailVerifiedAt: Date | null;
  phoneVerifiedAt: Date | null;
  readonly createdAt: Date;
  factors: MockFactor[];
  deletedAt: Date | null;
}

export interface MockFactor {
  readonly id: string;
  readonly friendlyName: string | null;
  status: 'verified' | 'unverified';
  readonly secret: string;
  readonly createdAt: Date;
}

export interface MockSession {
  readonly sessionId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
  readonly userId: UserId;
}

interface PendingOtp {
  readonly sentAt: Date;
}

export function normaliseContact(contact: string): string {
  return contact.trim().toLowerCase();
}

/** The users, sessions and pending codes behind `MockAuthGateway`. Never used outside tests and demos. */
export class MockAuthStore {
  readonly users = new Map<UserId, MockUser>();
  readonly sessions = new Map<string, MockSession>();
  current: MockSession | null = null;
  private readonly pendingOtps = new Map<string, PendingOtp>();

  constructor(
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly sessionTtlMs: number,
  ) {}

  createUser(input: {
    id?: UserId | undefined;
    email: string | null;
    phone: string | null;
    password?: string | null | undefined;
    emailVerifiedAt?: Date | null | undefined;
    phoneVerifiedAt?: Date | null | undefined;
  }): MockUser {
    const user: MockUser = {
      id: input.id ?? this.ids.next<'UserId'>(),
      email: input.email === null ? null : normaliseContact(input.email),
      phone: input.phone,
      password: input.password ?? null,
      emailVerifiedAt: input.emailVerifiedAt ?? null,
      phoneVerifiedAt: input.phoneVerifiedAt ?? null,
      createdAt: this.clock.now(),
      factors: [],
      deletedAt: null,
    };
    this.users.set(user.id, user);
    return user;
  }

  findByContact(email: string | null, phone: string | null): MockUser | null {
    for (const user of this.users.values()) {
      if (user.deletedAt !== null) continue;
      if (email !== null && user.email === normaliseContact(email)) return user;
      if (phone !== null && user.phone === phone) return user;
    }
    return null;
  }

  rememberOtp(contact: string): void {
    this.pendingOtps.set(normaliseContact(contact), { sentAt: this.clock.now() });
  }

  /** Consumes the pending code for a contact; `missing` when none was sent, `expired` past the ttl. */
  takeOtp(contact: string, ttlMs: number): 'ok' | 'missing' | 'expired' {
    const key = normaliseContact(contact);
    const pending = this.pendingOtps.get(key);
    if (pending === undefined) return 'missing';
    this.pendingOtps.delete(key);
    return this.clock.now().getTime() - pending.sentAt.getTime() > ttlMs ? 'expired' : 'ok';
  }

  hasPendingOtp(contact: string): boolean {
    return this.pendingOtps.has(normaliseContact(contact));
  }

  openSession(user: MockUser): AuthSession {
    const sessionId = this.ids.next();
    const session: MockSession = {
      sessionId,
      accessToken: `access-${this.ids.next()}`,
      refreshToken: `refresh-${this.ids.next()}`,
      expiresAt: new Date(this.clock.now().getTime() + this.sessionTtlMs),
      userId: user.id,
    };
    this.sessions.set(sessionId, session);
    this.current = session;
    return this.sessionFor(session, user);
  }

  /** Rotates both tokens, like a refresh at the provider. */
  rotate(session: MockSession): Result<AuthSession> {
    if (!this.sessions.has(session.sessionId)) return err(IdentityErrors.SessionMissing());
    session.accessToken = `access-${this.ids.next()}`;
    session.refreshToken = `refresh-${this.ids.next()}`;
    session.expiresAt = new Date(this.clock.now().getTime() + this.sessionTtlMs);
    this.current = session;
    return this.toAuthSession(session);
  }

  toAuthSession(session: MockSession): Result<AuthSession> {
    const user = this.users.get(session.userId);
    // A missing or soft-deleted user both read as "no session" (undefined !== null).
    if (user?.deletedAt !== null) return err(IdentityErrors.SessionMissing());
    return ok(this.sessionFor(session, user));
  }

  sessionFor(session: MockSession, user: MockUser): AuthSession {
    return {
      sessionId: session.sessionId,
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      expiresAt: session.expiresAt,
      user: this.toAuthUser(user),
    };
  }

  toAuthUser(user: MockUser): AuthUser {
    return {
      id: user.id,
      email: user.email,
      phone: user.phone,
      emailVerifiedAt: user.emailVerifiedAt,
      phoneVerifiedAt: user.phoneVerifiedAt,
      createdAt: user.createdAt,
      mfaEnrolled: user.factors.some((f) => f.status === 'verified'),
    };
  }

  currentUser(): Result<{ user: MockUser; session: MockSession }> {
    const session = this.current;
    const user = session === null ? undefined : this.users.get(session.userId);
    if (session === null || user?.deletedAt !== null) return err(IdentityErrors.SessionMissing());
    return ok({ user, session });
  }

  findSessionByRefreshToken(refreshToken: string): MockSession | null {
    return [...this.sessions.values()].find((s) => s.refreshToken === refreshToken) ?? null;
  }

  /** Removes sessions of the current user: this one, the others, or all of them. */
  closeSessions(scope: 'local' | 'others' | 'global'): void {
    const current = this.current;
    if (current === null) return;
    for (const [key, session] of this.sessions) {
      const isCurrent = session.sessionId === current.sessionId;
      const remove =
        session.userId === current.userId &&
        (scope === 'global' || (scope === 'local' ? isCurrent : !isCurrent));
      if (remove) this.sessions.delete(key);
    }
    if (scope !== 'others') this.current = null;
  }

  softDelete(userId: UserId): void {
    const user = this.users.get(userId);
    if (user === undefined) return;
    user.deletedAt = this.clock.now();
    for (const [key, session] of this.sessions) {
      if (session.userId === userId) this.sessions.delete(key);
    }
    if (this.current?.userId === userId) this.current = null;
  }
}
