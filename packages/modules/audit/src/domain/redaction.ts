import { isJsonArray, isJsonObject, type JsonValue } from './json';

/** Replacement for values that must never be stored, not even partially. */
export const FULL_MASK = '[REDACTED]';

export type RedactionRule = 'full' | 'keep_last_4' | 'phone' | 'email';

/**
 * Key tokens that trigger redaction. Keys are split on camelCase, snake_case and kebab-case
 * boundaries so `passwordHash`, `otp_code`, `gstin`, `customer-phone` all match while unrelated
 * words such as `company`, `expand` or `panel` (which merely contain "pan") do not.
 */
const RULES_BY_TOKEN: ReadonlyMap<string, RedactionRule> = new Map<string, RedactionRule>([
  ['password', 'full'],
  ['passwd', 'full'],
  ['token', 'full'],
  ['secret', 'full'],
  ['otp', 'full'],
  ['pin', 'full'],
  ['cvv', 'full'],
  ['authorization', 'full'],
  ['credential', 'full'],
  // one-word spellings of the qualified keys below (`apikey`, `X-APIKEY`)
  ['apikey', 'full'],
  ['privatekey', 'full'],
  ['accesskey', 'full'],
  ['secretkey', 'full'],
  ['pan', 'keep_last_4'],
  ['gstin', 'keep_last_4'],
  ['aadhaar', 'keep_last_4'],
  ['phone', 'phone'],
  ['mobile', 'phone'],
  ['whatsapp', 'phone'],
  ['email', 'email'],
]);

/** `key` is harmless alone (`primaryKey`, `cacheKey`) but names a secret right after one of these. */
const KEY_QUALIFIERS: ReadonlySet<string> = new Set([
  'api',
  'private',
  'access',
  'secret',
  'signing',
  'encryption',
]);

/** `gst` alone is usually a tax amount; followed by one of these it is the registration number. */
const GST_NUMBER_QUALIFIERS: ReadonlySet<string> = new Set(['number', 'no', 'num', 'id']);

function tokensOf(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);
}

function singular(token: string): string {
  return token.endsWith('s') ? token.slice(0, -1) : token;
}

function ruleForToken(token: string): RedactionRule | null {
  return RULES_BY_TOKEN.get(token) ?? RULES_BY_TOKEN.get(singular(token)) ?? null;
}

/**
 * The rule a key triggers, or `null` when the key is not sensitive. Plurals (`tokens`) match too.
 * Two-token compounds are handled here: `apiKey` is a secret although `key` is not, `gstNumber`
 * is a registration number although `gst` is an amount, and `pinCode` (an Indian postal code) is
 * an address field, not a PIN.
 */
export function sensitiveRuleFor(key: string): RedactionRule | null {
  const tokens = tokensOf(key);
  for (const [index, token] of tokens.entries()) {
    const previous = tokens[index - 1];
    const next = tokens[index + 1];
    if (singular(token) === 'pin' && next !== undefined && singular(next) === 'code') continue;
    const direct = ruleForToken(token);
    if (direct) return direct;
    if (singular(token) === 'key' && previous !== undefined && KEY_QUALIFIERS.has(previous)) {
      return 'full';
    }
    if (token === 'gst' && next !== undefined && GST_NUMBER_QUALIFIERS.has(next)) {
      return 'keep_last_4';
    }
  }
  return null;
}

export function isSensitiveKey(key: string): boolean {
  return sensitiveRuleFor(key) !== null;
}

export function maskKeepLast4(value: string): string {
  if (value.length <= 4) return '*'.repeat(value.length);
  return '*'.repeat(value.length - 4) + value.slice(-4);
}

/** Phone numbers keep only the last two digits: enough to tell two numbers apart, not to dial. */
export function maskPhone(value: string): string {
  if (value.length <= 2) return '*'.repeat(value.length);
  return '*'.repeat(value.length - 2) + value.slice(-2);
}

/** `tester@example.com` becomes `t***@example.com`; strings without an `@` are fully masked. */
export function maskEmail(value: string): string {
  const at = value.indexOf('@');
  if (at <= 0) return FULL_MASK;
  return `${value.charAt(0)}***@${value.slice(at + 1)}`;
}

function maskString(rule: RedactionRule, value: string): string {
  switch (rule) {
    case 'full':
      return FULL_MASK;
    case 'keep_last_4':
      return maskKeepLast4(value);
    case 'phone':
      return maskPhone(value);
    case 'email':
      return maskEmail(value);
  }
}

function maskValue(rule: RedactionRule, value: JsonValue): JsonValue {
  if (value === null) return null;
  if (typeof value === 'string') return maskString(rule, value);
  // A list of phones/emails keeps its shape; anything else under a sensitive key is opaque.
  if (isJsonArray(value)) return value.map((item) => maskValue(rule, item));
  return FULL_MASK;
}

/**
 * Returns a copy of `value` with every sensitive field masked, however deeply nested. The input
 * is never mutated, so callers may keep using the original aggregate.
 */
export function redactSensitive<T extends JsonValue | null | undefined>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') return value;
  if (isJsonArray(value)) {
    return value.map((item) => redactSensitive(item)) as unknown as T;
  }
  if (!isJsonObject(value)) return value;
  const out: Record<string, JsonValue> = {};
  for (const [key, child] of Object.entries(value)) {
    const rule = sensitiveRuleFor(key);
    out[key] = rule ? maskValue(rule, child) : redactSensitive(child);
  }
  return out as T;
}
