/**
 * What a public data hook returns: the data, or the fact that the module behind it is not wired into
 * this build yet. Pages render the second case as an honest "arriving soon" state instead of empty
 * results, so a visitor never mistakes a missing integration for "no businesses". Wiring a module
 * changes only the hook (see `src/features/public/data/`), never the pages.
 */
export const DATA_SOURCES = ['marketplace', 'rewards', 'engagement', 'reviews', 'orders'] as const;
export type DataSource = (typeof DATA_SOURCES)[number];

export type Loaded<T> =
  | { readonly status: 'ready'; readonly value: T }
  | { readonly status: 'not-connected'; readonly source: DataSource };

export function ready<T>(value: T): Loaded<T> {
  return { status: 'ready', value };
}

export function notConnected(source: DataSource): Loaded<never> {
  return { status: 'not-connected', source };
}

export function isReady<T>(loaded: Loaded<T>): loaded is { status: 'ready'; value: T } {
  return loaded.status === 'ready';
}

/** The value, or `fallback` when the source is not connected. */
export function valueOr<T>(loaded: Loaded<T>, fallback: T): T {
  return loaded.status === 'ready' ? loaded.value : fallback;
}

export function mapLoaded<T, U>(loaded: Loaded<T>, map: (value: T) => U): Loaded<U> {
  return loaded.status === 'ready' ? ready(map(loaded.value)) : loaded;
}

/** The error code Server Actions return while the module behind them is not wired. */
export const PUBLIC_NOT_CONNECTED = 'PUBLIC_NOT_CONNECTED';
