'use client';

import { useEffect, useRef, useState } from 'react';
import { type Loaded } from '../model/loaded';
import { type SuggestionView } from '../model/types';
import { SUGGEST_DELAY_MS, SUGGEST_ENDPOINT, SUGGEST_MIN_LENGTH } from './suggest-config';

export type SuggestionsStatus = 'idle' | 'loading' | 'ready' | 'not-connected' | 'error';

export interface SuggestionsState {
  readonly status: SuggestionsStatus;
  /** The query the items answer (may lag the input while the next request is pending). */
  readonly query: string;
  readonly items: readonly SuggestionView[];
}

export type SuggestionFetcher = (query: string, signal: AbortSignal) => Promise<Loaded<readonly SuggestionView[]>>;

/** `GET /search/suggest?q=` (a cached Route Handler over the marketplace `Suggest` query). */
export const fetchSuggestions: SuggestionFetcher = async (query, signal) => {
  const response = await fetch(`${SUGGEST_ENDPOINT}?${new URLSearchParams({ q: query }).toString()}`, {
    signal,
    headers: { accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`suggest failed: ${response.status}`);
  return (await response.json()) as Loaded<readonly SuggestionView[]>;
};

const IDLE: SuggestionsState = { status: 'idle', query: '', items: [] };

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/**
 * Instant search suggestions: waits until typing pauses (`delayMs`), aborts the previous request
 * when the query changes, skips queries shorter than the marketplace's minimum prefix, and
 * remembers answers per query for the page's lifetime so backspacing never refetches.
 */
export function useSuggestions(
  rawQuery: string,
  { fetcher = fetchSuggestions, delayMs = SUGGEST_DELAY_MS }: { fetcher?: SuggestionFetcher; delayMs?: number } = {},
): SuggestionsState {
  const query = rawQuery.trim();
  const key = query.toLowerCase();
  const tooShort = query.length < SUGGEST_MIN_LENGTH;
  const [answers, setAnswers] = useState<ReadonlyMap<string, SuggestionsState>>(() => new Map());
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [lastItems, setLastItems] = useState<readonly SuggestionView[]>([]);
  const fetcherRef = useRef(fetcher);
  const answered = tooShort ? undefined : answers.get(key);

  useEffect(() => {
    fetcherRef.current = fetcher;
  }, [fetcher]);

  useEffect(() => {
    if (tooShort || answered) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoadingKey(key);
      setFailedKey(null);
      fetcherRef
        .current(query, controller.signal)
        .then((loaded) => {
          const next: SuggestionsState =
            loaded.status === 'ready'
              ? { status: 'ready', query, items: loaded.value }
              : { status: 'not-connected', query, items: [] };
          setAnswers((current) => new Map(current).set(key, next));
          if (next.status === 'ready') setLastItems(next.items);
        })
        .catch((error: unknown) => {
          if (!isAbort(error)) setFailedKey(key);
        })
        .finally(() => setLoadingKey((current) => (current === key ? null : current)));
    }, delayMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, query, tooShort, answered, delayMs]);

  if (tooShort) return IDLE;
  if (answered) return answered;
  if (failedKey === key) return { status: 'error', query, items: [] };
  // While typing pauses or the request is in flight, keep the last answer on screen.
  return { status: loadingKey === key ? 'loading' : 'idle', query, items: lastItems };
}
