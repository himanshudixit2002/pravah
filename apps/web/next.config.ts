import type { NextConfig } from 'next';
import createBundleAnalyzer from '@next/bundle-analyzer';
import createNextIntlPlugin from 'next-intl/plugin';
import { env } from './src/env';
import { STATIC_SECURITY_HEADERS } from './src/server/security/headers';

/** Workspace packages are consumed as TypeScript source (ADR-0011): Next.js compiles them. */
const WORKSPACE_PACKAGES = [
  '@pravah/kernel',
  '@pravah/events',
  '@pravah/design-tokens',
  '@pravah/ui-web',
  '@pravah/accounting',
  '@pravah/audit',
  '@pravah/billing-plans',
  '@pravah/catalog',
  '@pravah/customers',
  '@pravah/engagement',
  '@pravah/files',
  '@pravah/identity-access',
  '@pravah/inventory',
  '@pravah/marketplace',
  '@pravah/notifications',
  '@pravah/orders-fulfillment',
  '@pravah/organizations',
  '@pravah/payments',
  '@pravah/platform-admin',
  '@pravah/purchasing',
  '@pravah/reporting',
  '@pravah/reviews',
  '@pravah/rewards',
  '@pravah/sales',
  '@pravah/tax',
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  typedRoutes: true,
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: WORKSPACE_PACKAGES,
  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      // Local Supabase storage (public objects and image transforms).
      { protocol: 'http', hostname: '127.0.0.1', port: '54321', pathname: '/storage/v1/**' },
      { protocol: 'https', hostname: '*.supabase.co', pathname: '/storage/v1/**' },
    ],
    // The local stack lives on 127.0.0.1, which Next.js 16 refuses to optimise by default.
    dangerouslyAllowLocalIP: env.APP_ENV === 'local' || env.APP_ENV === 'test',
  },
  async headers() {
    return [{ source: '/:path*', headers: [...STATIC_SECURITY_HEADERS] }];
  },
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');
const withBundleAnalyzer = createBundleAnalyzer({ enabled: process.env.ANALYZE === 'true' });

export default withBundleAnalyzer(withNextIntl(nextConfig));
