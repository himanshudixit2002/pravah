'use client';

import { useEffect, useState } from 'react';
import { slugFormatStatus, type SlugStatus } from '../lib/slug';

export type SlugCheckState = SlugStatus | 'idle' | 'checking';

/** Asks the server about one slug; `null` when it could not answer (shown as "not checked"). */
export type SlugChecker = (slug: string) => Promise<SlugStatus | null>;

export const SLUG_CHECK_DELAY_MS = 400;

/**
 * Live availability while the owner types: format problems show at once (no request), a
 * well-formed slug is checked once typing pauses for `delayMs`, and a stale answer for an older
 * value is ignored. `check` must be stable (wrap it in `useCallback`).
 */
export function useSlugAvailability(
  slug: string,
  check: SlugChecker,
  delayMs: number = SLUG_CHECK_DELAY_MS,
): SlugCheckState {
  const [answer, setAnswer] = useState<{
    readonly slug: string;
    readonly status: SlugCheckState;
  } | null>(null);
  const format = slug === '' ? null : slugFormatStatus(slug);

  useEffect(() => {
    if (slug === '' || slugFormatStatus(slug)) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void check(slug).then((status) => {
        if (!cancelled) setAnswer({ slug, status: status ?? 'idle' });
      });
    }, delayMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [slug, check, delayMs]);

  if (slug === '') return 'idle';
  if (format) return format;
  return answer?.slug === slug ? answer.status : 'checking';
}
