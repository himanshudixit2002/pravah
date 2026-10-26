import {
  buildActorContext,
  decodeJwtPayload,
  type AuthSession,
  type AuthSessionDto,
  type MembershipSnapshot,
} from '@pravah/identity-access';
import { asId, type ActorContext, type Clock, type IdGenerator, type Logger } from '@pravah/kernel';

/** Where the person is in the sign-in flow; the root navigator guards routes on it. */
export type AuthStatus = 'loading' | 'signedOut' | 'needsTwoFactor' | 'signedIn';

function toDate(value: string | null): Date | null {
  return value === null ? null : new Date(value);
}

/** The use cases return DTOs; `buildActorContext` takes the domain session. */
export function toAuthSession(dto: AuthSessionDto): AuthSession {
  return {
    sessionId: dto.sessionId,
    accessToken: dto.accessToken,
    refreshToken: dto.refreshToken,
    expiresAt: toDate(dto.expiresAt),
    user: {
      id: asId<'UserId'>(dto.user.id),
      email: dto.user.email,
      phone: dto.user.phone,
      emailVerifiedAt: toDate(dto.user.emailVerifiedAt),
      phoneVerifiedAt: toDate(dto.user.phoneVerifiedAt),
      createdAt: null,
      mfaEnrolled: dto.user.mfaEnrolled,
    },
  };
}

/** The Supabase assurance level of this session (`aal1` after a password/OTP, `aal2` after TOTP). */
export function assuranceLevel(accessToken: string): string | null {
  const aal = decodeJwtPayload(accessToken)?.aal;
  return typeof aal === 'string' ? aal : null;
}

/**
 * A person with a verified authenticator must finish the second step before anything else
 * (SPEC: two-factor for owners and admins). The claim is read only to route the UI; the server
 * enforces the level itself.
 */
export function statusForSession(session: AuthSessionDto | null): Exclude<AuthStatus, 'loading'> {
  if (session === null) return 'signedOut';
  if (session.user.mfaEnrolled && assuranceLevel(session.accessToken) !== 'aal2') {
    return 'needsTwoFactor';
  }
  return 'signedIn';
}

export interface ActorContextInput {
  readonly session: AuthSessionDto | null;
  readonly membership: MembershipSnapshot | null;
  readonly isPlatformAdmin?: boolean;
}

export interface ActorContextDeps {
  readonly clock: Clock;
  readonly logger: Logger;
  readonly ids: IdGenerator;
}

/**
 * One `ActorContext` per use-case call: who acts (session), for which organization and with which
 * permissions (membership, business mode only), with a fresh correlation id that follows the call
 * into logs and SQL events.
 */
export function createActorContext(deps: ActorContextDeps, input: ActorContextInput): ActorContext {
  return buildActorContext(
    input.session === null ? null : toAuthSession(input.session),
    input.membership,
    {
      clock: deps.clock,
      logger: deps.logger,
      isPlatformAdmin: input.isPlatformAdmin ?? false,
      correlationId: deps.ids.next(),
    },
  );
}
