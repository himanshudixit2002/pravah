import { type ActionPathMapper } from '@/lib/actions/apply-action-error';

/**
 * The surfaces' actions take `{ orgSlug, input }`, so the action's own Zod issues arrive as
 * `input.phone` while the module's arrive as `phone`: both mean the form field `phone`. Line paths
 * (`input.lines.3.unitPrice.amount`) collapse to their line field (`lines.3.unitPrice`).
 */
export const inputFieldPath: ActionPathMapper = (rawPath) => {
  const path = rawPath.startsWith('input.') ? rawPath.slice('input.'.length) : rawPath;
  if (path === '') return null;
  const line = /^(lines|tenders|returns|adjustments)\.(\d+)\.(\w+)/.exec(path);
  return line ? `${line[1]}.${line[2]}.${line[3]}` : path;
};

/** A type guard over a form's field names for `applyActionError`, including array item paths. */
export function formFieldGuard<TPath extends string>(
  fields: readonly string[],
  arrayFields: readonly string[] = [],
): (path: string) => path is TPath {
  return (path: string): path is TPath =>
    fields.includes(path) ||
    arrayFields.some((array) => new RegExp(`^${array}\\.\\d+\\.\\w+$`).test(path));
}
