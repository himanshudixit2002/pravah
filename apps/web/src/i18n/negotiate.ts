import { DEFAULT_LOCALE, LOCALES, isAppLocale, type AppLocale } from './config';

interface WeightedTag {
  readonly tag: string;
  readonly quality: number;
  readonly position: number;
}

/** Parses `hi-IN,hi;q=0.9,en;q=0.8` into tags ordered by quality (stable for equal weights). */
export function parseAcceptLanguage(header: string | null | undefined): readonly string[] {
  if (!header) return [];
  const tags: WeightedTag[] = [];
  header.split(',').forEach((part, position) => {
    const [rawTag = '', ...params] = part.trim().split(';');
    const tag = rawTag.trim();
    if (!tag || tag === '*') return;
    const qualityParam = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
    const quality = qualityParam === undefined ? 1 : Number.parseFloat(qualityParam.slice(2));
    if (!Number.isFinite(quality) || quality <= 0) return;
    tags.push({ tag, quality, position });
  });
  return tags
    .sort((a, b) => b.quality - a.quality || a.position - b.position)
    .map((entry) => entry.tag);
}

/** Exact match first (`hi-IN`), then the language alone (`hi` → `hi-IN`). */
function matchTag(tag: string): AppLocale | null {
  const lower = tag.toLowerCase();
  const exact = LOCALES.find((locale) => locale.toLowerCase() === lower);
  if (exact) return exact;
  const language = lower.split('-')[0];
  return LOCALES.find((locale) => locale.toLowerCase().split('-')[0] === language) ?? null;
}

export interface NegotiationInput {
  readonly cookie: string | null | undefined;
  readonly acceptLanguage: string | null | undefined;
  readonly fallback?: AppLocale | undefined;
}

/** The cookie wins when it holds a supported locale; otherwise the browser's preference; else the default. */
export function negotiateLocale({ cookie, acceptLanguage, fallback }: NegotiationInput): AppLocale {
  if (isAppLocale(cookie)) return cookie;
  for (const tag of parseAcceptLanguage(acceptLanguage)) {
    const match = matchTag(tag);
    if (match) return match;
  }
  return fallback ?? DEFAULT_LOCALE;
}
