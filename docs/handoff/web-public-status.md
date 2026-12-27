# web-public (item 20) status

Snapshot while in progress. Nothing committed. Owner files: `apps/web/src/features/public/**`, `apps/web/src/app/(public)/**` (not `design`, `layout.tsx`), `public` namespace in `apps/web/messages/*`, `apps/web/e2e/public.spec.ts`.

## Done
- `features/public/model/`: view models (`types.ts`), `Loaded` source state (`loaded.ts`), paths, URL-synced directory/search filters, contact links (tel/wa.me/maps/geo), price/rating math, hours, SVG map clustering, pricing table, claim schemas (3 routes), SEO metadata, cart reducer, draw-proof schema, localized names. All unit-tested.
- `features/public/data/`: ports per module (`ports.ts`), `not-connected.ts` adapters, `reads.ts` (THE wiring seam), cached page reads `queries.ts` (`'use cache'` + tags), `personal.ts` (signed-in bits), `plans.ts` (billing-plans, wired), `profile.ts` (organizations public profile, wired, tested), `images.ts` (files, wired).
- Components: business card, offer card, badges, rating stars, countdown, winner ticker (marquee + pause), page section/rail, public image (blur), JSON-LD, not-connected state; search box + `useSuggestions` (debounce/abort/cache).
- Routes: `/pricing`, `/businesses` (+ `results` JSON route, virtualised infinite list, SVG map), `/search` (+ `suggest` route), `/c/[categoryKey]`, `/b/[slug]` (profile from organizations + marketplace showcase, theme presets via `<style href precedence>` from tokens, follow, share, contact, hours, map card, reviews + write dialog). Server actions `features/public/server/actions.ts` over `data/writes.ts` (not-connected seam).
- Messages: `public.*` en+hi merged (466 leaves); catalogs test passes. No CSS modules (Tailwind loader + `as: '*.css'` risk).

## Left
1. RTL tests left: claim form validation, verification recomputation (needs `@pravah/engagement` exporting `verifyDrawDetailed`). Done: suggestions debounce, filters URL sync.
2. Feature UI left: home sections + hero (parallax) + nearby, product (gallery, variants, cart drawer), offer detail, winners, live draw (+ `/draws/[id]/status`), verify page, claim (QR/BarcodeDetector, invoice form, upload + Turnstile/mock).
3. Routes under `(public)/**`, loading/error/not-found, `opengraph-image`; replace home page only after the shell is finished; then delete the `[...segments]` catch-all.
4. `e2e/public.spec.ts` (needs seed item 18), SHELL_REQUESTS entry (sitemap routes + `loadSitemapEntries`, marketplace in public container).
5. Wire modules in `data/reads.ts` + `data/personal.ts` when marketplace/reviews/engagement/rewards export public APIs.

## Checks now
- `pnpm --filter @pravah/web exec vitest run src/features/public`: pass (16 files, 100 tests).
- `tsc` filtered to my paths: clean; `eslint src/features/public src/app/(public)/...`: clean. Full web checks not run (other surfaces mid-edit).

## Next steps
Continue with item 2 above, page by page; merge new `public.*` keys with the scratch merge approach (re-read catalog, deep-merge under `public` only).
