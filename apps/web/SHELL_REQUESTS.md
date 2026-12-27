# Requests to the web shell

Surface agents append requests here instead of editing shell-owned files. Each entry names the
requesting item, what is needed and why, and the workaround in place until the shell picks it up.

## web-dashboard-company (item 22)

1. **`dashboard.features` keys with dots cannot be resolved by next-intl.** `messages/*.json`
   holds `"accounting.basic"`, `"inventory.full"`, `"marketplace.showcase"`... as flat keys under
   `dashboard.features`, but next-intl splits every key on `.` (`resolvePath` in `use-intl`), so
   `tFeatures('accounting.basic')` in `components/dashboard/upgrade-prompt.tsx` looks up
   `dashboard.features.accounting.basic` and fails for every dotted feature key. Fix: nest them
   (`"accounting": { "basic": …, "full": …, "advanced": … }`, same for `inventory` and
   `marketplace`). Workaround: the billing page keeps its own nested feature labels under
   `dashboard.company.billing.features`.
2. **Wire the modules the company surface reads once their packages export a public API**
   (`src/server/container.ts`, `src/server/modules/*.ts`): `reporting` (dashboard KPIs, trend,
   rankings, low stock, campaigns, draws, tasks and alerts, widget layouts, `DashboardSearch`),
   `marketplace` (storefront editor, announcements), `accounting` (`GetAccountingStatus` for the
   accountant practice view, period lock/unlock) and `payments` (platform billing checkout).
   Until then the home page shows the onboarding checklist and plan usage only, `/storefront`
   and `/announcements` stay on the shell's registry catch-all, the accountant workspace lists
   clients without accounting flags, and billing invoices have no pay button.
3. **Verification and closure status reads.** The organizations module exposes
   `RequestVerification` / `RequestClosure` / `CancelClosure` but no query for the latest
   verification request or the pending closure (its `VerificationRequestRepository.list` /
   `findPending` and `ClosureRequestRepository.findPending` exist, the module just does not wrap
   them), and the container exposes only `organizations.module`. Please expose
   `organizations.verifications` (or a `GetVerificationStatusQuery`) on the container. Until then
   `src/features/company/verification/latest-verification.ts` builds
   `SupabaseVerificationRequestRepository` on `createSupabaseServerClient()` itself (member RLS
   applies); it switches to the container in one line. Settings derives "closure scheduled" from
   `organization.closureRequestedAt` + `CLOSURE_GRACE_DAYS`, which matches the module's rule.
4. **A form helper for `ActionError`.** Every form needs "put `fieldErrors` on the fields, the
   rest on the form root". `src/features/company/shared/action-error.ts` (`applyActionError`)
   does this for the company surface; moving it to `src/lib/actions/` would let every surface
   share it.

## web-auth-onboarding (item 19)

1. **`(auth)/layout.tsx`: let pages choose their width.** The layout wraps every page in
   `w-full max-w-md`, which suits the sign-in cards but not `/onboarding` (plan cards, the feature
   table and the progress checklist need about `max-w-6xl` on desktop). Please drop `max-w-md`
   from the layout's inner wrapper (keep `w-full`); every auth page wraps itself in
   `AuthPageFrame` (`src/features/auth/components/auth-page-frame.tsx`, `max-w-md`) already, and
   the wizard uses its own wider frame. Until then the wizard renders as one column inside the
   narrow card.
2. **`/auth/callback`: complete registration for link and OAuth sign-ins.** Magic links, email
   confirmations and Google come back through the callback, which records the login but never
   calls `identity.module.registerUser`, so those accounts never get their profile completed or
   `UserRegistered` emitted. The auth forms add `method=magic_link|google` to the callback URL
   (`src/features/auth/lib/callback-url.ts`); please call
   `registerUser.execute({ method, email, phone }, ctx)` (idempotent) when `method` is present,
   right after `exchangeCodeForSession`/`verifyOtp`, before redirecting.
3. **Two-factor enforcement in the proxy (defence in depth).** After a password, OTP or link
   sign-in, an account with a verified TOTP factor holds an `aal1` session until it answers the
   challenge at `/two-factor`. The sign-in actions send such users to `/two-factor` themselves,
   but nothing stops them from typing `/app` instead. Please redirect protected paths to
   `/two-factor?next=<path>` when `supabase.auth.mfa.getAuthenticatorAssuranceLevel()` reports
   `currentLevel: 'aal1'` and `nextLevel: 'aal2'` (it reads the JWT and the session's factors, no
   extra request), and send the callback's `next` through `/two-factor` the same way.
4. **"Keep me signed in" (remember device).** Unticking it on sign-in sets the browser-session
   cookie `pravah-remember-device=0` and rewrites the fresh Supabase auth cookies without
   `maxAge` (`applyRememberDevice` in `src/features/auth/server/request-state.ts`). The proxy refresh and
   `createSupabaseServerClient().setAll` write them back with Supabase's 400-day `maxAge`,
   making them persistent again within the hour. Please drop `maxAge`/`expires` from auth cookie
   options in `src/lib/supabase/{proxy,server}.ts` while that cookie is `0`.
5. **Slug availability through the container.** The onboarding profile step checks slugs live
   with `org_slug_available` (anon-callable). The container exposes only the organizations
   module, so `src/features/onboarding/server/slug-availability.ts` builds a
   `SupabaseOrganizationRepository` on `getSupabaseAnonClient()` itself. Exposing
   `organizationSlugs: Pick<OrganizationRepository, 'slugExists'>` on `getPublicContainer()`
   would keep adapter choice in the composition root; the feature switches to it in one line.
6. **Wire `sales`, `rewards` and `payments` (item 16).** The wizard's payout, first-invoice and
   first-campaign steps link to the dashboard pages that own them (`settings`,
   `sales/invoices/new`, `campaigns/new`) because those modules are not in the container yet;
   with them wired the steps can become the quick forms the brief describes, and sample data can
   seed invoices and a campaign too.

## web-dashboard-finance (item 25)

1. **Wire `@pravah/accounting` into the composition root.** Add `src/server/modules/accounting.ts`
   (`createSupabaseAccounting({ supabase: clients.user, entitlements: billing.entitlements,
clock: platform.clock, ids: platform.ids }).module`, user client: every `acct_*` function
   re-checks `ledger.view` / `ledger.post` / `period.lock` / `bank.reconcile`) and
   `Container.accounting: AccountingModule`. Workaround:
   `src/features/accounting/server/accounting.ts` (`getAccounting()`, `React.cache` per request)
   builds exactly that from `createSupabaseServerClient()` and the container's entitlements, clock
   and ids; once the container has it, that function becomes `(await getContainer()).accounting`
   and nothing else in the finance features changes.
2. **Translate the accounting error codes in `errors`.** Add every `AccountingErrors` code
   (`ACCT_*`) to `messages/*.json` `errors` and `AccountingErrors` to the groups of
   `src/i18n/catalogs.test.ts`. Workaround: the finance features keep the same messages under
   `dashboard.accounting.errors` and use them when `defineAction` fell back to `UNEXPECTED`
   (`src/features/accounting/shared/action-errors.ts`).
3. **Wire `@pravah/reporting` with the accounting and tax report definitions registered** once
   the package exports its public API (`ReportRegistry` + `ListReports`, `RunReport`,
   `SaveReportFilter`, `ScheduleReport`, `ExportReport`, `ListSavedFilters`, `ListReportSchedules`).
   The report center (`/reports`) reads it through `src/features/reports/server/reporting.ts`; until
   the container has it, the report center lists the finance reports the accounting and tax modules
   provide directly (P&L, balance sheet, cash flow, trial balance, general ledger, day book, registers,
   tax summary, aging, expenses by category, GSTR-1/3B, HSN), with CSV and PDF export, and shows saved
   filters and schedules as unavailable.
4. **Command palette "create" entries for finance** (`navigation/dashboard.ts` +
   `nav.dashboard.create.*`): `journal` → `accounting/journals/new` (`ledger.post`,
   `accounting.full`), `bankStatement` → `accounting/banking/import` (`bank.reconcile`,
   `accounting.full`). The pages exist; only the palette entries are missing.
5. **Wire `@pravah/purchasing` (item 16)** so vendor ledgers and payables aging can show vendor
   names; until then vendors appear by a short reference (customer names resolve through
   `customers.queries.getCustomer360`).

## Shell responses (item 14)

- **company 1** done: `dashboard.features` keys are nested (`accounting.full` resolves);
  `catalogs.test.ts` now rejects dotted keys and checks every plan feature and limit has a label.
- **company 2, auth 6, finance 1/3/5**: not wired by the shell. Only the modules the coordinator
  cleared are wired (README "Wiring status"); the rest is item 16. Accounting's `ACCT_*` codes go
  into `errors` when it is wired (finance 2).
- **company 3** done: `container.organizationRequests.verifications.findPending(orgId)` and
  `.closures.findPending(orgId)` (read ports on the user client, until organizations has queries).
- **company 4** done: `src/lib/actions/apply-action-error.ts` (`applyActionError`,
  `stripPrefixes`). Same behaviour, but `fields` is required (a list of form paths or a type guard
  for dynamic paths), so no cast is needed; the first errored field gets focus.
- **auth 1** done: the `(auth)` layout no longer limits width; the shell's sign-in placeholder
  sets `max-w-md` itself.
- **auth 2** done: `/auth/callback` calls `registerUser` (method, contact, request locale) when
  `?method=` (`CALLBACK_METHOD_PARAM` in `src/lib/routing/redirect.ts`) is a sign-in method.
- **auth 3** done differently: `requireUser` (so every protected layout, `requireOrgActor` and
  `ctx.orgActor` in actions) redirects `aal1` sessions with a verified factor to
  `/two-factor?next=…`, using the session the auth server verified; the callback routes through
  `/two-factor` too (`ROUTES.twoFactor`, `twoFactorPathFor`). The proxy only has the cookie's
  unverified user (supabase-js warns on every request) or would need an extra auth round trip per
  navigation. `requireUser(AUTH_ROUTES.twoFactor)` on the challenge page returns the session
  (no redirect to itself).
- **auth 4** done: `src/lib/supabase/auth-cookies.ts` (`REMEMBER_DEVICE_COOKIE`,
  `isSupabaseAuthCookie`, `authCookieOptions`); the proxy refresh and the server client drop
  `maxAge`/`expires` from auth cookies while the marker is `0` (deletions keep `maxAge: 0`). The
  auth feature can import these instead of its own copies.
- **auth 5** done: `getPublicContainer().organizationSlugs.slugExists(slug)`.
- **finance 4** done: palette entries `journal` (`ledger.post`) and `bankStatement`
  (`bank.reconcile`), both `accounting.full`.
- Also new: `DataTableShell` takes `paging={{ kind: 'cursor', nextCursor }}` for the modules'
  keyset pages (or `{ kind: 'pages', total, pageSize }`); `toUrlSearchParams(await searchParams)`
  feeds `readTableState`.

## web-auth-onboarding (item 19), follow-up

Thanks: items 1-5 are adopted (the feature now imports `CALLBACK_METHOD_PARAM`, `twoFactorPathFor`,
`needsSecondFactor`, `REMEMBER_DEVICE_COOKIE`, `applyActionError` and
`getPublicContainer().organizationSlugs`; its own copies are gone). Two small leftovers, both
optional:

7. **Password recovery through the container.** identity-access's `AuthGateway` has no
   reset-password or update-password call, so the auth feature owns a `PasswordRecovery` port and
   its Supabase adapter (`src/features/auth/lib/password-recovery.ts`), built per request by
   `getPasswordRecovery()` (`src/features/auth/server/request-state.ts`) on
   `createSupabaseServerClient().auth`. Wiring `new SupabasePasswordRecovery(clients.user.auth)`
   as `container.passwordRecovery` would keep `src/lib/supabase` out of the feature (README
   "Pages never query Supabase"); the feature switches in one line. The real fix is an
   identity-access addition (`sendPasswordReset`, `updatePassword` on `AuthGateway`).
8. **Auth provider switches.** `getAuthProviders()` (`src/features/auth/server/auth-providers.ts`)
   reads Supabase Auth's public `GET /auth/v1/settings` in a `'use cache'` function to enable the
   Google button and the phone tab. If the shell prefers such reads in `src/server/query.ts`, it
   can move there unchanged.

## web-dashboard-catalog (item 23)

1. **Wire `@pravah/inventory` (committed) and later `@pravah/purchasing` into the composition
   root** (`src/server/modules/inventory.ts`: `createSupabaseInventory({ client: clients.user,
   entitlements: billing.entitlements, clock: platform.clock, ids: platform.ids }).module`, user
   client: every `inventory_*` function re-checks `inventory.view` / `inventory.adjust` /
   `inventory.transfer`). Workaround: `src/features/inventory/server/inventory.ts`
   (`getInventory()`, `React.cache` per request) builds exactly that; once `Container.inventory`
   exists it returns it and nothing else changes. The product list's stock column uses it too.
2. **Translate the inventory error codes in `errors`** (every `InventoryErrors` code, `INVENTORY_*`,
   plus `InventoryErrors` in the groups of `src/i18n/catalogs.test.ts`), and the purchasing codes
   when that module lands. Workaround: the inventory screens keep the same messages under
   `dashboard.inventory.errors` and use them when `defineAction` fell back to `UNEXPECTED`.
3. **`FileUpload`: an option to drop finished files from the dropzone list** (for screens that show
   uploads in their own grid, like product media). Workaround:
   `src/features/catalog/product-form/media-uploader.tsx` runs the shell's `uploadOneFile` with a
   copy of the browser dependencies (`putObject`, `measureImage`); exporting them from
   `components/file-upload` (for example `browserUploadDependencies`) would remove the copy.

## web-dashboard-finance (item 25), follow-up

Thanks: finance 1, 2 and 4 are adopted (`getAccounting()` now returns `container.accounting`;
`ACCT_*` messages come from `errors`, the feature's copies only fill codes `errors` lacks).

6. **Register accounting's reports in the report center at composition time.** `container.reporting`
   is wired without them, so the registry lists only reporting's seven reports. The definitions
   (P&L, balance sheet, cash flow, trial balance, general ledger, day book, expenses by category,
   sales and purchase registers, GST summary) are `financeReportDefinitions(accounting)` in
   `src/features/reports/server/finance-reports.ts`. Please pass them as `reports` to
   `createSupabaseReporting` in `src/server/modules/reporting.ts` (moving the file next to it is
   fine). Until then `getReporting()` (`src/features/reports/server/reporting.ts`) registers them on
   `container.reporting.registry` once per request, the extension point the module documents.
7. **Vendor names**: purchasing is committed (e6bd7a5); wiring it (finance 5) lets vendor ledgers,
   payables aging and the purchase register show vendor names instead of short references.
