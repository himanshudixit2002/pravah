import {
  Email,
  Phone,
  err,
  isUuid,
  ok,
  type DomainError,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { PlatformAdminErrors } from './errors';
import { normalizeIpAddress } from './ip-address';
import { requireReason } from './validation';

export const BLOCKLIST_KINDS = ['phone', 'email', 'device', 'ip', 'user'] as const;
export type BlocklistKind = (typeof BLOCKLIST_KINDS)[number];

export const DEVICE_ID_MAX_LENGTH = 200;

/**
 * The one normalisation both sides of a lookup use, so `98765 43210`, `+91 98765-43210` and
 * `09876543210` hit the same entry: phone → E.164 (kernel `Phone`, India by default), email →
 * trimmed lower case (kernel `Email`), device → trimmed, ip → Postgres `host(inet)` text, user →
 * lower-case UUID. SQL mirrors it in `app.admin_normalize_blocklist_value`. `null` means invalid.
 */
export function normalizeBlocklistValue(kind: BlocklistKind, raw: string): string | null {
  switch (kind) {
    case 'phone': {
      const phone = Phone.create(raw);
      return phone.ok ? phone.value.e164 : null;
    }
    case 'email': {
      const email = Email.create(raw);
      return email.ok ? email.value.value : null;
    }
    case 'device': {
      const device = raw.trim();
      return device.length === 0 || device.length > DEVICE_ID_MAX_LENGTH ? null : device;
    }
    case 'ip':
      return normalizeIpAddress(raw);
    case 'user': {
      const id = raw.trim().toLowerCase();
      return isUuid(id) ? id : null;
    }
  }
}

/** `normalizeBlocklistValue` as a `Result`, for commands that must refuse invalid input. */
export function parseBlocklistValue(kind: BlocklistKind, raw: string): Result<string, DomainError> {
  const value = normalizeBlocklistValue(kind, raw);
  return value === null ? err(PlatformAdminErrors.BlocklistValueInvalid({ kind })) : ok(value);
}

export interface BlocklistEntry {
  readonly id: string;
  readonly kind: BlocklistKind;
  /** Always normalised. */
  readonly value: string;
  readonly reason: string;
  readonly addedBy: UserId | null;
  /** `null` blocks forever. */
  readonly expiresAt: Date | null;
  /** Set when the entry came from resolving a risk signal as `blocked`. */
  readonly riskSignalId: string | null;
  readonly createdAt: Date;
}

export function isBlocklistEntryActive(
  entry: Pick<BlocklistEntry, 'expiresAt'>,
  now: Date,
): boolean {
  return entry.expiresAt === null || entry.expiresAt.getTime() > now.getTime();
}

export interface NewBlocklistEntry {
  readonly kind: BlocklistKind;
  readonly value: string;
  readonly reason: string;
  readonly expiresAt: Date | null;
  readonly riskSignalId: string | null;
}

/** Validates an entry to add: valid value (normalised), a reason, an expiry in the future. */
export function validateBlocklistEntry(
  input: {
    readonly kind: BlocklistKind;
    readonly value: string;
    readonly reason: string;
    readonly expiresAt?: Date | null | undefined;
    readonly riskSignalId?: string | null | undefined;
  },
  now: Date,
): Result<NewBlocklistEntry, DomainError> {
  const value = parseBlocklistValue(input.kind, input.value);
  if (!value.ok) return value;
  const reason = requireReason(input.reason);
  if (!reason.ok) return reason;
  const expiresAt = input.expiresAt ?? null;
  if (expiresAt !== null && expiresAt.getTime() <= now.getTime()) {
    return err(PlatformAdminErrors.BlocklistValueInvalid({ field: 'expiresAt', reason: 'past' }));
  }
  return ok({
    kind: input.kind,
    value: value.value,
    reason: reason.value,
    expiresAt,
    riskSignalId: input.riskSignalId ?? null,
  });
}

/** One thing to check against the blocklist (anti-fraud asks about several at once). */
export interface BlocklistCandidate {
  readonly kind: BlocklistKind;
  readonly value: string;
}

/** An active entry that matched a candidate. */
export interface BlocklistMatch {
  readonly entryId: string;
  readonly kind: BlocklistKind;
  readonly value: string;
  readonly reason: string;
  readonly expiresAt: Date | null;
}

/**
 * Normalises candidates and drops the invalid and duplicate ones: an unparseable phone can never
 * be on the blocklist, so it simply does not match (the caller's own validation reports it).
 */
export function normalizeCandidates(
  candidates: readonly BlocklistCandidate[],
): readonly BlocklistCandidate[] {
  const seen = new Set<string>();
  const out: BlocklistCandidate[] = [];
  for (const candidate of candidates) {
    const value = normalizeBlocklistValue(candidate.kind, candidate.value);
    if (value === null) continue;
    const key = `${candidate.kind}:${value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ kind: candidate.kind, value });
  }
  return out;
}

/**
 * Pure matching used by the in-memory adapter (SQL does the same with an index lookup). Matches
 * come back ordered by kind, then value, as `admin_blocklist_match` orders them.
 */
export function matchBlocklist(
  entries: readonly BlocklistEntry[],
  candidates: readonly BlocklistCandidate[],
  now: Date,
): readonly BlocklistMatch[] {
  const wanted = new Set(normalizeCandidates(candidates).map((c) => `${c.kind}:${c.value}`));
  return entries
    .filter((e) => isBlocklistEntryActive(e, now) && wanted.has(`${e.kind}:${e.value}`))
    .sort(
      (a, b) =>
        a.kind.localeCompare(b.kind) || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0),
    )
    .map((e) => ({
      entryId: e.id,
      kind: e.kind,
      value: e.value,
      reason: e.reason,
      expiresAt: e.expiresAt,
    }));
}

export interface BlocklistFilter {
  readonly kind?: BlocklistKind | undefined;
  /** Substring of the normalised value. */
  readonly query?: string | undefined;
  readonly includeExpired?: boolean | undefined;
}
