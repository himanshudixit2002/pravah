import { isValidSlug } from '@pravah/catalog';
import { isUuid } from '@pravah/kernel';
import { SLUG_PATTERN } from '@pravah/organizations';
import { type Href } from 'expo-router';

/**
 * One parser for every way a link reaches the app: notification `data.deepLink` paths (built by
 * the notifications module's `deepLinks`), the `pravah://` scheme, and universal links on the web
 * origin (the web app's public URLs). Parsing yields a typed target; `routeForTarget` maps targets
 * to the app's routes, so screens that land later change only that table.
 */

export const APP_SCHEME = 'pravah';

export type DeepLinkTarget =
  | { readonly kind: 'home' }
  | { readonly kind: 'search'; readonly query: string | null }
  | { readonly kind: 'storefront'; readonly slug: string }
  | { readonly kind: 'product'; readonly slug: string; readonly productSlug: string }
  | { readonly kind: 'campaign'; readonly slug: string; readonly campaignId: string }
  | { readonly kind: 'draw'; readonly drawId: string }
  | { readonly kind: 'drawVerify'; readonly drawId: string }
  | { readonly kind: 'winner'; readonly drawId: string; readonly winnerId: string }
  | { readonly kind: 'claimEntry' }
  | { readonly kind: 'inbox' }
  | { readonly kind: 'order'; readonly orderId: string }
  | { readonly kind: 'claim'; readonly claimId: string }
  | { readonly kind: 'voucher'; readonly voucherId: string }
  | { readonly kind: 'purchase'; readonly invoiceId: string }
  | { readonly kind: 'security' }
  | { readonly kind: 'invite'; readonly token: string }
  | {
      readonly kind: 'announcement';
      readonly organizationId: string;
      readonly announcementId: string;
    }
  | { readonly kind: 'businessClaim'; readonly organizationId: string; readonly claimId: string }
  | {
      readonly kind: 'businessProduct';
      readonly organizationId: string;
      readonly productId: string;
    }
  | {
      readonly kind: 'businessInvoice';
      readonly organizationId: string;
      readonly invoiceId: string;
    }
  | { readonly kind: 'businessBilling'; readonly organizationId: string }
  | { readonly kind: 'businessTeam'; readonly organizationId: string };

export interface DeepLinkConfig {
  /** Web origins whose links open in the app (`https://host`), from EXPO_PUBLIC_APP_URL. */
  readonly webOrigins: readonly string[];
}

/** The configured web origin and its `www.` twin; any http(s) origin is accepted for local builds. */
export function createDeepLinkConfig(appUrl: string): DeepLinkConfig {
  try {
    const url = new URL(appUrl);
    const origin = `${url.protocol}//${url.host}`.toLowerCase();
    const twin = url.host.startsWith('www.')
      ? `${url.protocol}//${url.host.slice(4)}`
      : `${url.protocol}//www.${url.host}`;
    return { webOrigins: [origin, twin.toLowerCase()] };
  } catch {
    return { webOrigins: [] };
  }
}

interface AppPath {
  readonly segments: readonly string[];
  readonly params: ReadonlyMap<string, string>;
}

const INVITE_TOKEN_PATTERN = /^[0-9a-f]{48}$/;
const MAX_QUERY_LENGTH = 200;

function parseQuery(query: string): Map<string, string> {
  const params = new Map<string, string>();
  for (const pair of query.split('&')) {
    if (pair === '') continue;
    const [rawKey = '', rawValue = ''] = pair.split('=', 2);
    try {
      params.set(
        decodeURIComponent(rawKey.replace(/\+/g, ' ')),
        decodeURIComponent(rawValue.replace(/\+/g, ' ')),
      );
    } catch {
      // A malformed escape sequence: ignore that pair rather than the whole link.
    }
  }
  return params;
}

/** Strips scheme or allowed origin and returns decoded path segments plus query parameters. */
export function toAppPath(input: string, config: DeepLinkConfig): AppPath | null {
  const raw = input.trim();
  let rest: string;
  const lower = raw.toLowerCase();
  if (lower.startsWith(`${APP_SCHEME}://`)) {
    rest = `/${raw.slice(APP_SCHEME.length + 3)}`;
  } else if (lower.startsWith('http://') || lower.startsWith('https://')) {
    const origin = config.webOrigins.find(
      (allowed) =>
        lower === allowed || lower.startsWith(`${allowed}/`) || lower.startsWith(`${allowed}?`),
    );
    if (origin === undefined) return null;
    rest = raw.slice(origin.length);
  } else if (raw.startsWith('/')) {
    rest = raw;
  } else {
    return null;
  }
  const withoutHash = rest.split('#', 1)[0] ?? '';
  const queryStart = withoutHash.indexOf('?');
  const pathPart = queryStart === -1 ? withoutHash : withoutHash.slice(0, queryStart);
  const queryPart = queryStart === -1 ? '' : withoutHash.slice(queryStart + 1);
  const segments: string[] = [];
  for (const segment of pathPart.split('/')) {
    if (segment === '') continue;
    try {
      segments.push(decodeURIComponent(segment));
    } catch {
      return null;
    }
  }
  return { segments, params: parseQuery(queryPart) };
}

function isBusinessSlug(value: string | undefined): value is string {
  return value !== undefined && SLUG_PATTERN.test(value);
}

function isProductSlug(value: string | undefined): value is string {
  return value !== undefined && isValidSlug(value);
}

function id(value: string | undefined): value is string {
  return isUuid(value);
}

function searchTarget(params: ReadonlyMap<string, string>): DeepLinkTarget {
  const query = params.get('q')?.trim().slice(0, MAX_QUERY_LENGTH) ?? '';
  return { kind: 'search', query: query === '' ? null : query };
}

/** Public web URLs and the app's own public routes. */
function parsePublic(
  segments: readonly string[],
  params: ReadonlyMap<string, string>,
): DeepLinkTarget | null {
  const [first, second, third, fourth] = segments;
  const count = segments.length;
  if (count === 0) return { kind: 'home' };
  if (first === 'search' && count === 1) return searchTarget(params);
  if (first === 'claim' && count === 1) return { kind: 'claimEntry' };
  if ((first === 'b' || first === 'business') && isBusinessSlug(second)) {
    if (count === 2) return { kind: 'storefront', slug: second };
    const productPrefix = first === 'b' ? 'p' : 'product';
    if (count === 4 && third === productPrefix && isProductSlug(fourth)) {
      return { kind: 'product', slug: second, productSlug: fourth };
    }
    if (first === 'b' && count === 4 && third === 'offers' && id(fourth)) {
      return { kind: 'campaign', slug: second, campaignId: fourth };
    }
  }
  if ((first === 'draws' || first === 'draw') && id(second)) {
    if (count === 2) return { kind: 'draw', drawId: second };
    if (count === 3 && third === 'verify') return { kind: 'drawVerify', drawId: second };
    if (count === 4 && third === 'winners' && id(fourth)) {
      return { kind: 'winner', drawId: second, winnerId: fourth };
    }
  }
  return null;
}

/** Paths from the notifications module's `deepLinks` builders (customer side). */
function parseCustomer(segments: readonly string[]): DeepLinkTarget | null {
  const [first, second, third, fourth] = segments;
  const count = segments.length;
  if (first === 'notifications' && count === 1) return { kind: 'inbox' };
  if (first === 'orders' && count === 2 && id(second)) return { kind: 'order', orderId: second };
  if (first === 'claims' && count === 2 && id(second)) return { kind: 'claim', claimId: second };
  if (first === 'purchases' && count === 2 && id(second)) {
    return { kind: 'purchase', invoiceId: second };
  }
  if (first === 'wallet' && second === 'vouchers' && count === 3 && id(third)) {
    return { kind: 'voucher', voucherId: third };
  }
  if (first === 'settings' && second === 'security' && count === 2) return { kind: 'security' };
  if (
    first === 'invite' &&
    count === 2 &&
    second !== undefined &&
    INVITE_TOKEN_PATTERN.test(second)
  ) {
    return { kind: 'invite', token: second };
  }
  if (
    first === 'businesses' &&
    id(second) &&
    third === 'announcements' &&
    id(fourth) &&
    count === 4
  ) {
    return { kind: 'announcement', organizationId: second, announcementId: fourth };
  }
  return null;
}

/** `/business/<organizationId>/...` paths: business mode for one organization. */
function parseBusiness(segments: readonly string[]): DeepLinkTarget | null {
  const [first, organizationId, section, fourth, fifth] = segments;
  const count = segments.length;
  if (first !== 'business' || !id(organizationId)) return null;
  if (section === 'claims' && count === 4 && id(fourth)) {
    return { kind: 'businessClaim', organizationId, claimId: fourth };
  }
  if (section === 'invoices' && count === 4 && id(fourth)) {
    return { kind: 'businessInvoice', organizationId, invoiceId: fourth };
  }
  if (section === 'inventory' && fourth === 'products' && count === 5 && id(fifth)) {
    return { kind: 'businessProduct', organizationId, productId: fifth };
  }
  if (section === 'settings' && count === 4 && fourth === 'billing') {
    return { kind: 'businessBilling', organizationId };
  }
  if (section === 'settings' && count === 4 && fourth === 'team') {
    return { kind: 'businessTeam', organizationId };
  }
  return null;
}

/** The target a link points at, or null for anything the app does not open (unknown, foreign). */
export function parseDeepLink(input: string, config: DeepLinkConfig): DeepLinkTarget | null {
  const appPath = toAppPath(input, config);
  if (appPath === null) return null;
  return (
    parseBusiness(appPath.segments) ??
    parseCustomer(appPath.segments) ??
    parsePublic(appPath.segments, appPath.params)
  );
}

export type DeepLinkAudience = 'public' | 'customer' | 'business';

export function audienceOf(target: DeepLinkTarget): DeepLinkAudience {
  switch (target.kind) {
    case 'home':
    case 'search':
    case 'storefront':
    case 'product':
    case 'campaign':
    case 'draw':
    case 'drawVerify':
    case 'winner':
    case 'invite':
      return 'public';
    case 'claimEntry':
    case 'inbox':
    case 'order':
    case 'claim':
    case 'voucher':
    case 'purchase':
    case 'security':
    case 'announcement':
      return 'customer';
    case 'businessClaim':
    case 'businessProduct':
    case 'businessInvoice':
    case 'businessBilling':
    case 'businessTeam':
      return 'business';
  }
}

/**
 * Where each target opens today, as an Expo Router href (route pattern plus parameters, so typed
 * routes check it). Detail screens arrive with the customer and business items; until then a
 * target opens the tab that will host it, with the ids as parameters.
 */
export function routeForTarget(target: DeepLinkTarget): Href {
  switch (target.kind) {
    case 'home':
      return { pathname: '/' };
    case 'search':
      return target.query === null
        ? { pathname: '/search' }
        : { pathname: '/search', params: { q: target.query } };
    case 'storefront':
      return { pathname: '/business/[slug]', params: { slug: target.slug } };
    case 'product':
      return {
        pathname: '/business/[slug]/product/[productSlug]',
        params: { slug: target.slug, productSlug: target.productSlug },
      };
    case 'campaign':
      return {
        pathname: '/business/[slug]',
        params: { slug: target.slug, campaignId: target.campaignId },
      };
    case 'draw':
      return { pathname: '/draw/[id]', params: { id: target.drawId } };
    case 'drawVerify':
      return { pathname: '/draw/[id]/verify', params: { id: target.drawId } };
    case 'winner':
      return { pathname: '/draw/[id]', params: { id: target.drawId, winnerId: target.winnerId } };
    case 'invite':
      return { pathname: '/invite/[token]', params: { token: target.token } };
    case 'claimEntry':
      return { pathname: '/(customer)/(tabs)/scan' };
    case 'inbox':
      return { pathname: '/profile', params: { section: 'notifications' } };
    case 'security':
      return { pathname: '/profile', params: { section: 'security' } };
    case 'order':
      return { pathname: '/purchases', params: { orderId: target.orderId } };
    case 'purchase':
      return { pathname: '/purchases', params: { invoiceId: target.invoiceId } };
    case 'claim':
      return { pathname: '/wallet', params: { claimId: target.claimId } };
    case 'voucher':
      return { pathname: '/wallet', params: { voucherId: target.voucherId } };
    case 'announcement':
      return {
        pathname: '/home',
        params: { organizationId: target.organizationId, announcementId: target.announcementId },
      };
    case 'businessClaim':
      return {
        pathname: '/today',
        params: { organizationId: target.organizationId, claimId: target.claimId },
      };
    case 'businessInvoice':
      return {
        pathname: '/billing',
        params: { organizationId: target.organizationId, invoiceId: target.invoiceId },
      };
    case 'businessProduct':
      return {
        pathname: '/more',
        params: { organizationId: target.organizationId, productId: target.productId },
      };
    case 'businessBilling':
      return {
        pathname: '/more',
        params: { organizationId: target.organizationId, section: 'billing' },
      };
    case 'businessTeam':
      return {
        pathname: '/more',
        params: { organizationId: target.organizationId, section: 'team' },
      };
  }
}

/** The organization a business target belongs to (business mode switches to it first). */
export function organizationOf(target: DeepLinkTarget): string | null {
  return 'organizationId' in target && audienceOf(target) === 'business'
    ? target.organizationId
    : null;
}

function paramText(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map((item) => paramText(item) ?? '').join(',');
  return null;
}

/**
 * An href as a URL path (`/business/chai-point?campaignId=...`): fills `[segment]` patterns,
 * drops `(group)` segments and appends the remaining parameters as the query string.
 */
export function routeToPath(route: Href): string {
  if (typeof route === 'string') return route;
  const params = new Map<string, string>();
  for (const [key, value] of Object.entries(route.params ?? {})) {
    const text = paramText(value);
    if (text !== null) params.set(key, text);
  }
  const segments = route.pathname
    .split('/')
    .filter((segment) => segment !== '' && !/^\(.*\)$/.test(segment))
    .map((segment) => {
      const dynamic = /^\[(.+)\]$/.exec(segment)?.[1];
      if (dynamic === undefined) return segment;
      const value = params.get(dynamic) ?? '';
      params.delete(dynamic);
      return encodeURIComponent(value);
    });
  const query = [...params.entries()]
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
  return `/${segments.join('/')}${query === '' ? '' : `?${query}`}`;
}

/**
 * For `+native-intent`: rewrites an incoming URL to the app path that shows it. Unknown links pass
 * through untouched (Expo's dev-client URLs among them), so the router decides what to do.
 */
export function resolveIncomingPath(path: string, config: DeepLinkConfig): string {
  const target = parseDeepLink(path, config);
  return target === null ? path : routeToPath(routeForTarget(target));
}
