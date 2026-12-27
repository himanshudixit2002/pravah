import { type ActionPathMapper } from '@/lib/actions/apply-action-error';

/**
 * Finance actions take `{ orgSlug, input }`, so the action's own Zod issues arrive as
 * `input.lines.0.debit.amount` while the use case's arrive as `lines.0.debit.amount`: both mean
 * the form field `lines.0.debit`. Line paths collapse to their line field; everything else keeps
 * its path (minus the `input.` prefix).
 */
export const financeFieldPath: ActionPathMapper = (rawPath) => {
  const path = rawPath.startsWith('input.') ? rawPath.slice('input.'.length) : rawPath;
  if (path === '') return null;
  const line = /^(lines|entries|periodAmounts)\.(\d+)\.(\w+)/.exec(path);
  return line ? `${line[1]}.${line[2]}.${line[3]}` : path;
};

/**
 * A type guard over a form's field names for `applyActionError`: the listed names, plus
 * `<array>.<index>.<field>` paths of the listed array fields.
 */
export function formFieldGuard<TPath extends string>(
  fields: readonly string[],
  arrayFields: readonly string[] = [],
): (path: string) => path is TPath {
  return (path: string): path is TPath =>
    fields.includes(path) ||
    arrayFields.some((array) => new RegExp(`^${array}\\.\\d+\\.\\w+$`).test(path));
}
