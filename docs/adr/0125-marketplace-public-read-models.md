# ADR-0125: Anonymous marketplace reads go through public read models with column grants

Status: Accepted · Date: 2026-10-26 · Area: marketplace (affects web public pages, mobile customer mode, reviews, orders-fulfillment)

## Context

The public marketplace (home, directory, search, storefronts, product and offer pages, winners) is
read by anonymous visitors. The facts it shows belong to other contexts whose tables are tenant
tables under member-only RLS: organizations and branches, catalog products, rewards campaigns,
engagement winners, reviews. ADR-0006 and the wave-1 lessons forbid anonymous reads of tenant tables.
Supabase's default privileges also grant `anon` every privilege on new tables and functions, and the
standard audit columns (`created_by`, `updated_by`) would expose the user ids of staff to anyone if a
public table were readable with `select *`.

## Decision

1. **Dedicated public read models.** marketplace keeps five public tables, maintained only by
   security-definer functions and worker writes: `business_directory` (one row per business, rebuilt by
   `app.marketplace_rebuild` from organizations, branches, the storefront and the derived tables),
   `public_products` (copies of published products: no costs, SKUs, stock or tax internals),
   `live_offers`, `winner_ticker` (masked names only) and `business_ratings`.
2. **Listing rule.** A business is listed while its organization is `active`, not deleted, and its
   storefront (if any) is published. RLS on every public table serves rows of listed businesses to
   anyone, plus the business's own members and platform admins (`app.marketplace_visible`).
3. **Column grants.** `anon` and `authenticated` hold no table-level privilege on any marketplace
   table; the public tables grant `select` on an explicit column list that leaves out the audit user
   columns, so `select *` fails and adapters always name their columns. Members get exactly the table
   privileges their policies cover (storefront and announcement drafts, own follows and searches).
4. **Definer functions for composite reads.** The storefront page, product page, directory, search,
   suggestions, category counts, public announcements and sitemap are `security definer` functions that
   return public fields only and refuse unlisted businesses. Storefront settings, announcements,
   follows, recent searches, the targeted-message log, the search index and product rating snapshots
   are never readable anonymously; pgTAP proves the full grant matrix against Supabase's default privileges.
5. **Freshness.** Consumed events rebuild rows (organization, verification, suspension, branch,
   subscription, catalog, rewards, engagement, reviews); company profile and branch edits raise no
   event, so the scheduled `refreshStaleListings` job (`marketplace_refresh_stale`, service role)
   rebuilds rows whose sources changed after their `refreshed_at`, and members can refresh their own
   listing on demand.

## Alternatives

- Security-invoker views over the tenant tables with anon policies on those tables: every owning
  module would have to add anon policies and keep them in step with marketplace's listing rule.
- Exposing whole public rows (`select *`): leaks staff user ids through the audit columns.
- Computing pages from the source modules at request time: N cross-module calls per page and no
  single place that enforces what is public.

## Consequences

- Public pages read one module and can be cached with tag revalidation per business.
- A listing can lag its sources by one job interval for edits that raise no event.
- Other modules that need storefront settings server-side (orders-fulfillment's checkout) read the
  `storefronts` row inside their own definer functions; the camelCase keys of its JSON documents
  (`delivery.deliveryFeeMinor`, `service_areas[].kind`) are part of this contract.
