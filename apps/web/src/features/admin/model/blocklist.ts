import {
  BLOCKLIST_KINDS,
  REASON_MAX_LENGTH,
  REASON_MIN_LENGTH,
  normalizeBlocklistValue,
  type BlocklistKind,
} from '@pravah/platform-admin';
import { z } from 'zod';

/**
 * What the blocklist form shows under the value field while the admin types: the exact value that
 * will be stored and matched. It runs the module's own normalisation (the same rules SQL applies),
 * so `98765 43210`, `+91 98765-43210` and `09876543210` visibly become one phone number.
 */
export type BlocklistPreview =
  | { readonly state: 'empty' }
  | { readonly state: 'invalid' }
  | { readonly state: 'valid'; readonly value: string; readonly changed: boolean };

export function previewBlocklistValue(kind: BlocklistKind, raw: string): BlocklistPreview {
  if (raw.trim().length === 0) return { state: 'empty' };
  const value = normalizeBlocklistValue(kind, raw);
  if (value === null) return { state: 'invalid' };
  return { state: 'valid', value, changed: value !== raw };
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A "block until" date from a date input as the instant the block ends: the end of that day in
 * India time. Empty means forever (`null`); a malformed date is `undefined`.
 */
export function expiryInstant(date: string): string | null | undefined {
  if (date === '') return null;
  if (!DATE_PATTERN.test(date)) return undefined;
  return `${date}T23:59:59+05:30`;
}

/** True when the block would still be in force after `now` (an empty date blocks forever). */
export function isFutureExpiry(date: string, now: Date): boolean {
  const instant = expiryInstant(date);
  if (instant === null) return true;
  if (instant === undefined) return false;
  return new Date(instant).getTime() > now.getTime();
}

const VALUE_MAX = 320;

/**
 * One value to block, as the forms collect it: a type, the raw value (it must normalise for that
 * type, the same check the module makes) and an optional "block until" date in the future. `now`
 * is injected so validation stays deterministic in tests.
 */
export function blockEntrySchema(now: () => Date) {
  return z
    .object({
      kind: z.enum(BLOCKLIST_KINDS),
      value: z.string().trim().min(1, 'FIELD_REQUIRED').max(VALUE_MAX, 'FIELD_TOO_LONG'),
      expiresOn: z.string(),
    })
    .superRefine((entry, issues) => {
      if (entry.value.length > 0 && normalizeBlocklistValue(entry.kind, entry.value) === null) {
        issues.addIssue({ code: 'custom', path: ['value'], message: 'VALUE_INVALID' });
      }
      if (expiryInstant(entry.expiresOn) === undefined) {
        issues.addIssue({ code: 'custom', path: ['expiresOn'], message: 'FIELD_INVALID' });
      } else if (!isFutureExpiry(entry.expiresOn, now())) {
        issues.addIssue({ code: 'custom', path: ['expiresOn'], message: 'DATE_IN_PAST' });
      }
    });
}

export type BlockEntryFormValues = z.input<ReturnType<typeof blockEntrySchema>>;

/** The add-to-blocklist form: one entry and the reason for the audit log. */
export function addToBlocklistSchema(now: () => Date) {
  return z.object({
    entry: blockEntrySchema(now),
    reason: z.string().trim().min(REASON_MIN_LENGTH, 'REASON_TOO_SHORT').max(REASON_MAX_LENGTH),
  });
}

export type AddToBlocklistFormValues = z.input<ReturnType<typeof addToBlocklistSchema>>;

/** The module's input for one entry (the module normalises the value again). */
export function blockRequestOf(entry: BlockEntryFormValues): {
  readonly kind: BlocklistKind;
  readonly value: string;
  readonly expiresAt: string | null;
} {
  return { kind: entry.kind, value: entry.value.trim(), expiresAt: expiryInstant(entry.expiresOn) ?? null };
}
