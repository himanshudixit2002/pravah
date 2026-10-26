/**
 * Trigram similarity in the spirit of pg_trgm, so the in-memory search ranks like the SQL one:
 * lower-cased words padded with two leading spaces and one trailing space, Jaccard over the sets.
 */
export function trigrams(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (word.length === 0) continue;
    const padded = `  ${word} `;
    for (let i = 0; i + 3 <= padded.length; i += 1) out.add(padded.slice(i, i + 3));
  }
  return out;
}

export function trigramSimilarity(a: string, b: string): number {
  const left = trigrams(a);
  const right = trigrams(b);
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const t of left) if (right.has(t)) shared += 1;
  return shared / (left.size + right.size - shared);
}

/** pg_trgm's default `%` threshold. */
export const SIMILARITY_THRESHOLD = 0.3;
/** A substring hit (`ilike '%q%'` in SQL) always scores at least this. */
export const SUBSTRING_SCORE = 0.5;
