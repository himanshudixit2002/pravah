/**
 * What every Server Action returns (`defineAction` in `src/server/action.ts`). Plain data only, so
 * it crosses the server/client boundary; client components import these types directly.
 */
export interface ActionError {
  /** Stable code (`VALIDATION_FAILED`, `FORBIDDEN`, `ORG_SLUG_TAKEN`...) for branching in the UI. */
  readonly code: string;
  /** Already translated for the request's locale. */
  readonly message: string;
  /** Translated messages per field path (`lines.0.price`); `''` holds form-level messages. */
  readonly fieldErrors: Readonly<Record<string, readonly string[]>>;
}

export type ActionResult<T> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly error: ActionError };

export function isActionError<T>(
  result: ActionResult<T>,
): result is { readonly ok: false; readonly error: ActionError } {
  return !result.ok;
}
