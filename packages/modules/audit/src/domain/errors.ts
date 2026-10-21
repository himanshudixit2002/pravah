import { defineError, type ErrorFactory } from '@pravah/kernel';

/**
 * Stable error codes of the audit context. SQL functions raise the same codes
 * (`raise exception 'AUDIT_...: message'`) so the Supabase adapters map them back one to one.
 */
export const AuditErrors = {
  InvalidAction: defineError(
    'AUDIT_INVALID_ACTION',
    'Audit action must look like "subject.verb" (lowercase letters, digits, dots and underscores)',
  ),
  InvalidSubject: defineError('AUDIT_INVALID_SUBJECT', 'Audit subject type or id is invalid'),
  InvalidIpAddress: defineError(
    'AUDIT_INVALID_IP',
    'IP address is not a valid IPv4 or IPv6 address',
  ),
  ValueNotSerializable: defineError(
    'AUDIT_VALUE_NOT_JSON',
    'Before and after values must be JSON-serialisable',
  ),
  PlatformActionRequiresAdmin: defineError(
    'AUDIT_PLATFORM_ACTION_FORBIDDEN',
    'Only platform admins record platform-level audit entries',
  ),
  InvalidCursor: defineError('AUDIT_INVALID_CURSOR', 'The pagination cursor is invalid'),
  InvalidDateRange: defineError('AUDIT_INVALID_DATE_RANGE', '"from" must be earlier than "to"'),
  EntriesImmutable: defineError(
    'AUDIT_ENTRIES_IMMUTABLE',
    'Audit entries can never be changed or deleted',
  ),
  RetentionBelowMinimum: defineError(
    'AUDIT_RETENTION_BELOW_MINIMUM',
    'Retention is shorter than the minimum the audit log guarantees',
  ),
  ImpersonationNotFound: defineError(
    'AUDIT_IMPERSONATION_NOT_FOUND',
    'Impersonation session not found',
  ),
  ImpersonationNotActive: defineError(
    'AUDIT_IMPERSONATION_NOT_ACTIVE',
    'This impersonation session is no longer active',
  ),
  ConsentRequired: defineError(
    'AUDIT_CONSENT_REQUIRED',
    'Impersonation needs a consent reference from the user being impersonated',
  ),
  SelfImpersonation: defineError('AUDIT_SELF_IMPERSONATION', 'You cannot impersonate yourself'),
  InvalidImpersonationDuration: defineError(
    'AUDIT_INVALID_IMPERSONATION_DURATION',
    'Impersonation sessions last between 1 and 240 minutes',
  ),
} as const;

export type AuditErrorCode = (typeof AuditErrors)[keyof typeof AuditErrors]['code'];

const BY_CODE: ReadonlyMap<string, ErrorFactory<string>> = new Map(
  Object.values(AuditErrors).map((factory) => [factory.code, factory]),
);

/** Looks up the factory for a code raised by a SQL function; `undefined` for codes this module does not own. */
export function auditErrorByCode(code: string): ErrorFactory<string> | undefined {
  return BY_CODE.get(code);
}
