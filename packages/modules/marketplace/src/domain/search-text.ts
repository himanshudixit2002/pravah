/**
 * Text matching shared by the in-memory search index and the suggestion ranking. The Postgres index
 * (ADR-0014) ranks with tsvector prefix queries and pg_trgm; these rules follow the same ladder so
 * both adapters agree on what matches and roughly how well: exact title 1, title prefix 0.9, every
 * word a prefix of a title word 0.8, of any indexed word 0.6, then typo tolerance by bigram
 * similarity (half its value, at most 0.5).
 */

export const SCORE_EXACT = 1;
export const SCORE_TITLE_PREFIX = 0.9;
export const SCORE_TITLE_WORDS = 0.8;
export const SCORE_ANY_WORDS = 0.6;
export const FUZZY_WEIGHT = 0.5;
/** Dice coefficient over bigrams a typo-tolerant match needs ("chia point" ≈ "chai point": 0.73). */
export const FUZZY_THRESHOLD = 0.5;

/** Lower case, punctuation to spaces, whitespace collapsed; letters, digits and marks of any script kept. */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();
}

export function tokenize(text: string): string[] {
  const normalized = normalizeText(text);
  return normalized.length === 0 ? [] : normalized.split(' ');
}

/** Character pairs of each word padded with one space on both sides (`chai` → ` c`, `ch`, ..., `i `). */
export function bigrams(text: string): string[] {
  const out: string[] = [];
  for (const word of tokenize(text)) {
    const padded = Array.from(` ${word} `);
    for (let i = 0; i + 1 < padded.length; i += 1) out.push(`${padded[i]}${padded[i + 1]}`);
  }
  return out;
}

/** Dice coefficient over the bigram multisets: 2·|A ∩ B| / (|A| + |B|), in [0, 1]. */
export function diceSimilarity(a: string, b: string): number {
  const left = bigrams(a);
  const right = bigrams(b);
  if (left.length === 0 || right.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const pair of right) counts.set(pair, (counts.get(pair) ?? 0) + 1);
  let shared = 0;
  for (const pair of left) {
    const remaining = counts.get(pair) ?? 0;
    if (remaining > 0) {
      shared += 1;
      counts.set(pair, remaining - 1);
    }
  }
  return (2 * shared) / (left.length + right.length);
}

/** Six decimals: scores travel in keyset cursors and must compare exactly. */
export function roundScore(score: number): number {
  return Math.round(score * 1_000_000) / 1_000_000;
}

function everyTokenPrefixes(query: readonly string[], words: readonly string[]): boolean {
  return query.every((q) => words.some((w) => w.startsWith(q)));
}

export interface ScoredText {
  readonly title: string;
  readonly tags: readonly string[];
  readonly body: string;
}

/** 0 when the text does not match the query at all. */
export function scoreText(query: string, text: ScoredText): number {
  const q = normalizeText(query);
  if (q.length === 0) return 0;
  const title = normalizeText(text.title);
  if (title === q) return SCORE_EXACT;
  if (title.startsWith(q)) return SCORE_TITLE_PREFIX;
  const queryTokens = q.split(' ');
  const titleTokens = tokenize(text.title);
  if (everyTokenPrefixes(queryTokens, titleTokens)) return SCORE_TITLE_WORDS;
  const allTokens = [...titleTokens, ...text.tags.flatMap(tokenize), ...tokenize(text.body)];
  if (everyTokenPrefixes(queryTokens, allTokens)) return SCORE_ANY_WORDS;
  const fuzzy = Math.max(diceSimilarity(q, title), ...text.tags.map((t) => diceSimilarity(q, t)));
  return fuzzy >= FUZZY_THRESHOLD ? roundScore(FUZZY_WEIGHT * fuzzy) : 0;
}

/**
 * Suggestion rank for a typed prefix: titles starting with it first (0), then titles with a word
 * starting with it (1); `null` when the title does not qualify.
 */
export function suggestionRank(prefix: string, title: string): number | null {
  const p = normalizeText(prefix);
  if (p.length === 0) return null;
  const t = normalizeText(title);
  if (t.startsWith(p)) return 0;
  return tokenize(title).some((w) => w.startsWith(p)) ? 1 : null;
}
