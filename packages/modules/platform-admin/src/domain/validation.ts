import { CommonErrors, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { PlatformAdminErrors } from './errors';

/** Every admin decision that affects a business carries a human reason (suspend, reject, block). */
export const REASON_MIN_LENGTH = 3;
export const REASON_MAX_LENGTH = 500;
/** Audit vocabulary (ADR-0122): `subject.verb`, lowercase identifiers joined by dots. */
export const ACTION_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/;
export const SUBJECT_TYPE_PATTERN = /^[a-z][a-z0-9_]{1,39}$/;
export const SUBJECT_ID_MAX_LENGTH = 200;

/** A required reason: trimmed, 3..500 characters. */
export function requireReason(
  raw: string | null | undefined,
  field = 'reason',
): Result<string, DomainError> {
  const reason = (raw ?? '').trim();
  if (reason.length < REASON_MIN_LENGTH) return err(PlatformAdminErrors.ReasonRequired({ field }));
  if (reason.length > REASON_MAX_LENGTH) {
    return err(
      CommonErrors.ValidationFailed({ field, reason: `at most ${REASON_MAX_LENGTH} characters` }),
    );
  }
  return ok(reason);
}

/** An optional note: trimmed, empty becomes null, at most 500 characters. */
export function optionalNote(
  raw: string | null | undefined,
  field = 'note',
): Result<string | null, DomainError> {
  const note = (raw ?? '').trim();
  if (note.length === 0) return ok(null);
  if (note.length > REASON_MAX_LENGTH) {
    return err(
      CommonErrors.ValidationFailed({ field, reason: `at most ${REASON_MAX_LENGTH} characters` }),
    );
  }
  return ok(note);
}

export function invalid(field: string, reason: string): DomainError {
  return CommonErrors.ValidationFailed({ field, reason });
}
