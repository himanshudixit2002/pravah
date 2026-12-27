import { fnv1a32 } from './random';

/** Prefix of every idempotency key and deterministic id the seed hands to a module. */
export const DEMO_KEY_PREFIX = 'demo';

/**
 * A stable idempotency key, e.g. `demo:chai-point:product:masala-chai`. Retrying a seed step with
 * the same plan therefore never creates a second record where the module supports keys.
 * Long keys keep a readable head and a hash tail so they fit the modules' 100-character caps.
 */
export function demoKey(...parts: readonly (string | number)[]): string {
  const key = [DEMO_KEY_PREFIX, ...parts.map(String)].join(':');
  if (key.length <= 96) return key;
  const tail = fnv1a32(key).toString(16).padStart(8, '0');
  return `${key.slice(0, 87)}~${tail}`;
}

function hex8(value: number): string {
  return (value >>> 0).toString(16).padStart(8, '0');
}

/**
 * A deterministic RFC 9562 version-4-shaped UUID derived from a label, for the few inputs that take
 * a client-chosen id (stock references, transfer and receipt ids). Four independently seeded FNV
 * hashes give 128 bits; the version and variant bits are then fixed.
 */
export function demoUuid(label: string): string {
  const raw = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b]
    .map((seed, index) => hex8(fnv1a32(`${DEMO_KEY_PREFIX}:${index}:${label}`, seed)))
    .join('');
  const variant = ((parseInt(raw.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return [
    raw.slice(0, 8),
    raw.slice(8, 12),
    `4${raw.slice(13, 16)}`,
    `${variant}${raw.slice(17, 20)}`,
    raw.slice(20, 32),
  ].join('-');
}

/** A URL- and slug-safe key from a display name: `"Masala Chai (Large)"` → `masala-chai-large`. */
export function slugKey(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
