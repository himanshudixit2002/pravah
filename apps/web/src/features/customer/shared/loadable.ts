/**
 * The customer account reads from many modules, and some are not in the composition root yet
 * (`apps/web/README.md`, "Wiring status"). A section's data is either ready or unavailable because
 * the module behind it is not wired; pages render a dedicated state for the latter instead of
 * pretending the customer has nothing. No fake data ever fills the gap.
 */
export const CUSTOMER_MODULES = [
  'rewards',
  'sales',
  'orders',
  'engagement',
  'marketplace',
  'reviews',
  'payments',
] as const;
export type CustomerModuleKey = (typeof CUSTOMER_MODULES)[number];

export type Loadable<T> =
  | { readonly status: 'ready'; readonly data: T }
  | { readonly status: 'unavailable'; readonly module: CustomerModuleKey };

export function ready<T>(data: T): Loadable<T> {
  return { status: 'ready', data };
}

export function unavailable<T = never>(module: CustomerModuleKey): Loadable<T> {
  return { status: 'unavailable', module };
}

export function isReady<T>(
  value: Loadable<T>,
): value is { readonly status: 'ready'; readonly data: T } {
  return value.status === 'ready';
}

export function mapLoadable<T, U>(value: Loadable<T>, map: (data: T) => U): Loadable<U> {
  return value.status === 'ready' ? ready(map(value.data)) : value;
}

/** The data, or `fallback` when the module behind it is not wired (overview counters). */
export function loadedOr<T, U>(value: Loadable<T>, fallback: U): T | U {
  return value.status === 'ready' ? value.data : fallback;
}
