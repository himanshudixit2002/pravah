# marketplace

Wave 2 · `@pravah/marketplace` · migration `20261021020400_marketplace.sql` · pgTAP `supabase/tests/marketplace.sql` · [ADR-0125](../adr/0125-marketplace-public-read-models.md) (public read models) · [ADR-0126](../adr/0126-targeted-message-audience-fixed-at-publish.md) (targeted-message audience) · search follows [ADR-0014](../adr/0014-search-with-postgres-fts.md), merges [ADR-0075](../adr/0075-customer-merge-repoints-references-owners-fold-aggregates.md)

## Responsibilities

The public face of every business and the business-side configuration of it (SPEC "Marketplace" and "Storefront"):

- **storefront settings**: theme preset within the design system, hero, story, gallery, social links, contact buttons, opening hours and holidays, service areas, delivery options, ordering mode (`enquiry` | `pay_at_store_or_delivery` | `pay_online`), SEO fields, published flag;
- **public business directory**: one card per listed business with filters (category with its children, city, distance by haversine, open now in the business's timezone, has offers, verified, minimum rating), sorts (relevance, featured, distance, rating, newest, name), keyset pages, map points, category landing pages with counts, featured and newly joined businesses, nearby businesses;
- **search**: businesses, products and offers in one typo-tolerant index (tsvector prefix queries plus pg_trgm, ADR-0014), instant suggestions, per-user recent searches;
- **public read models** fed by events: product copies (catalog), live campaigns and trending offers (rewards), the recent-winners ticker with masked names (engagement), rating aggregates (reviews);
- **follows** and the followers' announcement feed; **announcements** (media, scheduling) and **targeted messages** to CRM segments with consent checks and a weekly cap (ADR-0126);
- **SEO data**: JSON-LD builders (LocalBusiness, Product, Offer, Review, BreadcrumbList), sitemap entries, OG image data;
- the **home feed**: categories, featured, newly joined, live campaigns, trending offers, recent winners, nearby, and for signed-in customers followed businesses, expiring vouchers and upcoming draws (from rewards and engagement through `WalletSummaryPort` / `UpcomingDrawsPort`).

It does not own the company profile and branches (organizations), products (catalog), campaigns, vouchers and draws (rewards, engagement), reviews (reviews), segments and consent (customers), file storage (files), or delivery of notifications (notifications, which asks marketplace for the audience through `FollowerLookup` and `SegmentAudienceLookup`).

## Entities and invariants

| Entity | Key fields | Invariants |
| --- | --- | --- |
| `Storefront` (aggregate) | organizationId, themePreset, hero, story, galleryFileIds, socialLinks, contact, weeklyHours, holidays, timezone, serviceAreas, delivery, orderingMode, seo, isPublished, version | One per business, created on first save (version 0 before that, then optimistic concurrency on `expectedVersion`). Presets `calm` (default), `bold`, `festive`, `minimal`; a non-default preset needs the `marketplace.custom_theme` feature when saved, and is served as `calm` after a downgrade. Story ≤ 4000, hero title ≤ 80 / subtitle ≤ 160 / CTA ≤ 30, ≤ 12 gallery files, https social links on the known platforms only, ≤ 4 ranges a day (`HH:MM`, overnight ranges and `24:00` allowed, no overlaps), ≤ 60 dated holidays, a valid IANA timezone, ≤ 50 service areas (`pincode` \| `city`), delivery money in minor units with one currency. Unpublishing delists the business. |
| `DirectoryEntry` (read model) | organizationId, slug, display name, categories, city, location(s), contact, social, isVerified, rating, hasLiveOffers, isFeatured, priorityRank, customThemeAllowed, followerCount, hours, holidays, timezone, isListed, refreshedAt | Rebuilt as a whole from organizations, the primary branch, the storefront and the derived tables (`buildDirectoryEntry`, mirrored by `app.marketplace_rebuild`). **Listed** while the organization is `active` and not deleted and its storefront, if any, is published. Contact buttons fall back from the storefront to the company profile; only https links of known platforms are public. `priorityRank` follows the `marketplace.priority` flag; `isFeatured` is set by platform admins. |
| `PublicProduct` | productId, organizationId, slug, name, description, type, unit, price/MRP (minor + currency), images, category, collections, tags, variants, isFeatured, rating | A copy of a published catalog product, re-read from catalog on every product event (order independent); unpublished or deleted products have no copy. Never carries cost, SKU, stock or tax internals. |
| `SearchDocument` | kind `business` \| `product` \| `offer`, refId, organizationId, title, body ≤ 2000, tags ≤ 20, path, category, location(s) | One per (kind, ref). Served only while its business is listed. |
| `LiveOffer` | campaignId, title, summary, type, window, isActive, endReason, recentGrants | Mirrors rewards' campaign lifecycle; live = active and inside its window. Trending counts reward grants of the last 7 days, each grant event once (grant events pruned after 30 days). |
| `WinnerTickerEntry` | winnerId, drawId, maskedName, prizeName, announcedAt | Names are masked before storage (`maskName`: "Rahul Sharma" → "Rahul S.", tokens with digits or `@` dropped, fallback "Customer"); idempotent per winner. |
| `RatingSnapshot` | subject (business = the organization, or product), aggregate (count, average in hundredths, histogram), changedAt | Copied from reviews' `RatingAggregateChanged`; the average is derived exactly from the histogram (half up, as `round(x, 2)`); per subject the newest announcement wins (`supersedes`), so redeliveries and late retries never regress it. Product ratings are kept while a product is unpublished. |
| `Follow` | userId, organizationId, followedAt | One per (user, business); only listed businesses can be followed; the directory keeps `followerCount`. |
| `Announcement` (aggregate) | id, organizationId, title ≤ 120, body ≤ 2000, mediaFileIds ≤ 4, audience `followers` \| `segment`, segmentId, status, scheduledFor, publishedAt, deliverySummary | A segment id exactly when the audience is a segment, and the segment belongs to the business. Content edits on drafts only; schedules in the future and at most 90 days ahead; published is final (guard trigger in SQL). Follower announcements are public once published. |
| `TargetedMessageLog` row | announcementId, customerId, userId, segmentId, sentAt | One per (announcement, customer). A segment member receives a message only with marketing consent, a linked platform account and fewer than two targeted messages from that business in the last 7 days; at most one message per segment per 60 minutes (ADR-0126). |
| `RecentSearch` | userId, query, searchedAt | Newest 10 per user; repeating a query moves it to the top. |

## Announcement state machine

```mermaid
stateDiagram-v2
  [*] --> draft: CreateAnnouncement
  draft --> scheduled: ScheduleAnnouncement (future, ≤ 90 days)
  scheduled --> draft: UnscheduleAnnouncement
  draft --> published: PublishAnnouncement / SendTargetedMessage
  scheduled --> published: PublishDueAnnouncements (job) or PublishAnnouncement (early)
  published --> [*]
```

Publishing appends `AnnouncementPublished` in the same transaction. For a segment, the recipients and the delivery summary (candidates, recipients, skipped for consent, account or cap) are fixed at that moment; a publish refused by the segment cooldown leaves the announcement where it was, and the job retries a scheduled one on its next run.

## Ports

| Port | Purpose | Adapters |
| --- | --- | --- |
| `StorefrontRepository` | find, `save(storefront, expectedVersion, plan)` (also rebuilds the listing), `findPublic(slug)` | in-memory, Supabase (`storefronts`, `marketplace_save_storefront`, `marketplace_storefront_public`) |
| `DirectoryRepository` | `refresh(org, { plan?, verified? })`, `refreshStale(limit)`, `setFeatured`, `findById` | in-memory, Supabase (`marketplace_refresh_business`, `marketplace_refresh_stale`, `marketplace_set_featured`) |
| `DirectoryReadModel` | list (filters, sort, cursor), map points, by slug, by ids, category counts | in-memory, Supabase (`marketplace_list_directory`, `business_directory`, `marketplace_category_counts`) |
| `PublicProductRepository` | upsert / remove copies, find, business products, category pages | in-memory, Supabase (`public_products`, `marketplace_product_public`, `marketplace_business_products`) |
| `SearchIndex` | `index`, `remove`, `search(request)`, `suggest(prefix)` | `InMemorySearchIndex` (the `search-text` ladder), `PostgresSearchIndex` (`search_documents`, `marketplace_search`, `marketplace_suggest`) |
| `FollowRepository` | follow / unfollow (idempotent), list a user's follows, follower user ids | in-memory, Supabase (`marketplace_follow`, `marketplace_unfollow`, `follows`, `marketplace_follower_user_ids`) |
| `AnnouncementRepository` | insert, save (version), find, list, `publish` (unit of work: cooldown, recipients, log, event), due, public, feed | in-memory, Supabase (`announcements`, `marketplace_publish_announcement`, `marketplace_public_announcements`, `marketplace_followers_feed`) |
| `TargetedAudienceSource` | segment members with consent and linked account (in memory) | `InMemoryTargetedAudienceSource`, `CustomersAudienceSource` over customers' public API; in SQL `customers_in_segment` |
| `TargetedMessageLog` | latest recipients of a segment, merge fold | in-memory, Supabase (`marketplace_segment_recipients`, `marketplace_fold_customers`) |
| `RecentSearchRepository` | record, list, clear | in-memory, Supabase (`marketplace_record_search`, `recent_searches`) |
| `LiveCampaignReadModel` | activate, end, record grant, find, live list, trending | in-memory, Supabase (`marketplace_activate_offer`, `marketplace_end_offer`, `marketplace_record_grant`, `live_offers`) |
| `WinnerTickerReadModel` | record (idempotent), recent | in-memory, Supabase (`winner_ticker`) |
| `RatingRepository` | `apply(snapshot)` (newest wins), business rating | in-memory, Supabase (`marketplace_apply_rating`, `business_ratings`) |
| `BusinessProfileSource`, `PublishedProductSource`, `CustomerNameLookup`, `PublicFileUrls`, `CategoryTaxonomy` | organizations' profile and branches, catalog's product facts, customers' names, files' public URLs, the category tree | in-memory fakes; `OrganizationsProfileSource`, `CatalogPublishedProductSource`, `CustomersNameLookup`, `FilesPublicUrls`; `StaticCategoryTaxonomy` (ADR-0001 launch list) |
| `SitemapSource`, `WalletSummaryPort`, `UpcomingDrawsPort` | sitemap rows; personal home sections | in-memory, Supabase (`marketplace_sitemap`); wallet and draws in-memory (empty) until rewards and engagement provide adapters |

Contract suites (`searchIndexContract`, `followRepositoryContract`, `storefrontRepositoryContract`, `recentSearchRepositoryContract`, `announcementRepositoryContract`) are published at `@pravah/marketplace/testing` (ADR-0085) and run against the in-memory adapters; the Supabase adapters are tested for exact calls and row mapping with `ScriptedClient`, plus a walk over a real `createClient(...)` chain. The four cross-module adapters are tested against the real in-memory compositions of catalog, organizations and customers.

## Use cases and queries

| Use case / query | Who | Notes |
| --- | --- | --- |
| `UpdateStorefront` | `storefront.manage` | partial settings + `expectedVersion`; `marketplace.custom_theme` for non-default presets; rebuilds the listing with the plan flags |
| `GetStorefront` | members | settings with plan flags (`customThemeAllowed`, `priority`), defaults before the first save |
| `RefreshBusinessListing` | `storefront.manage` or `organization.manage` in the business | rebuilds the card on demand (profile and branch edits raise no event) |
| `RefreshStaleListings` | service role (job) | rebuilds cards whose sources changed after `refreshed_at` |
| `SetFeaturedBusiness` | platform admin or service | featured flag |
| `GetStorefrontPublic`, `GetProductPublic`, `GetOfferPublic`, `ListBusinessProducts` | anyone | listed businesses only; open-now in the business's timezone; showcase = featured first, newest |
| `ListDirectory`, `GetDirectoryMap`, `ListCategories`, `GetCategoryPage` | anyone | filters and sorts above; distance needs a location (`MARKETPLACE_LOCATION_REQUIRED`); keyset pages; ≤ 500 map points |
| `SearchAll`, `Suggest` | anyone | query 2-100 characters; kinds, location, category, filters; suggestions from title prefixes |
| `RecordRecentSearch`, `ListRecentSearches`, `ClearRecentSearches` | signed-in user | own rows only |
| `GetHomeFeed` | anyone (personal sections signed in) | section sizes from `MarketplaceConfig` |
| `FollowBusiness`, `UnfollowBusiness`, `ListFollowing`, `GetFollowersFeed` | signed-in user | idempotent; emit `BusinessFollowed` / `BusinessUnfollowed` only on change |
| `CreateAnnouncement`, `UpdateAnnouncement`, `ScheduleAnnouncement`, `UnscheduleAnnouncement`, `PublishAnnouncement`, `ListAnnouncements` | `announcement.publish` (listing: members) | a segment audience also needs `customer.view` |
| `SendTargetedMessage` | `announcement.publish` + `customer.view` | creates and publishes a segment message in one step; returns the delivery summary |
| `PublishDueAnnouncements` | service role (job) | each due announcement in its own transaction; a refusal is reported and retried next run |
| `ListPublicAnnouncements`, `ListLiveOffers`, `ListWinners` | anyone | published follower announcements; live and trending offers; masked winners |
| `BuildJsonLd`, `ListSitemapEntries`, `GetOgImageData` | anyone | JSON-LD serialised with `<`, `>`, `&`, U+2028/2029 escaped; absolute URLs from `config.siteUrl` |
| `MarketplaceFollowerLookup` (notifications `FollowerLookup`) | worker | follower user ids of a business |
| `MarketplaceSegmentAudienceLookup` (notifications `SegmentAudienceLookup`) | worker | the recorded recipients of the latest message to the segment (ADR-0126) |

## Main flow: sending a targeted message

```mermaid
sequenceDiagram
  participant B as Business user (web / app)
  participant UC as SendTargetedMessageUseCase
  participant DB as marketplace_publish_announcement (SQL)
  participant C as customers_in_segment
  participant Q as outbox
  participant W as event worker (notifications)
  B->>UC: execute({ title, body, segmentId })
  UC->>UC: announcement.publish + customer.view, contract validation
  UC->>DB: insert draft, rpc publish(id, version)
  DB->>DB: lock the row, advisory lock per organization
  DB->>DB: 60-minute segment cooldown (MARKETPLACE_SEGMENT_COOLDOWN)
  DB->>C: members of the segment (checks customer.view)
  DB->>DB: keep consent + linked account + fewer than 2 in 7 days
  DB->>DB: insert targeted_message_log rows, delivery summary, status published
  DB-->>Q: AnnouncementPublished (audience segment, segmentId)
  DB-->>UC: published row → AnnouncementDto with the summary
  Q-->>W: AnnouncementPublished
  W->>DB: SegmentAudienceLookup → marketplace_segment_recipients
  W->>W: deliver in-app / push to exactly those accounts
```

Followers: the same publish without the segment steps; notifications asks `FollowerLookup` (`marketplace_follower_user_ids`). Following is the opt-in, so no consent or cap applies.

## Search and directory

- **Index**: `search_documents` carries a generated `search` tsvector (`simple` configuration: title weight A, tags B, body C) and a generated trigram source (title and tags); GIN indexes on the tsvector, the trigram source and the title. Business documents are written by the directory rebuild, product documents by the product handlers, offer documents by the offer handlers.
- **Matching** uses `websearch_to_tsquery` and a prefix query (every typed word as a prefix, `marketplace_prefix_tsquery`) over the tsvector, then pg_trgm. **Ranking ladder** (shared by `marketplace_search` and the in-memory index through `search-text.ts`): exact title 1, title prefix 0.9, every word a prefix of a title word 0.8, of any indexed word 0.6, then typo tolerance by trigram similarity (`word_similarity`, at most 0.5), so "chai poin" and "chia point" find "Chai Point". Scores are rounded to six decimals because they travel in cursors.
- **Keyset cursors** encode the last row's `{ n, t, id }` (its numeric or text sort key and its id); ties break on the id with `collate "C"` in SQL and plain string order in TypeScript, so both adapters page identically. Clients keep the same filters and sort while paging; an unreadable cursor reads as the first page.
- **Open now** is `app.marketplace_is_open(hours, holidays, timezone, at)`, the mirror of `openingStatus`: overnight ranges belong to the day they open, a holiday cancels its own day's ranges (including their overnight tail), and the previous evening may run into a holiday morning.
- **Distance** is haversine with R = 6371 km in both languages (`app.marketplace_distance_km`, `haversineKm`), rounded to metres for display; radius ≤ 100 km.

## Tables and RLS

| Table | Purpose | `anon` | `authenticated` | Writes |
| --- | --- | --- | --- | --- |
| `storefronts` | settings per business (pk organization) | none | select (members), insert/update (`storefront.manage`) | `marketplace_save_storefront` (the adapter's path: version check and listing rebuild) |
| `business_directory` | directory cards with `is_listed` (the business's search document lives in `search_documents`) | select on listed rows, public columns only | same, plus own business and platform admins | functions only |
| `public_products` | product copies; composite FK `(organization_id, product_id)` → `products` | select (listed businesses), public columns | same | worker, functions |
| `search_documents` | the search index; unique (kind, ref_id) | none | none | worker, functions |
| `live_offers` | campaigns mirrored from rewards | select (listed), public columns | same | worker functions |
| `offer_grant_events` | grant ids for trending (idempotent) | none | none | worker functions |
| `winner_ticker` | masked winners | select (listed), public columns | same | worker |
| `business_ratings` | business aggregates and `changed_at` | select (listed), public columns | same | `marketplace_apply_rating` |
| `product_ratings` | product aggregates kept across unpublish; composite FK to `products` | none | none | `marketplace_apply_rating` |
| `follows` | pk (user, organization); `created_at` at millisecond precision for exact cursors | none | select own | `marketplace_follow` / `unfollow` |
| `announcements` | drafts, schedules, published messages; `unique (organization_id, id)`; guard trigger | none | select (members), insert/update (`announcement.publish`, never to `published`) | publish function only for publishing |
| `targeted_message_log` | recipients; composite FKs to `customers` and `announcements` | none | select (`announcement.publish`) | publish function, merge fold |
| `recent_searches` | per user, newest 10 | none | select / delete own | `marketplace_record_search` |

Supabase's default grants are revoked from `anon` and `authenticated` on every table; the five public read models grant `select` on an explicit column list without `created_by` / `updated_by` (ADR-0125), so `select *` fails for API roles. A public-products insert trigger (`public_products_fill_rating`) gives a new copy the rating stored in `product_ratings`.

## SQL functions and grants

All `security definer`, `set search_path = public`, errors `CODE: detail` (mapped by `mapSupabaseError`); each revoked from `public`, `anon` and `authenticated` and granted back to exactly its callers (pgTAP grant matrix):

- anyone (`anon`, `authenticated`, `service_role`): `marketplace_storefront_public`, `marketplace_list_directory`, `marketplace_search`, `marketplace_suggest`, `marketplace_category_counts`, `marketplace_product_public`, `marketplace_business_products`, `marketplace_sitemap`, `marketplace_public_announcements`: listed businesses and public fields only;
- signed-in users (checks inside): `marketplace_save_storefront`, `marketplace_refresh_business`, `marketplace_set_featured` (platform admins), `marketplace_follow`, `marketplace_unfollow`, `marketplace_record_search`, `marketplace_publish_announcement`, `marketplace_followers_feed`;
- worker only (`service_role`; `app.marketplace_require_service` refuses sessions as a second line of defence): `marketplace_refresh_stale`, `marketplace_follower_user_ids`, `marketplace_segment_recipients`, `marketplace_fold_customers`, `marketplace_activate_offer`, `marketplace_end_offer`, `marketplace_record_grant`, `marketplace_apply_rating`;
- helpers in `app` (not executable by API roles, except `marketplace_visible` and `marketplace_segment_in_org`, which policies evaluate as the caller): `marketplace_iso`, `marketplace_normalize`, `marketplace_prefix_tsquery`, `marketplace_search_vector`, `marketplace_trigram_source`, `marketplace_distance_km`, `marketplace_is_open`, `marketplace_after_cursor`, `marketplace_is_service`, `marketplace_require_service`, `marketplace_require_user`, `marketplace_require`, `marketplace_guard_announcement`, `marketplace_directory_json`, `marketplace_rebuild`, `marketplace_business_matches`, `marketplace_check_sort`, `marketplace_fill_product_rating`.

orders-fulfillment's checkout reads `storefronts` (published flag, ordering mode, delivery and service areas) inside its own functions; the camelCase keys of those JSON documents are part of the contract (ADR-0125).

## Events

Published (catalog `marketplace.ts`, unchanged): `BusinessFollowed`, `BusinessUnfollowed` (`marketplace_follow` / `unfollow`), `AnnouncementPublished` (`marketplace_publish_announcement`; audience and segment id). In memory the use cases publish them; on Supabase the SQL functions append them and the composition injects `outboxAppendedBySql`.

Consumed (handler `marketplace.<event>`; each idempotent):

| Events | Effect |
| --- | --- |
| `ProductPublished`, `ProductUpdated`, `ProductUnpublished` | re-read the product from catalog: upsert the public copy and its search document, or remove both |
| `OrganizationCreated`, `SubscriptionChanged` | rebuild the card with the plan flags (custom theme, priority) |
| `OrganizationVerified`, `VerificationDecided` (approved) | rebuild as verified (no race with the organizations row) |
| `OrganizationSuspended`, `OrganizationReactivated`, `BranchCreated` | rebuild (delist, relist, new location) |
| `CampaignActivated`, `CampaignPaused`, `CampaignEnded`, `RewardGranted` | live offers, offer search documents, `has_live_offers`, trending counts |
| `WinnerAnnounced` | ticker row with the masked name |
| `RatingAggregateChanged` | business or product rating (newest announcement wins) |
| `CustomerMerged` | fold the losers' targeted-message rows onto the survivor (ADR-0075) |

Deviations from the brief: ratings come from reviews' `RatingAggregateChanged` instead of `ReviewPosted` / `ReviewModerated`, because review edits and author deletions raise neither and a per-review ledger would drift; the extra consumed events keep the directory exact (plan changes, suspensions, new branches, paused campaigns, grants, merges).

## Composition

- `createInMemoryMarketplace({ clock?, ids?, publisher?, entitlements?, config?, profiles?, productSource?, customerNames?, audience? })`: every port on `InMemoryMarketplaceStore`, with fakes for the other contexts unless adapters are given; `createMarketplaceTestKit({ now? })` adds a fixed clock (Monday 10:00 IST), sequential ids, the bus, `subscribe()` and seeding helpers.
- `createSupabaseMarketplace({ client, entitlements, productSource, customerNames, files, wallet?, draws?, taxonomy?, clock?, ids?, publisher?, config? })`: `client` is the caller's session (anon for public pages, the user for member actions, the service role in the worker and jobs); `productSource: new CatalogPublishedProductSource(...)`, `customerNames: new CustomersNameLookup(...)`, `files: new FilesPublicUrls(...)`.
- `createMarketplaceModule(deps)`: `useCases` (15), `queries` (22), `handlers` (17), `followerLookup`, `segmentAudienceLookup`.
- Jobs for the scheduled function: `publishDueAnnouncements` and `refreshStaleListings`, both taking `{ limit? }` in the service context (suggested schedules: every minute and every 15 minutes).

## Extension points

- A new theme preset is a `THEME_PRESETS` entry, a check value and design-system tokens; plan gating stays in `UpdateStorefront`.
- A new searchable kind is a `DOCUMENT_KINDS` entry, a document builder in `search-document.ts`, the `kind` check and a path rule; ranking needs no change.
- New directory filters go into `DirectoryFilters` / `matchesFilters` and `app.marketplace_business_matches` together (the pgTAP and unit tests share the cases).
- The category tree comes through `CategoryTaxonomy`: platform-admin's editable taxonomy can replace `StaticCategoryTaxonomy` without touching use cases.
- A map provider (tiles, geocoding) consumes `GetDirectoryMap` points; nothing in the module depends on one.

## Open items

- The two jobs above still need entries in the scheduled function's registry and cron schedule (`supabase/functions/_shared/modules/registrations.ts`, `supabase/seed/cron.sql`), which belong to the edge-functions work.
- `WalletSummaryPort` and `UpcomingDrawsPort` are in-memory (empty) in the Supabase composition until rewards and engagement expose read models for them.
- Search uses the `simple` configuration: no stemming, no Hindi transliteration ("chai" does not match "चाय"); a synonym table or a transliterated tag would fit in `marketplace_search_vector`.
- The weekly cap counts per business and customer record; a platform-wide cap across businesses would need a shared counter.
