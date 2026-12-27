/**
 * Notification deep links are app route paths shared with the mobile app (`deepLinks` in the
 * notifications module). The web routes differ (`/account/...`, `/app/<slug>/...`), so this maps
 * one to the other. Business links carry an organization id; the web needs its slug.
 */
interface Rule {
  readonly pattern: RegExp;
  readonly to: (
    match: RegExpExecArray,
    slugFor: (organizationId: string) => string | undefined,
  ) => string | null;
}

const segment = (match: RegExpExecArray, index: number): string => match[index] ?? '';

const RULES: readonly Rule[] = [
  { pattern: /^\/notifications$/, to: () => '/account/notifications' },
  { pattern: /^\/orders\/([^/]+)$/, to: (m) => `/account/orders/${segment(m, 1)}` },
  { pattern: /^\/claims\/([^/]+)$/, to: (m) => `/account/claims/${segment(m, 1)}` },
  { pattern: /^\/wallet\/vouchers\/([^/]+)$/, to: (m) => `/account/wallet/${segment(m, 1)}` },
  { pattern: /^\/draws\/([^/]+)(?:\/winners\/[^/]+)?$/, to: (m) => `/draws/${segment(m, 1)}` },
  { pattern: /^\/purchases\/([^/]+)$/, to: (m) => `/account/purchases/invoices/${segment(m, 1)}` },
  { pattern: /^\/settings\/security$/, to: () => '/account/settings' },
  { pattern: /^\/invite\/([^/]+)$/, to: (m) => `/invite/${segment(m, 1)}` },
  { pattern: /^\/businesses\/[^/]+\/announcements\/[^/]+$/, to: () => '/account/following' },
  {
    pattern: /^\/business\/([^/]+)\/(.+)$/,
    to: (m, slugFor) => {
      const slug = slugFor(segment(m, 1));
      if (!slug) return null;
      const base = `/app/${encodeURIComponent(slug)}`;
      const rest = segment(m, 2);
      const mapped = [
        [/^claims\/([^/]+)$/, (id: string) => `${base}/claims/${id}`],
        [/^inventory\/products\/([^/]+)$/, (id: string) => `${base}/products/${id}`],
        [/^invoices\/([^/]+)$/, (id: string) => `${base}/sales/invoices/${id}`],
        [/^settings\/billing$/, () => `${base}/billing`],
        [/^settings\/team$/, () => `${base}/team`],
      ] as const;
      for (const [rule, build] of mapped) {
        const found = rule.exec(rest);
        if (found) return build(found[1] ?? '');
      }
      return null;
    },
  },
];

/** The web path for a notification deep link, or null when the web has no matching page. */
export function webPathForDeepLink(
  deepLink: string | null,
  slugFor: (organizationId: string) => string | undefined,
): string | null {
  if (!deepLink) return null;
  for (const rule of RULES) {
    const match = rule.pattern.exec(deepLink);
    if (match) return rule.to(match, slugFor);
  }
  return null;
}
