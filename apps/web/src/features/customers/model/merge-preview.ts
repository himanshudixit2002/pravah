import { NOTES_MAX_LENGTH, type CustomerDto } from '@pravah/customers';

/**
 * What a merge will produce, shown before the merchant confirms. It follows the customers module's
 * field precedence (`planMerge`): the survivor keeps every value it has, empty fields are filled
 * from the other records (most recently updated first), tags are the union, notes are joined,
 * consent stays the survivor's (a merge never widens marketing consent) and B2B is true when anyone
 * recorded a GSTIN. The module re-plans on the server from fresh rows; this is the preview.
 */
export interface MergePreview {
  readonly displayName: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly gstin: string | null;
  readonly birthday: string | null;
  readonly isB2b: boolean;
  readonly tags: readonly string[];
  readonly notes: string | null;
  readonly consent: CustomerDto['consent'];
  /** Which record each filled-in field came from (customer id), for the review table. */
  readonly sources: Readonly<Partial<Record<MergeField, string>>>;
  readonly problems: readonly MergeProblem[];
}

export type MergeField = 'phone' | 'email' | 'gstin' | 'birthday';
export type MergeProblem = 'NOTES_TOO_LONG' | 'LINKED_TO_DIFFERENT_ACCOUNTS' | 'NOTHING_TO_MERGE';

const FIELDS: readonly MergeField[] = ['phone', 'email', 'gstin', 'birthday'];

function newestFirst(a: CustomerDto, b: CustomerDto): number {
  return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
}

function normalizeTags(tags: readonly string[]): string[] {
  return [...new Set(tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean))].sort();
}

export function previewMerge(survivor: CustomerDto, others: readonly CustomerDto[]): MergePreview {
  const losers = others.filter((other) => other.id !== survivor.id).sort(newestFirst);
  const problems: MergeProblem[] = [];
  if (losers.length === 0) problems.push('NOTHING_TO_MERGE');
  if (
    survivor.userId !== null &&
    losers.some((loser) => loser.userId !== null && loser.userId !== survivor.userId)
  ) {
    problems.push('LINKED_TO_DIFFERENT_ACCOUNTS');
  }
  const sources: Partial<Record<MergeField, string>> = {};
  const values: Record<MergeField, string | null> = {
    phone: null,
    email: null,
    gstin: null,
    birthday: null,
  };
  for (const field of FIELDS) {
    const from = [survivor, ...losers].find((candidate) => candidate[field] !== null);
    values[field] = from?.[field] ?? null;
    if (from && from.id !== survivor.id) sources[field] = from.id;
  }
  const notes = [survivor.notes, ...losers.map((loser) => loser.notes)]
    .filter((note): note is string => note !== null && note !== '')
    .join('\n');
  if (notes.length > NOTES_MAX_LENGTH) problems.push('NOTES_TOO_LONG');
  return {
    displayName: survivor.displayName,
    ...values,
    isB2b: survivor.isB2b || values.gstin !== null || losers.some((loser) => loser.isB2b),
    tags: normalizeTags([survivor.tags, ...losers.map((loser) => loser.tags)].flat()),
    notes: notes === '' ? null : notes,
    consent: survivor.consent,
    sources,
    problems,
  };
}
