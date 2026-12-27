/**
 * Content-Security-Policy built per request with a fresh nonce (set by `src/proxy.ts`). Scripts run
 * only when they carry the nonce; `'strict-dynamic'` lets those scripts load their own chunks.
 * Pure and dependency-free so the proxy, tests and docs share one definition.
 */

/** Third-party origins the product talks to. Add a host here, never inline in the proxy. */
export const CSP_HOSTS = {
  razorpayScripts: ['https://checkout.razorpay.com'],
  razorpayFrames: ['https://api.razorpay.com', 'https://checkout.razorpay.com'],
  razorpayConnect: ['https://api.razorpay.com', 'https://lumberjack.razorpay.com'],
  razorpayImages: ['https://*.razorpay.com'],
  turnstileScripts: ['https://challenges.cloudflare.com'],
  turnstileFrames: ['https://challenges.cloudflare.com'],
  vercelAnalyticsScripts: ['https://va.vercel-scripts.com'],
  vercelAnalyticsConnect: ['https://vitals.vercel-insights.com', 'https://va.vercel-scripts.com'],
  supabaseCloud: ['https://*.supabase.co'],
  supabaseCloudRealtime: ['wss://*.supabase.co'],
} as const;

export interface CspOptions {
  readonly nonce: string;
  /** `next dev` needs `'unsafe-eval'` for React's debugging stacks; production never gets it. */
  readonly isDev: boolean;
  /** The project URL from `NEXT_PUBLIC_SUPABASE_URL` (local stack or `*.supabase.co`). */
  readonly supabaseUrl: string;
  /** Sentry ingest origin when a DSN is configured, so browser error reports are allowed. */
  readonly sentryOrigin?: string | null | undefined;
  /** `upgrade-insecure-requests` would break the local `http://127.0.0.1:54321` stack. */
  readonly upgradeInsecureRequests: boolean;
}

type Directives = Record<string, readonly string[]>;

function originOf(url: string): string {
  return new URL(url).origin;
}

/** `http://127.0.0.1:54321` → `ws://127.0.0.1:54321` for Realtime. */
function websocketOriginOf(url: string): string {
  const parsed = new URL(url);
  const protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${parsed.host}`;
}

export function buildCspDirectives(options: CspOptions): Directives {
  const supabase = originOf(options.supabaseUrl);
  const supabaseRealtime = websocketOriginOf(options.supabaseUrl);
  const sentry = options.sentryOrigin ? [options.sentryOrigin] : [];
  return {
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      `'nonce-${options.nonce}'`,
      "'strict-dynamic'",
      ...(options.isDev ? ["'unsafe-eval'"] : []),
      ...CSP_HOSTS.razorpayScripts,
      ...CSP_HOSTS.turnstileScripts,
      ...CSP_HOSTS.vercelAnalyticsScripts,
    ],
    // Inline style attributes come from React and component libraries; a nonce here would make
    // browsers ignore 'unsafe-inline', so styles stay open while scripts are locked down.
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': [
      "'self'",
      'data:',
      'blob:',
      supabase,
      ...CSP_HOSTS.supabaseCloud,
      ...CSP_HOSTS.razorpayImages,
    ],
    'font-src': ["'self'", 'data:'],
    'connect-src': [
      "'self'",
      supabase,
      supabaseRealtime,
      ...CSP_HOSTS.supabaseCloud,
      ...CSP_HOSTS.supabaseCloudRealtime,
      ...CSP_HOSTS.razorpayConnect,
      ...CSP_HOSTS.vercelAnalyticsConnect,
      ...sentry,
    ],
    'frame-src': ["'self'", ...CSP_HOSTS.razorpayFrames, ...CSP_HOSTS.turnstileFrames],
    'worker-src': ["'self'", 'blob:'],
    'media-src': ["'self'", 'blob:', supabase, ...CSP_HOSTS.supabaseCloud],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    // The storefront editor previews `/b/[slug]` in a same-origin iframe.
    'frame-ancestors': ["'self'"],
    ...(options.upgradeInsecureRequests ? { 'upgrade-insecure-requests': [] } : {}),
  };
}

export function serializeCsp(directives: Directives): string {
  return Object.entries(directives)
    .map(([name, values]) => [name, ...new Set(values)].join(' '))
    .join('; ');
}

export function buildContentSecurityPolicy(options: CspOptions): string {
  return serializeCsp(buildCspDirectives(options));
}

/** 128 bits of randomness, base64: unguessable per response, safe inside a header and an attribute. */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** The ingest origin of a Sentry DSN (`https://key@o1.ingest.sentry.io/42` → `https://o1.ingest.sentry.io`). */
export function sentryOriginFromDsn(dsn: string | undefined): string | null {
  if (!dsn) return null;
  try {
    return new URL(dsn).origin;
  } catch {
    return null;
  }
}
