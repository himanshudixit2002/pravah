# marketplace brief

Wave 2 · `@pravah/marketplace` · migration `20261021020400_marketplace.sql` · pgTAP `supabase/tests/marketplace.sql` · LLD `docs/modules/marketplace.md` · ADR range 0125-0126

## Scope (SPEC: Showcase and storefront (business side); Marketplace home; Discovery; Public pages; Announcements and targeted messages; Following; SEO data)

Public read models and the business-side storefront configuration: storefront settings (theme preset within the design system, hero, story, gallery file ids, social links, contact buttons, hours and holidays, service areas, delivery options, ordering mode: enquiry | pay_at_store_or_delivery | pay_online), public business directory with filters (category, distance via lat/lng haversine in SQL, open now, has offers, verified, rating), sorting, map data, typo-tolerant search (tsvector + pg_trgm) behind `SearchIndex` port with instant suggestions and recent searches (per user), category landing pages, featured and newly joined businesses, live campaigns feed (from rewards events: `CampaignActivated`/`CampaignEnded`), trending offers, recent winners ticker (from `WinnerAnnounced` with masked names), nearby businesses, follows and the followers' announcement feed, announcements (media, scheduled publishing) and targeted messages to CRM segments with consent checks and frequency caps (max 2 per customer per week), SEO data (JSON-LD builders: LocalBusiness, Product, Offer, Review, BreadcrumbList; sitemap entries; OG image data), personal sections for signed-in customers (followed businesses, expiring vouchers and upcoming draws come from rewards/engagement read models via ports with in-memory impls: `WalletSummaryPort`, `UpcomingDrawsPort`).

## Depends on

Foundation, organizations (public profile, branches for locations/hours), catalog (published products, collections), files (urls), customers (segments for targeted messages, consent). Consumes events from rewards, engagement, reviews, catalog, organizations. Consumed by: web (public pages), mobile, notifications (`FollowerLookup`).

## Public API (minimum)

- Domain: `Storefront` (settings + theme preset enum: `calm`, `bold`, `festive`, `minimal`; validation), `SearchDocument` (kind business|product|offer, title, body, tags, orgId, slug, location), `Announcement` (draft → scheduled → published; audience followers|segment), `TargetedMessage` (segment, consent check, frequency cap), `Follow`, `JsonLd` builders (pure).
- Ports: `StorefrontRepository`, `DirectoryReadModel`, `SearchIndex` (`index(doc)`, `remove`, `search(query, filters, page)`, `suggest(prefix)`) with `PostgresSearchIndex` (SQL function `marketplace_search`) and `InMemorySearchIndex` (simple scoring, trigram-ish via bigrams), contract suite; `FollowRepository`, `AnnouncementRepository`, `RecentSearchRepository`, `WinnerTickerReadModel`, `LiveCampaignReadModel`.
- Use cases: `UpdateStorefront` (`storefront.manage`; feature `marketplace.custom_theme` for non-default presets, `marketplace.priority` flag read-only), `GetStorefrontPublic(slug)` (hero, story, showcased products, live offers, rating aggregate (from reviews events), location, contact, hours/open-now computed with org timezone), `GetProductPublic(slug, productSlug)`, `ListDirectory(filters, sort, cursor)`, `SearchAll(query)`, `Suggest(prefix)`, `RecordRecentSearch`, `ListCategories`, `GetHomeFeed` (sections), `FollowBusiness`/`UnfollowBusiness` (emit events), `ListFollowing`, `GetFollowersFeed`, `CreateAnnouncement`/`ScheduleAnnouncement`/`PublishAnnouncement` (job for scheduled; emits `AnnouncementPublished`), `SendTargetedMessage` (`announcement.publish`; consent + cap; hands to notifications via event `AnnouncementPublished` with segmentId), `BuildJsonLd(...)`, `ListSitemapEntries`, `GetOgImageData`.
- Event handlers: `ProductPublished`/`ProductUnpublished`/`ProductUpdated` → upsert/remove search docs + public product read model; `OrganizationCreated`/`OrganizationVerified`/`VerificationDecided` → directory row; `CampaignActivated`/`CampaignEnded` → live offers; `WinnerAnnounced` → ticker (masked name via a `NameMasker` pure fn "Rahul S."); `ReviewPosted`/`ReviewModerated` → rating aggregate recompute (you keep `business_ratings`).
- `FollowerLookup` implementation for notifications (export).
- Contracts: public DTOs (never include private fields), filters, announcement inputs.

## Tables

- `storefronts` (organization_id pk, theme_preset, hero jsonb, story, gallery_file_ids uuid[], social jsonb, contact jsonb, hours jsonb, holidays jsonb, service_areas jsonb, ordering_mode, is_published, seo jsonb, version, audit).
- `business_directory` (organization_id pk, slug, display_name, categories text[], primary_category, city, state_code, latitude, longitude, is_verified, rating_avg numeric(3,2), rating_count, has_live_offers, is_featured, priority_rank, joined_at, logo_file_id, cover_file_id, search tsvector) — public read (anon select policy), maintained by handlers/functions.
- `public_products` (product_id pk, organization_id, slug, name, description, price_minor, mrp_minor, currency, primary_image_file_id, category_key, is_featured, collection_ids uuid[], search tsvector, published_at) — anon select.
- `search_documents` (id, kind, ref_id, organization_id, title, body, tags, slug, search tsvector, trigram source text, updated_at) + GIN indexes (tsvector, trigram on title).
- `live_offers` (campaign_id pk, organization_id, title, summary, starts_at, ends_at, type, is_active).
- `winner_ticker` (id, organization_id, draw_id, winner_id, masked_name, prize_name, announced_at).
- `business_ratings` (organization_id pk, avg, count, histogram jsonb).
- `follows` (user_id, organization_id, created_at, pk) with counts cached on directory.
- `announcements` (id, organization_id, title, body, media_file_ids, audience, segment_id, status, scheduled_for, published_at, version, audit).
- `targeted_message_log` (organization_id, customer_id, announcement_id, sent_at) for frequency caps.
- `recent_searches` (user_id, query, searched_at).

## RLS

Public tables: `select` for anon and authenticated; writes service role / functions. `storefronts`: members read, `storefront.manage` write. `follows`: owner only. `announcements`: members read; `announcement.publish` write. `recent_searches`: owner.

## SQL functions

`marketplace_search(p_query, p_kind, p_lat, p_lng, p_radius_km, p_category, p_open_now, p_verified, p_has_offers, p_min_rating, p_sort, p_limit, p_cursor)` using `websearch_to_tsquery` + `similarity` fallback; `marketplace_suggest(p_prefix)`; `marketplace_refresh_business(p_org)` (rebuilds directory row from organizations/branches/storefronts); `marketplace_follow`/`unfollow`; `marketplace_publish_announcement(...)` (consent + cap enforcement for segment audience).

## Tests

JSON-LD builders (valid shapes), open-now computation across midnight/holidays with FixedClock in IST, haversine distance, search scoring in the in-memory index + contract suite, frequency cap, name masking ("Rahul Sharma" → "Rahul S."), handlers. pgTAP: anon can read public tables but not storefront private fields/other tables, isolation on storefronts/announcements, search function returns typo-tolerant match ("chai poin" → Chai Point), follow uniqueness, cap enforcement.
