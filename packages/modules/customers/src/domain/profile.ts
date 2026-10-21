import { CommonErrors, err, ok, type Result } from '@pravah/kernel';
import { normalizeEmail, normalizePhone } from './contact';
import { CustomerErrors } from './errors';
import {
  DEFAULT_CONSENT,
  DISPLAY_NAME_MAX_LENGTH,
  GSTIN_PATTERN,
  ISO_DATE_PATTERN,
  MAX_TAGS,
  NOTES_MAX_LENGTH,
  TAG_MAX_LENGTH,
  type Consent,
  type ConsentPatch,
} from './types';

/** Fields a business edits on a customer. Every string is raw user input; `validateProfile` normalises. */
export interface CustomerProfileInput {
  readonly displayName: string;
  readonly phone?: string | null | undefined;
  readonly email?: string | null | undefined;
  readonly gstin?: string | null | undefined;
  readonly isB2b?: boolean | undefined;
  /** `YYYY-MM-DD` */
  readonly birthday?: string | null | undefined;
  readonly tags?: readonly string[] | undefined;
  readonly notes?: string | null | undefined;
  readonly consent?: ConsentPatch | undefined;
}

/** An edit: every field optional, `undefined` keeps the current value. */
export type CustomerProfilePatch = {
  readonly [K in keyof CustomerProfileInput]?: CustomerProfileInput[K] | undefined;
};

/** The normalised, validated shape of a profile: what the aggregate and the import rows carry. */
export interface NormalizedProfile {
  readonly displayName: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly gstin: string | null;
  readonly isB2b: boolean;
  readonly birthday: string | null;
  readonly tags: readonly string[];
  readonly notes: string | null;
  readonly consent: Consent;
}

function invalid(field: string, reason: string) {
  return err(CommonErrors.ValidationFailed({ field, reason }));
}

function blankToNull(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

/** Tags are lower-cased, trimmed, de-duplicated and capped so the SQL translation can compare them exactly. */
export function normalizeTags(tags: readonly string[]): Result<readonly string[]> {
  const seen = new Set<string>();
  for (const raw of tags) {
    const tag = raw.trim().toLowerCase().replace(/\s+/g, ' ');
    if (tag.length === 0) continue;
    if (tag.length > TAG_MAX_LENGTH) return invalid('tags', `tag longer than ${TAG_MAX_LENGTH}`);
    seen.add(tag);
  }
  if (seen.size > MAX_TAGS) return invalid('tags', `more than ${MAX_TAGS} tags`);
  return ok([...seen].sort());
}

export function validateBirthday(raw: string): Result<string> {
  if (!ISO_DATE_PATTERN.test(raw)) return invalid('birthday', 'expected YYYY-MM-DD');
  const date = new Date(`${raw}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw) {
    return invalid('birthday', 'not a calendar date');
  }
  return ok(raw);
}

export function validateGstin(raw: string): Result<string> {
  const gstin = raw.trim().toUpperCase();
  return GSTIN_PATTERN.test(gstin) ? ok(gstin) : err(CustomerErrors.InvalidGstin({ gstin: raw }));
}

/** Applies a partial consent change; keys left `undefined` keep the current value. */
export function mergeConsent(current: Consent, patch: ConsentPatch | undefined): Consent {
  return {
    marketing: patch?.marketing ?? current.marketing,
    whatsapp: patch?.whatsapp ?? current.whatsapp,
  };
}

/** Validates and normalises every field. Missing optional fields take the given `base` (for updates). */
export function validateProfile(
  input: CustomerProfileInput,
  base: NormalizedProfile | null = null,
): Result<NormalizedProfile> {
  const displayName = input.displayName.trim().replace(/\s+/g, ' ');
  if (displayName.length === 0 || displayName.length > DISPLAY_NAME_MAX_LENGTH) {
    return invalid('displayName', `required, at most ${DISPLAY_NAME_MAX_LENGTH} characters`);
  }

  const rawPhone = input.phone === undefined ? (base?.phone ?? null) : blankToNull(input.phone);
  let phone: string | null = null;
  if (rawPhone !== null) {
    const parsed = normalizePhone(rawPhone);
    if (!parsed.ok) return parsed;
    phone = parsed.value;
  }

  const rawEmail = input.email === undefined ? (base?.email ?? null) : blankToNull(input.email);
  let email: string | null = null;
  if (rawEmail !== null) {
    const parsed = normalizeEmail(rawEmail);
    if (!parsed.ok) return parsed;
    email = parsed.value;
  }

  const rawGstin = input.gstin === undefined ? (base?.gstin ?? null) : blankToNull(input.gstin);
  let gstin: string | null = null;
  if (rawGstin !== null) {
    const parsed = validateGstin(rawGstin);
    if (!parsed.ok) return parsed;
    gstin = parsed.value;
  }

  const rawBirthday =
    input.birthday === undefined ? (base?.birthday ?? null) : blankToNull(input.birthday);
  let birthday: string | null = null;
  if (rawBirthday !== null) {
    const parsed = validateBirthday(rawBirthday);
    if (!parsed.ok) return parsed;
    birthday = parsed.value;
  }

  const tags = input.tags === undefined ? ok(base?.tags ?? []) : normalizeTags(input.tags);
  if (!tags.ok) return tags;

  const notes = input.notes === undefined ? (base?.notes ?? null) : blankToNull(input.notes);
  if (notes !== null && notes.length > NOTES_MAX_LENGTH) {
    return invalid('notes', `at most ${NOTES_MAX_LENGTH} characters`);
  }

  const consent = mergeConsent(base?.consent ?? DEFAULT_CONSENT, input.consent);
  // A GSTIN only makes sense for a business customer; recording one implies B2B.
  const isB2b = input.isB2b ?? base?.isB2b ?? false;

  return ok({
    displayName,
    phone,
    email,
    gstin,
    isB2b: isB2b || gstin !== null,
    birthday,
    tags: tags.value,
    notes,
    consent,
  });
}
