import { type FieldValues, type Path, type UseFormSetError } from 'react-hook-form';
import { type ActionError } from './action-result';

/**
 * Maps a server field path (`input.value.gstin`, `tax.gstin`) to a form field, or `null` when the
 * message belongs on the form root.
 */
export type ActionPathMapper = (path: string) => string | null;

/**
 * Strips the first matching prefix: one field can come back as a Zod issue on the action's input
 * (`input.value.gstin`) or as a domain error on a section (`tax.gstin`). Paths matching no
 * prefix go to the form root.
 */
export function stripPrefixes(...prefixes: readonly string[]): ActionPathMapper {
  return (path) => {
    const prefix = prefixes.find((candidate) => path.startsWith(candidate));
    return prefix === undefined ? null : path.slice(prefix.length) || null;
  };
}

/** The form's fields: a list, or a type guard for dynamic paths such as `lines.3.price`. */
export type FormFields<TValues extends FieldValues> =
  readonly Path<TValues>[] | ((path: string) => path is Path<TValues>);

export interface ApplyActionErrorOptions<TValues extends FieldValues> {
  readonly fields: FormFields<TValues>;
  /** Defaults to the path as it is (the action's schema is the form's schema). */
  readonly mapPath?: ActionPathMapper;
}

function fieldOf<TValues extends FieldValues>(
  fields: FormFields<TValues>,
  path: string,
): Path<TValues> | null {
  if (typeof fields === 'function') return fields(path) ? path : null;
  return fields.find((field) => field === path) ?? null;
}

/**
 * Puts a failed action's `ActionError` on a React Hook Form form: each translated field message on
 * its field (focusing the first), everything else (form-level messages, paths the form does not
 * have, codes without field details) on `root`, where the form shows its summary. Returns true
 * when at least one field received a message.
 *
 *   const result = await saveTaxSettings(values);
 *   if (!result.ok) applyActionError(form.setError, result.error, { fields: ['gstin', 'pan'] });
 */
export function applyActionError<TValues extends FieldValues>(
  setError: UseFormSetError<TValues>,
  error: ActionError,
  options: ApplyActionErrorOptions<TValues>,
): boolean {
  const mapPath = options.mapPath ?? ((path: string) => path || null);
  let placed = false;
  let rootMessage: string | null = null;
  for (const [path, messages] of Object.entries(error.fieldErrors)) {
    const [message] = messages;
    if (message === undefined) continue;
    const mapped = path === '' ? null : mapPath(path);
    const field = mapped === null ? null : fieldOf(options.fields, mapped);
    if (field === null) {
      rootMessage ??= message;
      continue;
    }
    setError(field, { type: error.code, message }, { shouldFocus: !placed });
    placed = true;
  }
  if (!placed || rootMessage !== null) {
    setError('root', { type: error.code, message: rootMessage ?? error.message });
  }
  return placed;
}
