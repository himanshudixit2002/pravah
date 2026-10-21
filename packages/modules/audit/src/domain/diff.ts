import { deepEqualJson, isJsonObject, type JsonObject, type JsonValue } from './json';

export interface FieldChange {
  readonly before: JsonValue | null;
  readonly after: JsonValue | null;
}

/** Top-level fields whose value changed, keyed by field name. */
export type ShallowDiff = Readonly<Record<string, FieldChange>>;

/** Key used when a side is not an object (a scalar or an array) and the whole value is compared. */
export const WHOLE_VALUE_KEY = '$value';

/**
 * Compares the top-level fields of two snapshots. Nested values are compared structurally but
 * reported whole, which keeps the diff readable for reviewers and cheap to index. Mirrors
 * `app.audit_shallow_diff` in SQL; both must agree, and the pgTAP suite checks the same cases.
 *
 * - both sides absent: `null` (nothing to compare)
 * - a missing field counts as `null`
 * - identical snapshots: `{}`
 */
export function computeShallowDiff(
  before: JsonValue | null | undefined,
  after: JsonValue | null | undefined,
): ShallowDiff | null {
  const b = before ?? null;
  const a = after ?? null;
  if (b === null && a === null) return null;
  // A missing side next to an object is a create or a delete: compare field by field against {}.
  const bothObjectLike = (b === null || isJsonObject(b)) && (a === null || isJsonObject(a));
  if (!bothObjectLike) {
    return deepEqualJson(b, a) ? {} : { [WHOLE_VALUE_KEY]: { before: b, after: a } };
  }
  const bObj: JsonObject = b ?? {};
  const aObj: JsonObject = a ?? {};
  const keys = [...new Set([...Object.keys(bObj), ...Object.keys(aObj)])].sort();
  const diff: Record<string, FieldChange> = {};
  for (const key of keys) {
    const from = bObj[key] ?? null;
    const to = aObj[key] ?? null;
    if (!deepEqualJson(from, to)) diff[key] = { before: from, after: to };
  }
  return diff;
}

export function changedFields(diff: ShallowDiff | null): readonly string[] {
  return diff === null ? [] : Object.keys(diff);
}
