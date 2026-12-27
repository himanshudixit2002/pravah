import { type Messages } from './messages';

/**
 * Stable error codes (kernel `CommonErrors`, every module's `defineError`) map 1:1 to keys of the
 * `errors` namespace. The UI never shows `DomainError.message` (English, for logs); it translates
 * the code, falling back to `UNEXPECTED` for a code no catalog knows yet.
 */
export type ErrorMessageKey = keyof Messages['errors'];

/** The slice of a next-intl translator scoped to `errors` that this module needs. */
export interface ErrorTranslator {
  (key: ErrorMessageKey): string;
  has(key: string): boolean;
}

export const FALLBACK_ERROR_KEY: ErrorMessageKey = 'UNEXPECTED';

export function errorMessageKey(code: string, t: Pick<ErrorTranslator, 'has'>): ErrorMessageKey {
  return t.has(code) ? (code as ErrorMessageKey) : FALLBACK_ERROR_KEY;
}

export function translateErrorCode(t: ErrorTranslator, code: string): string {
  return t(errorMessageKey(code, t));
}

/** Minimal structural view of a Zod 4 issue (avoids coupling this module to Zod's classes). */
export interface ValidationIssue {
  readonly code: string;
  readonly path: readonly PropertyKey[];
  readonly message: string;
  readonly origin?: string | undefined;
  readonly input?: unknown;
}

/** Schema messages written as keys ("NAME_TOO_SHORT") take priority, like ui-web's `FormMessage`. */
const KEY_PATTERN = /^[A-Z][A-Z0-9_]+$/;

export function fieldErrorKey(
  issue: ValidationIssue,
  t: Pick<ErrorTranslator, 'has'>,
): ErrorMessageKey {
  if (KEY_PATTERN.test(issue.message) && t.has(issue.message)) {
    return issue.message as ErrorMessageKey;
  }
  const lengthOrigins = ['string', 'array', 'set', 'file'];
  switch (issue.code) {
    case 'invalid_type':
      return issue.input === undefined || issue.input === null ? 'FIELD_REQUIRED' : 'FIELD_INVALID';
    case 'too_small':
      return issue.origin && lengthOrigins.includes(issue.origin)
        ? 'FIELD_TOO_SHORT'
        : 'FIELD_TOO_SMALL';
    case 'too_big':
      return issue.origin && lengthOrigins.includes(issue.origin)
        ? 'FIELD_TOO_LONG'
        : 'FIELD_TOO_LARGE';
    default:
      return 'FIELD_INVALID';
  }
}

/** `['lines', 0, 'price']` → `lines.0.price`, the path react-hook-form uses for `setError`. */
export function issuePath(path: readonly PropertyKey[]): string {
  return path.map((segment) => String(segment)).join('.');
}

export type FieldErrors = Readonly<Record<string, readonly string[]>>;

/** Groups translated field messages by path; issues without a path are form-level (`''`). */
export function fieldErrorsFromIssues(
  issues: readonly ValidationIssue[],
  t: ErrorTranslator,
): FieldErrors {
  const grouped: Record<string, string[]> = {};
  for (const issue of issues) {
    const key = issuePath(issue.path);
    const message = t(fieldErrorKey(issue, t));
    const list = (grouped[key] ??= []);
    if (!list.includes(message)) list.push(message);
  }
  return grouped;
}

/**
 * Use cases report `VALIDATION_FAILED` with `details.issues` as `"path: message"` strings and, for
 * single-field rules, `details.field`. Both become field errors with a translated generic message.
 */
export function fieldErrorsFromDomainDetails(
  details: Readonly<Record<string, unknown>>,
  message: string,
  t: ErrorTranslator,
): FieldErrors {
  const grouped: Record<string, string[]> = {};
  const add = (field: string, text: string) => {
    const list = (grouped[field] ??= []);
    if (!list.includes(text)) list.push(text);
  };
  if (typeof details.field === 'string' && details.field) add(details.field, message);
  if (Array.isArray(details.issues)) {
    for (const issue of details.issues) {
      if (typeof issue !== 'string') continue;
      const separator = issue.indexOf(':');
      const field = separator > 0 ? issue.slice(0, separator).trim() : '';
      add(field, t('FIELD_INVALID'));
    }
  }
  return grouped;
}
