# @pravah/web

The Pravah web app: public site and storefronts, customer account, business dashboard, accountant
workspace and admin console. Next.js 16 (App Router, `cacheComponents`, Turbopack), React 19,
Tailwind 4, `@pravah/ui-web`, next-intl, Supabase.

Read `AGENTS.md` first: Next.js 16 differs from older versions (`src/proxy.ts` instead of
middleware, `params`/`searchParams` are Promises, `'use cache'`, `updateTag`/`refresh`). The guides
are in `node_modules/next/dist/docs/`.

## Commands

| Command                                                                | What it does                                                           |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `pnpm --filter @pravah/web dev`                                        | Dev server on http://localhost:3000 (needs the local Supabase stack).  |
| `bash scripts/with-lock.sh web-build pnpm --filter @pravah/web build`  | Production build (always under the lock: builds share `.next`).        |
| `pnpm --filter @pravah/web typecheck`                                  | `next typegen` (route types) then `tsc --noEmit`.                      |
| `pnpm --filter @pravah/web lint`                                       | ESLint, zero warnings.                                                 |
| `pnpm --filter @pravah/web test`                                       | Vitest (jsdom; PDF tests run in node).                                 |
| `bash scripts/with-lock.sh web-e2e pnpm --filter @pravah/web test:e2e` | Playwright against `next start` (builds first when there is no build). |
| `pnpm --filter @pravah/web bundle:check`                               | First-load JS per route against `bundle-budgets.json` (after a build). |
| `pnpm --filter @pravah/web lighthouse`                                 | Lighthouse CI on `/`, `/businesses` and a storefront (after a build).  |
| `pnpm --filter @pravah/web analyze`                                    | Turbopack bundle analysis (`next analyze --output`).                   |

Set up once: copy `.env.example` to `.env.local` (the local Supabase keys come from
`supabase status`) and run `pnpm --filter @pravah/web exec playwright install chromium`.

## How a request flows

```
browser ─▶ src/proxy.ts ─▶ layout.tsx / page.tsx / Server Action / Route Handler
             │                 │
             │                 ├─ src/server/actor.ts     who is acting (session, org, membership)
             │                 ├─ src/server/container.ts which adapter backs which module port
             │                 └─ module use case ─▶ Supabase (RLS re-checks every permission)
             ├─ refreshes the Supabase session cookies
             ├─ sends visitors of protected areas to /sign-in?next=…
             ├─ stores the negotiated locale in NEXT_LOCALE (no locale in URLs)
             └─ sets a per-request CSP nonce and a correlation id
```

- **Pages never query Supabase.** They call module use cases through the container, so permission
  checks, validation and events live in one place. `src/lib/supabase/*` is for the composition
  root, the proxy and the auth callback only.
- **Authorization is checked at every layer**: the proxy (convenience redirects), each layout
  (`requireUser`, `requireOrgActor`, `requirePlatformAdmin`), each use case (`ctx` permissions)
  and the database (RLS). The proxy does not run for prefetches or Route Handlers.
- **Everything renders per request.** The root layout sets `instant = false` and reads the nonce:
  a nonce-based CSP needs a fresh nonce per response, so no page is prerendered. Public data is
  still cached, inside `'use cache'` functions (`src/server/query.ts`).

## File map

```
messages/                 en-IN.json, hi-IN.json (namespaces below)
e2e/smoke.spec.ts         Playwright smoke test
scripts/bundle-check.ts   bundle budgets (pure rules in bundle-budget.ts)
src/
  proxy.ts                session refresh, route guards, locale cookie, CSP nonce
  env.ts, env-schema.ts   validated environment (t3-env + Zod)
  instrumentation.ts      onRequestError → logger (+ Sentry when SENTRY_DSN is set)
  app/
    layout.tsx            fonts, providers, theme script, metadata (dynamic root)
    error.tsx, global-error.tsx, not-found.tsx, robots.ts, sitemap.ts
    (public)/             public header/footer, home, /design playground, registry catch-all
    (auth)/               sign-in & co. (auth surface; the layout is the shell's)
    (customer)/account/   customer account shell
    (dashboard)/app/      org picker; [orgSlug]/ dashboard shell + registry catch-all
    (dashboard)/accountant/  accountant workspace shell
    (admin)/admin/        admin console shell (platform admins only, 404 otherwise)
    api/health, api/og, api/notifications, auth/callback   Route Handlers
  components/             shell UI and shared components (see "Shared components")
  features/<surface>/     surface code (owned by the surface items)
  i18n/                   locale config, negotiation, request config, errors, formatting
  lib/                    framework helpers safe on both sides (actions, routing, supabase, query)
  navigation/             every navigable destination, typed against the message catalog
  server/
    container.ts          composition root; modules/<module>.ts wires one module each
    actor.ts, session.ts  who is acting
    action.ts             defineAction (core in action-core.ts)
    query.ts              cached public reads, tenantQuery/userQuery
    cache-tags.ts         refreshTags/expireTags
    actions/              shell Server Actions (locale, sign-out, notifications, branch, files)
    pdf/                  invoice and report PDF renderers
    observability/        logger, error reporter, Sentry adapter
    security/             CSP, static headers, request headers
```

## Composition root and wiring status

`getContainer()` (`src/server/container.ts`) builds every wired module once per request
(`React.cache`) around three Supabase clients (`src/lib/supabase/server.ts`):

- **user** (`createSupabaseServerClient`): the signed-in user's cookie session; RLS applies. The
  default for everything done on a user's behalf.
- **service** (`getSupabaseServiceClient`): bypasses RLS. Only for what a module declares
  worker-only or must not let a user choose (listed per module below). Server-only.
- **anon** (`getSupabaseAnonClient`): no session; for `getPublicContainer()`, which public
  `'use cache'` functions use (they cannot read cookies).

`createContainer(clients, platform, messaging)` is pure, so tests can pass fakes. `getPlatform()`
supplies `systemClock`, `CryptoIdGenerator`, `CryptoRandomnessSource` and the logger (console
JSON lines, forwarding errors to Sentry when `SENTRY_DSN` is set). Each module is wired in one
small file, `src/server/modules/<module>.ts`.

| Module             | Status  | Clients and adapters                                                                                                                                                                                                                        |
| ------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| identity-access    | wired   | user: auth gateway (`verifySessionWithServer`), profiles, sessions, export jobs. service: `authAdmin` (finalising account deletions). Data export files: worker only. `container.identity.{module,auth}`.                                   |
| organizations      | wired   | user (public: anon). `org_*` SQL functions append their own outbox events. Also `container.organizationRequests` (pending verification/closure lookups) and `getPublicContainer().organizationSlugs` (live slug check).                     |
| billing-plans      | wired   | user (public: anon). Its `EntitlementService` feeds organizations, catalog and the plan badge/upgrade prompt.                                                                                                                               |
| notifications      | wired   | user. Push: `PUSH_PROVIDER` `mock` or `expo` (`EXPO_ACCESS_TOKEN`); email, SMS, WhatsApp: mock senders (created per request).                                                                                                               |
| audit              | wired   | user (RLS: `audit.view`).                                                                                                                                                                                                                   |
| files              | wired   | storage: service (signed upload URLs, transforms); rows: user (public: anon, `files_public_ref`).                                                                                                                                           |
| catalog            | wired   | user; product images resolve through files (ready files of the same organization).                                                                                                                                                          |
| customers          | wired   | user; service for the two writes a user must not choose (link-code hash, invoice-QR link). Link codes go out through the mock sender.                                                                                                       |
| tax                | wired   | user; Asia/Kolkata.                                                                                                                                                                                                                         |
| accounting         | pending | Committed; wiring is item 16. The finance surface builds it meanwhile in `src/features/accounting/server/accounting.ts` (same deps), which becomes `(await getContainer()).accounting` once wired; add the `ACCT_*` codes to `errors` then. |
| inventory          | pending |                                                                                                                                                                                                                                             |
| sales              | pending | Unblocks the invoice PDF route (below).                                                                                                                                                                                                     |
| purchasing         | pending |                                                                                                                                                                                                                                             |
| marketplace        | pending | Unblocks storefront/announcement pages and sitemap entries for storefronts and campaigns.                                                                                                                                                   |
| reporting          | pending | Unblocks dashboard search in the command palette.                                                                                                                                                                                           |
| platform-admin     | pending | Unblocks impersonation.                                                                                                                                                                                                                     |
| payments           | pending | Unblocks the Razorpay webhook and payment adapter selection (`PAYMENT_PROVIDER`).                                                                                                                                                           |
| rewards            | pending | Unblocks the captcha adapter (`mock` or `turnstile`).                                                                                                                                                                                       |
| reviews            | pending |                                                                                                                                                                                                                                             |
| orders-fulfillment | pending |                                                                                                                                                                                                                                             |
| engagement         | pending |                                                                                                                                                                                                                                             |

To wire a module: add `src/server/modules/<module>.ts` exporting `wire<Module>(clients, platform,
…)` that calls the package's `createSupabase<Module>(…)` (never its `/testing` entry), add the field
to `Container` (and `PublicContainer` if visitors need it), add its error codes to
`messages/*.json` `errors` and its error group to `src/i18n/catalogs.test.ts`, and update this
table.

Shell features waiting for a pending module (everything else they need is built):

| Feature                | Needs                                       | What remains                                                                                                                                                                                              |
| ---------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Command palette search | reporting `DashboardSearch`                 | A Server Action calling it, passed to `createSearchProvider` (`components/command-palette/search-provider.ts`) in `components/dashboard/dashboard-shell.tsx`. Navigation and create actions work already. |
| Impersonation          | platform-admin `ValidateImpersonationToken` | Read the token in `src/server/actor.ts` (`resolveActor`), add the "acting as" banner to the shells.                                                                                                       |
| Razorpay webhook       | payments `HandleWebhook`, payment adapters  | `app/api/webhooks/razorpay/route.ts` (raw body → `HandleWebhook`; the Edge Function is primary) and the `mock`/`razorpay` adapter choice in the container (env is validated already).                     |
| Invoice PDF route      | sales invoice view                          | `app/api/invoices/[id]/pdf/route.ts`: `requireOrgActor` + `invoice.view`, map the sales DTO to `InvoicePdfModel`, return `renderInvoicePdf(…)` (see "PDF generation").                                    |
| Captcha                | rewards `CaptchaVerifier`                   | Adapter choice `mock`/`turnstile` (`TURNSTILE_*` is validated already).                                                                                                                                   |
| Storefront sitemap     | marketplace                                 | Add public storefront and campaign URLs to `app/sitemap.ts`.                                                                                                                                              |

## Patterns

### A public cached page

Public data goes through `'use cache'` functions in `src/server/query.ts`, on the anon-only public
container, tagged so writes can invalidate them. Pages stay thin:

```tsx
// src/app/(public)/b/[slug]/page.tsx
import { notFound } from 'next/navigation';
import { getPublicBusinessProfile } from '@/server/query';

export default async function StorefrontPage({ params }: PageProps<'/b/[slug]'>) {
  const { slug } = await params;
  const profile = await getPublicBusinessProfile(slug); // cached: storefront:<slug>, org:<id>
  if (!profile) notFound();
  return <StorefrontHeader profile={profile} />;
}
```

A new cached read follows the shape of `getPublicBusinessProfile` in `src/server/query.ts`:

```ts
export async function getPublicBusinessProfile(slug: string): Promise<PublicProfileDto | null> {
  'use cache';
  cacheLife('minutes');
  cacheTag(cacheTags.storefront(slug));
  const result = await getPublicContainer().organizations.queries.getPublicProfile.execute({
    slug,
  });
  if (result.ok) {
    cacheTag(cacheTags.org(result.value.id)); // tags can depend on the data
    return result.value;
  }
  if (NOT_FOUND_CODES.has(result.error.code)) return null;
  throw new QueryFailedError(result.error.code); // rendered by the nearest error.tsx
}
```

Rules: never read `cookies()`/`headers()` or the request container inside `'use cache'`; tag with
the entity that invalidates the entry (`src/lib/cache-tags.ts` lists the conventions); after a
write, call `refreshTags(...)` in the Server Action (the author sees the change at once) or
`expireTags(...)` elsewhere (stale-while-revalidate). Public images: `getPublicFileUrl(fileId,
transform)`.

### A tenant page

Organization data is read per request through the member's RLS session. `tenantQuery` resolves the
actor (404 for non-members), runs the use case and maps errors: `UNAUTHENTICATED` → sign-in,
`FORBIDDEN`/not found → 404, anything else → the nearest `error.tsx`.

```tsx
// src/app/(dashboard)/app/[orgSlug]/customers/page.tsx
import { getTranslations } from 'next-intl/server';
import { DataTableShell } from '@/components/data-table/data-table-shell';
import { readTableState, toUrlSearchParams } from '@/components/data-table/url-state';
import { PageShell } from '@/components/page-shell';
import { tenantQuery } from '@/server/query';

export default async function CustomersPage({
  params,
  searchParams,
}: PageProps<'/app/[orgSlug]/customers'>) {
  const [{ orgSlug }, query, t] = await Promise.all([
    params,
    searchParams,
    getTranslations('dashboard.customers'),
  ]);
  const table = readTableState(toUrlSearchParams(query), ['segment']);
  const page = await tenantQuery(orgSlug, ({ container, ctx }) =>
    container.customers.queries.listCustomers.execute(
      { search: table.q || undefined, cursor: table.cursor ?? undefined, limit: 25 },
      ctx,
    ),
  );
  return (
    <PageShell title={t('title')} actions={<NewCustomerButton orgSlug={orgSlug} />}>
      <DataTableShell
        paging={{ kind: 'cursor', nextCursor: page.nextCursor }}
        filterKeys={['segment']}
      >
        <CustomersTable rows={page.items} />
      </DataTableShell>
    </PageShell>
  );
}
```

Module lists are keyset-paginated (`Page<T>`: `items`, `nextCursor`), so `DataTableShell` takes
`paging={{ kind: 'cursor', nextCursor }}` and puts the cursor in the URL (Back returns to the
previous page); lists with an exact count use `{ kind: 'pages', total, pageSize }`. Search and
filters live in the URL too (`readTableState`), so a filtered list can be shared.

- The dashboard layout already called `requireOrgActor(orgSlug)`; calling it again is free
  (`React.cache`) and keeps the page safe on its own.
- `requireOrgActor(orgSlug)` gives `{ ctx, organization, membership, session }`; use
  `hasPermission(actor.ctx, 'invoice.create')` to hide actions, and render `UpgradePrompt` with
  `{ kind: 'feature', feature }` or `{ kind: 'limit', limit }` when the plan blocks something.
- Personal data (account pages) uses `userQuery(returnTo, …)` the same way.
- Loading UI: each area has a `loading.tsx` skeleton; add a `<Suspense>` with a skeleton around
  slow sections instead of making the whole page wait.

### A server action

Server Actions are public endpoints. `defineAction(schema, handler, { name })` validates the input
with Zod, gives the handler the actor and container, and returns `ActionResult<T>`:
`{ ok: true, data }` or `{ ok: false, error: { code, message, fieldErrors } }` with messages already
translated (`errors` namespace; field messages under their path, `''` for form-level ones).
Domain errors become translated codes, unexpected exceptions become `UNEXPECTED` (and are
reported); `redirect()`/`notFound()` pass through.

```ts
// src/features/customers/server/actions.ts
'use server';

import { z } from 'zod';
import { defineAction } from '@/server/action';
import { cacheTags, refreshTags } from '@/server/cache-tags';

export const createCustomer = defineAction(
  z.object({
    orgSlug: z.string().min(1).max(60),
    displayName: z.string().trim().min(1).max(120),
    phone: z.string().max(32).nullable(),
  }),
  async ({ orgSlug, ...input }, { orgActor, container }) => {
    const [actor, { customers }] = await Promise.all([orgActor(orgSlug), container()]);
    const created = await customers.useCases.createCustomer.execute(input, actor.ctx);
    if (created.ok) refreshTags(cacheTags.org(actor.organization.id));
    return created; // Result<…, DomainError>: codes are translated through `errors`
  },
  { name: 'createCustomer' },
);
```

On the client, put a failed result on the form with `applyActionError`
(`src/lib/actions/apply-action-error.ts`): field messages on their fields (the first one focused),
everything else on `root`.

```tsx
const onSubmit = form.handleSubmit(async (values) => {
  const result = await createCustomer({ orgSlug, ...values });
  if (!result.ok) {
    applyActionError(form.setError, result.error, {
      fields: ['displayName', 'phone'], // or a type guard for dynamic paths (`lines.3.price`)
      // mapPath: stripPrefixes('profile.'), when server paths carry a prefix
    });
    return;
  }
  toast.success(t('created'));
});
```

Client-side Zod messages are message keys (`FIELD_REQUIRED`, `FIELD_TOO_LONG`... in `errors`);
`fieldErrorKey` in `src/i18n/errors.ts` maps Zod issues to them.

### A client mutation with optimistic UI

For data a Client Component owns (TanStack Query), update the cache first, call the Server Action,
roll back on failure. `components/notifications/notification-bell.tsx` is the reference:

```tsx
const queryClient = useQueryClient();
const markRead = useMutation({
  mutationFn: async (ids: readonly string[]) => {
    const result = await markNotificationsRead({ ids: [...ids] });
    if (!result.ok) throw new Error(result.error.message); // already translated
  },
  onMutate: async (ids) => {
    await queryClient.cancelQueries({ queryKey: INBOX_QUERY_KEY });
    const previous = queryClient.getQueryData<InboxSnapshot>(INBOX_QUERY_KEY);
    if (previous) queryClient.setQueryData(INBOX_QUERY_KEY, markReadInSnapshot(previous, ids));
    return { previous };
  },
  onError: (error, _ids, context) => {
    if (context?.previous) queryClient.setQueryData(INBOX_QUERY_KEY, context.previous);
    toast.error(error.message);
  },
  onSettled: () => queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY }),
});
```

TanStack Query is mounted by the signed-in area layouts (`QueryProvider` in
`components/providers/query-provider.tsx`); a public page that needs it wraps its subtree in
`<QueryProvider>`. Prefetch on the server and hydrate so the first render has data:

```tsx
const client = getServerQueryClient();
await client.prefetchQuery({
  queryKey: INBOX_QUERY_KEY,
  queryFn: async () => {
    const inbox = await loadInbox(container, actor.ctx);
    if (!inbox.ok) throw new Error(inbox.error.code);
    return inbox.value;
  },
});
return (
  <HydrateQueries client={client}>
    <NotificationBell organizationSlugs={slugs} />
  </HydrateQueries>
);
```

For server-rendered data without a client cache, use React's `useOptimistic` and let the action
call `refresh()` (`components/dashboard/branch-switcher.tsx`).

### Adding a message key

1. Add the key to **both** `messages/en-IN.json` and `messages/hi-IN.json` under your namespace
   (real Hindi in Devanagari; keep ICU placeholders identical). Prefer small edits over rewriting
   the file: other items edit the catalogs at the same time.
2. Keys never contain dots (next-intl reads a dot as nesting): nest instead
   (`dashboard.features.accounting.full`).
3. Use it: `getTranslations('ns')` in Server Components, `useTranslations('ns')` in Client
   Components. Keys are typed (`src/i18n/global.d.ts`), so a missing key is a compile error.
4. `src/i18n/catalogs.test.ts` checks both catalogs have the same keys and placeholders, that Hindi
   is translated, that keys have no dots, that every plan feature/limit has a label and that every
   wired module's error code is in `errors`.

Namespaces: `common` (actions, states, a11y, pdf labels), `nav` (every navigation label),
`errors` (error codes and `FIELD_*`), `auth`, `onboarding`, `public`, `customer`, `dashboard`
(`dashboard.<surface>` per surface), `admin`.

Formatting: `src/i18n/format.ts` (`formatDate`, `formatDateTime`, `formatRelative`,
`formatNumber` with Indian grouping) or next-intl's `useFormatter`; Asia/Kolkata by default.
Money always through kernel `Money` (`<MoneyText value={money} />`).

### Adding a route to the sidebar or the command palette

Every destination is declared once in `src/navigation/` and typed against the catalog:

```ts
// src/navigation/dashboard.ts, inside the right DASHBOARD_NAV group
{
  key: 'suppliers',                // label: nav.dashboard.items.suppliers (required by the type)
  segment: 'purchasing/suppliers', // /app/<orgSlug>/purchasing/suppliers
  icon: Truck,
  permission: 'vendor.manage',     // hidden without it (RLS checks again)
  feature: 'inventory.full',       // shown locked with an upgrade prompt outside the plan
  keywords: ['vendor'],            // extra palette search terms
},
```

Then add `nav.dashboard.items.suppliers` to both catalogs. The sidebar, the command palette
("Go to"), breadcrumbs and the registry catch-all (`[...section]/page.tsx`, which shows "coming in
this build", the upgrade prompt or a 404 until the real page exists) all read this list. "Create"
entries go in `DASHBOARD_CREATE_ACTIONS` (`nav.dashboard.create.<key>`). Other areas:
`ACCOUNT_NAV`, `ACCOUNTANT_NAV`, `ADMIN_NAV`, `PUBLIC_NAV`, `FOOTER_NAV` in `areas.ts`. Public pages
that should be indexed go in `SITEMAP_ROUTES` (`navigation/sitemap.ts`).

### PDF generation

`src/server/pdf/` renders PDFs with `pdf-lib`, as pure functions over typed view models (tested in
`*.test.ts`). Labels come from `common.pdf.*`; money and dates arrive formatted or as `MoneyJson`.

```ts
// app/api/invoices/[id]/pdf/route.ts (waits for sales)
const t = await getTranslations('common.pdf.invoice');
const pdf = await renderInvoicePdf(model, {
  labels: {
    invoiceNumber: t('invoiceNumber'),
    /* …every key of common.pdf.invoice… */ pageOf: (page, pages) => t('pageOf', { page, pages }),
  },
  generatedAt: container.platform.clock.now(),
  timeZone: 'Asia/Kolkata',
});
return new Response(pdf, {
  headers: {
    'content-type': 'application/pdf',
    'content-disposition': `inline; filename="${number}.pdf"`,
  },
});
```

- `renderInvoicePdf`: A4, brand-coloured header with the logo (PNG/JPEG bytes), parties with
  GSTIN/PAN, line table (repeats its header across pages), GST breakup (CGST/SGST/IGST/cess),
  totals, amount in words (`amountInWordsEnglish` from `@pravah/tax`), the signed QR, UPI/bank
  details, notes, terms and "Page x of y".
- `renderReportPdf`: any report-center table (columns with weights and alignment, totals row,
  portrait or landscape).
- Fonts: the standard Helvetica fonts (no `@pdf-lib/fontkit`, no TTF in `public/fonts`), so text
  passes through `toPdfSafeText`: `₹` becomes `Rs.` and characters outside WinAnsi (Devanagari)
  become `?`. Render PDFs with the en-IN labels until a Unicode font is added.

### Tests

- **Unit** (Vitest, `src/**/*.test.ts(x)`, `scripts/**/*.test.ts`): test pure logic next to it
  (`action-core.test.ts`, `navigation/access.test.ts`, `i18n/*.test.ts`, the PDF tests). Server
  code that needs Next.js is split into a framework-free core plus a thin runtime (see
  `action-core.ts` / `action.ts`). Components: Testing Library with `@testing-library/jest-dom`
  matchers; wrap them in `NextIntlClientProvider` with the en-IN catalog. PDF tests start with
  `// @vitest-environment node`.
- **End-to-end** (Playwright, `e2e/`): `smoke.spec.ts` covers the home page, the design
  playground, sign-in, the protected-area redirect, security headers and the CSP nonce, console
  errors, locale negotiation and `/api/health`. Specs needing data create it through the app (or
  seeded users) and never depend on run order.
- **Budgets**: `bundle:check` after a build (200 kB gzip first-load JS for public routes, 350 kB for
  dashboard areas; `/design` is an internal QA page with its own budget) and `lighthouse`
  (performance, accessibility, best practices and SEO ≥ 0.95 on mobile, LCP < 2.5 s, CLS < 0.1).

## Conventions and decisions

**Importing ui-web.** Import components by subpath: `@pravah/ui-web/components/button`,
`@pravah/ui-web/layout/app-shell`, `@pravah/ui-web/motion/provider`. The package barrel also
evaluates the playground catalog, which breaks Server Components; `src/lib/cn.ts` and
`src/lib/keyboard.ts` mirror the two ui-web helpers that have no subpath export.

**Security headers.** `next.config.ts` sends HSTS, `nosniff`, `Referrer-Policy`,
`X-Frame-Options: SAMEORIGIN`, `Permissions-Policy` and COOP on every response; the proxy adds the
CSP (`src/server/security/csp.ts`): `script-src 'self' 'nonce-…' 'strict-dynamic'` plus Razorpay,
Turnstile and Vercel; `frame-src` Razorpay and Turnstile; `connect-src` Supabase (+ realtime),
Sentry; `object-src 'none'`. Next.js stamps the nonce on its scripts; read it with `getNonce()`
for your own inline `<script>`. Never add `'unsafe-inline'` to `script-src`.

**Sessions and two-factor.** The proxy refreshes the session with `getClaims()`. `getSession()`
confirms it with the auth server. `requireUser` (and so `requireSignedInActor`,
`requireOrgActor`, `requirePlatformAdmin`) sends a session that still owes its second factor
(`aal1` with a verified factor) to `/two-factor?next=…`; the challenge page passes its own path
and gets the session. `/auth/callback` completes registration when the link carries
`?method=<SignInMethod>` (`CALLBACK_METHOD_PARAM`) and continues through `/two-factor` when
needed. "Keep me signed in" unticked: the sign-in form sets `pravah-remember-device=0`
(`src/lib/supabase/auth-cookies.ts`) and every write of the auth cookies drops their expiry.

**Branch selection.** The dashboard's branch switcher stores the branch per organization in an
httpOnly cookie; read it with `getSelectedBranchId(organizationId, allowedBranchIds)`
(`src/server/branch-selection.ts`, null = all branches) and pass it to use cases that filter by
branch.

**Uploads.** `<FileUpload>` runs the files module's three steps (`requestUpload` → PUT to the signed
URL → `finalizeUpload`) and returns file ids; store ids, render with `getPublicFileUrl` (public)
or the files module's `getFileUrl` (private, signed).

**Environment.** `src/env.ts` validates every variable of `.env.example` at startup (build and
server) and fails with the list of problems. Provider switches: `PAYMENT_PROVIDER`
(`mock`|`razorpay`, which requires the four `RAZORPAY_*` keys), `PUSH_PROVIDER` (`mock`|`expo`),
`EMAIL_PROVIDER`/`SMS_PROVIDER`/`WHATSAPP_PROVIDER` (`mock`), `ANALYTICS_PROVIDER`
(`mock`|`vercel`), `SENTRY_DSN` (error reporting is a no-op without it). Client code may read only
`NEXT_PUBLIC_*`.

**First-load JavaScript.** Whatever the root layout renders ships with every page, public ones
included (200 kB gzip budget). So `AppProviders` holds only theme, Motion (`LazyMotion` with
its features loaded after hydration, `src/lib/motion-features.ts`), tooltips and a lazily
loaded toaster; components on every page show errors with `showErrorToast`
(`src/lib/toast-on-demand.ts`), which loads sonner on first use; `global-error.tsx` loads its
copy on demand. Check with `bundle:check` after a build.

**Errors and logs.** Each area has an `error.tsx` (retry + digest); `global-error.tsx` covers the
root layout. Server errors go through `getPlatform().logger` (JSON lines with the correlation id);
`instrumentation.ts` reports render errors. Do not `console.log` in app code.

## Shared components

| Component                            | Where                                     | Notes                                                          |
| ------------------------------------ | ----------------------------------------- | -------------------------------------------------------------- |
| `PageShell`                          | `components/page-shell.tsx`               | Title, description, breadcrumbs, actions, toolbar.             |
| `DataTableShell`, `useTableUrl`      | `components/data-table/`                  | URL-synced search, filters and pagination (`readTableState`).  |
| `EmptyPageState`, `RouteError`       | `components/states/`                      | Empty and error states for pages and `error.tsx`.              |
| `ConfirmDialog`                      | `components/confirm-dialog.tsx`           | Destructive confirmations (pending state, translated buttons). |
| `MoneyText`                          | `components/money-text.tsx`               | Formats kernel `Money` for the current locale.                 |
| `QrCode`                             | `components/qr-code.tsx`                  | Server-rendered QR (data URL) with label and caption.          |
| `FileUpload`                         | `components/file-upload/`                 | Drag and drop, type/size checks, progress, files module flow.  |
| `UpgradePrompt`, `UpgradePromptCard` | `components/dashboard/upgrade-prompt.tsx` | `GetUpgradePrompt` for a feature or limit; links to billing.   |
| `PlanBadge`                          | `components/dashboard/plan-badge.tsx`     | Current plan in the dashboard header.                          |
| `OrgSwitcher`, `BranchSwitcher`      | `components/dashboard/`                   | Dashboard header switchers.                                    |
| `NotificationBell`                   | `components/notifications/`               | Unread badge, inbox sheet, optimistic mark-read.               |
| Command palette                      | `components/command-palette/`             | Go to, create, theme; pluggable search provider; `mod+k`.      |
| Keyboard shortcuts                   | `components/shell/keyboard-shortcuts.tsx` | `?` opens the help dialog.                                     |

## Known limitations

- No page is statically prerendered (nonce CSP); public data is cached at the data layer instead.
- Next.js 16 with Turbopack writes no `app-build-manifest.json`; `bundle-check.ts` reads the
  per-route client reference manifests instead. `@next/bundle-analyzer` does nothing under
  Turbopack; `analyze` uses `next analyze`.
- PDFs cannot draw Devanagari (standard fonts only).
- Public pages are over the 200 kB budget: `/` measured 233 kB gzip first-load JS. Next.js and
  React alone are about 133 kB; Radix (menus with their popper, the mobile sheet) and next-intl's
  client are the largest parts of the rest. Dashboard areas are within 350 kB (`/app/[orgSlug]`:
  290 kB).
- An unknown URL under a route group with a `loading.tsx` streams, so it renders the not-found UI
  with status 200 and a `noindex` robots tag (Next.js streaming behaviour).
