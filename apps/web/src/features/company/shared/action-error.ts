import { type FieldValues, type Path, type UseFormSetError } from 'react-hook-form';
import { type ActionError } from '@/lib/actions/action-result';

/**
 * Maps a server field path (`input.value.gstin`, `tax.gstin`) to the form field it belongs to, or
 * `null` when the message belongs on the form root.
 */
export type ActionPathMapper = (path: string) => string | null;

/**
 * Strips the first matching prefix: the same field can come back as a Zod issue on the action's
 * input (`input.value.gstin`) or as a domain error on the section (`tax.gstin`).
 */
export function stripPrefixes(...prefixes: readonly string[]): ActionPathMapper {
  return (path) => {
    for (const prefix of prefixes) {
      if (path.startsWith(prefix)) return path.slice(prefix.length) || null;
    }
    return null;
  };
}

export interface ApplyActionErrorOptions {
  readonly mapPath?: ActionPathMapper;
  /** Form fields that exist; a mapped path outside this list is shown on the form root instead. */
  readonly fields?: readonly string[];
}

/**
 * Error type for messages that arrive translated: `FormMessage` translates a type that looks like a
 * code (`VALIDATION_FAILED`), so server messages carry this lowercase type and render as given.
 */
export const SERVER_ERROR_TYPE = 'server';

/**
 * Puts an `ActionError` on a React Hook Form form: translated field messages on their fields, and
 * everything else (form-level messages, unknown paths, codes without field details) on the root,
 * where `FormRootMessage` shows it. Returns true when at least one field received a message.
 */
export function applyActionError<TValues extends FieldValues>(
  setError: UseFormSetError<TValues>,
  error: ActionError,
  options: ApplyActionErrorOptions = {},
): boolean {
  const mapPath = options.mapPath ?? ((path: string) => path || null);
  const rootMessages: string[] = [];
  let placed = false;
  for (const [path, messages] of Object.entries(error.fieldErrors)) {
    const [message] = messages;
    if (message === undefined) continue;
    const field = path === '' ? null : mapPath(path);
    if (field !== null && (options.fields === undefined || options.fields.includes(field))) {
      // reason: the mapped name is a field of this form (checked against `fields` when given).
      setError(field as Path<TValues>, { type: SERVER_ERROR_TYPE, message });
      placed = true;
    } else {
      rootMessages.push(message);
    }
  }
  if (!placed || rootMessages.length > 0) {
    setError('root', { type: SERVER_ERROR_TYPE, message: rootMessages[0] ?? error.message });
  }
  return placed;
}
