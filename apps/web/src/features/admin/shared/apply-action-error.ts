import { type FieldValues, type UseFormSetError } from 'react-hook-form';
import { applyActionError, type ApplyActionErrorOptions } from '@/lib/actions/apply-action-error';
import { type ActionError } from '@/lib/actions/action-result';

/**
 * Field errors set from a server result carry this type instead of the error code: ui-web's
 * `FormMessage` translates any upper-case type as a code, which would replace the server's
 * specific, already translated message with the code's generic one.
 */
export const SERVER_ERROR_TYPE = 'server';

/** The shell's `applyActionError` for a result whose messages are already translated. */
export function applyAdminActionError<TValues extends FieldValues>(
  setError: UseFormSetError<TValues>,
  error: ActionError,
  options: ApplyActionErrorOptions<TValues>,
): boolean {
  return applyActionError(setError, { ...error, code: SERVER_ERROR_TYPE }, options);
}
