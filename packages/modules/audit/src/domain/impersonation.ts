import {
  CommonErrors,
  err,
  ok,
  type Id,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { AuditErrors } from './errors';
import { parseIp } from './ip';

export type ImpersonationSessionId = Id<'ImpersonationSessionId'>;

/** Stored status. `expired` is derived from `expiresAt` so no job has to sweep sessions. */
export const IMPERSONATION_STATUSES = ['active', 'ended'] as const;
export type ImpersonationStatus = (typeof IMPERSONATION_STATUSES)[number];

export type ImpersonationState = ImpersonationStatus | 'expired';
export type ImpersonationEvent = 'end' | 'expire';

export const DEFAULT_IMPERSONATION_MINUTES = 60;
export const MAX_IMPERSONATION_MINUTES = 240;
export const CONSENT_REFERENCE_MAX_LENGTH = 200;
export const REASON_MAX_LENGTH = 1000;

const TRANSITIONS: Readonly<
  Record<ImpersonationState, Partial<Readonly<Record<ImpersonationEvent, ImpersonationState>>>>
> = {
  active: { end: 'ended', expire: 'expired' },
  ended: {},
  expired: {},
};

export function canTransition(from: ImpersonationState, event: ImpersonationEvent): boolean {
  return TRANSITIONS[from][event] !== undefined;
}

export function transition(
  from: ImpersonationState,
  event: ImpersonationEvent,
): Result<ImpersonationState> {
  const to = TRANSITIONS[from][event];
  return to === undefined ? err(CommonErrors.InvalidStateTransition({ from, event })) : ok(to);
}

/** A platform admin viewing the product as one member of one organization, with that member's consent on record. */
export interface ImpersonationSession {
  readonly id: ImpersonationSessionId;
  readonly adminUserId: UserId;
  readonly organizationId: OrganizationId;
  readonly targetUserId: UserId;
  readonly consentReference: string;
  readonly reason: string;
  readonly status: ImpersonationStatus;
  readonly startedAt: Date;
  readonly expiresAt: Date;
  readonly endedAt: Date | null;
  readonly endedBy: UserId | null;
  readonly ip: string | null;
  readonly device: string | null;
  readonly version: number;
}

export function impersonationState(
  session: Pick<ImpersonationSession, 'status' | 'expiresAt'>,
  now: Date,
): ImpersonationState {
  if (session.status === 'ended') return 'ended';
  return session.expiresAt.getTime() <= now.getTime() ? 'expired' : 'active';
}

export function isImpersonationActive(
  session: Pick<ImpersonationSession, 'status' | 'expiresAt'>,
  now: Date,
): boolean {
  return impersonationState(session, now) === 'active';
}

export interface StartImpersonationCommand {
  readonly adminUserId: UserId;
  readonly organizationId: OrganizationId;
  readonly targetUserId: UserId;
  readonly consentReference: string;
  readonly reason: string;
  readonly maxMinutes?: number | undefined;
  readonly ip?: string | null | undefined;
  readonly device?: string | null | undefined;
}

export type NewImpersonationSession = Omit<ImpersonationSession, 'id' | 'version'>;

/** Validates a start request and stamps the time window. Adapters persist the result unchanged. */
export function prepareImpersonationSession(
  command: StartImpersonationCommand,
  now: Date,
): Result<NewImpersonationSession> {
  if (command.adminUserId === command.targetUserId) return err(AuditErrors.SelfImpersonation());
  const consentReference = command.consentReference.trim();
  if (consentReference.length === 0 || consentReference.length > CONSENT_REFERENCE_MAX_LENGTH) {
    return err(AuditErrors.ConsentRequired());
  }
  const reason = command.reason.trim();
  if (reason.length === 0 || reason.length > REASON_MAX_LENGTH) {
    return err(CommonErrors.ValidationFailed({ field: 'reason', max: REASON_MAX_LENGTH }));
  }
  const minutes = command.maxMinutes ?? DEFAULT_IMPERSONATION_MINUTES;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_IMPERSONATION_MINUTES) {
    return err(AuditErrors.InvalidImpersonationDuration({ maxMinutes: command.maxMinutes }));
  }
  const device = command.device?.trim() ?? '';
  // same rule as audit entries: a bad address is AUDIT_INVALID_IP here, not an inet cast error later
  const ip = parseIp(command.ip);
  if (!ip.ok) return ip;
  return ok({
    adminUserId: command.adminUserId,
    organizationId: command.organizationId,
    targetUserId: command.targetUserId,
    consentReference,
    reason,
    status: 'active',
    startedAt: new Date(now.getTime()),
    expiresAt: new Date(now.getTime() + minutes * 60_000),
    endedAt: null,
    endedBy: null,
    ip: ip.value,
    device: device.length === 0 ? null : device,
  });
}

/** Ends an active session; ended or expired sessions fail with `INVALID_STATE_TRANSITION`. */
export function endImpersonationSession(
  session: ImpersonationSession,
  now: Date,
  endedBy: UserId,
): Result<ImpersonationSession> {
  const next = transition(impersonationState(session, now), 'end');
  if (!next.ok) return next;
  return ok({
    ...session,
    status: 'ended',
    endedAt: new Date(now.getTime()),
    endedBy,
    version: session.version + 1,
  });
}
