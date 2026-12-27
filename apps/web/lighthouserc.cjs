/**
 * Lighthouse CI budgets for the public pages (SPEC "Performance budgets"): run after `next build`
 * with `pnpm --filter @pravah/web lighthouse`. Mobile emulation is Lighthouse's default.
 * `LHCI_STOREFRONT_PATH` points at a seeded storefront (`/b/<slug>`).
 */
const port = process.env.LHCI_PORT ?? '3000';
const origin = `http://localhost:${port}`;
const storefront = process.env.LHCI_STOREFRONT_PATH ?? '/b/chai-point';

module.exports = {
  ci: {
    collect: {
      startServerCommand: `pnpm exec next start -p ${port}`,
      startServerReadyPattern: 'Ready in',
      url: [`${origin}/`, `${origin}/businesses`, `${origin}${storefront}`],
      numberOfRuns: 3,
    },
    assert: {
      assertions: {
        'categories:performance': ['error', { minScore: 0.95 }],
        'categories:accessibility': ['error', { minScore: 0.95 }],
        'categories:best-practices': ['error', { minScore: 0.95 }],
        'categories:seo': ['error', { minScore: 0.95 }],
        'largest-contentful-paint': ['error', { maxNumericValue: 2500 }],
        'cumulative-layout-shift': ['error', { maxNumericValue: 0.1 }],
      },
    },
    upload: { target: 'filesystem', outputDir: '.lighthouseci' },
  },
};
