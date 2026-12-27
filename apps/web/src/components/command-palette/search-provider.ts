import { type CommandProvider } from '@pravah/ui-web/components/command-palette';
import { type ActionResult } from '@/lib/actions/action-result';

/** One search result as a Server Action returns it (customers, invoices, products...). */
export interface PaletteSearchHit {
  readonly id: string;
  /** Groups hits of different kinds in ids; also handy for icons later. */
  readonly kind: string;
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly href: string;
}

export interface SearchProviderOptions {
  readonly id: string;
  readonly heading: string;
  /** A Server Action (`defineAction`) that searches on the server under the member's RLS. */
  readonly search: (query: string) => Promise<ActionResult<readonly PaletteSearchHit[]>>;
  readonly navigate: (href: string) => void;
  /** Shorter queries return nothing (no request). */
  readonly minLength?: number;
  /** "Invoice", "Customer"...: shown before the hit's subtitle. */
  readonly kindLabel?: (kind: string) => string;
}

export const DEFAULT_MIN_QUERY_LENGTH = 2;

/**
 * Adapts a search Server Action to the palette's `CommandProvider`. The palette debounces and
 * aborts stale queries; this adapter drops results of aborted queries and failures (the palette
 * keeps its static commands), and tags each hit with the query so cmdk's local filter keeps
 * typo-tolerant server matches that do not contain the typed text literally.
 */
export function createSearchProvider(options: SearchProviderOptions): CommandProvider {
  const minLength = options.minLength ?? DEFAULT_MIN_QUERY_LENGTH;
  return async (query, signal) => {
    const trimmed = query.trim();
    if (trimmed.length < minLength) return null;
    const result = await options.search(trimmed);
    if (signal.aborted || !result.ok || result.data.length === 0) return null;
    return {
      id: options.id,
      heading: options.heading,
      items: result.data.map((hit) => ({
        id: `${hit.kind}:${hit.id}`,
        label: hit.title,
        description:
          [options.kindLabel?.(hit.kind), hit.subtitle].filter(Boolean).join(' · ') || undefined,
        keywords: [trimmed],
        onSelect: () => options.navigate(hit.href),
      })),
    };
  };
}
