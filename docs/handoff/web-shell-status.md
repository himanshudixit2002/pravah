# Web shell (item 14) status

Nothing committed; all work is in `apps/web` (plus this file). Every deliverable of `docs/briefs/web-shell.md` is built.

## Done
- Config, env (t3-env), proxy (session refresh, guards, locale cookie, CSP nonce), Supabase clients, session/actor, composition root (identity-access, organizations, billing-plans, notifications, audit, files, catalog, tax, customers), `defineAction`, query/cache helpers, next-intl en-IN/hi-IN, root UI, all area shells, `/design`, shared components, invoice/report PDF renderers, route handlers (health, og, auth/callback, notifications, sitemap, robots), instrumentation.
- `vitest.config.ts`, 22 shell test files (121 tests), `playwright.config.ts` + `e2e/smoke.spec.ts` (9 tests), `lighthouserc.cjs`, `bundle-budgets.json` + `scripts/bundle-check.ts` (+ test), `README.md` (patterns, Wiring status table).
- `SHELL_REQUESTS.md` handled; answers appended under "Shell responses (item 14)" (nested feature keys, `applyActionError` in `src/lib/actions`, 2FA in `requireUser` + callback, `registerUser` in callback, remember-device cookies, `organizationSlugs`/`organizationRequests`, finance palette entries, cursor paging in `DataTableShell`).
- Bundle work: `/` first-load 286 -> 233 kB gzip (lazy Motion features, lazy toaster, `QueryProvider` only in signed-in layouts, lazy global-error copy). Still over the 200 kB public budget (Next+React ~133 kB); dashboard 290 kB is within 350 kB.

## Check results (18:20 IST)
- Shell-owned files: tsc 0 errors, ESLint clean, 22 files / 121 tests pass. `requireUser` never redirects the `/two-factor` page to itself (the auth page calls `requireUser('/two-factor')`).
- `status.sh web`: typecheck=FAIL lint=FAIL test=FAIL build=FAIL, caused only by the surface agents' in-progress files (`src/features/{catalog,accounting,company,team,settings}` and their routes: missing message keys, a client component importing server code in `features/team`). A later full `vitest run` passed (63 files, 378 tests).
- Smoke e2e: 9/9 pass on a build made with `next build --experimental-build-mode=compile|generate --debug-build-paths 'app/**,!app/(dashboard)/app/[orgSlug]/{team,billing,settings}/**'` (skips type checking and the WIP routes).

## Left / next steps
1. When the surface agents' code typechecks: `bash scripts/with-lock.sh web-build bash scripts/status.sh web` (expect all pass), then `bash scripts/with-lock.sh web-e2e pnpm --filter @pravah/web test:e2e`.
2. Re-check `apps/web/SHELL_REQUESTS.md` for new requests (a public/marketplace surface started in `src/features/public`).
3. Delete this file; final report via SubagentHandback (deviations: ui-web subpath imports, `instant = false`, no app-build-manifest under Turbopack, standard PDF fonts, 2FA enforced in `requireUser` not the proxy, public bundle over budget).
