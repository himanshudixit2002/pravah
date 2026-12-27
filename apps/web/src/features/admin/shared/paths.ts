import type { Route } from 'next';

/**
 * URLs of the admin console in one place, so links, redirects and refreshes agree. Ids and codes
 * are URL-encoded; list filters ride in the query string (see `model/filters.ts`).
 */
export const ADMIN_ROOT = '/admin';

const encode = encodeURIComponent;

function withQuery(path: string, query: Readonly<Record<string, string | undefined>>): Route {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
  const search = params.toString();
  return (search ? `${path}?${search}` : path) as Route;
}

export const adminPaths = {
  overview: (range?: string) => withQuery(ADMIN_ROOT, { range }),
  businesses: () => `${ADMIN_ROOT}/businesses` as Route,
  business: (organizationId: string) =>
    withQuery(`${ADMIN_ROOT}/businesses`, { business: organizationId }),
  verification: () => `${ADMIN_ROOT}/verification` as Route,
  verificationRequest: (requestId: string) =>
    `${ADMIN_ROOT}/verification/${encode(requestId)}` as Route,
  plans: () => `${ADMIN_ROOT}/plans` as Route,
  newPlan: () => `${ADMIN_ROOT}/plans/new` as Route,
  plan: (code: string) => `${ADMIN_ROOT}/plans/${encode(code)}` as Route,
  settings: () => `${ADMIN_ROOT}/settings` as Route,
  categories: () => `${ADMIN_ROOT}/categories` as Route,
  moderation: (query: Readonly<Record<string, string | undefined>> = {}) =>
    withQuery(`${ADMIN_ROOT}/moderation`, query),
  fraud: (query: Readonly<Record<string, string | undefined>> = {}) =>
    withQuery(`${ADMIN_ROOT}/fraud`, query),
  impersonate: (organizationId?: string) =>
    withQuery(`${ADMIN_ROOT}/impersonate`, { business: organizationId }),
  health: () => `${ADMIN_ROOT}/health` as Route,
  jobs: (name?: string) => withQuery(`${ADMIN_ROOT}/jobs`, { name }),
  webhooks: () => `${ADMIN_ROOT}/webhooks` as Route,
} as const;

/** The public storefront of a business (built by the public surface). */
export function storefrontPath(slug: string): Route {
  return `/b/${encode(slug)}` as Route;
}

/** The dashboard of a business, where a "view as" session lands. */
export function dashboardPath(slug: string): Route {
  return `/app/${encode(slug)}` as Route;
}
