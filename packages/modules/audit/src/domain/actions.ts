import { err, ok, type Result } from '@pravah/kernel';
import { AuditErrors } from './errors';

/** `subject.verb` or `area.subject.verb`: lowercase identifiers joined by dots. */
export const ACTION_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/;
export const SUBJECT_TYPE_PATTERN = /^[a-z][a-z0-9_]*$/;
export const ACTION_MAX_LENGTH = 200;
export const SUBJECT_ID_MAX_LENGTH = 200;

export function parseAction(raw: string): Result<string> {
  const action = raw.trim();
  if (action.length === 0 || action.length > ACTION_MAX_LENGTH || !ACTION_PATTERN.test(action)) {
    return err(AuditErrors.InvalidAction({ action: raw }));
  }
  return ok(action);
}

export function parseSubjectType(raw: string): Result<string> {
  const subjectType = raw.trim();
  if (
    subjectType.length === 0 ||
    subjectType.length > ACTION_MAX_LENGTH ||
    !SUBJECT_TYPE_PATTERN.test(subjectType)
  ) {
    return err(AuditErrors.InvalidSubject({ subjectType: raw }));
  }
  return ok(subjectType);
}

export function parseSubjectId(raw: string): Result<string> {
  const subjectId = raw.trim();
  if (subjectId.length === 0 || subjectId.length > SUBJECT_ID_MAX_LENGTH) {
    return err(AuditErrors.InvalidSubject({ subjectId: raw }));
  }
  return ok(subjectId);
}

/**
 * Actions whose entries fall under the financial retention period. Matched by prefix so every verb
 * of a financial subject qualifies. Mirrors `app.audit_is_financial_action`; keep both lists equal.
 */
export const FINANCIAL_ACTION_PREFIXES = [
  'invoice.',
  'credit_note.',
  'debit_note.',
  'payment.',
  'refund.',
  'journal.',
  'ledger.',
  'accounting_period.',
  'bank.',
  'subscription.',
  'billing.',
  'expense.',
  'purchase.',
  'vendor_bill.',
  'wallet.',
  'payout.',
  'tax.',
  'voucher.',
  'coupon.',
  // reward claims, draws and prizes decide who receives something of value
  'claim.',
  'draw.',
  'prize.',
  'reward.',
] as const;

export function isFinancialAction(action: string): boolean {
  return FINANCIAL_ACTION_PREFIXES.some((prefix) => action.startsWith(prefix));
}

/** Actions this module records about itself. */
export const AUDIT_ACTIONS = {
  exported: 'audit.exported',
  purged: 'platform.audit.purged',
  impersonationStarted: 'platform.impersonation.started',
  impersonationEnded: 'platform.impersonation.ended',
} as const;

export const AUDIT_SUBJECT_TYPES = {
  auditLog: 'audit_log',
  user: 'user',
} as const;
