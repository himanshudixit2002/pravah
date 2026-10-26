import {
  err,
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { PlatformAdminErrors } from './errors';
import { ACTION_PATTERN, SUBJECT_ID_MAX_LENGTH, SUBJECT_TYPE_PATTERN, invalid } from './validation';

/** "View as" sessions are time-boxed to 30 minutes (brief); the audit session carries the same limit. */
export const IMPERSONATION_MINUTES = 30;
export const CONSENT_REFERENCE_MAX = 200;
export const IMPERSONATION_REASON_MAX = 1000;
/** 32 random bytes as 64 lowercase hex characters; only its SHA-256 is stored. */
export const IMPERSONATION_TOKEN_PATTERN = /^[0-9a-f]{64}$/;

export interface StartImpersonationCommand {
  readonly organizationId: OrganizationId;
  readonly targetUserId: UserId;
  readonly consentReference: string;
  readonly reason: string;
  readonly ip: string | null;
  readonly device: string | null;
}

/** Validates the request before any session is opened: consent on record, a reason, not oneself. */
export function validateImpersonationRequest(
  input: StartImpersonationCommand,
  adminUserId: UserId,
): Result<StartImpersonationCommand, DomainError> {
  if (input.targetUserId === adminUserId) return err(PlatformAdminErrors.SelfImpersonation());
  const consent = input.consentReference.trim();
  if (consent.length === 0 || consent.length > CONSENT_REFERENCE_MAX) {
    return err(PlatformAdminErrors.ConsentRequired());
  }
  const reason = input.reason.trim();
  if (reason.length === 0 || reason.length > IMPERSONATION_REASON_MAX) {
    return err(invalid('reason', `1-${IMPERSONATION_REASON_MAX} characters`));
  }
  return ok({ ...input, consentReference: consent, reason });
}

/**
 * What a valid token grants: the web app builds an `ActorContext` acting as `targetUserId` in
 * `organizationId`, remembering `adminUserId` as the impersonator (see
 * `buildImpersonatedActorContext`).
 */
export interface ImpersonationGrant {
  readonly tokenId: string;
  readonly sessionId: string;
  readonly adminUserId: UserId;
  readonly targetUserId: UserId;
  readonly organizationId: OrganizationId;
  readonly consentReference: string;
  readonly expiresAt: Date;
  readonly endedAt: Date | null;
}

/** Returned once, at start: the raw token never comes back from storage. */
export interface IssuedImpersonation {
  readonly token: string;
  readonly grant: ImpersonationGrant;
}

/** The stored side of a token (the hash, never the token). */
export interface ImpersonationTokenRecord {
  readonly id: string;
  readonly sessionId: string;
  readonly adminUserId: UserId;
  readonly targetUserId: UserId;
  readonly organizationId: OrganizationId;
  readonly consentReference: string;
  readonly tokenHash: string;
  readonly expiresAt: Date;
  readonly endedAt: Date | null;
  readonly endedBy: UserId | null;
  readonly createdAt: Date;
}

export function grantOf(record: ImpersonationTokenRecord): ImpersonationGrant {
  return {
    tokenId: record.id,
    sessionId: record.sessionId,
    adminUserId: record.adminUserId,
    targetUserId: record.targetUserId,
    organizationId: record.organizationId,
    consentReference: record.consentReference,
    expiresAt: record.expiresAt,
    endedAt: record.endedAt,
  };
}

/** Ended beats expired: an admin who pressed "end" sees "ended" even after the time box. */
export function checkTokenUsable(
  record: Pick<ImpersonationTokenRecord, 'endedAt' | 'expiresAt'>,
  now: Date,
): Result<void, DomainError> {
  if (record.endedAt !== null) return err(PlatformAdminErrors.ImpersonationEnded());
  if (record.expiresAt.getTime() <= now.getTime()) {
    return err(PlatformAdminErrors.ImpersonationExpired());
  }
  return ok();
}

export function isWellFormedToken(token: string): boolean {
  return IMPERSONATION_TOKEN_PATTERN.test(token);
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** One action taken while viewing as someone, recorded in the target organization's audit log. */
export interface ImpersonatedAction {
  readonly action: string;
  readonly subjectType: string | null;
  readonly subjectId: string | null;
  readonly details: Readonly<Record<string, unknown>>;
}

export function validateImpersonatedAction(input: {
  readonly action: string;
  readonly subjectType?: string | null | undefined;
  readonly subjectId?: string | null | undefined;
  readonly details?: Readonly<Record<string, unknown>> | undefined;
}): Result<ImpersonatedAction, DomainError> {
  if (!ACTION_PATTERN.test(input.action)) return err(invalid('action', 'subject.verb'));
  const subjectType = input.subjectType ?? null;
  const subjectId = input.subjectId?.trim() ?? null;
  if ((subjectType === null) !== (subjectId === null)) {
    return err(invalid('subject', 'give both subject type and id, or neither'));
  }
  if (subjectType !== null && !SUBJECT_TYPE_PATTERN.test(subjectType)) {
    return err(invalid('subjectType', 'lowercase identifier'));
  }
  if (subjectId !== null && (subjectId.length === 0 || subjectId.length > SUBJECT_ID_MAX_LENGTH)) {
    return err(invalid('subjectId', `1-${SUBJECT_ID_MAX_LENGTH} characters`));
  }
  return ok({ action: input.action, subjectType, subjectId, details: input.details ?? {} });
}
