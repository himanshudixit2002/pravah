import { CommonErrors, err, ok, type Result, type UserId } from '@pravah/kernel';
import { type Platform, type SessionId } from './types';

export type SessionStatus = 'active' | 'revoked';
export type SessionEvent = 'revoke';

export const SESSION_TRANSITIONS: Readonly<
  Record<SessionStatus, Readonly<Partial<Record<SessionEvent, SessionStatus>>>>
> = {
  active: { revoke: 'revoked' },
  revoked: {},
};

export function canTransitionSession(from: SessionStatus, event: SessionEvent): boolean {
  return SESSION_TRANSITIONS[from][event] !== undefined;
}

export function transitionSession(from: SessionStatus, event: SessionEvent): Result<SessionStatus> {
  const next = SESSION_TRANSITIONS[from][event];
  return next === undefined
    ? err(CommonErrors.InvalidStateTransition({ from, event, entity: 'UserSession' }))
    : ok(next);
}

/**
 * A device/session record. Supabase owns the tokens; this row only carries metadata so the user can
 * see "Chrome on Windows, Pune, 2 hours ago" and revoke it. Never store tokens here.
 */
export interface UserSessionProps {
  readonly id: SessionId;
  readonly userId: UserId;
  /** The `session_id` claim of the Supabase JWT (one per refresh-token family). */
  readonly supabaseSessionId: string;
  readonly deviceLabel: string | null;
  readonly platform: Platform;
  readonly userAgent: string | null;
  readonly ipAddress: string | null;
  readonly lastSeenAt: Date;
  readonly revokedAt: Date | null;
  readonly createdAt: Date;
}

export interface NewUserSessionInput {
  readonly id: SessionId;
  readonly userId: UserId;
  readonly supabaseSessionId: string;
  readonly deviceLabel: string | null;
  readonly platform: Platform;
  readonly userAgent: string | null;
  readonly ipAddress: string | null;
  readonly now: Date;
}

export const DEVICE_LABEL_MAX_LENGTH = 120;
export const USER_AGENT_MAX_LENGTH = 512;

/** Trims and collapses whitespace; truncates so a hostile client cannot bloat the row. */
export function cleanDeviceLabel(label: string | null | undefined): string | null {
  if (label == null) return null;
  const value = label.trim().replace(/\s+/g, ' ');
  return value.length === 0 ? null : value.slice(0, DEVICE_LABEL_MAX_LENGTH);
}

export class UserSession {
  private constructor(readonly props: UserSessionProps) {}

  static create(input: NewUserSessionInput): UserSession {
    return new UserSession({
      id: input.id,
      userId: input.userId,
      supabaseSessionId: input.supabaseSessionId,
      deviceLabel: cleanDeviceLabel(input.deviceLabel),
      platform: input.platform,
      userAgent: input.userAgent === null ? null : input.userAgent.slice(0, USER_AGENT_MAX_LENGTH),
      ipAddress: input.ipAddress,
      lastSeenAt: input.now,
      revokedAt: null,
      createdAt: input.now,
    });
  }

  static rehydrate(props: UserSessionProps): UserSession {
    return new UserSession(props);
  }

  get id(): SessionId {
    return this.props.id;
  }

  get status(): SessionStatus {
    return this.props.revokedAt === null ? 'active' : 'revoked';
  }

  get isActive(): boolean {
    return this.status === 'active';
  }

  /** Same session seen again: refresh the "last seen" details. Revoked sessions are not touched. */
  touch(input: { now: Date; ipAddress: string | null; userAgent: string | null }): UserSession {
    if (!this.isActive) return this;
    return new UserSession({
      ...this.props,
      lastSeenAt: input.now,
      ipAddress: input.ipAddress ?? this.props.ipAddress,
      userAgent:
        input.userAgent === null
          ? this.props.userAgent
          : input.userAgent.slice(0, USER_AGENT_MAX_LENGTH),
    });
  }

  revoke(now: Date): Result<UserSession> {
    const next = transitionSession(this.status, 'revoke');
    if (!next.ok) return next;
    return ok(new UserSession({ ...this.props, revokedAt: now }));
  }
}
