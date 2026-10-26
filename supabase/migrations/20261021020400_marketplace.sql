-- =============================================================================
-- marketplace: storefront settings, the public business directory, public product copies, the
-- search index (tsvector + pg_trgm, ADR-0014), live offers mirrored from rewards, the recent-winners
-- ticker, rating aggregates, follows, announcements and targeted messages (consent + weekly cap,
-- ADR-0126), recent searches. See docs/modules/marketplace.md and ADR-0125.
--
-- Anonymous visitors read only dedicated public tables (business_directory, public_products,
-- live_offers, winner_ticker, business_ratings) through column grants that leave the audit user
-- columns out, and security definer functions that return public fields only. Tenant tables grant
-- anon nothing. Convention: functions raise 'CODE: message'; the TypeScript adapters map CODE.
-- Permission keys storefront.manage and announcement.publish come from the foundation.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Pure helpers
-- -----------------------------------------------------------------------------
create or replace function app.marketplace_iso(p_at timestamptz) returns text
language sql immutable as $$
  select case when p_at is null then null else to_char(p_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end
$$;

-- Lower case, punctuation and whitespace to single spaces (mirror of normalizeText in search-text.ts).
create or replace function app.marketplace_normalize(p_text text) returns text
language sql immutable as $$
  select btrim(regexp_replace(lower(coalesce(p_text, '')), '[[:space:][:punct:]]+', ' ', 'g'))
$$;

-- Every word as a prefix: 'chai poin' -> 'chai':* & 'poin':* (quote_literal keeps it a valid tsquery).
create or replace function app.marketplace_prefix_tsquery(p_normalized text) returns tsquery
language sql immutable as $$
  select case when coalesce(p_normalized, '') = '' then null else
    to_tsquery('simple', (select string_agg(quote_literal(w) || ':*', ' & ')
                            from unnest(string_to_array(p_normalized, ' ')) as w where w <> ''))
  end
$$;

-- Weighted document vector: title A, tags B, body C. 'simple' keeps Hindi and English words as typed.
create or replace function app.marketplace_search_vector(p_title text, p_tags text[], p_body text) returns tsvector
language sql immutable as $$
  select setweight(to_tsvector('simple'::regconfig, coalesce(p_title, '')), 'A')
      || setweight(to_tsvector('simple'::regconfig, coalesce(array_to_string(p_tags, ' '), '')), 'B')
      || setweight(to_tsvector('simple'::regconfig, coalesce(p_body, '')), 'C')
$$;

-- What typo tolerance compares against (pg_trgm): the title and the tags.
create or replace function app.marketplace_trigram_source(p_title text, p_tags text[]) returns text
language sql immutable as $$
  select lower(coalesce(p_title, '') || ' ' || coalesce(array_to_string(p_tags, ' '), ''))
$$;

-- Haversine distance in kilometres (mirror of haversineKm in geo.ts, same Earth radius).
create or replace function app.marketplace_distance_km(
  p_lat1 double precision, p_lng1 double precision, p_lat2 double precision, p_lng2 double precision
) returns double precision
language sql immutable as $$
  select 2 * 6371 * asin(least(1, sqrt(
    power(sin(radians(p_lat2 - p_lat1) / 2), 2)
    + cos(radians(p_lat1)) * cos(radians(p_lat2)) * power(sin(radians(p_lng2 - p_lng1) / 2), 2))))
$$;

-- Open now in the business's zone (mirror of openingStatus in opening-hours.ts): a range counts on
-- the day it starts, an overnight range (close < open) also covers the next morning, a holiday
-- cancels the ranges starting that day (and their tail), 24:00 closes at midnight.
create or replace function app.marketplace_is_open(p_hours jsonb, p_holidays jsonb, p_timezone text, p_at timestamptz)
returns boolean
language plpgsql stable as $$
declare
  v_days constant text[] := array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  v_local timestamp := p_at at time zone coalesce(p_timezone, 'Asia/Kolkata');
  v_time text := to_char(v_local, 'HH24:MI');
  v_today text := v_days[extract(isodow from v_local)::int];
  v_yesterday text := v_days[extract(isodow from v_local - interval '1 day')::int];
  v_holidays jsonb := coalesce(p_holidays, '[]'::jsonb);
  r jsonb;
begin
  if not v_holidays ? to_char(v_local, 'YYYY-MM-DD') then
    for r in select value from jsonb_array_elements(coalesce(p_hours -> v_today, '[]'::jsonb)) loop
      if v_time >= r ->> 'open'
         and (v_time < r ->> 'close' or (r ->> 'close' <> '24:00' and r ->> 'close' < r ->> 'open')) then
        return true;
      end if;
    end loop;
  end if;
  if not v_holidays ? to_char(v_local - interval '1 day', 'YYYY-MM-DD') then
    for r in select value from jsonb_array_elements(coalesce(p_hours -> v_yesterday, '[]'::jsonb)) loop
      if r ->> 'close' <> '24:00' and r ->> 'close' < r ->> 'open' and v_time < r ->> 'close' then
        return true;
      end if;
    end loop;
  end if;
  return false;
end $$;

-- Keyset position after a cursor {n, t, id}: name ascending, distance ascending, the rest
-- descending; the id breaks ties ascending (byte order, so SQL and cursors agree).
create or replace function app.marketplace_after_cursor(p_sort text, p_num numeric, p_text text, p_id text, p_cursor jsonb)
returns boolean
language sql immutable as $$
  select case
    when p_cursor is null then true
    when p_sort = 'name' then (p_text collate "C", p_id collate "C") > ((p_cursor ->> 't') collate "C", (p_cursor ->> 'id') collate "C")
    when p_sort = 'distance' then p_num > (p_cursor ->> 'n')::numeric
      or (p_num = (p_cursor ->> 'n')::numeric and p_id collate "C" > (p_cursor ->> 'id') collate "C")
    else p_num < (p_cursor ->> 'n')::numeric
      or (p_num = (p_cursor ->> 'n')::numeric and p_id collate "C" > (p_cursor ->> 'id') collate "C")
  end
$$;

-- Callers: the worker and jobs run without a session (service role); end users carry auth.uid().
create or replace function app.marketplace_is_service() returns boolean
language sql stable as $$
  select auth.uid() is null and coalesce(auth.role(), '') not in ('anon', 'authenticated')
$$;

create or replace function app.marketplace_require_service() returns void
language plpgsql stable as $$
begin
  if not app.marketplace_is_service() then
    raise exception 'FORBIDDEN: server only' using errcode = '42501';
  end if;
end $$;

create or replace function app.marketplace_require_user() returns uuid
language plpgsql stable as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'UNAUTHENTICATED: sign in' using errcode = '28000';
  end if;
  return v_user;
end $$;

-- Member permission gate; the service role passes (returns null as the actor).
create or replace function app.marketplace_require(p_org uuid, p_permission text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_user uuid := auth.uid();
begin
  if app.marketplace_is_service() then
    return null;
  end if;
  if v_user is null then
    raise exception 'UNAUTHENTICATED: sign in' using errcode = '28000';
  end if;
  if not app.has_permission(p_org, p_permission) then
    raise exception 'FORBIDDEN: % required', p_permission using errcode = '42501';
  end if;
  return v_user;
end $$;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.storefronts (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  theme_preset text not null default 'calm' check (theme_preset in ('calm', 'bold', 'festive', 'minimal')),
  -- Documents use the TypeScript contracts' camelCase keys; money inside `delivery` is minor units.
  hero jsonb not null default '{}' check (jsonb_typeof(hero) = 'object'),
  story text check (story is null or length(story) <= 4000),
  gallery_file_ids uuid[] not null default '{}' check (cardinality(gallery_file_ids) <= 12),
  social jsonb not null default '{}' check (jsonb_typeof(social) = 'object'),
  contact jsonb not null default '{}' check (jsonb_typeof(contact) = 'object'),
  hours jsonb not null default '{}' check (jsonb_typeof(hours) = 'object'),
  holidays jsonb not null default '[]' check (jsonb_typeof(holidays) = 'array' and jsonb_array_length(holidays) <= 60),
  service_areas jsonb not null default '[]' check (jsonb_typeof(service_areas) = 'array' and jsonb_array_length(service_areas) <= 50),
  delivery jsonb not null default '{}' check (jsonb_typeof(delivery) = 'object'),
  ordering_mode text not null default 'enquiry' check (ordering_mode in ('enquiry', 'pay_at_store_or_delivery', 'pay_online')),
  is_published boolean not null default true,
  seo jsonb not null default '{}' check (jsonb_typeof(seo) = 'object'),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.storefronts is 'Storefront settings (private to members); the public parts reach anon through marketplace_storefront_public.';
select app.add_standard_triggers('public.storefronts');

create table public.business_directory (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  slug citext not null unique,
  display_name text not null,
  tagline text,
  categories text[] not null default '{}',
  primary_category text,
  city text,
  state_code text,
  latitude double precision,
  longitude double precision,
  locations jsonb not null default '[]' check (jsonb_typeof(locations) = 'array'),
  contact jsonb not null default '{}' check (jsonb_typeof(contact) = 'object'),
  social jsonb not null default '{}' check (jsonb_typeof(social) = 'object'),
  is_verified boolean not null default false,
  rating_avg numeric(3, 2) not null default 0 check (rating_avg between 0 and 5),
  rating_count integer not null default 0 check (rating_count >= 0),
  has_live_offers boolean not null default false,
  is_featured boolean not null default false,
  priority_rank integer not null default 0 check (priority_rank >= 0),
  custom_theme_allowed boolean not null default false,
  follower_count integer not null default 0 check (follower_count >= 0),
  joined_at timestamptz not null,
  logo_file_id uuid,
  cover_file_id uuid,
  brand_color text,
  theme_preset text not null default 'calm' check (theme_preset in ('calm', 'bold', 'festive', 'minimal')),
  ordering_mode text not null default 'enquiry' check (ordering_mode in ('enquiry', 'pay_at_store_or_delivery', 'pay_online')),
  hours jsonb not null default '{}' check (jsonb_typeof(hours) = 'object'),
  holidays jsonb not null default '[]' check (jsonb_typeof(holidays) = 'array'),
  timezone text not null default 'Asia/Kolkata',
  is_listed boolean not null default false,
  refreshed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint business_directory_location_pair check ((latitude is null) = (longitude is null))
);
comment on table public.business_directory is 'Public directory rows, rebuilt by app.marketplace_rebuild; anon reads listed rows (public columns only).';
-- explain: directory filters and the featured / newest / name sorts read listed rows only
create index business_directory_listed_idx on public.business_directory (priority_rank desc, rating_avg desc) where is_listed;
create index business_directory_joined_idx on public.business_directory (joined_at desc, organization_id) where is_listed;
create index business_directory_categories_idx on public.business_directory using gin (categories) where is_listed;
-- explain: radius filters pre-filter on a latitude/longitude box before the haversine check
create index business_directory_location_idx on public.business_directory (latitude, longitude) where is_listed;
create index business_directory_city_idx on public.business_directory (lower(city)) where is_listed;
-- explain: the stale-listing job scans rows by last refresh
create index business_directory_refreshed_idx on public.business_directory (refreshed_at);
select app.add_standard_triggers('public.business_directory');

create table public.public_products (
  product_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  slug text not null,
  name text not null check (length(name) between 1 and 200),
  description text,
  product_type text not null default 'product' check (product_type in ('product', 'service')),
  unit text not null default 'pcs',
  price_minor bigint not null check (price_minor >= 0),
  mrp_minor bigint check (mrp_minor is null or mrp_minor >= 0),
  currency char(3) not null default 'INR',
  primary_image_file_id uuid,
  image_file_ids uuid[] not null default '{}',
  category_key text,
  is_featured boolean not null default false,
  collection_ids uuid[] not null default '{}',
  tags text[] not null default '{}',
  -- [{id, name, options, priceMinor, mrpMinor, isDefault}] in `currency`
  variants jsonb not null default '[]' check (jsonb_typeof(variants) = 'array'),
  rating_avg numeric(3, 2) not null default 0 check (rating_avg between 0 and 5),
  rating_count integer not null default 0 check (rating_count >= 0),
  published_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (organization_id, slug),
  -- a public copy always belongs to a product of the same organization
  constraint public_products_product_same_org_fkey foreign key (organization_id, product_id)
    references public.products (organization_id, id) on delete cascade
);
comment on table public.public_products is 'Public copies of published catalog products (no costs, SKUs or stock); anon reads those of listed businesses.';
-- explain: storefront showcase (featured first, newest) and category landing pages
create index public_products_showcase_idx on public.public_products (organization_id, is_featured desc, published_at desc, product_id);
create index public_products_category_idx on public.public_products (category_key, is_featured desc, published_at desc);
select app.add_standard_triggers('public.public_products');

create table public.search_documents (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('business', 'product', 'offer')),
  ref_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  body text not null default '' check (length(body) <= 2000),
  tags text[] not null default '{}',
  slug text not null,
  category_key text,
  latitude double precision,
  longitude double precision,
  search tsvector generated always as (app.marketplace_search_vector(title, tags, body)) stored,
  trigram_source text generated always as (app.marketplace_trigram_source(title, tags)) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (kind, ref_id)
);
comment on table public.search_documents is 'ADR-0014 search index; read only through marketplace_search / marketplace_suggest.';
create index search_documents_search_idx on public.search_documents using gin (search);
-- explain: typo tolerance (% and <% operators) and suggestion lookups
create index search_documents_trigram_idx on public.search_documents using gin (trigram_source gin_trgm_ops);
create index search_documents_title_trgm_idx on public.search_documents using gin (title gin_trgm_ops);
create index search_documents_organization_id_idx on public.search_documents (organization_id);
select app.add_standard_triggers('public.search_documents');

create table public.live_offers (
  campaign_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  summary text,
  type text not null default 'campaign',
  starts_at timestamptz not null,
  ends_at timestamptz,
  is_active boolean not null default true,
  end_reason text check (end_reason is null or end_reason in ('schedule', 'budget_exhausted', 'issuance_cap', 'manual', 'paused')),
  recent_grants integer not null default 0 check (recent_grants >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.live_offers is 'Campaigns mirrored from rewards events (CampaignActivated / Paused / Ended).';
-- explain: live campaigns by soonest end, trending by recent grants
create index live_offers_active_ends_idx on public.live_offers (ends_at, campaign_id) where is_active;
create index live_offers_trending_idx on public.live_offers (recent_grants desc, starts_at desc) where is_active;
create index live_offers_organization_id_idx on public.live_offers (organization_id) where is_active;
select app.add_standard_triggers('public.live_offers');

create table public.offer_grant_events (
  event_id uuid primary key,
  campaign_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  granted_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.offer_grant_events is 'One row per RewardGranted event (idempotent trending counts); pruned after 30 days.';
create index offer_grant_events_campaign_idx on public.offer_grant_events (campaign_id, granted_at);
create index offer_grant_events_granted_at_idx on public.offer_grant_events (granted_at);
select app.add_standard_triggers('public.offer_grant_events');

create table public.winner_ticker (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  draw_id uuid not null,
  winner_id uuid not null unique,
  masked_name text not null check (length(masked_name) between 1 and 60),
  prize_name text not null check (length(prize_name) between 1 and 120),
  announced_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.winner_ticker is 'Recent winners with masked names only ("Rahul S."); never a customer id or full name.';
create index winner_ticker_announced_idx on public.winner_ticker (announced_at desc, winner_id);
create index winner_ticker_organization_idx on public.winner_ticker (organization_id, announced_at desc);
select app.add_standard_triggers('public.winner_ticker');

create table public.business_ratings (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  rating_avg numeric(3, 2) not null default 0 check (rating_avg between 0 and 5),
  rating_count integer not null default 0 check (rating_count >= 0),
  histogram jsonb not null default '{"1": 0, "2": 0, "3": 0, "4": 0, "5": 0}' check (jsonb_typeof(histogram) = 'object'),
  -- changedAt of the RatingAggregateChanged applied last (older announcements are ignored)
  changed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.business_ratings is 'Business rating aggregates as reviews announces them (RatingAggregateChanged); the newest announcement wins.';
select app.add_standard_triggers('public.business_ratings');

create table public.product_ratings (
  product_id uuid primary key,
  organization_id uuid not null,
  rating_avg numeric(3, 2) not null default 0 check (rating_avg between 0 and 5),
  rating_count integer not null default 0 check (rating_count >= 0),
  histogram jsonb not null default '{"1": 0, "2": 0, "3": 0, "4": 0, "5": 0}' check (jsonb_typeof(histogram) = 'object'),
  changed_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  -- a rating always belongs to a product of the same organization
  constraint product_ratings_product_same_org_fkey foreign key (organization_id, product_id)
    references public.products (organization_id, id) on delete cascade
);
comment on table public.product_ratings is 'Product rating aggregates as reviews announces them, kept while a product is unpublished so its next public copy starts rated. Worker only.';
create index product_ratings_org_product_idx on public.product_ratings (organization_id, product_id);
select app.add_standard_triggers('public.product_ratings');

create table public.follows (
  user_id uuid not null references auth.users (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- millisecond precision: list cursors travel as JavaScript dates
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (user_id, organization_id)
);
create index follows_organization_id_idx on public.follows (organization_id);
create index follows_user_created_idx on public.follows (user_id, created_at desc, organization_id);
select app.add_standard_triggers('public.follows');

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  title text not null check (length(title) between 1 and 120),
  body text not null check (length(body) between 1 and 2000),
  media_file_ids uuid[] not null default '{}' check (cardinality(media_file_ids) <= 4),
  audience text not null check (audience in ('followers', 'segment')),
  segment_id uuid references public.customer_segments (id),
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'published')),
  scheduled_for timestamptz,
  published_at timestamptz,
  recipient_count integer check (recipient_count is null or recipient_count >= 0),
  delivery_summary jsonb check (delivery_summary is null or jsonb_typeof(delivery_summary) = 'object'),
  version integer not null default 1,
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint announcements_organization_id_id_key unique (organization_id, id),
  constraint announcements_segment_matches_audience check ((audience = 'segment') = (segment_id is not null)),
  constraint announcements_scheduled_has_time check (status <> 'scheduled' or scheduled_for is not null),
  constraint announcements_published_at_consistent check ((status = 'published') = (published_at is not null))
);
comment on table public.announcements is 'Announcements to followers and targeted messages to CRM segments; published only through marketplace_publish_announcement.';
create index announcements_organization_created_idx on public.announcements (organization_id, created_at desc, id);
-- explain: the publishing job picks due scheduled announcements
create index announcements_due_idx on public.announcements (scheduled_for) where status = 'scheduled';
-- explain: storefront feed and followers feed (published follower announcements, newest first)
create index announcements_public_idx on public.announcements (organization_id, published_at desc, id) where status = 'published' and audience = 'followers';
-- explain: segment cooldown and the latest message per segment
create index announcements_segment_idx on public.announcements (organization_id, segment_id, published_at desc) where status = 'published' and audience = 'segment';
select app.add_standard_triggers('public.announcements');

create table public.targeted_message_log (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id uuid not null,
  user_id uuid references auth.users (id) on delete set null,
  announcement_id uuid not null,
  segment_id uuid not null,
  sent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (announcement_id, customer_id),
  constraint targeted_message_log_customer_fkey foreign key (customer_id, organization_id)
    references public.customers (id, organization_id) on delete cascade,
  constraint targeted_message_log_announcement_fkey foreign key (organization_id, announcement_id)
    references public.announcements (organization_id, id) on delete cascade
);
comment on table public.targeted_message_log is 'Who each targeted message reached; the weekly cap counts these rows (ADR-0126).';
-- explain: the weekly cap counts a customer's rows of the last seven days
create index targeted_message_log_cap_idx on public.targeted_message_log (organization_id, customer_id, sent_at desc);
select app.add_standard_triggers('public.targeted_message_log');

create table public.recent_searches (
  user_id uuid not null references auth.users (id) on delete cascade,
  query text not null check (length(query) between 1 and 100),
  normalized_query text not null,
  searched_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (user_id, normalized_query)
);
create index recent_searches_user_idx on public.recent_searches (user_id, searched_at desc);
select app.add_standard_triggers('public.recent_searches');

-- -----------------------------------------------------------------------------
-- Visibility helpers (definer, so policies never recurse into other RLS checks)
-- -----------------------------------------------------------------------------
-- Rows of public tables are visible when the business is listed, to its own members and to admins.
create or replace function app.marketplace_visible(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.business_directory d where d.organization_id = p_org and d.is_listed)
      or app.is_member(p_org) or app.is_platform_admin()
$$;

-- A segment of the same organization, still live (direct announcement writes and the publish function).
create or replace function app.marketplace_segment_in_org(p_segment uuid, p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.customer_segments s
                 where s.id = p_segment and s.organization_id = p_org and s.deleted_at is null)
$$;

-- Direct writes by members can draft and schedule, never publish: publishing (consent, caps, event)
-- happens only inside marketplace_publish_announcement, which runs as the owner and is exempt.
create or replace function app.marketplace_guard_announcement() returns trigger
language plpgsql as $$
begin
  if current_user = 'authenticated' and not app.is_platform_admin() then
    if tg_op = 'UPDATE' then
      if old.status = 'published' then
        raise exception 'INVALID_STATE_TRANSITION: published announcements are final';
      end if;
      if new.organization_id <> old.organization_id then
        raise exception 'FORBIDDEN: an announcement cannot move to another organization' using errcode = '42501';
      end if;
    end if;
    if new.status = 'published' or new.published_at is not null or new.recipient_count is not null
       or new.delivery_summary is not null then
      raise exception 'FORBIDDEN: announcements are published through marketplace_publish_announcement' using errcode = '42501';
    end if;
    if new.segment_id is not null and not app.marketplace_segment_in_org(new.segment_id, new.organization_id) then
      raise exception 'MARKETPLACE_SEGMENT_NOT_FOUND: %', new.segment_id;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists announcements_guard on public.announcements;
create trigger announcements_guard before insert or update on public.announcements
  for each row execute function app.marketplace_guard_announcement();

-- -----------------------------------------------------------------------------
-- Row Level Security and privileges
-- -----------------------------------------------------------------------------
alter table public.storefronts enable row level security;
alter table public.business_directory enable row level security;
alter table public.public_products enable row level security;
alter table public.search_documents enable row level security;
alter table public.live_offers enable row level security;
alter table public.offer_grant_events enable row level security;
alter table public.winner_ticker enable row level security;
alter table public.business_ratings enable row level security;
alter table public.product_ratings enable row level security;
alter table public.follows enable row level security;
alter table public.announcements enable row level security;
alter table public.targeted_message_log enable row level security;
alter table public.recent_searches enable row level security;

-- Public read models: select only, through column grants without the audit user columns.
create policy business_directory_select_public on public.business_directory for select to anon, authenticated
  using (is_listed or app.is_member(organization_id) or app.is_platform_admin());
create policy public_products_select_public on public.public_products for select to anon, authenticated
  using (app.marketplace_visible(organization_id));
create policy live_offers_select_public on public.live_offers for select to anon, authenticated
  using (app.marketplace_visible(organization_id));
create policy winner_ticker_select_public on public.winner_ticker for select to anon, authenticated
  using (app.marketplace_visible(organization_id));
create policy business_ratings_select_public on public.business_ratings for select to anon, authenticated
  using (app.marketplace_visible(organization_id));

-- Storefront settings: members read, storefront.manage writes (the save function also refreshes).
create policy storefronts_select_members on public.storefronts for select to authenticated
  using (app.is_member(organization_id) or app.is_platform_admin());
create policy storefronts_insert_managers on public.storefronts for insert to authenticated
  with check (app.has_permission(organization_id, 'storefront.manage'));
create policy storefronts_update_managers on public.storefronts for update to authenticated
  using (app.has_permission(organization_id, 'storefront.manage'))
  with check (app.has_permission(organization_id, 'storefront.manage'));

-- Announcements: members read, announcement.publish drafts and schedules (guard trigger above).
create policy announcements_select_members on public.announcements for select to authenticated
  using (app.is_member(organization_id) or app.is_platform_admin());
create policy announcements_insert_publishers on public.announcements for insert to authenticated
  with check (app.has_permission(organization_id, 'announcement.publish'));
create policy announcements_update_publishers on public.announcements for update to authenticated
  using (app.has_permission(organization_id, 'announcement.publish'))
  with check (app.has_permission(organization_id, 'announcement.publish'));

create policy targeted_message_log_select_publishers on public.targeted_message_log for select to authenticated
  using (app.has_permission(organization_id, 'announcement.publish') or app.is_platform_admin());

-- Customer-owned rows.
create policy follows_select_owner on public.follows for select to authenticated using (user_id = auth.uid());
create policy recent_searches_select_owner on public.recent_searches for select to authenticated using (user_id = auth.uid());
create policy recent_searches_delete_owner on public.recent_searches for delete to authenticated using (user_id = auth.uid());

-- search_documents, product_ratings, offer_grant_events: no policies (functions and the worker only).

-- Supabase's default privileges hand anon and authenticated every privilege on new tables; take
-- them back and grant exactly what the policies above serve.
revoke all on public.storefronts, public.business_directory, public.public_products, public.search_documents,
  public.live_offers, public.offer_grant_events, public.winner_ticker, public.business_ratings,
  public.product_ratings, public.follows, public.announcements, public.targeted_message_log,
  public.recent_searches
from anon, authenticated;

grant select (organization_id, slug, display_name, tagline, categories, primary_category, city, state_code,
  latitude, longitude, locations, contact, social, is_verified, rating_avg, rating_count, has_live_offers,
  is_featured, priority_rank, custom_theme_allowed, follower_count, joined_at, logo_file_id, cover_file_id,
  brand_color, theme_preset, ordering_mode, hours, holidays, timezone, is_listed, refreshed_at, created_at,
  updated_at)
on public.business_directory to anon, authenticated;
grant select (product_id, organization_id, slug, name, description, product_type, unit, price_minor, mrp_minor,
  currency, primary_image_file_id, image_file_ids, category_key, is_featured, collection_ids, tags, variants,
  rating_avg, rating_count, published_at, created_at, updated_at)
on public.public_products to anon, authenticated;
grant select (campaign_id, organization_id, title, summary, type, starts_at, ends_at, is_active, end_reason,
  recent_grants, created_at, updated_at)
on public.live_offers to anon, authenticated;
grant select (id, organization_id, draw_id, winner_id, masked_name, prize_name, announced_at, created_at, updated_at)
on public.winner_ticker to anon, authenticated;
grant select (organization_id, rating_avg, rating_count, histogram, created_at, updated_at)
on public.business_ratings to anon, authenticated;

grant select, insert, update on public.storefronts to authenticated;
grant select, insert, update on public.announcements to authenticated;
grant select on public.targeted_message_log, public.follows to authenticated;
grant select, delete on public.recent_searches to authenticated;

-- -----------------------------------------------------------------------------
-- Directory rebuild (mirror of buildDirectoryEntry in directory-entry.ts)
-- -----------------------------------------------------------------------------
-- Public fields of a directory row as JSON (never the audit user columns).
create or replace function app.marketplace_directory_json(p_row public.business_directory) returns jsonb
language sql stable as $$
  select to_jsonb(p_row) - 'created_by' - 'updated_by'
$$;

create or replace function app.marketplace_rebuild(p_org uuid, p_plan jsonb, p_verified boolean)
returns public.business_directory
language plpgsql security definer set search_path = public as $$
declare
  v_org public.organizations%rowtype;
  v_prev public.business_directory%rowtype;
  v_store public.storefronts%rowtype;
  v_branch public.branches%rowtype;
  v_row public.business_directory%rowtype;
  v_has_store boolean;
  v_hours jsonb;
  v_holidays jsonb;
  v_locations jsonb;
  v_social jsonb;
  v_priority boolean;
  v_custom boolean;
  v_timezone text;
  v_tags text[];
  v_story text;
begin
  select * into v_org from public.organizations where id = p_org;
  if not found then
    delete from public.business_directory where organization_id = p_org;
    delete from public.search_documents where kind = 'business' and ref_id = p_org;
    return null;
  end if;
  select * into v_prev from public.business_directory where organization_id = p_org for update;
  select * into v_store from public.storefronts where organization_id = p_org;
  v_has_store := found;
  select * into v_branch from public.branches
   where organization_id = p_org and is_active and deleted_at is null
   order by is_default desc, name, id limit 1;
  v_hours := case
    when v_has_store and exists (select 1 from jsonb_each(v_store.hours) e
                                  where jsonb_typeof(e.value) = 'array' and jsonb_array_length(e.value) > 0)
      then v_store.hours
    else coalesce(v_branch.opening_hours -> 'weekly', '{}'::jsonb) end;
  v_holidays := case
    when v_has_store and jsonb_array_length(v_store.holidays) > 0
      then (select jsonb_agg(h ->> 'date' order by h ->> 'date') from jsonb_array_elements(v_store.holidays) h)
    else coalesce(v_branch.opening_hours -> 'holidays', '[]'::jsonb) end;
  select coalesce(jsonb_agg(jsonb_build_object(
      'branchId', b.id, 'name', b.name, 'line1', b.address ->> 'line1', 'line2', b.address ->> 'line2',
      'city', b.address ->> 'city', 'state', b.address ->> 'state', 'postalCode', b.address ->> 'postalCode',
      'latitude', b.latitude, 'longitude', b.longitude, 'phone', b.phone, 'isPrimary', b.rn = 1) order by b.rn), '[]'::jsonb)
    into v_locations
    from (select br.*, row_number() over (order by br.is_default desc, br.name, br.id) as rn
            from public.branches br where br.organization_id = p_org and br.is_active and br.deleted_at is null) b;
  v_social := coalesce((select jsonb_object_agg(k, v) from jsonb_each_text(coalesce(v_org.contact -> 'socialLinks', '{}'::jsonb)) as s(k, v)
                         where k in ('instagram', 'facebook', 'youtube', 'x', 'linkedin', 'google_maps') and v ~* '^https://'), '{}'::jsonb)
              || case when v_has_store then v_store.social else '{}'::jsonb end;
  v_priority := coalesce((p_plan ->> 'priority')::boolean, v_prev.priority_rank > 0, false);
  v_custom := coalesce((p_plan ->> 'customTheme')::boolean, v_prev.custom_theme_allowed, false);
  -- an unknown zone would break every open-now check; fall back to IST
  v_timezone := case when exists (select 1 from pg_timezone_names where name = v_org.timezone) then v_org.timezone else 'Asia/Kolkata' end;
  insert into public.business_directory as d (
    organization_id, slug, display_name, tagline, categories, primary_category, city, state_code, latitude,
    longitude, locations, contact, social, is_verified, rating_avg, rating_count, has_live_offers, is_featured,
    priority_rank, custom_theme_allowed, follower_count, joined_at, logo_file_id, cover_file_id, brand_color,
    theme_preset, ordering_mode, hours, holidays, timezone, is_listed, refreshed_at)
  values (
    p_org, v_org.slug, v_org.display_name,
    case when v_has_store then v_store.hero ->> 'subtitle' end,
    v_org.category_keys, v_org.category_keys[1],
    v_branch.address ->> 'city', coalesce(v_branch.address ->> 'stateCode', v_org.state_code::text),
    case when v_branch.latitude is not null and v_branch.longitude is not null then v_branch.latitude end,
    case when v_branch.latitude is not null and v_branch.longitude is not null then v_branch.longitude end,
    v_locations,
    jsonb_build_object(
      'phone', coalesce(case when v_has_store then v_store.contact ->> 'phone' end, v_org.contact ->> 'phone'),
      'whatsapp', coalesce(case when v_has_store then v_store.contact ->> 'whatsapp' end, v_org.contact ->> 'whatsapp'),
      'email', coalesce(case when v_has_store then v_store.contact ->> 'email' end, v_org.contact ->> 'email'),
      'website', coalesce(case when v_has_store then v_store.contact ->> 'website' end, v_org.contact ->> 'website'),
      'showCall', coalesce((case when v_has_store then v_store.contact ->> 'showCall' end)::boolean, true),
      'showWhatsapp', coalesce((case when v_has_store then v_store.contact ->> 'showWhatsapp' end)::boolean, true),
      'showDirections', coalesce((case when v_has_store then v_store.contact ->> 'showDirections' end)::boolean, true)),
    v_social,
    coalesce(v_prev.is_verified, false) or v_org.verified_at is not null or coalesce(p_verified, false),
    coalesce((select rating_avg from public.business_ratings where organization_id = p_org), 0),
    coalesce((select rating_count from public.business_ratings where organization_id = p_org), 0),
    exists (select 1 from public.live_offers where organization_id = p_org and is_active),
    coalesce(v_prev.is_featured, false),
    case when v_priority then 1 else 0 end,
    v_custom,
    (select count(*) from public.follows where organization_id = p_org),
    v_org.created_at, v_org.logo_file_id,
    case when v_has_store then coalesce((v_store.hero ->> 'imageFileId')::uuid, v_store.gallery_file_ids[1]) end,
    v_org.brand_color,
    case when v_custom and v_has_store then v_store.theme_preset else 'calm' end,
    case when v_has_store then v_store.ordering_mode else 'enquiry' end,
    v_hours, v_holidays, v_timezone,
    v_org.status = 'active' and v_org.deleted_at is null and (not v_has_store or v_store.is_published),
    now())
  on conflict (organization_id) do update set
    slug = excluded.slug, display_name = excluded.display_name, tagline = excluded.tagline,
    categories = excluded.categories, primary_category = excluded.primary_category, city = excluded.city,
    state_code = excluded.state_code, latitude = excluded.latitude, longitude = excluded.longitude,
    locations = excluded.locations, contact = excluded.contact, social = excluded.social,
    is_verified = excluded.is_verified, rating_avg = excluded.rating_avg, rating_count = excluded.rating_count,
    has_live_offers = excluded.has_live_offers, is_featured = excluded.is_featured,
    priority_rank = excluded.priority_rank, custom_theme_allowed = excluded.custom_theme_allowed,
    follower_count = excluded.follower_count, joined_at = excluded.joined_at, logo_file_id = excluded.logo_file_id,
    cover_file_id = excluded.cover_file_id, brand_color = excluded.brand_color, theme_preset = excluded.theme_preset,
    ordering_mode = excluded.ordering_mode, hours = excluded.hours, holidays = excluded.holidays,
    timezone = excluded.timezone, is_listed = excluded.is_listed, refreshed_at = excluded.refreshed_at
  returning * into v_row;
  -- the business's own search document, then every document of the business takes its location
  v_story := coalesce(case when v_has_store then v_store.story end, v_org.story);
  select coalesce(array_agg(t order by ord), '{}') into v_tags
    from (select lower(btrim(u.t)) as t, min(u.ord) as ord
            from unnest(array_append(v_row.categories, v_row.city)) with ordinality as u(t, ord)
           where coalesce(btrim(u.t), '') <> ''
           group by lower(btrim(u.t)) order by min(u.ord) limit 20) x;
  insert into public.search_documents (kind, ref_id, organization_id, title, body, tags, slug, category_key, latitude, longitude)
  values ('business', p_org, p_org, v_row.display_name,
          left(btrim(regexp_replace(concat_ws(' ', v_row.tagline, v_story), '\s+', ' ', 'g')), 2000),
          v_tags, v_row.slug::text, v_row.primary_category, v_row.latitude, v_row.longitude)
  on conflict (kind, ref_id) do update set
    title = excluded.title, body = excluded.body, tags = excluded.tags, slug = excluded.slug,
    category_key = excluded.category_key, latitude = excluded.latitude, longitude = excluded.longitude;
  update public.search_documents set latitude = v_row.latitude, longitude = v_row.longitude
   where organization_id = p_org and kind <> 'business'
     and (latitude is distinct from v_row.latitude or longitude is distinct from v_row.longitude);
  return v_row;
end $$;

-- Rebuilds one row now: the worker (consumed events), platform admins, and the business's own
-- storefront or profile managers after an edit. Plan flags (Pro priority / custom theme) and a
-- verification decision come from the caller; null keeps the stored ones.
create or replace function public.marketplace_refresh_business(p_org uuid, p_plan jsonb default null, p_verified boolean default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.business_directory%rowtype;
begin
  if not app.marketplace_is_service() and not app.is_platform_admin()
     and not app.has_permission(p_org, 'storefront.manage') and not app.has_permission(p_org, 'organization.manage') then
    if auth.uid() is null then
      raise exception 'UNAUTHENTICATED: sign in' using errcode = '28000';
    end if;
    raise exception 'FORBIDDEN: storefront.manage required' using errcode = '42501';
  end if;
  if p_plan is not null and jsonb_typeof(p_plan) <> 'object' then
    raise exception 'VALIDATION_FAILED: plan flags must be an object';
  end if;
  v_row := app.marketplace_rebuild(p_org, p_plan, p_verified);
  if v_row.organization_id is null then
    return null;
  end if;
  return app.marketplace_directory_json(v_row);
end $$;

-- Job: rows whose organization, branches or storefront changed after their last refresh.
create or replace function public.marketplace_refresh_stale(p_limit integer default 200) returns integer
language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_count integer := 0;
begin
  perform app.marketplace_require_service();
  for v_org in
    select d.organization_id from public.business_directory d
      join public.organizations o on o.id = d.organization_id
     where o.updated_at > d.refreshed_at
        or exists (select 1 from public.branches b where b.organization_id = d.organization_id and b.updated_at > d.refreshed_at)
        or exists (select 1 from public.storefronts s where s.organization_id = d.organization_id and s.updated_at > d.refreshed_at)
     order by d.refreshed_at, d.organization_id
     limit least(greatest(coalesce(p_limit, 200), 1), 1000)
  loop
    perform app.marketplace_rebuild(v_org, null, null);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- Platform curation of featured businesses.
create or replace function public.marketplace_set_featured(p_org uuid, p_featured boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.business_directory%rowtype;
begin
  if not app.marketplace_is_service() and not app.is_platform_admin() then
    raise exception 'FORBIDDEN: platform admin only' using errcode = '42501';
  end if;
  update public.business_directory set is_featured = coalesce(p_featured, false)
   where organization_id = p_org returning * into v_row;
  if not found then
    return null;
  end if;
  return app.marketplace_directory_json(v_row);
end $$;

-- -----------------------------------------------------------------------------
-- Storefronts
-- -----------------------------------------------------------------------------
create or replace function public.marketplace_save_storefront(p_org uuid, p_settings jsonb, p_expected_version integer, p_plan jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_row public.storefronts%rowtype;
begin
  v_user := app.marketplace_require(p_org, 'storefront.manage');
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'VALIDATION_FAILED: settings must be an object';
  end if;
  select * into v_row from public.storefronts where organization_id = p_org for update;
  if not found then
    if coalesce(p_expected_version, 0) <> 0 then
      raise exception 'CONFLICT: storefront version 0 does not match expected %', p_expected_version;
    end if;
    insert into public.storefronts (
      organization_id, theme_preset, hero, story, gallery_file_ids, social, contact, hours, holidays,
      service_areas, delivery, ordering_mode, is_published, seo, created_by, updated_by)
    values (
      p_org, coalesce(p_settings ->> 'theme_preset', 'calm'), coalesce(p_settings -> 'hero', '{}'::jsonb),
      p_settings ->> 'story',
      coalesce(array(select jsonb_array_elements_text(p_settings -> 'gallery_file_ids')::uuid), '{}'),
      coalesce(p_settings -> 'social', '{}'::jsonb), coalesce(p_settings -> 'contact', '{}'::jsonb),
      coalesce(p_settings -> 'hours', '{}'::jsonb), coalesce(p_settings -> 'holidays', '[]'::jsonb),
      coalesce(p_settings -> 'service_areas', '[]'::jsonb), coalesce(p_settings -> 'delivery', '{}'::jsonb),
      coalesce(p_settings ->> 'ordering_mode', 'enquiry'), coalesce((p_settings ->> 'is_published')::boolean, true),
      coalesce(p_settings -> 'seo', '{}'::jsonb), v_user, v_user)
    returning * into v_row;
  else
    if v_row.version <> p_expected_version then
      raise exception 'CONFLICT: storefront version % does not match expected %', v_row.version, p_expected_version;
    end if;
    update public.storefronts set
      theme_preset = coalesce(p_settings ->> 'theme_preset', 'calm'),
      hero = coalesce(p_settings -> 'hero', '{}'::jsonb),
      story = p_settings ->> 'story',
      gallery_file_ids = coalesce(array(select jsonb_array_elements_text(p_settings -> 'gallery_file_ids')::uuid), '{}'),
      social = coalesce(p_settings -> 'social', '{}'::jsonb),
      contact = coalesce(p_settings -> 'contact', '{}'::jsonb),
      hours = coalesce(p_settings -> 'hours', '{}'::jsonb),
      holidays = coalesce(p_settings -> 'holidays', '[]'::jsonb),
      service_areas = coalesce(p_settings -> 'service_areas', '[]'::jsonb),
      delivery = coalesce(p_settings -> 'delivery', '{}'::jsonb),
      ordering_mode = coalesce(p_settings ->> 'ordering_mode', 'enquiry'),
      is_published = coalesce((p_settings ->> 'is_published')::boolean, true),
      seo = coalesce(p_settings -> 'seo', '{}'::jsonb),
      updated_by = v_user
    where organization_id = p_org
    returning * into v_row;
  end if;
  perform app.marketplace_rebuild(p_org, p_plan, null);
  return to_jsonb(v_row) - 'created_by' - 'updated_by';
end $$;

-- The storefront page for anyone: listed businesses only, public fields only.
create or replace function public.marketplace_storefront_public(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'business', app.marketplace_directory_json(d),
    'settings', jsonb_build_object(
      'hero', coalesce(s.hero, '{}'::jsonb),
      'story', s.story,
      'gallery_file_ids', coalesce(to_jsonb(s.gallery_file_ids), '[]'::jsonb),
      'holidays', case when s.organization_id is not null and jsonb_array_length(s.holidays) > 0 then s.holidays
                       else (select coalesce(jsonb_agg(jsonb_build_object('date', h, 'label', null)), '[]'::jsonb)
                               from jsonb_array_elements_text(d.holidays) h) end,
      'service_areas', coalesce(s.service_areas, '[]'::jsonb),
      'delivery', coalesce(s.delivery, '{}'::jsonb),
      'seo', coalesce(s.seo, '{}'::jsonb)),
    'rating', jsonb_build_object(
      'rating_avg', coalesce(r.rating_avg, 0),
      'rating_count', coalesce(r.rating_count, 0),
      'histogram', coalesce(r.histogram, '{"1": 0, "2": 0, "3": 0, "4": 0, "5": 0}'::jsonb)))
  from public.business_directory d
  left join public.storefronts s on s.organization_id = d.organization_id
  left join public.business_ratings r on r.organization_id = d.organization_id
  where d.slug = p_slug::citext and d.is_listed
$$;

-- -----------------------------------------------------------------------------
-- Discovery: directory, search, suggestions, category counts, product pages, sitemap
-- -----------------------------------------------------------------------------
create or replace function app.marketplace_business_matches(
  p_row public.business_directory, p_categories text[], p_city text, p_open_now boolean,
  p_verified boolean, p_has_offers boolean, p_min_rating numeric, p_at timestamptz
) returns boolean
language sql stable as $$
  select p_row.is_listed
    and (p_categories is null or cardinality(p_categories) = 0 or p_row.categories && p_categories)
    and (p_city is null or lower(p_row.city) = lower(p_city))
    and (not coalesce(p_verified, false) or p_row.is_verified)
    and (not coalesce(p_has_offers, false) or p_row.has_live_offers)
    and (p_min_rating is null or p_row.rating_avg >= p_min_rating)
    and (not coalesce(p_open_now, false) or app.marketplace_is_open(p_row.hours, p_row.holidays, p_row.timezone, p_at))
$$;

create or replace function app.marketplace_check_sort(p_sort text, p_lat double precision, p_lng double precision)
returns void
language plpgsql immutable as $$
begin
  if p_sort not in ('relevance', 'featured', 'distance', 'rating', 'newest', 'name') then
    raise exception 'VALIDATION_FAILED: unknown sort %', p_sort;
  end if;
  if p_sort = 'distance' and (p_lat is null or p_lng is null) then
    raise exception 'MARKETPLACE_LOCATION_REQUIRED: distance needs a location';
  end if;
end $$;

-- The directory (keyset paged): listed businesses with filters and sorts; the radius pre-filters on a
-- bounding box before the haversine check. Callers ask for limit + 1 rows (at most 501 for maps).
create or replace function public.marketplace_list_directory(
  p_lat double precision default null, p_lng double precision default null, p_radius_km double precision default null,
  p_categories text[] default null, p_city text default null, p_open_now boolean default false,
  p_verified boolean default false, p_has_offers boolean default false, p_min_rating numeric default null,
  p_sort text default 'featured', p_limit integer default 21, p_cursor jsonb default null
) returns table (entry jsonb, distance_km numeric, sort_num numeric, sort_text text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_sort text := coalesce(p_sort, 'featured');
  v_box double precision := case when p_radius_km is null then null else p_radius_km / 111.0 end;
begin
  if v_sort = 'relevance' then v_sort := 'featured'; end if;
  perform app.marketplace_check_sort(v_sort, p_lat, p_lng);
  return query
  with c as (
    select d, case when p_lat is null or d.latitude is null then null
                   else round(app.marketplace_distance_km(p_lat, p_lng, d.latitude, d.longitude)::numeric, 3) end as dist
      from public.business_directory d
     where app.marketplace_business_matches(d, p_categories, p_city, p_open_now, p_verified, p_has_offers, p_min_rating, now())
       and (v_box is null or (d.latitude between p_lat - v_box and p_lat + v_box
                              and d.longitude between p_lng - v_box / greatest(cos(radians(p_lat)), 0.01)
                                                  and p_lng + v_box / greatest(cos(radians(p_lat)), 0.01)))
  ), s as (
    select c.d, c.dist,
      case v_sort
        when 'featured' then (case when (c.d).is_featured then 100000 else 0 end) + (c.d).priority_rank * 1000 + round((c.d).rating_avg * 100)
        when 'distance' then c.dist
        when 'rating' then round((c.d).rating_avg * 100) * 100000 + least((c.d).rating_count, 99999)
        when 'newest' then floor(extract(epoch from (c.d).joined_at) * 1000)
        else null end::numeric as n,
      case when v_sort = 'name' then lower((c.d).display_name) end as t,
      (c.d).organization_id::text as id
    from c
    where (p_radius_km is null or (c.dist is not null and c.dist <= p_radius_km))
      and (v_sort <> 'distance' or c.dist is not null)
  )
  select app.marketplace_directory_json(s.d), s.dist, s.n, s.t
    from s
   where app.marketplace_after_cursor(v_sort, s.n, s.t, s.id, p_cursor)
   order by case when v_sort = 'name' then s.t end collate "C" asc,
            case when v_sort = 'distance' then s.n end asc,
            case when v_sort not in ('name', 'distance') then s.n end desc,
            s.id collate "C" asc
   limit least(greatest(coalesce(p_limit, 21), 1), 501);
end $$;

-- One search box for businesses, products and offers (ADR-0014): websearch and prefix tsqueries,
-- typo tolerance with pg_trgm (word_similarity / similarity), business filters from the directory.
create or replace function public.marketplace_search(
  p_query text, p_kinds text[] default null,
  p_lat double precision default null, p_lng double precision default null, p_radius_km double precision default null,
  p_categories text[] default null, p_city text default null, p_open_now boolean default false,
  p_verified boolean default false, p_has_offers boolean default false, p_min_rating numeric default null,
  p_sort text default 'relevance', p_limit integer default 21, p_cursor jsonb default null
) returns table (
  kind text, ref_id uuid, organization_id uuid, title text, body text, tags text[], slug text, category_key text,
  latitude double precision, longitude double precision, updated_at timestamptz, business_slug text,
  business_name text, score numeric, distance_km numeric, sort_num numeric, sort_text text, row_key text
)
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_q text := nullif(btrim(coalesce(p_query, '')), '');
  v_norm text;
  v_tsq tsquery;
  v_prefix tsquery;
  v_sort text := coalesce(p_sort, 'relevance');
begin
  if v_q is not null and length(v_q) > 100 then
    raise exception 'MARKETPLACE_SEARCH_QUERY_INVALID: at most 100 characters';
  end if;
  if v_q is null and v_sort = 'relevance' then v_sort := 'featured'; end if;
  perform app.marketplace_check_sort(v_sort, p_lat, p_lng);
  if v_q is not null then
    v_norm := app.marketplace_normalize(v_q);
    v_tsq := websearch_to_tsquery('simple', v_q);
    v_prefix := app.marketplace_prefix_tsquery(v_norm);
    if v_norm = '' then
      raise exception 'MARKETPLACE_SEARCH_QUERY_INVALID: type at least two letters';
    end if;
  end if;
  return query
  with c as (
    select doc.*, bd.slug::text as b_slug, bd.display_name as b_name, bd.rating_avg as b_rating,
           bd.rating_count as b_count, bd.is_featured as b_featured, bd.priority_rank as b_rank,
           case when p_lat is null or doc.latitude is null then null
                else round(app.marketplace_distance_km(p_lat, p_lng, doc.latitude, doc.longitude)::numeric, 3) end as dist,
           case when v_norm is null then 0::numeric else round(greatest(
             case when app.marketplace_normalize(doc.title) = v_norm then 1.0 else 0 end,
             case when app.marketplace_normalize(doc.title) like v_norm || '%' then 0.9 else 0 end,
             case when to_tsvector('simple', doc.title) @@ v_prefix then 0.8 else 0 end,
             case when doc.search @@ v_prefix or doc.search @@ v_tsq then 0.6 else 0 end,
             word_similarity(v_norm, doc.trigram_source) * 0.5,
             similarity(doc.trigram_source, v_norm) * 0.5)::numeric, 6) end as sc
      from public.search_documents doc
      join public.business_directory bd on bd.organization_id = doc.organization_id
     where app.marketplace_business_matches(bd, p_categories, p_city, p_open_now, p_verified, p_has_offers, p_min_rating, now())
       and (p_kinds is null or cardinality(p_kinds) = 0 or doc.kind = any (p_kinds))
       and (v_norm is null or doc.search @@ v_prefix or doc.search @@ v_tsq
            or v_norm <% doc.trigram_source or doc.trigram_source % v_norm)
  ), s as (
    select c.*,
      case v_sort
        when 'relevance' then c.sc
        when 'featured' then (case when c.b_featured then 100000 else 0 end) + c.b_rank * 1000 + round(c.b_rating * 100)
        when 'distance' then c.dist
        when 'rating' then round(c.b_rating * 100) * 100000 + least(c.b_count, 99999)
        when 'newest' then floor(extract(epoch from c.updated_at) * 1000)
        else null end::numeric as n,
      case when v_sort = 'name' then lower(c.title) end as t,
      c.kind || ':' || c.ref_id::text as rk
    from c
    where (v_norm is null or c.sc > 0)
      and (p_radius_km is null or (c.dist is not null and c.dist <= p_radius_km))
      and (v_sort <> 'distance' or c.dist is not null)
  )
  select s.kind, s.ref_id, s.organization_id, s.title, s.body, s.tags, s.slug, s.category_key, s.latitude,
         s.longitude, s.updated_at, s.b_slug, s.b_name, s.sc, s.dist, s.n, s.t, s.rk
    from s
   where app.marketplace_after_cursor(v_sort, s.n, s.t, s.rk, p_cursor)
   order by case when v_sort = 'name' then s.t end collate "C" asc,
            case when v_sort = 'distance' then s.n end asc,
            case when v_sort not in ('name', 'distance') then s.n end desc,
            s.rk collate "C" asc
   limit least(greatest(coalesce(p_limit, 21), 1), 51);
end $$;

-- Instant suggestions: titles starting with the prefix first, then titles with a word starting with it.
create or replace function public.marketplace_suggest(p_prefix text, p_limit integer default 8)
returns table (kind text, ref_id uuid, organization_id uuid, title text, business_slug text, slug text)
language plpgsql stable security definer set search_path = public, extensions as $$
declare v_prefix text := app.marketplace_normalize(p_prefix);
begin
  if length(v_prefix) < 2 or length(v_prefix) > 100 then
    raise exception 'MARKETPLACE_SEARCH_QUERY_INVALID: type at least two letters';
  end if;
  return query
  select x.kind, x.ref_id, x.organization_id, x.title, x.b_slug, x.slug
    from (
      select distinct on (doc.kind, lower(doc.title)) doc.kind, doc.ref_id, doc.organization_id, doc.title,
             bd.slug::text as b_slug, doc.slug,
             case when app.marketplace_normalize(doc.title) like v_prefix || '%' then 0 else 1 end as rank
        from public.search_documents doc
        join public.business_directory bd on bd.organization_id = doc.organization_id and bd.is_listed
       where doc.title ilike '%' || v_prefix || '%'
         and (app.marketplace_normalize(doc.title) like v_prefix || '%'
              or app.marketplace_normalize(doc.title) like '% ' || v_prefix || '%')
       order by doc.kind, lower(doc.title), doc.ref_id) x
   order by x.rank, length(x.title), x.title collate "C", x.ref_id
   limit least(greatest(coalesce(p_limit, 8), 1), 10);
end $$;

-- Distinct listed businesses per group ({groupKey: [categoryKey, ...]}).
create or replace function public.marketplace_category_counts(p_groups jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(g.key, (
           select count(*) from public.business_directory d
            where d.is_listed and d.categories && array(select jsonb_array_elements_text(g.value)))), '{}'::jsonb)
    from jsonb_each(coalesce(p_groups, '{}'::jsonb)) g
   where jsonb_typeof(g.value) = 'array'
$$;

-- A published product page of a listed business.
create or replace function public.marketplace_product_public(p_slug text, p_product_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('business', app.marketplace_directory_json(d),
                            'product', to_jsonb(p) - 'created_by' - 'updated_by')
    from public.business_directory d
    join public.public_products p on p.organization_id = d.organization_id and p.slug = p_product_slug
   where d.slug = p_slug::citext and d.is_listed
$$;

-- A listed business's products, featured first then newest (keyset on one descending number).
create or replace function public.marketplace_business_products(p_org uuid, p_limit integer default 13, p_cursor jsonb default null)
returns table (product jsonb, sort_num numeric)
language sql stable security definer set search_path = public as $$
  select to_jsonb(p) - 'created_by' - 'updated_by', k.n
    from public.public_products p
    cross join lateral (select ((case when p.is_featured then 10000000000000 else 0 end)
                                 + floor(extract(epoch from p.published_at) * 1000))::numeric as n) k
   where p.organization_id = p_org and app.marketplace_visible(p_org)
     and app.marketplace_after_cursor('newest', k.n, null, p.product_id::text, p_cursor)
   order by k.n desc, p.product_id::text collate "C"
   limit least(greatest(coalesce(p_limit, 13), 1), 51)
$$;

-- Sitemap rows of listed businesses (keyset on updated time).
create or replace function public.marketplace_sitemap(p_kind text, p_limit integer default 10000, p_cursor jsonb default null)
returns table (business_slug text, slug text, updated_at timestamptz, row_id text, sort_num numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_kind not in ('businesses', 'products', 'offers') then
    raise exception 'VALIDATION_FAILED: unknown sitemap section %', p_kind;
  end if;
  return query
  select r.business_slug, r.slug, r.updated_at, r.row_id, r.n
    from (
      select d.slug::text as business_slug, d.slug::text as slug, d.refreshed_at as updated_at,
             d.organization_id::text as row_id, floor(extract(epoch from d.refreshed_at) * 1000)::numeric as n
        from public.business_directory d where p_kind = 'businesses' and d.is_listed
      union all
      select d.slug::text, p.slug, p.updated_at, p.product_id::text, floor(extract(epoch from p.updated_at) * 1000)::numeric
        from public.public_products p join public.business_directory d on d.organization_id = p.organization_id and d.is_listed
       where p_kind = 'products'
      union all
      select d.slug::text, o.campaign_id::text, o.updated_at, o.campaign_id::text, floor(extract(epoch from o.updated_at) * 1000)::numeric
        from public.live_offers o join public.business_directory d on d.organization_id = o.organization_id and d.is_listed
       where p_kind = 'offers' and o.is_active and o.starts_at <= now() and (o.ends_at is null or o.ends_at > now())
    ) r
   where app.marketplace_after_cursor('newest', r.n, null, r.row_id, p_cursor)
   order by r.n desc, r.row_id collate "C"
   limit least(greatest(coalesce(p_limit, 10000), 1), 50001);
end $$;

-- -----------------------------------------------------------------------------
-- Follows and recent searches (signed-in customers)
-- -----------------------------------------------------------------------------
create or replace function public.marketplace_follow(p_org uuid, p_correlation_id text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_user uuid := app.marketplace_require_user(); v_inserted integer;
begin
  if not exists (select 1 from public.business_directory where organization_id = p_org and is_listed) then
    raise exception 'MARKETPLACE_BUSINESS_NOT_FOUND: %', p_org;
  end if;
  insert into public.follows (user_id, organization_id, created_by, updated_by)
  values (v_user, p_org, v_user, v_user)
  on conflict (user_id, organization_id) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return false;
  end if;
  -- the directory row is locked by the update, so concurrent follows count exactly
  update public.business_directory set follower_count = follower_count + 1 where organization_id = p_org;
  perform app.append_event('BusinessFollowed', 1, p_org, v_user,
    jsonb_build_object('organizationId', p_org, 'userId', v_user), p_correlation_id);
  return true;
end $$;

create or replace function public.marketplace_unfollow(p_org uuid, p_correlation_id text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_user uuid := app.marketplace_require_user(); v_deleted integer;
begin
  delete from public.follows where user_id = v_user and organization_id = p_org;
  get diagnostics v_deleted = row_count;
  if v_deleted = 0 then
    return false;
  end if;
  update public.business_directory set follower_count = greatest(follower_count - 1, 0) where organization_id = p_org;
  perform app.append_event('BusinessUnfollowed', 1, p_org, v_user,
    jsonb_build_object('organizationId', p_org, 'userId', v_user), p_correlation_id);
  return true;
end $$;

-- notifications' FollowerLookup (worker only).
create or replace function public.marketplace_follower_user_ids(p_org uuid) returns setof uuid
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.marketplace_require_service();
  return query select f.user_id from public.follows f where f.organization_id = p_org order by f.created_at, f.user_id;
end $$;

-- Keeps the newest ten per user; a repeated query (normalised) moves to the top.
create or replace function public.marketplace_record_search(p_query text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := app.marketplace_require_user();
  v_query text := btrim(regexp_replace(coalesce(p_query, ''), '\s+', ' ', 'g'));
  v_norm text := app.marketplace_normalize(p_query);
begin
  if length(v_query) = 0 or length(v_query) > 100 then
    raise exception 'VALIDATION_FAILED: queries are 1 to 100 characters';
  end if;
  if v_norm = '' then
    return;
  end if;
  insert into public.recent_searches (user_id, query, normalized_query, searched_at, created_by, updated_by)
  values (v_user, v_query, v_norm, now(), v_user, v_user)
  on conflict (user_id, normalized_query) do update set query = excluded.query, searched_at = excluded.searched_at;
  delete from public.recent_searches r
   where r.user_id = v_user
     and r.normalized_query not in (select k.normalized_query from public.recent_searches k
                                     where k.user_id = v_user order by k.searched_at desc, k.normalized_query limit 10);
end $$;

-- -----------------------------------------------------------------------------
-- Announcements and targeted messages (ADR-0126)
-- -----------------------------------------------------------------------------
-- The publish unit of work: state and version check, then for a segment the per-organization lock,
-- the one-hour segment cooldown, consent, a linked account and the weekly cap of two (rows of the
-- message log in the last seven days); the log rows, the delivery summary and AnnouncementPublished
-- commit together. The scheduled job calls it with the service role.
create or replace function public.marketplace_publish_announcement(
  p_announcement_id uuid, p_expected_version integer, p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid;
  v_row public.announcements%rowtype;
  v_now timestamptz := date_trunc('milliseconds', now());
  v_last timestamptz;
  v_candidates integer := 0;
  v_no_consent integer := 0;
  v_not_linked integer := 0;
  v_capped integer := 0;
  v_recipients integer := 0;
begin
  select * into v_row from public.announcements where id = p_announcement_id for update;
  if not found then
    raise exception 'MARKETPLACE_ANNOUNCEMENT_NOT_FOUND: %', p_announcement_id;
  end if;
  begin
    v_user := app.marketplace_require(v_row.organization_id, 'announcement.publish');
  exception when insufficient_privilege then
    -- another organization's announcement is reported as not found, never as forbidden
    if not app.is_member(v_row.organization_id) then
      raise exception 'MARKETPLACE_ANNOUNCEMENT_NOT_FOUND: %', p_announcement_id;
    end if;
    raise;
  end;
  if v_row.status = 'published' then
    raise exception 'INVALID_STATE_TRANSITION: the announcement is already published';
  end if;
  if p_expected_version is not null and v_row.version <> p_expected_version then
    raise exception 'CONFLICT: announcement version % does not match expected %', v_row.version, p_expected_version;
  end if;
  if v_row.audience = 'segment' then
    perform pg_advisory_xact_lock(hashtextextended('marketplace.targeted:' || v_row.organization_id::text, 0));
    if not app.marketplace_segment_in_org(v_row.segment_id, v_row.organization_id) then
      raise exception 'MARKETPLACE_SEGMENT_NOT_FOUND: %', v_row.segment_id;
    end if;
    select max(a.published_at) into v_last from public.announcements a
     where a.organization_id = v_row.organization_id and a.segment_id = v_row.segment_id and a.status = 'published';
    if v_last is not null and v_now < v_last + interval '60 minutes' then
      raise exception 'MARKETPLACE_SEGMENT_COOLDOWN: retry after %', app.marketplace_iso(v_last + interval '60 minutes');
    end if;
    with members as (
      select m.customer_id from public.customers_in_segment(v_row.segment_id, v_row.organization_id) m
    ), cand as (
      select c.id, c.user_id,
             coalesce((c.consent ->> 'marketing')::boolean, false) as consent,
             (select count(*) from public.targeted_message_log l
               where l.organization_id = v_row.organization_id and l.customer_id = c.id
                 and l.sent_at > v_now - interval '7 days') as sent
        from members m
        join public.customers c on c.id = m.customer_id and c.organization_id = v_row.organization_id
    ), ins as (
      insert into public.targeted_message_log (organization_id, customer_id, user_id, announcement_id, segment_id, sent_at, created_by, updated_by)
      select v_row.organization_id, cand.id, cand.user_id, v_row.id, v_row.segment_id, v_now, v_user, v_user
        from cand where cand.consent and cand.user_id is not null and cand.sent < 2
      returning 1
    )
    select count(*)::int,
           (count(*) filter (where not cand.consent))::int,
           (count(*) filter (where cand.consent and cand.user_id is null))::int,
           (count(*) filter (where cand.consent and cand.user_id is not null and cand.sent >= 2))::int,
           (select count(*) from ins)::int
      into v_candidates, v_no_consent, v_not_linked, v_capped, v_recipients
      from cand;
  else
    select count(*)::int into v_candidates from public.follows where organization_id = v_row.organization_id;
    v_recipients := v_candidates;
  end if;
  update public.announcements set
    status = 'published', published_at = v_now, recipient_count = v_recipients,
    delivery_summary = jsonb_build_object('candidates', v_candidates, 'recipients', v_recipients,
      'skippedNoConsent', v_no_consent, 'skippedNotLinked', v_not_linked, 'skippedCapped', v_capped),
    updated_by = coalesce(v_user, updated_by)
  where id = v_row.id
  returning * into v_row;
  perform app.append_event('AnnouncementPublished', 1, v_row.organization_id, v_user,
    jsonb_build_object('organizationId', v_row.organization_id, 'announcementId', v_row.id, 'title', v_row.title,
      'publishedAt', app.marketplace_iso(v_row.published_at), 'audience', v_row.audience, 'segmentId', v_row.segment_id),
    p_correlation_id);
  return to_jsonb(v_row);
end $$;

-- Published follower announcements of a listed business, newest first (storefront feed).
create or replace function public.marketplace_public_announcements(p_org uuid, p_limit integer default 21, p_cursor jsonb default null)
returns table (id uuid, organization_id uuid, business_slug text, business_name text, business_logo_file_id uuid,
               title text, body text, media_file_ids uuid[], published_at timestamptz, sort_num numeric)
language sql stable security definer set search_path = public as $$
  select a.id, a.organization_id, d.slug::text, d.display_name, d.logo_file_id, a.title, a.body, a.media_file_ids,
         a.published_at, floor(extract(epoch from a.published_at) * 1000)::numeric
    from public.announcements a
    join public.business_directory d on d.organization_id = a.organization_id and d.is_listed
   where a.organization_id = p_org and a.status = 'published' and a.audience = 'followers'
     and app.marketplace_after_cursor('newest', floor(extract(epoch from a.published_at) * 1000)::numeric, null, a.id::text, p_cursor)
   order by a.published_at desc, a.id::text collate "C"
   limit least(greatest(coalesce(p_limit, 21), 1), 51)
$$;

-- The signed-in customer's followers feed.
create or replace function public.marketplace_followers_feed(p_limit integer default 21, p_cursor jsonb default null)
returns table (id uuid, organization_id uuid, business_slug text, business_name text, business_logo_file_id uuid,
               title text, body text, media_file_ids uuid[], published_at timestamptz, sort_num numeric)
language plpgsql stable security definer set search_path = public as $$
declare v_user uuid := app.marketplace_require_user();
begin
  return query
  select a.id, a.organization_id, d.slug::text, d.display_name, d.logo_file_id, a.title, a.body, a.media_file_ids,
         a.published_at, floor(extract(epoch from a.published_at) * 1000)::numeric
    from public.follows f
    join public.announcements a on a.organization_id = f.organization_id
    join public.business_directory d on d.organization_id = a.organization_id and d.is_listed
   where f.user_id = v_user and a.status = 'published' and a.audience = 'followers'
     and app.marketplace_after_cursor('newest', floor(extract(epoch from a.published_at) * 1000)::numeric, null, a.id::text, p_cursor)
   order by a.published_at desc, a.id::text collate "C"
   limit least(greatest(coalesce(p_limit, 21), 1), 51);
end $$;

-- notifications' SegmentAudienceLookup (worker only): accounts the latest message to the segment reached.
create or replace function public.marketplace_segment_recipients(p_org uuid, p_segment uuid) returns setof uuid
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.marketplace_require_service();
  return query
  select distinct l.user_id from public.targeted_message_log l
   where l.user_id is not null
     and l.announcement_id = (select a.id from public.announcements a
                               where a.organization_id = p_org and a.segment_id = p_segment and a.status = 'published'
                               order by a.published_at desc, a.id desc limit 1);
end $$;

-- ADR-0075: CustomerMerged moves the losers' log rows to the survivor (worker only). A row of an
-- announcement the survivor (or a smaller loser id) already holds is dropped instead.
create or replace function public.marketplace_fold_customers(p_org uuid, p_survivor uuid, p_losers uuid[]) returns integer
language plpgsql security definer set search_path = public as $$
declare v_deleted integer; v_moved integer;
begin
  perform app.marketplace_require_service();
  delete from public.targeted_message_log l
   where l.organization_id = p_org and l.customer_id = any (p_losers)
     and (exists (select 1 from public.targeted_message_log s
                   where s.announcement_id = l.announcement_id and s.customer_id = p_survivor)
          or exists (select 1 from public.targeted_message_log o
                      where o.announcement_id = l.announcement_id and o.customer_id = any (p_losers)
                        and o.customer_id < l.customer_id));
  get diagnostics v_deleted = row_count;
  update public.targeted_message_log set customer_id = p_survivor
   where organization_id = p_org and customer_id = any (p_losers);
  get diagnostics v_moved = row_count;
  return v_deleted + v_moved;
end $$;

-- -----------------------------------------------------------------------------
-- Read models fed by other contexts' events (worker only)
-- -----------------------------------------------------------------------------
create or replace function public.marketplace_activate_offer(p_offer jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid := (p_offer ->> 'organization_id')::uuid;
begin
  perform app.marketplace_require_service();
  insert into public.live_offers as o (campaign_id, organization_id, title, summary, type, starts_at, ends_at, is_active, end_reason)
  values ((p_offer ->> 'campaign_id')::uuid, v_org, p_offer ->> 'title', p_offer ->> 'summary',
          coalesce(p_offer ->> 'type', 'campaign'), (p_offer ->> 'starts_at')::timestamptz,
          (p_offer ->> 'ends_at')::timestamptz, true, null)
  on conflict (campaign_id) do update set
    title = excluded.title, summary = excluded.summary, type = excluded.type, starts_at = excluded.starts_at,
    ends_at = excluded.ends_at, is_active = true, end_reason = null
  where o.organization_id = excluded.organization_id;
  update public.business_directory set has_live_offers = true where organization_id = v_org;
end $$;

create or replace function public.marketplace_end_offer(p_org uuid, p_campaign uuid, p_reason text, p_at timestamptz)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.live_offers%rowtype;
begin
  perform app.marketplace_require_service();
  update public.live_offers set is_active = false, end_reason = p_reason
   where campaign_id = p_campaign and organization_id = p_org
  returning * into v_row;
  if not found then
    return null;
  end if;
  update public.business_directory
     set has_live_offers = exists (select 1 from public.live_offers where organization_id = p_org and is_active)
   where organization_id = p_org;
  return to_jsonb(v_row) - 'created_by' - 'updated_by';
end $$;

create or replace function public.marketplace_record_grant(p_org uuid, p_campaign uuid, p_event_id uuid, p_at timestamptz)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.marketplace_require_service();
  insert into public.offer_grant_events (event_id, campaign_id, organization_id, granted_at)
  values (p_event_id, p_campaign, p_org, coalesce(p_at, now()))
  on conflict (event_id) do nothing;
  delete from public.offer_grant_events where granted_at < now() - interval '30 days';
  update public.live_offers
     set recent_grants = (select count(*) from public.offer_grant_events g
                           where g.campaign_id = p_campaign and g.granted_at > now() - interval '7 days')
   where campaign_id = p_campaign and organization_id = p_org;
end $$;

-- reviews' RatingAggregateChanged. Per subject the newest announcement wins: a redelivered or
-- late-retried older one is ignored, an equal time applies. Business aggregates feed business_ratings
-- and the directory card; product aggregates are kept in product_ratings and copied onto the public
-- copy (the insert trigger below rates copies created later). Returns whether it was applied.
create or replace function public.marketplace_apply_rating(
  p_org uuid, p_subject_type text, p_subject_id uuid, p_count integer, p_average numeric, p_histogram jsonb,
  p_changed_at timestamptz
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_count integer := greatest(coalesce(p_count, 0), 0);
  v_avg numeric(3, 2) := case when coalesce(p_count, 0) <= 0 then 0 else round(coalesce(p_average, 0), 2) end;
  v_histogram jsonb := coalesce(p_histogram, '{"1": 0, "2": 0, "3": 0, "4": 0, "5": 0}'::jsonb);
  v_applied boolean;
begin
  perform app.marketplace_require_service();
  if p_subject_type is null or p_subject_type not in ('business', 'product') then
    raise exception 'VALIDATION_FAILED: unknown rating subject %', coalesce(p_subject_type, 'null');
  end if;
  if p_changed_at is null then
    raise exception 'VALIDATION_FAILED: changed_at is required';
  end if;
  if p_subject_type = 'business' then
    if not exists (select 1 from public.organizations where id = p_org) then
      return false;
    end if;
    insert into public.business_ratings as r (organization_id, rating_avg, rating_count, histogram, changed_at)
    values (p_org, v_avg, v_count, v_histogram, p_changed_at)
    on conflict (organization_id) do update set
      rating_avg = excluded.rating_avg, rating_count = excluded.rating_count, histogram = excluded.histogram,
      changed_at = excluded.changed_at
      where r.changed_at is null or r.changed_at <= excluded.changed_at
    returning true into v_applied;
    if coalesce(v_applied, false) then
      update public.business_directory set rating_avg = v_avg, rating_count = v_count where organization_id = p_org;
    end if;
    return coalesce(v_applied, false);
  end if;
  -- a product of another organization (or one that no longer exists) is never rated through this one
  if not exists (select 1 from public.products where id = p_subject_id and organization_id = p_org) then
    return false;
  end if;
  insert into public.product_ratings as r (product_id, organization_id, rating_avg, rating_count, histogram, changed_at)
  values (p_subject_id, p_org, v_avg, v_count, v_histogram, p_changed_at)
  on conflict (product_id) do update set
    rating_avg = excluded.rating_avg, rating_count = excluded.rating_count, histogram = excluded.histogram,
    changed_at = excluded.changed_at
    where r.changed_at <= excluded.changed_at
  returning true into v_applied;
  if coalesce(v_applied, false) then
    update public.public_products set rating_avg = v_avg, rating_count = v_count
     where product_id = p_subject_id and organization_id = p_org;
  end if;
  return coalesce(v_applied, false);
end $$;

-- A public copy created after its product was rated (first publish, or a republish) starts rated;
-- upserts of an existing copy never list the rating columns, so they keep theirs.
create or replace function app.marketplace_fill_product_rating() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_rating public.product_ratings%rowtype;
begin
  select * into v_rating from public.product_ratings
   where product_id = new.product_id and organization_id = new.organization_id;
  if found then
    new.rating_avg := v_rating.rating_avg;
    new.rating_count := v_rating.rating_count;
  end if;
  return new;
end $$;
create trigger public_products_fill_rating before insert on public.public_products
  for each row execute function app.marketplace_fill_product_rating();

-- -----------------------------------------------------------------------------
-- Grants. Supabase's default privileges grant EXECUTE on new public functions to anon and
-- authenticated; every function is revoked from public, anon and authenticated and granted back to
-- exactly its callers. Worker functions also refuse sessions inside (app.marketplace_require_service).
-- -----------------------------------------------------------------------------
revoke all on function
  app.marketplace_iso(timestamptz), app.marketplace_normalize(text), app.marketplace_prefix_tsquery(text),
  app.marketplace_search_vector(text, text[], text), app.marketplace_trigram_source(text, text[]),
  app.marketplace_distance_km(double precision, double precision, double precision, double precision),
  app.marketplace_is_open(jsonb, jsonb, text, timestamptz),
  app.marketplace_after_cursor(text, numeric, text, text, jsonb),
  app.marketplace_is_service(), app.marketplace_require_service(), app.marketplace_require_user(),
  app.marketplace_require(uuid, text), app.marketplace_visible(uuid), app.marketplace_segment_in_org(uuid, uuid),
  app.marketplace_guard_announcement(), app.marketplace_directory_json(public.business_directory),
  app.marketplace_rebuild(uuid, jsonb, boolean),
  app.marketplace_business_matches(public.business_directory, text[], text, boolean, boolean, boolean, numeric, timestamptz),
  app.marketplace_check_sort(text, double precision, double precision),
  app.marketplace_fill_product_rating()
from public, anon, authenticated;
-- policies evaluate these as the caller
grant execute on function app.marketplace_visible(uuid) to anon, authenticated;
grant execute on function app.marketplace_segment_in_org(uuid, uuid) to authenticated;

revoke all on function
  public.marketplace_refresh_business(uuid, jsonb, boolean),
  public.marketplace_refresh_stale(integer),
  public.marketplace_set_featured(uuid, boolean),
  public.marketplace_save_storefront(uuid, jsonb, integer, jsonb),
  public.marketplace_storefront_public(text),
  public.marketplace_list_directory(double precision, double precision, double precision, text[], text, boolean, boolean, boolean, numeric, text, integer, jsonb),
  public.marketplace_search(text, text[], double precision, double precision, double precision, text[], text, boolean, boolean, boolean, numeric, text, integer, jsonb),
  public.marketplace_suggest(text, integer),
  public.marketplace_category_counts(jsonb),
  public.marketplace_product_public(text, text),
  public.marketplace_business_products(uuid, integer, jsonb),
  public.marketplace_sitemap(text, integer, jsonb),
  public.marketplace_follow(uuid, text),
  public.marketplace_unfollow(uuid, text),
  public.marketplace_follower_user_ids(uuid),
  public.marketplace_record_search(text),
  public.marketplace_publish_announcement(uuid, integer, text),
  public.marketplace_public_announcements(uuid, integer, jsonb),
  public.marketplace_followers_feed(integer, jsonb),
  public.marketplace_segment_recipients(uuid, uuid),
  public.marketplace_fold_customers(uuid, uuid, uuid[]),
  public.marketplace_activate_offer(jsonb),
  public.marketplace_end_offer(uuid, uuid, text, timestamptz),
  public.marketplace_record_grant(uuid, uuid, uuid, timestamptz),
  public.marketplace_apply_rating(uuid, text, uuid, integer, numeric, jsonb, timestamptz)
from public, anon, authenticated;

-- public reads: anyone
grant execute on function
  public.marketplace_storefront_public(text),
  public.marketplace_list_directory(double precision, double precision, double precision, text[], text, boolean, boolean, boolean, numeric, text, integer, jsonb),
  public.marketplace_search(text, text[], double precision, double precision, double precision, text[], text, boolean, boolean, boolean, numeric, text, integer, jsonb),
  public.marketplace_suggest(text, integer),
  public.marketplace_category_counts(jsonb),
  public.marketplace_product_public(text, text),
  public.marketplace_business_products(uuid, integer, jsonb),
  public.marketplace_sitemap(text, integer, jsonb),
  public.marketplace_public_announcements(uuid, integer, jsonb)
to anon, authenticated, service_role;
-- signed-in users (permission or ownership checked inside), and the worker where it acts for them
grant execute on function
  public.marketplace_refresh_business(uuid, jsonb, boolean),
  public.marketplace_set_featured(uuid, boolean),
  public.marketplace_save_storefront(uuid, jsonb, integer, jsonb),
  public.marketplace_follow(uuid, text),
  public.marketplace_unfollow(uuid, text),
  public.marketplace_record_search(text),
  public.marketplace_publish_announcement(uuid, integer, text),
  public.marketplace_followers_feed(integer, jsonb)
to authenticated, service_role;
-- worker only
grant execute on function
  public.marketplace_refresh_stale(integer),
  public.marketplace_follower_user_ids(uuid),
  public.marketplace_segment_recipients(uuid, uuid),
  public.marketplace_fold_customers(uuid, uuid, uuid[]),
  public.marketplace_activate_offer(jsonb),
  public.marketplace_end_offer(uuid, uuid, text, timestamptz),
  public.marketplace_record_grant(uuid, uuid, uuid, timestamptz),
  public.marketplace_apply_rating(uuid, text, uuid, integer, numeric, jsonb, timestamptz)
to service_role;
