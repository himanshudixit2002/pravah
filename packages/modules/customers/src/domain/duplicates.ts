import { type CustomerId } from '@pravah/kernel';
import { type CustomerProps } from './customer';

/** pg_trgm's default `similarity_threshold` is 0.3; names need to be closer than that to flag. */
export const DUPLICATE_NAME_THRESHOLD = 0.5;

export interface DuplicateGroup {
  readonly customerIds: readonly CustomerId[];
  readonly reason: 'similar_name';
  /** Lowest pairwise similarity inside the group. */
  readonly score: number;
}

/**
 * Trigram set of a string the way pg_trgm builds it: lower-cased, split into words on non-alphanumerics,
 * each word padded with two leading and one trailing space. Mirrors `similarity()` closely enough that
 * the in-memory and SQL duplicate finders agree on the fixtures.
 */
export function trigrams(text: string): Set<string> {
  const out = new Set<string>();
  const words = text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0);
  for (const word of words) {
    const padded = `  ${word} `;
    for (let i = 0; i + 3 <= padded.length; i += 1) out.add(padded.slice(i, i + 3));
  }
  return out;
}

export function trigramSimilarity(a: string, b: string): number {
  const ta = trigrams(a);
  const tb = trigrams(b);
  if (ta.size === 0 && tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared += 1;
  const union = ta.size + tb.size - shared;
  return union === 0 ? 0 : shared / union;
}

/** A pair of customers whose names are similar, as the SQL finder (`customers_find_duplicates`) reports them. */
export interface DuplicatePair {
  readonly a: CustomerId;
  readonly b: CustomerId;
  readonly score: number;
}

/** Groups similar pairs into connected components (union-find); the score is the weakest link in a group. */
export function groupDuplicatePairs(
  pairs: readonly DuplicatePair[],
  threshold: number = DUPLICATE_NAME_THRESHOLD,
): DuplicateGroup[] {
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    const p = parent.get(id) ?? id;
    if (p === id) return id;
    const root = find(p);
    parent.set(id, root);
    return root;
  };
  const scores = new Map<string, number>();
  const members = new Set<CustomerId>();
  for (const pair of pairs) {
    if (pair.score < threshold || pair.a === pair.b) continue;
    members.add(pair.a);
    members.add(pair.b);
    const ra = find(pair.a);
    const rb = find(pair.b);
    if (ra !== rb) parent.set(ra, rb);
    const root = find(rb);
    scores.set(root, Math.min(scores.get(ra) ?? 1, scores.get(rb) ?? 1, pair.score));
  }
  const groups = new Map<string, CustomerId[]>();
  for (const id of members) {
    const root = find(id);
    const list = groups.get(root) ?? [];
    list.push(id);
    groups.set(root, list);
  }
  return [...groups.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([root, ids]) => ({
      customerIds: [...ids].sort(),
      reason: 'similar_name' as const,
      score: Number((scores.get(root) ?? threshold).toFixed(4)),
    }))
    .sort((a, b) => ((a.customerIds[0] ?? '') < (b.customerIds[0] ?? '') ? -1 : 1));
}

/** Every pair of live customers whose names are at least `threshold` similar (quadratic; fine for one tenant). */
export function duplicatePairs(
  customers: readonly CustomerProps[],
  threshold: number = DUPLICATE_NAME_THRESHOLD,
): DuplicatePair[] {
  const active = customers.filter((c) => c.status === 'active' && c.deletedAt === null);
  const pairs: DuplicatePair[] = [];
  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      const a = active[i];
      const b = active[j];
      if (a === undefined || b === undefined) continue;
      const score = trigramSimilarity(a.displayName, b.displayName);
      if (score >= threshold) pairs.push({ a: a.id, b: b.id, score });
    }
  }
  return pairs;
}

/** Groups active customers whose display names are near-duplicates (every pair compared in memory). */
export function findDuplicateGroups(
  customers: readonly CustomerProps[],
  threshold: number = DUPLICATE_NAME_THRESHOLD,
): DuplicateGroup[] {
  return groupDuplicatePairs(duplicatePairs(customers, threshold), threshold);
}
