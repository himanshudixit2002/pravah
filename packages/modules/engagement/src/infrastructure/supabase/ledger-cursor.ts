import {
  CommonErrors,
  decodeCursor,
  encodeCursor,
  err,
  ok,
  type DomainError,
  type Result,
} from '@pravah/kernel';

/** The ledger pages by its identity sequence (unique and strictly increasing), newest first. */
export function encodeCursorSeq(seq: number): string {
  return encodeCursor({ seq });
}

export function decodeCursorSeq(cursor: string | undefined): Result<number | null, DomainError> {
  if (cursor === undefined) return ok(null);
  const decoded = decodeCursor<{ seq?: unknown }>(cursor);
  if (decoded === null || typeof decoded.seq !== 'number' || !Number.isInteger(decoded.seq)) {
    return err(CommonErrors.ValidationFailed({ field: 'cursor', reason: 'invalid cursor' }));
  }
  return ok(decoded.seq);
}
