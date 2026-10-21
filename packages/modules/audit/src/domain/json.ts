import { err, ok, type Result } from '@pravah/kernel';
import { AuditErrors } from './errors';

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonArray | JsonObject;
export type JsonArray = readonly JsonValue[];
export interface JsonObject {
  readonly [key: string]: JsonValue;
}

/** True for a plain JSON object: not `null`, not an array. */
export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `Array.isArray` narrows readonly arrays to `any[]`; this guard keeps the element type. */
export function isJsonArray(value: JsonValue | null | undefined): value is JsonArray {
  return Array.isArray(value);
}

/**
 * Turns an arbitrary value into plain JSON the way the database will store it: `Date` becomes an
 * ISO string, `undefined` properties disappear, class instances keep their `toJSON()` output.
 * Values that cannot be represented (functions, symbols, BigInt, cycles) are an expected failure
 * because callers pass arbitrary aggregate snapshots.
 */
export function toJsonValue(value: unknown): Result<JsonValue | null> {
  if (value === undefined || value === null) return ok(null);
  try {
    const text = JSON.stringify(value);
    if (text === undefined) {
      return err(AuditErrors.ValueNotSerializable({ reason: `unsupported type ${typeof value}` }));
    }
    return ok(JSON.parse(text) as JsonValue);
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    return err(AuditErrors.ValueNotSerializable({ reason }));
  }
}

/** Structural equality for JSON values; object key order does not matter. */
export function deepEqualJson(a: JsonValue | null, b: JsonValue | null): boolean {
  if (a === b) return true;
  if (isJsonArray(a) || isJsonArray(b)) {
    if (!isJsonArray(a) || !isJsonArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => deepEqualJson(item, b[index] ?? null));
  }
  if (isJsonObject(a) && isJsonObject(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    return keysA.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(b, key) &&
        deepEqualJson(a[key] ?? null, b[key] ?? null),
    );
  }
  return false;
}
