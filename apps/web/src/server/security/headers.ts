/**
 * Response headers that do not change per request. `next.config.ts` applies them to every route
 * (pages, Route Handlers, static assets); the per-request CSP is added by `src/proxy.ts`.
 */
export interface SecurityHeader {
  readonly key: string;
  readonly value: string;
}

export const PERMISSIONS_POLICY = [
  // Camera: QR and barcode scanning (claims, POS, stock checks).
  'camera=(self)',
  'microphone=()',
  // Geolocation: nearby businesses and the branch map pin.
  'geolocation=(self)',
  'payment=(self "https://api.razorpay.com" "https://checkout.razorpay.com")',
  'usb=()',
  'browsing-topics=()',
].join(', ');

export const STATIC_SECURITY_HEADERS: readonly SecurityHeader[] = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Permissions-Policy', value: PERMISSIONS_POLICY },
  // Razorpay checkout and Google sign-in open popups that must keep a reference to the opener.
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
  { key: 'X-DNS-Prefetch-Control', value: 'on' },
];
