import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { TaxErrors } from './errors';

/** One row of the HSN (goods) / SAC (services) master. Codes are 2 to 8 digits; services start with 99. */
export interface HsnEntry {
  readonly code: string;
  readonly description: string;
  /** Combined GST slab in basis points that applies unless the rate schedule says otherwise. */
  readonly defaultRateBasisPoints: bigint;
  readonly defaultCessBasisPoints: bigint;
  readonly isService: boolean;
  /** The two-digit chapter the code belongs to. */
  readonly chapter: string;
}

const HSN_PATTERN = /^\d{2,8}$/;
export const SERVICE_CHAPTER = '99';
export const MAX_HSN_SUGGESTIONS = 50;
export const DEFAULT_HSN_SUGGESTIONS = 10;

/** Strips spaces and validates the shape; 'invalid' input becomes `TAX_INVALID_HSN`. */
export function normalizeHsnCode(raw: string): Result<string, DomainError> {
  const code = raw.replace(/\s+/g, '');
  if (!HSN_PATTERN.test(code)) return err(TaxErrors.InvalidHsn({ code: raw }));
  return ok(code);
}

export function isValidHsnCode(raw: unknown): raw is string {
  return typeof raw === 'string' && HSN_PATTERN.test(raw.replace(/\s+/g, ''));
}

export function chapterOf(code: string): string {
  return code.slice(0, 2);
}

export function isServiceCode(code: string): boolean {
  return code.startsWith(SERVICE_CHAPTER);
}

export function createHsnEntry(input: {
  code: string;
  description: string;
  defaultRateBasisPoints: bigint;
  defaultCessBasisPoints?: bigint | undefined;
}): HsnEntry {
  return {
    code: input.code,
    description: input.description,
    defaultRateBasisPoints: input.defaultRateBasisPoints,
    defaultCessBasisPoints: input.defaultCessBasisPoints ?? 0n,
    isService: isServiceCode(input.code),
    chapter: chapterOf(input.code),
  };
}

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0);
}

/**
 * Relevance of an entry for a query: exact code, then code prefix, then every query word in the
 * description (word-prefix matches count more than substring matches), then partial word matches.
 * Zero means no match.
 */
export function scoreHsnMatch(entry: HsnEntry, query: string): number {
  const q = query.trim().toLowerCase();
  if (q === '') return 0;
  const digits = q.replace(/\s+/g, '');
  if (/^\d+$/.test(digits)) {
    if (entry.code === digits) return 1000;
    if (entry.code.startsWith(digits)) return 900 - (entry.code.length - digits.length);
    if (digits.startsWith(entry.code)) return 800 - (digits.length - entry.code.length);
    if (entry.code.includes(digits)) return 300;
    return 0;
  }
  const words = tokens(q);
  if (words.length === 0) return 0;
  const descriptionWords = tokens(entry.description);
  const description = descriptionWords.join(' ');
  let matched = 0;
  let score = 0;
  for (const word of words) {
    if (descriptionWords.includes(word)) {
      matched += 1;
      score += 100;
    } else if (descriptionWords.some((d) => d.startsWith(word))) {
      matched += 1;
      score += 70;
    } else if (description.includes(word)) {
      matched += 1;
      score += 40;
    }
  }
  if (matched === 0) return 0;
  // Every word matched beats partial matches; shorter descriptions are more specific.
  const completeness = matched === words.length ? 500 : 0;
  return completeness + score - Math.min(descriptionWords.length, 30);
}

/** Ranked suggestions, best first; ties break on the shorter then lower code. */
export function suggestHsn(
  entries: readonly HsnEntry[],
  query: string,
  limit: number = DEFAULT_HSN_SUGGESTIONS,
): HsnEntry[] {
  const max = Math.min(Math.max(Math.trunc(limit), 0), MAX_HSN_SUGGESTIONS);
  if (max === 0) return [];
  return entries
    .map((entry) => ({ entry, score: scoreHsnMatch(entry, query) }))
    .filter((m) => m.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.entry.code.length - b.entry.code.length ||
        a.entry.code.localeCompare(b.entry.code),
    )
    .slice(0, max)
    .map((m) => m.entry);
}
