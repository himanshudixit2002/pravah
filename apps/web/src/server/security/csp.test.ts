import { describe, expect, it } from 'vitest';
import {
  buildContentSecurityPolicy,
  buildCspDirectives,
  createNonce,
  sentryOriginFromDsn,
} from './csp';

const base = {
  nonce: 'abc123==',
  isDev: false,
  supabaseUrl: 'http://127.0.0.1:54321',
  upgradeInsecureRequests: false,
};

describe('content security policy', () => {
  it('locks scripts to the nonce with strict-dynamic and no eval in production', () => {
    const directives = buildCspDirectives(base);
    expect(directives['script-src']).toEqual(
      expect.arrayContaining(["'self'", "'nonce-abc123=='", "'strict-dynamic'"]),
    );
    expect(directives['script-src']).not.toContain("'unsafe-eval'");
    expect(directives['object-src']).toEqual(["'none'"]);
    expect(directives['frame-ancestors']).toEqual(["'self'"]);
  });

  it('allows Supabase (HTTP and Realtime), Razorpay and Vercel analytics', () => {
    const csp = buildContentSecurityPolicy(base);
    expect(csp).toContain('connect-src');
    expect(csp).toContain('http://127.0.0.1:54321');
    expect(csp).toContain('ws://127.0.0.1:54321');
    expect(csp).toContain('https://checkout.razorpay.com');
    expect(csp).toContain('https://api.razorpay.com');
    expect(csp).toContain('https://va.vercel-scripts.com');
  });

  it('adds eval only for next dev and upgrade-insecure-requests only when asked', () => {
    const dev = buildContentSecurityPolicy({ ...base, isDev: true });
    expect(dev).toContain("'unsafe-eval'");
    expect(dev).not.toContain('upgrade-insecure-requests');
    const prod = buildContentSecurityPolicy({
      ...base,
      supabaseUrl: 'https://abc.supabase.co',
      upgradeInsecureRequests: true,
      sentryOrigin: 'https://o1.ingest.sentry.io',
    });
    expect(prod).toContain('upgrade-insecure-requests');
    expect(prod).toContain('wss://abc.supabase.co');
    expect(prod).toContain('https://o1.ingest.sentry.io');
  });

  it('creates unique, header-safe nonces', () => {
    const nonces = new Set(Array.from({ length: 50 }, () => createNonce()));
    expect(nonces.size).toBe(50);
    for (const nonce of nonces) expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });

  it('extracts the Sentry ingest origin from a DSN', () => {
    expect(sentryOriginFromDsn('https://key@o1.ingest.sentry.io/42')).toBe(
      'https://o1.ingest.sentry.io',
    );
    expect(sentryOriginFromDsn(undefined)).toBeNull();
    expect(sentryOriginFromDsn('not a url')).toBeNull();
  });
});
