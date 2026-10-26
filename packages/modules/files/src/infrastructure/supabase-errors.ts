import { CommonErrors, type DomainError, type ErrorFactory } from '@pravah/kernel';
import { FileErrors } from '../domain/errors';

/** The shape supabase-js hands back for PostgREST and Storage failures. */
export interface SupabaseErrorLike {
  readonly message: string;
  readonly code?: string | undefined;
  readonly details?: string | null | undefined;
  readonly hint?: string | null | undefined;
  readonly status?: number | undefined;
  readonly statusCode?: string | number | undefined;
}

/** Shape every supabase-js query resolves to once the builder is awaited. */
export interface PostgrestResult {
  readonly data: unknown;
  readonly error: SupabaseErrorLike | null;
}

/**
 * SQL functions and the write trigger `raise exception 'CODE: message'`; the code picks the domain
 * error. Every code the files migration raises is listed, so none degrades to `Unexpected`.
 */
const KNOWN_CODES: Readonly<Record<string, ErrorFactory<string>>> = {
  FORBIDDEN: CommonErrors.Forbidden,
  UNAUTHENTICATED: CommonErrors.Unauthenticated,
  NOT_FOUND: FileErrors.NotFound,
  VALIDATION_FAILED: CommonErrors.ValidationFailed,
  CONFLICT: CommonErrors.Conflict,
  INVALID_STATE_TRANSITION: CommonErrors.InvalidStateTransition,
  FILE_TOO_LARGE: FileErrors.TooLarge,
  FILE_UNSUPPORTED_CONTENT_TYPE: FileErrors.UnsupportedContentType,
  FILE_INVALID_OWNER: FileErrors.InvalidOwner,
  FILE_OBJECT_MISSING: FileErrors.ObjectMissing,
  FILE_CONTENT_TYPE_MISMATCH: FileErrors.ContentTypeMismatch,
  FILE_QUOTA_EXCEEDED: FileErrors.QuotaExceeded,
};

/** Postgres SQLSTATE and PostgREST codes that have an obvious domain meaning. */
const SQLSTATE_CODES: Readonly<Record<string, ErrorFactory<string>>> = {
  '23505': CommonErrors.Conflict,
  '23514': CommonErrors.ValidationFailed,
  '23502': CommonErrors.ValidationFailed,
  '23503': CommonErrors.ValidationFailed,
  '42501': CommonErrors.Forbidden,
  '28000': CommonErrors.Unauthenticated,
  PGRST116: FileErrors.NotFound,
};

const CODE_PREFIX = /^([A-Z][A-Z0-9_]+)(?::\s*([\s\S]*))?$/;

/** Maps a PostgREST/RPC failure to a domain error, defaulting to `Unexpected` with the message kept. */
export function mapSupabaseError(
  error: SupabaseErrorLike,
  context: Readonly<Record<string, unknown>> = {},
): DomainError {
  const match = CODE_PREFIX.exec(error.message.trim());
  if (match !== null) {
    const factory = KNOWN_CODES[match[1] ?? ''];
    if (factory !== undefined) {
      const message = match[2]?.trim();
      return factory(
        { ...context, sql: error.message },
        message === undefined || message.length === 0 ? undefined : message,
      );
    }
  }
  const byCode = error.code === undefined ? undefined : SQLSTATE_CODES[error.code];
  if (byCode !== undefined) return byCode({ ...context, message: error.message, code: error.code });
  return CommonErrors.Unexpected({
    ...context,
    message: error.message,
    code: error.code,
    details: error.details ?? undefined,
  });
}

const NOT_FOUND_PATTERN = /not[ _]?found|does not exist/i;

/** Storage errors: a missing object is an expected failure, anything else is a storage failure. */
export function mapStorageError(
  error: SupabaseErrorLike,
  context: Readonly<Record<string, unknown>> = {},
): DomainError {
  const status = String(error.statusCode ?? error.status ?? '');
  if (status === '404' || NOT_FOUND_PATTERN.test(error.message)) {
    return FileErrors.ObjectMissing({ ...context, message: error.message });
  }
  return FileErrors.StorageFailure({ ...context, message: error.message, status });
}
