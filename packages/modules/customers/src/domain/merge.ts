import { type CustomerId, type OrganizationId, type Result, err, ok } from '@pravah/kernel';
import { type CustomerProps } from './customer';
import { CustomerErrors } from './errors';
import { normalizeTags, type NormalizedProfile } from './profile';
import { NOTES_MAX_LENGTH } from './types';

export const MAX_MERGE_LOSERS = 20;

/** What `customers_merge` (or the in-memory unit of work) applies: survivor patch plus the rows to retire. */
export interface MergePlan {
  readonly organizationId: OrganizationId;
  readonly survivorId: CustomerId;
  readonly loserIds: readonly CustomerId[];
  /** The survivor's profile after field precedence. */
  readonly profile: NormalizedProfile;
  /**
   * customerId -> the version the plan was computed from, for the survivor and every loser. The unit of
   * work refuses with `CONFLICT` when any of them changed since, instead of overwriting that edit.
   */
  readonly expectedVersions: Readonly<Record<string, number>>;
}

function newestFirst(a: CustomerProps, b: CustomerProps): number {
  return b.updatedAt.getTime() - a.updatedAt.getTime();
}

function firstNonNull<T>(values: readonly (T | null)[]): T | null {
  for (const v of values) if (v !== null) return v;
  return null;
}

/**
 * Field precedence: the survivor keeps every value it has; empty fields are filled from the losers,
 * most recently updated first. Tags are the union, notes are concatenated, consent stays the survivor's
 * (a merge must never widen marketing consent), and B2B is true when anyone recorded a GSTIN.
 */
export function planMerge(
  survivor: CustomerProps,
  losers: readonly CustomerProps[],
): Result<MergePlan> {
  const invalid = (reason: string, details: Record<string, unknown> = {}) =>
    err(CustomerErrors.MergeInvalid({ reason, survivorId: survivor.id, ...details }));
  if (losers.length === 0) return invalid('nothing to merge');
  if (losers.length > MAX_MERGE_LOSERS) return invalid(`at most ${MAX_MERGE_LOSERS} customers`);
  if (survivor.status !== 'active' || survivor.deletedAt !== null) {
    return invalid('survivor is not active');
  }
  const ids = new Set<string>();
  for (const loser of losers) {
    if (loser.id === survivor.id) return invalid('survivor cannot be a loser');
    if (ids.has(loser.id)) return invalid('duplicate loser', { loserId: loser.id });
    ids.add(loser.id);
    if (loser.organizationId !== survivor.organizationId) {
      return invalid('different organization', { loserId: loser.id });
    }
    if (loser.status !== 'active' || loser.deletedAt !== null) {
      return invalid('loser is not active', { loserId: loser.id });
    }
    if (loser.userId !== null && survivor.userId !== null && loser.userId !== survivor.userId) {
      return invalid('linked to different accounts', { loserId: loser.id });
    }
  }
  const ordered = [...losers].sort(newestFirst);
  const pick = <K extends keyof NormalizedProfile>(key: K): NormalizedProfile[K] | null =>
    firstNonNull([
      survivor[key] as NormalizedProfile[K] | null,
      ...ordered.map((l) => l[key] as NormalizedProfile[K] | null),
    ]);
  const tags = normalizeTags([...survivor.tags, ...ordered.flatMap((l) => [...l.tags])]);
  if (!tags.ok) return tags;
  const notes = [survivor.notes, ...ordered.map((l) => l.notes)]
    .filter((n): n is string => n !== null)
    .join('\n');
  // Truncating would silently drop someone's notes; the user trims them first instead.
  if (notes.length > NOTES_MAX_LENGTH) {
    return invalid('combined notes are too long', { max: NOTES_MAX_LENGTH, length: notes.length });
  }
  const gstin = pick('gstin');
  return ok({
    organizationId: survivor.organizationId,
    survivorId: survivor.id,
    loserIds: ordered.map((l) => l.id),
    profile: {
      displayName: survivor.displayName,
      phone: pick('phone'),
      email: pick('email'),
      gstin,
      isB2b: survivor.isB2b || gstin !== null || ordered.some((l) => l.isB2b),
      birthday: pick('birthday'),
      tags: tags.value,
      notes: notes.length === 0 ? null : notes,
      consent: survivor.consent,
    },
    expectedVersions: Object.fromEntries(
      [survivor, ...ordered].map((c) => [c.id, c.version] as const),
    ),
  });
}
