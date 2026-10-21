# web-public brief

Owns `apps/web/src/app/(public)/**` except `design` and the shell's layout, `src/features/public/**`, message namespace `public`; e2e `e2e/public.spec.ts`. Read `_web-common.md`. Modules: marketplace, catalog (public read models via marketplace), rewards (public claim entry), engagement (draws, winners), reviews, billing-plans (pricing page), organizations (public profile).

## Pages (all server-rendered or cached with tags; JSON-LD; OG metadata; share-ready)

- `/` home: premium animated hero (layered gradient from tokens, parallax on scroll, one search box with instant suggestions calling `Suggest`, recent searches for signed-in users), category browser, featured and newly joined businesses, live "spend and win" campaigns with countdowns, trending offers, recent-winners ticker (marquee, reduced-motion aware), nearby businesses (geolocation permission prompt at a meaningful moment; falls back to city), personal sections when signed in (followed businesses, expiring vouchers, upcoming draws from the marketplace ports).
- `/businesses` directory: filters (category, distance, open now, has offers, verified, rating), sort, list/map toggle (map: lightweight SVG/canvas scatter with clustering by city is acceptable; `TODO(later-map-provider)`), virtualised infinite scroll with URL-synced state.
- `/search?q=` results across businesses/products/offers with typo tolerance.
- `/c/[categoryKey]` category landing.
- `/b/[slug]` storefront: theme preset applied (CSS variables scoped), hero, story, showcased products (shared-layout to detail), live offers with "claim" CTA, reviews with aggregate + write-review entry (customer), location map preview, contact buttons (call `tel:`, WhatsApp `wa.me`, directions `geo:`/Google Maps link), follow (optimistic) and share (Web Share API + copy), open-now badge, verified badge, announcements feed.
- `/b/[slug]/p/[productSlug]` product detail (gallery with blur placeholders, price with MRP strike, variants selector, add to cart / enquire according to ordering mode → orders `PlaceOrder` flow in a cart drawer; checkout with mock payments when `pay_online`).
- `/b/[slug]/offers/[campaignId]` campaign detail (rules explained in plain language from the rule JSON, T&C, eligibility, countdown, claim CTA).
- `/b/[slug]/winners` winners wall (masked names, opt-in photos), `/winners` global feed.
- `/draws/[drawId]` live draw page: countdown → real-time reveal (Supabase Realtime subscription on draw status/results) with `LiveDrawReveal` + confetti; `/draws/[drawId]/verify` provably-fair verification page: shows commitment hashes, entropy, revealed seed, algorithm, and recomputes winners client-side with `verifyDrawProof` (pure function from engagement) with a "verified ✓" result; downloadable proof JSON.
- `/claim` public claim entry: three routes (scan QR using the browser camera via `BarcodeDetector` when available with a file-upload fallback; enter business + invoice number + amount + date; upload external invoice with CAPTCHA (`TurnstileWidget` renders the real widget when `TURNSTILE_SITE_KEY` set, else a mock checkbox)). Requires sign-in to submit (redirect back).
- `/pricing` plans comparison from billing-plans.
- `/sitemap.xml` and `/robots.txt` are the shell's; provide `listSitemapEntries` data hooks if missing.

## Tests

RTL: search suggestions debounce, filters URL sync, claim form validation, verification page recomputation. Playwright: home renders sections with seeded data; directory filter + storefront + product; claim by invoice number as a signed-in customer; draw verification page validates a seeded completed draw. Lighthouse budgets apply to `/`, `/businesses`, `/b/[slug]`: measure with `pnpm --filter @pravah/web lighthouse` after `build` and fix regressions you caused.
