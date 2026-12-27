-- =============================================================================
-- engagement: prize catalog, provably fair lucky draws (commit-reveal), winners and the masked winners
-- wall, server-decided instant-win games, loyalty points (immutable ledger + FIFO lots) and tiers,
-- referrals. Every multi-row or event-producing write is a SQL function below; tables are read through
-- RLS. See docs/modules/engagement.md and ADR-0110 (draw protocol), ADR-0111 (entry pool, points lots,
-- merge fold), ADR-0112 (server-decided instant win).
-- Permissions draw.manage, draw.run, gift.manage and loyalty.manage come from the foundation; points
-- redemption at the counter uses voucher.redeem.
-- Hashes use the built-in sha256(bytea) (no extension schema needed); HMAC-SHA256 is built on it.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create or replace function app.engagement_iso(p_at timestamptz) returns text
language sql immutable as $$
  select case when p_at is null then null else to_char(p_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end
$$;

-- Member-facing check. Callers without a session are the worker or the application server (service
-- role); anon and authenticated callers always carry auth.uid().
create or replace function app.engagement_require_permission(p_org uuid, p_permission text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    if coalesce(auth.role(), '') in ('authenticated', 'anon') then
      raise exception 'UNAUTHENTICATED: sign in' using errcode = '28000';
    end if;
    return;
  end if;
  if not app.has_permission(p_org, p_permission) then
    raise exception 'FORBIDDEN: %', p_permission using errcode = '42501';
  end if;
end $$;

-- Server-only functions: the grant is the first line of defence, this the second.
create or replace function app.engagement_require_worker() returns void
language plpgsql stable set search_path = public as $$
begin
  if auth.uid() is not null or coalesce(auth.role(), '') in ('anon', 'authenticated') then
    raise exception 'FORBIDDEN: server only' using errcode = '42501';
  end if;
end $$;

-- The customer row is linked to the signed-in user (customer-facing RLS and functions).
create or replace function app.engagement_is_own_customer(p_customer uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and exists (select 1 from public.customers c where c.id = p_customer and c.user_id = auth.uid())
$$;

-- The user is linked to some customer of the organization (reads the program's public settings).
create or replace function app.engagement_is_customer_of(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and exists (select 1 from public.customers c where c.organization_id = p_org and c.user_id = auth.uid() and c.status = 'active')
$$;

-- "Rahul S.": mirrors maskName in packages/modules/engagement/src/domain/masked-identity.ts.
create or replace function app.engagement_mask_name(p_name text) returns text
language plpgsql immutable set search_path = public as $$
declare v_words text[]; v_initial text;
begin
  v_words := array_remove(regexp_split_to_array(coalesce(p_name, ''), '\s+'), '');
  if cardinality(v_words) = 0 then return 'Customer'; end if;
  if cardinality(v_words) = 1 then return v_words[1]; end if;
  v_initial := left(v_words[cardinality(v_words)], 1);
  if v_initial ~ '^[a-z]$' then v_initial := upper(v_initial); end if;
  return v_words[1] || ' ' || v_initial || '.';
end $$;

-- "+91 98XXX XX210": mirrors the kernel's Phone.masked() and maskPhone's fallback.
create or replace function app.engagement_mask_phone(p_phone text) returns text
language plpgsql immutable set search_path = public as $$
declare v_digits text; v_n integer;
begin
  if p_phone is null or btrim(p_phone) = '' then return null; end if;
  if p_phone ~ '^\+91[6-9][0-9]{9}$' then
    return '+91 ' || substr(p_phone, 4, 2) || 'XXX XX' || substr(p_phone, 11, 3);
  end if;
  v_digits := regexp_replace(p_phone, '\D', '', 'g');
  v_n := length(v_digits);
  if v_n < 6 then return 'XXXX'; end if;
  return '+' || left(v_digits, 2) || repeat('X', v_n - 5) || right(v_digits, 3);
end $$;

-- HMAC-SHA256 (RFC 2104) on the built-in sha256, so no extension schema is needed.
create or replace function app.engagement_hmac_sha256(p_key bytea, p_message bytea) returns bytea
language plpgsql immutable set search_path = public as $$
declare v_key bytea := p_key; v_ipad bytea; v_opad bytea; i integer;
begin
  if length(v_key) > 64 then v_key := sha256(v_key); end if;
  v_key := v_key || decode(repeat('00', 64 - length(v_key)), 'hex');
  v_ipad := v_key;
  v_opad := v_key;
  for i in 0..63 loop
    v_ipad := set_byte(v_ipad, i, get_byte(v_key, i) # 54);
    v_opad := set_byte(v_opad, i, get_byte(v_key, i) # 92);
  end loop;
  return sha256(v_opad || sha256(v_ipad || p_message));
end $$;

-- Per-draw pseudonym of the customer behind an entry: participantKey() in domain/draw/fairness.ts.
create or replace function app.engagement_participant_key(p_draw uuid, p_customer uuid) returns text
language sql immutable as $$
  select substr(encode(sha256(convert_to(p_draw::text || ':' || p_customer::text, 'UTF8')), 'hex'), 1, 16)
$$;

-- Tier a customer holds: the highest threshold their lifetime points reach, never below a reward floor
-- (evaluateTier in domain/loyalty/tiers.ts).
create or replace function app.engagement_tier_for(p_tiers jsonb, p_lifetime bigint, p_floor text) returns text
language sql immutable as $$
  with t as (
    select value ->> 'key' as key, (value ->> 'threshold')::bigint as threshold
      from jsonb_array_elements(coalesce(p_tiers, '[]'::jsonb))
  ), by_points as (
    select key, threshold from t where threshold <= p_lifetime order by threshold desc limit 1
  ), floor_tier as (
    select key, threshold from t where key = p_floor
  )
  select case
    when (select threshold from floor_tier) > coalesce((select threshold from by_points), -1) then (select key from floor_tier)
    else (select key from by_points)
  end
$$;

-- Segment of a roll by cumulative odds (segmentForRoll in domain/instant-win/decide-outcome.ts).
create or replace function app.engagement_segment_for_roll(p_segments jsonb, p_roll integer) returns integer
language plpgsql immutable as $$
declare v_cum integer := 0; v_seg record;
begin
  for v_seg in select value, ordinality - 1 as idx from jsonb_array_elements(p_segments) with ordinality order by ordinality loop
    v_cum := v_cum + (v_seg.value ->> 'oddsBp')::integer;
    if p_roll < v_cum then return v_seg.idx; end if;
  end loop;
  return jsonb_array_length(p_segments) - 1;
end $$;

-- Losing segment for an unaffordable win, weighted by the losing odds (fallbackSegment).
create or replace function app.engagement_fallback_segment(p_segments jsonb, p_fallback_roll integer) returns integer
language plpgsql immutable as $$
declare v_total integer; v_target integer; v_cum integer := 0; v_seg record; v_last integer := 0;
begin
  select coalesce(sum((value ->> 'oddsBp')::integer), 0) into v_total
    from jsonb_array_elements(p_segments)
   where value ->> 'prizeId' is null and value ->> 'voucherValue' is null and (value ->> 'oddsBp')::integer > 0;
  v_target := (p_fallback_roll * v_total) / 10000;
  for v_seg in select value, ordinality - 1 as idx from jsonb_array_elements(p_segments) with ordinality order by ordinality loop
    continue when v_seg.value ->> 'prizeId' is not null or v_seg.value ->> 'voucherValue' is not null or (v_seg.value ->> 'oddsBp')::integer = 0;
    v_cum := v_cum + (v_seg.value ->> 'oddsBp')::integer;
    v_last := v_seg.idx;
    if v_target < v_cum then return v_seg.idx; end if;
  end loop;
  return v_last;
end $$;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.prizes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  description text check (description is null or length(description) <= 2000),
  image_file_ids uuid[] not null default '{}' check (cardinality(image_file_ids) <= 10),
  value_minor bigint not null check (value_minor >= 0),
  currency char(3) not null default 'INR',
  cost_source text not null check (cost_source in ('inventory', 'cash', 'voucher')),
  product_id uuid,
  fulfilment_methods text[] not null check (cardinality(fulfilment_methods) between 1 and 2 and fulfilment_methods <@ array['pickup', 'delivery']::text[]),
  claim_window_days integer not null default 30 check (claim_window_days between 1 and 365),
  stock integer not null default 0 check (stock between 0 and 1000000),
  is_active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  constraint prizes_organization_id_id_key unique (organization_id, id),
  constraint prizes_inventory_needs_product check (cost_source <> 'inventory' or product_id is not null),
  -- inventory prizes issue a product of the same business (catalog's composite key)
  constraint prizes_product_fk foreign key (organization_id, product_id) references public.products (organization_id, id)
);
comment on table public.prizes is 'Prize catalog: value for accounting, stock awarded to winners, fulfilment by pickup or delivery.';
-- explain: catalog lists newest first per tenant
create index prizes_organization_id_created_at_idx on public.prizes (organization_id, created_at desc, id desc);
select app.add_standard_triggers('public.prizes');

create table public.draws (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  campaign_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 120),
  description text check (description is null or length(description) <= 2000),
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'committed', 'running', 'completed', 'cancelled')),
  mode text not null default 'scheduled' check (mode in ('scheduled', 'manual')),
  scheduled_at timestamptz not null,
  entries_close_at timestamptz not null,
  timezone text not null default 'Asia/Kolkata',
  entropy_source text not null default 'draw_date' check (entropy_source in ('announced', 'draw_date')),
  entropy_announced text not null check (length(entropy_announced) between 1 and 200),
  one_prize_per_customer boolean not null default true,
  terms text not null default '' check (length(terms) <= 10000),
  jurisdiction char(2) not null default 'IN',
  eligible_regions text[] not null default '{}' check (cardinality(eligible_regions) <= 40),
  minimum_age integer check (minimum_age is null or minimum_age between 0 and 100),
  free_entry_enabled boolean not null default false,
  seed_commitment_hash text check (seed_commitment_hash is null or seed_commitment_hash ~ '^[0-9a-f]{64}$'),
  committed_entry_list_hash text check (committed_entry_list_hash is null or committed_entry_list_hash ~ '^[0-9a-f]{64}$'),
  committed_entry_count integer check (committed_entry_count is null or committed_entry_count >= 0),
  entry_list_hash text check (entry_list_hash is null or entry_list_hash ~ '^[0-9a-f]{64}$'),
  participant_count integer check (participant_count is null or participant_count >= 0),
  algorithm_version text not null default 'pravah-draw-v1',
  committed_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text check (cancel_reason is null or length(cancel_reason) <= 500),
  proof_file_id uuid,
  version integer not null default 1,
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint draws_organization_id_id_key unique (organization_id, id),
  constraint draws_entries_close_before_draw check (entries_close_at <= scheduled_at),
  constraint draws_scheduled_has_commitment check (status in ('draft', 'cancelled') or seed_commitment_hash is not null),
  constraint draws_committed_has_entry_list check (status in ('draft', 'scheduled', 'cancelled') or committed_entry_list_hash is not null)
);
comment on table public.draws is 'Lucky draws: configuration and the commit-reveal lifecycle. The seed itself lives in draw_secrets.';
-- explain: dashboard lists per tenant newest first; scheduler scans by status and time
create index draws_organization_id_created_at_idx on public.draws (organization_id, created_at desc, id desc);
create index draws_status_due_idx on public.draws (status, scheduled_at) where status in ('scheduled', 'committed', 'running');
create index draws_campaign_id_idx on public.draws (organization_id, campaign_id);
select app.add_standard_triggers('public.draws');

create table public.draw_tiers (
  id uuid primary key default gen_random_uuid(),
  draw_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  tier_no integer not null check (tier_no between 1 and 20),
  name text not null check (length(btrim(name)) between 1 and 80),
  prize_id uuid not null,
  winner_count integer not null check (winner_count between 1 and 10000),
  alternate_count integer not null default 0 check (alternate_count between 0 and 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint draw_tiers_draw_id_tier_no_key unique (draw_id, tier_no),
  constraint draw_tiers_draw_fk foreign key (organization_id, draw_id) references public.draws (organization_id, id) on delete cascade,
  constraint draw_tiers_prize_fk foreign key (organization_id, prize_id) references public.prizes (organization_id, id)
);
create index draw_tiers_prize_id_idx on public.draw_tiers (prize_id);
select app.add_standard_triggers('public.draw_tiers');

create table public.draw_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  campaign_id uuid not null,
  -- null while the entry waits in the campaign pool for the next draw to commit (ADR-0111)
  draw_id uuid,
  customer_id uuid not null,
  source text not null check (source in ('reward', 'free_entry')),
  source_ref text not null check (length(source_ref) between 1 and 200),
  source_invoice_id uuid,
  weight integer not null default 1 check (weight between 1 and 1000),
  status text not null default 'eligible' check (status in ('eligible', 'ineligible')),
  ineligible_reason text check (ineligible_reason is null or ineligible_reason in ('invoice_voided')),
  participant_key text check (participant_key is null or participant_key ~ '^[0-9a-f]{16}$'),
  excluded_at timestamptz,
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint draw_entries_source_ref_key unique (source, source_ref),
  constraint draw_entries_status_reason check ((status = 'ineligible') = (ineligible_reason is not null)),
  constraint draw_entries_customer_fk foreign key (customer_id, organization_id) references public.customers (id, organization_id),
  constraint draw_entries_draw_fk foreign key (organization_id, draw_id) references public.draws (organization_id, id)
);
-- explain: commit and start read a draw's entries; the pool is read per campaign
create index draw_entries_draw_id_idx on public.draw_entries (draw_id) where draw_id is not null;
create index draw_entries_pool_idx on public.draw_entries (organization_id, campaign_id) where draw_id is null and status = 'eligible';
create index draw_entries_customer_id_idx on public.draw_entries (customer_id, created_at desc, id desc);
create index draw_entries_source_invoice_id_idx on public.draw_entries (organization_id, source_invoice_id) where source_invoice_id is not null;
select app.add_standard_triggers('public.draw_entries');

create table public.draw_secrets (
  draw_id uuid primary key references public.draws (id) on delete cascade,
  server_seed text not null check (server_seed ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.draw_secrets is 'Server seeds: service role only, revealed in the proof once the draw completes.';
select app.add_standard_triggers('public.draw_secrets');

create table public.draw_results (
  draw_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  rank integer not null check (rank >= 1),
  entry_id uuid not null references public.draw_entries (id),
  customer_id uuid not null,
  tier_no integer not null,
  tier_id uuid not null references public.draw_tiers (id),
  is_alternate boolean not null,
  -- winners get a winners row with this id; an alternate keeps it reserved until promoted
  winner_id uuid not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (draw_id, rank),
  constraint draw_results_draw_id_entry_id_key unique (draw_id, entry_id),
  constraint draw_results_draw_fk foreign key (organization_id, draw_id) references public.draws (organization_id, id),
  constraint draw_results_customer_fk foreign key (customer_id, organization_id) references public.customers (id, organization_id)
);
select app.add_standard_triggers('public.draw_results');

create table public.draw_proofs (
  draw_id uuid primary key references public.draws (id),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  proof jsonb not null,
  published_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.draw_proofs is 'Published draw proofs: public by design (seed revealed after completion).';
select app.add_standard_triggers('public.draw_proofs');

create table public.winners (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  draw_id uuid,
  play_id uuid,
  customer_id uuid not null,
  prize_id uuid not null,
  tier_no integer,
  status text not null default 'notified' check (status in ('notified', 'verified', 'claimed', 'fulfilling', 'delivered', 'forfeited')),
  announced_at timestamptz not null default date_trunc('milliseconds', now()),
  claim_deadline timestamptz not null,
  verified_at timestamptz,
  verified_by uuid,
  claim jsonb,
  claimed_at timestamptz,
  fulfilment jsonb,
  fulfilling_at timestamptz,
  delivered_at timestamptz,
  forfeited_at timestamptz,
  forfeit_reason text check (forfeit_reason is null or length(forfeit_reason) <= 500),
  photo_file_id uuid,
  testimonial text check (testimonial is null or length(testimonial) <= 500),
  photo_opt_in boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint winners_draw_or_play check ((draw_id is null) <> (play_id is null)),
  constraint winners_customer_fk foreign key (customer_id, organization_id) references public.customers (id, organization_id),
  constraint winners_prize_fk foreign key (organization_id, prize_id) references public.prizes (organization_id, id),
  constraint winners_draw_fk foreign key (organization_id, draw_id) references public.draws (organization_id, id)
);
-- explain: dashboard lists per tenant; the wall reads newest first; the forfeit job scans deadlines
create index winners_organization_id_announced_at_idx on public.winners (organization_id, announced_at desc, id desc);
create index winners_announced_at_idx on public.winners (announced_at desc, id desc) where status <> 'forfeited';
create index winners_claim_deadline_idx on public.winners (claim_deadline) where status in ('notified', 'verified');
create index winners_customer_id_idx on public.winners (customer_id);
create index winners_draw_id_idx on public.winners (draw_id) where draw_id is not null;
select app.add_standard_triggers('public.winners');

create table public.free_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  draw_id uuid not null,
  customer_id uuid not null,
  entry_id uuid not null references public.draw_entries (id),
  user_id uuid references auth.users (id) on delete set null,
  region_code text check (region_code is null or region_code ~ '^[A-Z0-9]{2,3}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  -- one no-purchase entry per customer per draw
  constraint free_entries_draw_id_customer_id_key unique (draw_id, customer_id),
  constraint free_entries_customer_fk foreign key (customer_id, organization_id) references public.customers (id, organization_id),
  constraint free_entries_draw_fk foreign key (organization_id, draw_id) references public.draws (organization_id, id)
);
create index free_entries_organization_id_idx on public.free_entries (organization_id);
select app.add_standard_triggers('public.free_entries');

create table public.instant_win_configs (
  campaign_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  game text not null check (game in ('scratch_card', 'spin_wheel')),
  segments jsonb not null check (jsonb_typeof(segments) = 'array' and jsonb_array_length(segments) between 2 and 24),
  budget_minor bigint not null check (budget_minor > 0),
  spent_minor bigint not null default 0 check (spent_minor >= 0),
  currency char(3) not null default 'INR',
  plays_cap integer check (plays_cap is null or plays_cap > 0),
  plays_used integer not null default 0 check (plays_used >= 0),
  is_active boolean not null default true,
  -- bumped only by configuration changes (plays move spent_minor and plays_used without a conflict)
  config_version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint instant_win_configs_within_budget check (spent_minor <= budget_minor),
  constraint instant_win_configs_within_cap check (plays_cap is null or plays_used <= plays_cap)
);
create index instant_win_configs_organization_id_idx on public.instant_win_configs (organization_id);
select app.add_standard_triggers('public.instant_win_configs');

create table public.instant_win_plays (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  campaign_id uuid not null,
  customer_id uuid not null,
  grant_id text not null unique check (length(grant_id) between 1 and 200),
  game text check (game is null or game in ('scratch_card', 'spin_wheel')),
  status text not null default 'pending' check (status in ('pending', 'played')),
  segments jsonb not null default '[]',
  outcome text check (outcome is null or outcome in ('win', 'lose')),
  winning_segment integer,
  roll integer check (roll is null or roll between 0 and 9999),
  fallback_roll integer check (fallback_roll is null or fallback_roll between 0 and 9999),
  prize_id uuid,
  voucher_value_minor bigint,
  currency char(3) not null default 'INR',
  voucher_id uuid,
  winner_id uuid,
  played_at timestamptz,
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint instant_win_plays_played_shape check ((status = 'played') = (outcome is not null and played_at is not null and winning_segment is not null)),
  constraint instant_win_plays_customer_fk foreign key (customer_id, organization_id) references public.customers (id, organization_id)
);
create index instant_win_plays_customer_id_idx on public.instant_win_plays (customer_id, created_at desc, id desc);
create index instant_win_plays_campaign_id_idx on public.instant_win_plays (organization_id, campaign_id);
select app.add_standard_triggers('public.instant_win_plays');

create table public.loyalty_programs (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  earn_rate_bp integer not null check (earn_rate_bp between 0 and 1000000),
  visit_points integer not null default 0 check (visit_points between 0 and 100000),
  min_spend_minor bigint not null default 0 check (min_spend_minor >= 0),
  currency char(3) not null default 'INR',
  redeem_value_minor_per_point bigint not null check (redeem_value_minor_per_point >= 0),
  min_redeem_points integer not null default 0 check (min_redeem_points >= 0),
  tiers jsonb not null default '[]' check (jsonb_typeof(tiers) = 'array'),
  expiry_months integer check (expiry_months is null or expiry_months between 1 and 120),
  void_policy text not null default 'reverse_full' check (void_policy in ('reverse_full', 'reverse_available', 'keep')),
  referral jsonb not null default '{"enabled": false}' check (jsonb_typeof(referral) = 'object'),
  is_active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
select app.add_standard_triggers('public.loyalty_programs');

create table public.loyalty_accounts (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id uuid not null,
  balance bigint not null default 0,
  lifetime_points bigint not null default 0 check (lifetime_points >= 0),
  tier_key text,
  tier_since timestamptz,
  tier_floor_key text,
  merged_into_customer_id uuid,
  last_activity_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (organization_id, customer_id),
  constraint loyalty_accounts_customer_fk foreign key (customer_id, organization_id) references public.customers (id, organization_id)
);
create index loyalty_accounts_customer_id_idx on public.loyalty_accounts (customer_id);
select app.add_standard_triggers('public.loyalty_accounts');

create table public.points_ledger (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id uuid not null,
  delta bigint not null check (delta <> 0),
  balance_after bigint not null,
  kind text not null check (kind in ('earn', 'redeem', 'expire', 'adjust', 'reverse', 'transfer')),
  source_type text not null check (length(source_type) between 1 and 40),
  source_id text,
  source_invoice_id uuid,
  campaign_id uuid,
  lot_id uuid,
  expires_at timestamptz,
  details jsonb not null default '{}',
  at timestamptz not null default date_trunc('milliseconds', now()),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint points_ledger_customer_fk foreign key (customer_id, organization_id) references public.customers (id, organization_id)
);
comment on table public.points_ledger is 'Immutable points ledger: one row per movement, balance_after is the running balance.';
-- explain: a customer's ledger newest first; idempotency of earnings, reversals and expiries
create index points_ledger_customer_seq_idx on public.points_ledger (organization_id, customer_id, seq desc);
create unique index points_ledger_earn_source_idx on public.points_ledger (organization_id, source_type, source_id) where kind = 'earn' and source_id is not null;
create unique index points_ledger_one_reverse_per_lot_idx on public.points_ledger (lot_id) where kind = 'reverse';
create unique index points_ledger_one_expiry_per_lot_idx on public.points_ledger (lot_id) where kind = 'expire';
create index points_ledger_source_invoice_idx on public.points_ledger (organization_id, source_invoice_id) where source_invoice_id is not null;
select app.add_standard_triggers('public.points_ledger');

create table public.points_lots (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id uuid not null,
  points bigint not null check (points > 0),
  remaining bigint not null check (remaining >= 0 and remaining <= points),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint points_lots_customer_fk foreign key (customer_id, organization_id) references public.customers (id, organization_id)
);
comment on table public.points_lots is 'What is left of each credit: FIFO spending and expiry without rewriting the ledger (ADR-0111).';
create index points_lots_account_idx on public.points_lots (organization_id, customer_id, expires_at, created_at, id) where remaining > 0;
create index points_lots_expiry_idx on public.points_lots (expires_at) where remaining > 0 and expires_at is not null;
select app.add_standard_triggers('public.points_lots');

create table public.loyalty_multipliers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  invoice_id uuid not null,
  multiplier_bp integer not null check (multiplier_bp > 10000 and multiplier_bp <= 100000),
  grant_ref text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
create index loyalty_multipliers_invoice_idx on public.loyalty_multipliers (organization_id, invoice_id);
select app.add_standard_triggers('public.loyalty_multipliers');

create table public.referral_codes (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id uuid not null,
  code text not null unique check (code ~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$'),
  link_slug text not null unique,
  device_id text check (device_id is null or length(device_id) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint referral_codes_one_per_customer unique (organization_id, customer_id),
  constraint referral_codes_customer_fk foreign key (customer_id, organization_id) references public.customers (id, organization_id)
);
select app.add_standard_triggers('public.referral_codes');

create table public.referrals (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  code_id uuid not null references public.referral_codes (id),
  referrer_customer_id uuid not null,
  referred_customer_id uuid not null,
  status text not null default 'pending' check (status in ('pending', 'qualified', 'rewarded', 'rejected')),
  referred_device_id text check (referred_device_id is null or length(referred_device_id) <= 200),
  qualifying_invoice_id uuid,
  fraud_flags jsonb not null default '[]' check (jsonb_typeof(fraud_flags) = 'array'),
  reject_reason text check (reject_reason is null or length(reject_reason) <= 500),
  qualified_at timestamptz,
  rewarded_at timestamptz,
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  -- a customer is referred once per business
  constraint referrals_one_per_referred unique (organization_id, referred_customer_id),
  constraint referrals_referrer_fk foreign key (referrer_customer_id, organization_id) references public.customers (id, organization_id),
  constraint referrals_referred_fk foreign key (referred_customer_id, organization_id) references public.customers (id, organization_id)
);
create index referrals_organization_id_created_at_idx on public.referrals (organization_id, created_at desc, id desc);
create index referrals_referrer_idx on public.referrals (organization_id, referrer_customer_id);
create index referrals_device_idx on public.referrals (organization_id, referred_device_id, created_at) where referred_device_id is not null;
select app.add_standard_triggers('public.referrals');

-- -----------------------------------------------------------------------------
-- Immutability: the points ledger never changes; draw results only follow a customer merge
-- -----------------------------------------------------------------------------
create or replace function app.engagement_ledger_immutable() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'POINTS_LEDGER_IMMUTABLE: ledger rows are never updated or deleted' using errcode = '42501';
end $$;
create trigger points_ledger_immutable before update or delete on public.points_ledger
  for each row execute function app.engagement_ledger_immutable();

create or replace function app.engagement_results_immutable() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'DRAW_RESULTS_IMMUTABLE: draw results are kept for audit' using errcode = '42501';
  end if;
  if (to_jsonb(new) - 'customer_id' - 'updated_at' - 'updated_by') is distinct from (to_jsonb(old) - 'customer_id' - 'updated_at' - 'updated_by') then
    raise exception 'DRAW_RESULTS_IMMUTABLE: only a customer merge may repoint a result' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger draw_results_immutable before update or delete on public.draw_results
  for each row execute function app.engagement_results_immutable();

-- -----------------------------------------------------------------------------
-- Row Level Security: members read their tenant, customers read their own rows, writes go through
-- the functions (except prize catalog fields). draw_proofs are public by design.
-- -----------------------------------------------------------------------------
alter table public.prizes enable row level security;
alter table public.draws enable row level security;
alter table public.draw_tiers enable row level security;
alter table public.draw_entries enable row level security;
alter table public.draw_secrets enable row level security;
alter table public.draw_results enable row level security;
alter table public.draw_proofs enable row level security;
alter table public.winners enable row level security;
alter table public.free_entries enable row level security;
alter table public.instant_win_configs enable row level security;
alter table public.instant_win_plays enable row level security;
alter table public.loyalty_programs enable row level security;
alter table public.loyalty_accounts enable row level security;
alter table public.points_ledger enable row level security;
alter table public.points_lots enable row level security;
alter table public.loyalty_multipliers enable row level security;
alter table public.referral_codes enable row level security;
alter table public.referrals enable row level security;

-- Table privileges. Supabase's default privileges hand anon and authenticated every privilege on every new
-- table and sequence (TRUNCATE included, which skips RLS and row triggers), so all of them are taken back by
-- name. Members and customers get select back (RLS decides the rows); gift managers insert prizes and edit
-- their catalog columns; every other write goes through the functions below.
revoke all on public.prizes, public.draws, public.draw_tiers, public.draw_entries, public.draw_secrets,
  public.draw_results, public.draw_proofs, public.winners, public.free_entries, public.instant_win_configs,
  public.instant_win_plays, public.loyalty_programs, public.loyalty_accounts, public.points_ledger,
  public.points_lots, public.loyalty_multipliers, public.referral_codes, public.referrals
from anon, authenticated;
-- draw_secrets is left out: the seed is never readable by members or customers, before or after completion
-- (the published proof reveals it).
grant select on public.prizes, public.draws, public.draw_tiers, public.draw_entries, public.draw_results,
  public.winners, public.free_entries, public.instant_win_configs, public.instant_win_plays,
  public.loyalty_programs, public.loyalty_accounts, public.points_ledger, public.points_lots,
  public.loyalty_multipliers, public.referral_codes, public.referrals
to authenticated;
-- prize stock moves only through the functions; catalog fields through RLS
grant insert on public.prizes to authenticated;
grant update (name, description, image_file_ids, value_minor, currency, cost_source, product_id, fulfilment_methods,
  claim_window_days, is_active, deleted_at, updated_by) on public.prizes to authenticated;
-- Proofs are public by design. A column grant leaves out the audit user columns, so readers name columns.
grant select (draw_id, organization_id, proof, published_at) on public.draw_proofs to anon, authenticated;
-- The ledger's identity sequence: only the definer functions insert, and identity inserts check no sequence
-- privilege.
revoke all on sequence public.points_ledger_seq_seq from anon, authenticated;

create policy prizes_select_members_or_winners on public.prizes for select to authenticated
  using (app.is_member(organization_id)
         or exists (select 1 from public.winners w where w.prize_id = prizes.id and app.engagement_is_own_customer(w.customer_id)));
create policy prizes_insert_gift_managers on public.prizes for insert to authenticated
  with check (app.has_permission(organization_id, 'gift.manage'));
create policy prizes_update_gift_managers on public.prizes for update to authenticated
  using (app.has_permission(organization_id, 'gift.manage'))
  with check (app.has_permission(organization_id, 'gift.manage'));

create policy draws_select_members on public.draws for select to authenticated using (app.is_member(organization_id));
create policy draw_tiers_select_members on public.draw_tiers for select to authenticated using (app.is_member(organization_id));
create policy draw_entries_select_members_or_owner on public.draw_entries for select to authenticated
  using (app.is_member(organization_id) or app.engagement_is_own_customer(customer_id));
create policy draw_results_select_members on public.draw_results for select to authenticated using (app.is_member(organization_id));
create policy draw_proofs_select_public on public.draw_proofs for select to anon, authenticated using (true);
create policy winners_select_members_or_owner on public.winners for select to authenticated
  using (app.is_member(organization_id) or app.engagement_is_own_customer(customer_id));
create policy free_entries_select_members_or_owner on public.free_entries for select to authenticated
  using (app.is_member(organization_id) or app.engagement_is_own_customer(customer_id));
create policy instant_win_configs_select_members on public.instant_win_configs for select to authenticated
  using (app.is_member(organization_id));
create policy instant_win_plays_select_members_or_owner on public.instant_win_plays for select to authenticated
  using (app.is_member(organization_id) or app.engagement_is_own_customer(customer_id));
create policy loyalty_programs_select_members_or_customers on public.loyalty_programs for select to authenticated
  using (app.is_member(organization_id) or app.engagement_is_customer_of(organization_id));
create policy loyalty_accounts_select_members_or_owner on public.loyalty_accounts for select to authenticated
  using (app.is_member(organization_id) or app.engagement_is_own_customer(customer_id));
create policy points_ledger_select_members_or_owner on public.points_ledger for select to authenticated
  using (app.is_member(organization_id) or app.engagement_is_own_customer(customer_id));
create policy points_lots_select_members_or_owner on public.points_lots for select to authenticated
  using (app.is_member(organization_id) or app.engagement_is_own_customer(customer_id));
create policy loyalty_multipliers_select_members on public.loyalty_multipliers for select to authenticated
  using (app.is_member(organization_id));
create policy referral_codes_select_members_or_owner on public.referral_codes for select to authenticated
  using (app.is_member(organization_id) or app.engagement_is_own_customer(customer_id));
create policy referrals_select_members_or_party on public.referrals for select to authenticated
  using (app.is_member(organization_id)
         or app.engagement_is_own_customer(referrer_customer_id)
         or app.engagement_is_own_customer(referred_customer_id));
-- draw_secrets: no policy at all (service role only).

-- -----------------------------------------------------------------------------
-- Public winners wall: masked columns only (security_invoker = false: runs as its owner, so anon sees
-- exactly these columns and nothing of the underlying tables).
-- -----------------------------------------------------------------------------
create view public.public_winners with (security_invoker = false) as
  select w.id as winner_id,
         w.organization_id,
         o.display_name as organization_name,
         coalesce(d.campaign_id, p.campaign_id) as campaign_id,
         w.draw_id,
         d.name as draw_name,
         z.name as prize_name,
         w.tier_no,
         app.engagement_mask_name(c.display_name) as masked_name,
         app.engagement_mask_phone(c.phone) as masked_phone,
         w.announced_at,
         case when w.photo_opt_in then w.photo_file_id end as photo_file_id,
         case when w.photo_opt_in then w.testimonial end as testimonial
    from public.winners w
    join public.organizations o on o.id = w.organization_id
    join public.customers c on c.id = w.customer_id
    join public.prizes z on z.id = w.prize_id
    left join public.draws d on d.id = w.draw_id
    left join public.instant_win_plays p on p.id = w.play_id
   where w.status <> 'forfeited'
     and o.deleted_at is null
     and (w.draw_id is null or d.status = 'completed');
comment on view public.public_winners is 'Winners wall and home ticker: masked name and phone, photo and testimonial only when opted in.';
revoke all on public.public_winners from anon, authenticated;
grant select on public.public_winners to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Draws
-- -----------------------------------------------------------------------------
-- A draw row with its tiers, the shape the Supabase adapter maps (DrawRowSchema).
create or replace function app.engagement_draw_json(p_draw uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(d) || jsonb_build_object('tiers', coalesce((
           select jsonb_agg(jsonb_build_object('id', t.id, 'tierNo', t.tier_no, 'name', t.name, 'prizeId', t.prize_id,
                                               'winnerCount', t.winner_count, 'alternateCount', t.alternate_count) order by t.tier_no)
             from public.draw_tiers t where t.draw_id = d.id), '[]'::jsonb))
    from public.draws d where d.id = p_draw
$$;

-- Canonical entry list hash: the committed snapshot, or only the entries that take part.
create or replace function app.engagement_entry_list_hash(p_draw uuid, p_participants_only boolean) returns text
language sql stable security definer set search_path = public as $$
  select encode(sha256(convert_to(coalesce(string_agg(e.id::text || ':' || e.participant_key || ':' || e.weight::text, E'\n' order by e.id), ''), 'UTF8')), 'hex')
    from public.draw_entries e
   where e.draw_id = p_draw and e.participant_key is not null
     and (not p_participants_only or e.excluded_at is null)
$$;

-- Participants and exclusions frozen when the draw started.
create or replace function app.engagement_run_state(p_draw uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'draw', app.engagement_draw_json(p_draw),
    'participants', coalesce((select jsonb_agg(jsonb_build_object('entryId', e.id, 'customerId', e.customer_id, 'participantKey', e.participant_key, 'weight', e.weight) order by e.id)
                                from public.draw_entries e where e.draw_id = p_draw and e.participant_key is not null and e.excluded_at is null), '[]'::jsonb),
    'excluded', coalesce((select jsonb_agg(jsonb_build_object('entryId', e.id, 'customerId', e.customer_id, 'participantKey', e.participant_key, 'weight', e.weight, 'reason', coalesce(e.ineligible_reason, 'invoice_voided')) order by e.id)
                            from public.draw_entries e where e.draw_id = p_draw and e.participant_key is not null and e.excluded_at is not null), '[]'::jsonb))
$$;

-- Creates or edits a draft draw and its tiers atomically (expected version 0 creates).
create or replace function public.engagement_save_draw(p_org uuid, p_draw jsonb, p_expected_version integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := (p_draw ->> 'id')::uuid; v_row public.draws%rowtype; v_user uuid := auth.uid();
begin
  perform app.engagement_require_permission(p_org, 'draw.manage');
  select * into v_row from public.draws where id = v_id for update;
  if not found then
    if coalesce(p_expected_version, 0) <> 0 then raise exception 'CONFLICT: draw % does not exist', v_id; end if;
    insert into public.draws (id, organization_id, campaign_id, name, description, mode, scheduled_at, entries_close_at, timezone,
                              entropy_source, entropy_announced, one_prize_per_customer, terms, jurisdiction, eligible_regions,
                              minimum_age, free_entry_enabled, created_by, updated_by)
    values (v_id, p_org, (p_draw ->> 'campaignId')::uuid, p_draw ->> 'name', p_draw ->> 'description', p_draw ->> 'mode',
            (p_draw ->> 'scheduledAt')::timestamptz, (p_draw ->> 'entriesCloseAt')::timestamptz, p_draw ->> 'timezone',
            p_draw ->> 'entropySource', p_draw ->> 'entropyValue', (p_draw ->> 'onePrizePerCustomer')::boolean,
            p_draw -> 'compliance' ->> 'terms', p_draw -> 'compliance' ->> 'jurisdiction',
            array(select jsonb_array_elements_text(p_draw -> 'compliance' -> 'eligibleRegions')),
            (p_draw -> 'compliance' ->> 'minimumAge')::integer, (p_draw -> 'compliance' ->> 'freeEntryEnabled')::boolean, v_user, v_user);
  else
    if v_row.organization_id <> p_org then raise exception 'DRAW_NOT_FOUND: %', v_id; end if;
    if v_row.status <> 'draft' then raise exception 'DRAW_NOT_EDITABLE: %', v_row.status; end if;
    if v_row.version <> p_expected_version then
      raise exception 'CONFLICT: draw version % does not match expected %', v_row.version, p_expected_version;
    end if;
    update public.draws set name = p_draw ->> 'name', description = p_draw ->> 'description', mode = p_draw ->> 'mode',
           scheduled_at = (p_draw ->> 'scheduledAt')::timestamptz, entries_close_at = (p_draw ->> 'entriesCloseAt')::timestamptz,
           timezone = p_draw ->> 'timezone', entropy_source = p_draw ->> 'entropySource', entropy_announced = p_draw ->> 'entropyValue',
           one_prize_per_customer = (p_draw ->> 'onePrizePerCustomer')::boolean, terms = p_draw -> 'compliance' ->> 'terms',
           jurisdiction = p_draw -> 'compliance' ->> 'jurisdiction',
           eligible_regions = array(select jsonb_array_elements_text(p_draw -> 'compliance' -> 'eligibleRegions')),
           minimum_age = (p_draw -> 'compliance' ->> 'minimumAge')::integer,
           free_entry_enabled = (p_draw -> 'compliance' ->> 'freeEntryEnabled')::boolean, updated_by = v_user
     where id = v_id;
    delete from public.draw_tiers where draw_id = v_id;
  end if;
  insert into public.draw_tiers (id, draw_id, organization_id, tier_no, name, prize_id, winner_count, alternate_count, created_by, updated_by)
  select (t ->> 'id')::uuid, v_id, p_org, (t ->> 'tierNo')::integer, t ->> 'name', (t ->> 'prizeId')::uuid,
         (t ->> 'winnerCount')::integer, (t ->> 'alternateCount')::integer, v_user, v_user
    from jsonb_array_elements(p_draw -> 'tiers') t;
  if not exists (select 1 from public.draw_tiers where draw_id = v_id) then
    raise exception 'DRAW_TIERS_INVALID: at least one tier is required';
  end if;
  return app.engagement_draw_json(v_id);
end $$;

-- Publishes a draft: stores the server seed (service role) and its commitment. Server-side only: the
-- application server generated the seed with its RandomnessSource and checked draw.manage.
create or replace function public.engagement_schedule_draw(p_draw_id uuid, p_seed text, p_seed_commitment text, p_expected_version integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.draws%rowtype;
begin
  perform app.engagement_require_worker();
  select * into v_row from public.draws where id = p_draw_id for update;
  if not found then raise exception 'DRAW_NOT_FOUND: %', p_draw_id; end if;
  if v_row.version <> p_expected_version then
    raise exception 'CONFLICT: draw version % does not match expected %', v_row.version, p_expected_version;
  end if;
  if v_row.status <> 'draft' then raise exception 'INVALID_STATE_TRANSITION: % -> scheduled', v_row.status; end if;
  if p_seed !~ '^[0-9a-f]{64}$' or encode(sha256(decode(p_seed, 'hex')), 'hex') <> p_seed_commitment then
    raise exception 'DRAW_SEED_MISMATCH: the seed does not match its commitment';
  end if;
  if length(btrim(v_row.terms)) = 0 then raise exception 'DRAW_SCHEDULE_INVALID: terms and conditions are required'; end if;
  if v_row.entries_close_at <= now() then raise exception 'DRAW_SCHEDULE_INVALID: entries already closed'; end if;
  if exists (
    select 1 from (select prize_id, sum(winner_count) as needed from public.draw_tiers where draw_id = p_draw_id group by prize_id) t
      join public.prizes p on p.id = t.prize_id
     where p.stock < t.needed or not p.is_active or p.deleted_at is not null
  ) then
    raise exception 'PRIZE_STOCK_INSUFFICIENT: a tier prize lacks stock or is inactive';
  end if;
  insert into public.draw_secrets (draw_id, server_seed) values (p_draw_id, p_seed);
  update public.draws set status = 'scheduled', seed_commitment_hash = p_seed_commitment where id = p_draw_id;
  return app.engagement_draw_json(p_draw_id);
end $$;

-- Eligible entries a commit takes: attached to the draw, or unassigned in its campaign.
create or replace function public.engagement_commit_candidates(p_draw_id uuid, p_as_of timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_row public.draws%rowtype;
begin
  select * into v_row from public.draws where id = p_draw_id;
  if not found then raise exception 'DRAW_NOT_FOUND: %', p_draw_id; end if;
  perform app.engagement_require_permission(v_row.organization_id, 'draw.manage');
  return coalesce((
    select jsonb_agg(to_jsonb(e) order by e.id)
      from public.draw_entries e
     where e.organization_id = v_row.organization_id and e.status = 'eligible' and e.created_at <= p_as_of
       and (e.draw_id = p_draw_id or (e.draw_id is null and e.campaign_id = v_row.campaign_id))), '[]'::jsonb);
end $$;

-- Closes entries: assigns exactly the listed entries, recomputes the canonical hash and compares it with
-- the one the application computed. Emits DrawScheduled with both commitments.
create or replace function public.engagement_commit_draw(p_draw_id uuid, p_entry_ids uuid[], p_entry_list_hash text,
  p_expected_version integer default null, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.draws%rowtype; v_ids uuid[] := array(select distinct x from unnest(coalesce(p_entry_ids, '{}')) x); v_hash text;
begin
  select * into v_row from public.draws where id = p_draw_id for update;
  if not found then raise exception 'DRAW_NOT_FOUND: %', p_draw_id; end if;
  perform app.engagement_require_permission(v_row.organization_id, 'draw.manage');
  if p_expected_version is not null and v_row.version <> p_expected_version then
    raise exception 'CONFLICT: draw version % does not match expected %', v_row.version, p_expected_version;
  end if;
  if v_row.status <> 'scheduled' then raise exception 'INVALID_STATE_TRANSITION: % -> committed', v_row.status; end if;
  if cardinality(v_ids) = 0 then raise exception 'DRAW_NO_ENTRIES: %', p_draw_id; end if;
  perform 1 from public.draw_entries where id = any (v_ids) order by id for update;
  if (select count(*) from public.draw_entries e
       where e.id = any (v_ids) and e.organization_id = v_row.organization_id and e.status = 'eligible'
         and (e.draw_id = p_draw_id or (e.draw_id is null and e.campaign_id = v_row.campaign_id))) <> cardinality(v_ids) then
    raise exception 'DRAW_ENTRY_LIST_MISMATCH: an entry changed since it was listed';
  end if;
  if exists (select 1 from public.draw_entries where draw_id = p_draw_id and status = 'eligible' and not (id = any (v_ids))) then
    raise exception 'DRAW_ENTRY_LIST_MISMATCH: entries joined the draw since it was listed';
  end if;
  update public.draw_entries set draw_id = p_draw_id, participant_key = app.engagement_participant_key(p_draw_id, customer_id)
   where id = any (v_ids);
  v_hash := app.engagement_entry_list_hash(p_draw_id, false);
  if v_hash is distinct from p_entry_list_hash then
    raise exception 'DRAW_ENTRY_LIST_MISMATCH: expected %, computed %', p_entry_list_hash, v_hash;
  end if;
  update public.draws set status = 'committed', committed_entry_list_hash = v_hash, committed_entry_count = cardinality(v_ids),
         committed_at = now(), entries_close_at = least(entries_close_at, now())
   where id = p_draw_id;
  perform app.append_event('DrawScheduled', 1, v_row.organization_id, auth.uid(), jsonb_build_object(
    'organizationId', v_row.organization_id, 'drawId', p_draw_id, 'campaignId', v_row.campaign_id,
    'scheduledAt', app.engagement_iso(v_row.scheduled_at), 'seedCommitmentHash', v_row.seed_commitment_hash,
    'entryListHash', v_hash), p_correlation_id, null);
  return app.engagement_draw_json(p_draw_id);
end $$;

-- Starts a committed draw: entries whose invoice was voided since commit (or reported voided now) are
-- excluded and keep status ineligible; participants freeze. Idempotent for a running draw.
create or replace function public.engagement_start_draw(p_draw_id uuid, p_voided_invoice_ids uuid[] default '{}', p_expected_version integer default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.draws%rowtype;
begin
  select * into v_row from public.draws where id = p_draw_id for update;
  if not found then raise exception 'DRAW_NOT_FOUND: %', p_draw_id; end if;
  perform app.engagement_require_permission(v_row.organization_id, 'draw.run');
  if v_row.status = 'running' then return app.engagement_run_state(p_draw_id); end if;
  if v_row.status <> 'committed' then raise exception 'INVALID_STATE_TRANSITION: % -> running', v_row.status; end if;
  if p_expected_version is not null and v_row.version <> p_expected_version then
    raise exception 'CONFLICT: draw version % does not match expected %', v_row.version, p_expected_version;
  end if;
  if v_row.mode = 'scheduled' and now() < v_row.scheduled_at then
    raise exception 'DRAW_NOT_DUE: %', app.engagement_iso(v_row.scheduled_at);
  end if;
  update public.draw_entries
     set status = 'ineligible', ineligible_reason = coalesce(ineligible_reason, 'invoice_voided'), excluded_at = now()
   where draw_id = p_draw_id and participant_key is not null
     and (status = 'ineligible' or source_invoice_id = any (coalesce(p_voided_invoice_ids, '{}')));
  update public.draws set status = 'running', started_at = now(),
         entry_list_hash = app.engagement_entry_list_hash(p_draw_id, true),
         participant_count = (select count(*) from public.draw_entries where draw_id = p_draw_id and participant_key is not null and excluded_at is null)
   where id = p_draw_id;
  return app.engagement_run_state(p_draw_id);
end $$;

-- The seed, for the server that runs the draw: only once the draw is running or completed.
create or replace function public.engagement_draw_secret(p_draw_id uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare v_status text; v_seed text;
begin
  perform app.engagement_require_worker();
  select d.status, s.server_seed into v_status, v_seed from public.draws d left join public.draw_secrets s on s.draw_id = d.id where d.id = p_draw_id;
  if v_status is null or v_status not in ('running', 'completed') or v_seed is null then
    raise exception 'DRAW_SECRET_UNAVAILABLE: %', p_draw_id;
  end if;
  return v_seed;
end $$;

-- Stores a run atomically after re-validating it: seed against secret and commitment, entropy against
-- the announcement, both entry list hashes, the HMAC digest, and the results (participating entries,
-- known tiers, ranks 1..n, alternates after winners, same as the proof). Winners get rows with claim
-- deadlines, prize stock goes down, the proof is published; DrawCompleted and WinnerAnnounced follow.
create or replace function public.engagement_run_draw(p_draw_id uuid, p_seed text, p_entropy text, p_results jsonb, p_proof jsonb,
  p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_row public.draws%rowtype; v_seed text; v_digest text; v_count integer; v_tier record; v_w record;
  v_winners jsonb;
begin
  perform app.engagement_require_worker();
  select * into v_row from public.draws where id = p_draw_id for update;
  if not found then raise exception 'DRAW_NOT_FOUND: %', p_draw_id; end if;
  if v_row.status = 'completed' then
    if (select proof ->> 'digest' from public.draw_proofs where draw_id = p_draw_id) = p_proof ->> 'digest' then
      return app.engagement_draw_json(p_draw_id);
    end if;
    raise exception 'INVALID_STATE_TRANSITION: completed -> completed';
  end if;
  if v_row.status <> 'running' then raise exception 'INVALID_STATE_TRANSITION: % -> completed', v_row.status; end if;
  select server_seed into v_seed from public.draw_secrets where draw_id = p_draw_id;
  if v_seed is distinct from p_seed or encode(sha256(decode(p_seed, 'hex')), 'hex') <> v_row.seed_commitment_hash then
    raise exception 'DRAW_SEED_MISMATCH: %', p_draw_id;
  end if;
  if p_entropy is distinct from v_row.entropy_announced then raise exception 'DRAW_ENTROPY_MISMATCH: %', p_draw_id; end if;
  if p_proof ->> 'serverSeed' is distinct from p_seed or p_proof ->> 'entropy' is distinct from p_entropy
     or p_proof ->> 'seedCommitmentHash' is distinct from v_row.seed_commitment_hash
     or p_proof ->> 'entryListHash' is distinct from v_row.entry_list_hash
     or p_proof ->> 'committedEntryListHash' is distinct from v_row.committed_entry_list_hash then
    raise exception 'DRAW_PROOF_INVALID: the proof does not match the published commitments';
  end if;
  v_digest := encode(app.engagement_hmac_sha256(decode(p_seed, 'hex'), convert_to(p_entropy || v_row.entry_list_hash, 'UTF8')), 'hex');
  if v_digest is distinct from p_proof ->> 'digest' then raise exception 'DRAW_RESULTS_INVALID: digest'; end if;
  if (select jsonb_agg(jsonb_build_object('rank', r ->> 'rank', 'entryId', r ->> 'entryId', 'tierNo', r ->> 'tierNo', 'isAlternate', r ->> 'isAlternate') order by (r ->> 'rank')::integer)
        from jsonb_array_elements(p_results) r)
     is distinct from
     (select jsonb_agg(jsonb_build_object('rank', r ->> 'rank', 'entryId', r ->> 'entryId', 'tierNo', r ->> 'tierNo', 'isAlternate', r ->> 'isAlternate') order by (r ->> 'rank')::integer)
        from jsonb_array_elements(p_proof -> 'results') r) then
    raise exception 'DRAW_RESULTS_INVALID: results differ from the proof';
  end if;
  insert into public.draw_results (draw_id, organization_id, rank, entry_id, customer_id, tier_no, tier_id, is_alternate, winner_id)
  select p_draw_id, v_row.organization_id, (r ->> 'rank')::integer, e.id, e.customer_id, t.tier_no, t.id, (r ->> 'isAlternate')::boolean,
         (r ->> 'winnerId')::uuid
    from jsonb_array_elements(p_results) r
    join public.draw_entries e on e.id = (r ->> 'entryId')::uuid and e.draw_id = p_draw_id and e.participant_key is not null and e.excluded_at is null
    join public.draw_tiers t on t.draw_id = p_draw_id and t.tier_no = (r ->> 'tierNo')::integer;
  get diagnostics v_count = row_count;
  if v_count <> jsonb_array_length(p_results)
     or (select coalesce(max(rank), 0) from public.draw_results where draw_id = p_draw_id) <> v_count
     or exists (select 1 from public.draw_results a join public.draw_results w on w.draw_id = a.draw_id
                 where a.draw_id = p_draw_id and a.is_alternate and not w.is_alternate and a.rank < w.rank)
     or exists (select 1 from public.draw_results r where r.draw_id = p_draw_id and r.customer_id is distinct from
                 (select customer_id from public.draw_entries where id = r.entry_id))
     or exists (select 1 from jsonb_array_elements(p_results) r
                 where (r ->> 'customerId')::uuid is distinct from (select customer_id from public.draw_entries where id = (r ->> 'entryId')::uuid)) then
    raise exception 'DRAW_RESULTS_INVALID: results must rank participating entries 1..n, winners first';
  end if;
  for v_tier in
    select t.prize_id, count(*)::integer as needed from public.draw_results r join public.draw_tiers t on t.id = r.tier_id
     where r.draw_id = p_draw_id and not r.is_alternate group by t.prize_id
  loop
    update public.prizes set stock = stock - v_tier.needed
     where id = v_tier.prize_id and stock >= v_tier.needed and is_active and deleted_at is null;
    if not found then raise exception 'PRIZE_STOCK_INSUFFICIENT: %', v_tier.prize_id; end if;
  end loop;
  insert into public.winners (id, organization_id, draw_id, customer_id, prize_id, tier_no, status, announced_at, claim_deadline)
  select r.winner_id, v_row.organization_id, p_draw_id, r.customer_id, t.prize_id, r.tier_no, 'notified',
         date_trunc('milliseconds', now()), date_trunc('milliseconds', now()) + make_interval(days => p.claim_window_days)
    from public.draw_results r join public.draw_tiers t on t.id = r.tier_id join public.prizes p on p.id = t.prize_id
   where r.draw_id = p_draw_id and not r.is_alternate;
  insert into public.draw_proofs (draw_id, organization_id, proof) values (p_draw_id, v_row.organization_id, p_proof);
  update public.draws set status = 'completed', completed_at = now() where id = p_draw_id;
  select coalesce(jsonb_agg(jsonb_build_object('winnerId', r.winner_id, 'entryId', r.entry_id, 'customerId', r.customer_id,
           'prizeTierId', r.tier_id, 'prizeId', t.prize_id, 'rank', r.rank, 'isAlternate', r.is_alternate) order by r.rank), '[]'::jsonb)
    into v_winners
    from public.draw_results r join public.draw_tiers t on t.id = r.tier_id where r.draw_id = p_draw_id;
  perform app.append_event('DrawCompleted', 1, v_row.organization_id, null, jsonb_build_object(
    'organizationId', v_row.organization_id, 'drawId', p_draw_id, 'campaignId', v_row.campaign_id,
    'completedAt', app.engagement_iso(now()), 'entryCount', coalesce(v_row.participant_count, 0), 'winners', v_winners,
    'verificationPath', '/draws/' || p_draw_id || '/verify'), p_correlation_id, null);
  for v_w in
    select w.id, w.customer_id, w.prize_id, p.name as prize_name, w.claim_deadline
      from public.winners w join public.prizes p on p.id = w.prize_id where w.draw_id = p_draw_id order by w.id
  loop
    perform app.append_event('WinnerAnnounced', 1, v_row.organization_id, null, jsonb_build_object(
      'organizationId', v_row.organization_id, 'drawId', p_draw_id, 'winnerId', v_w.id, 'customerId', v_w.customer_id,
      'prizeId', v_w.prize_id, 'prizeName', v_w.prize_name, 'claimDeadline', app.engagement_iso(v_w.claim_deadline)), p_correlation_id, null);
  end loop;
  return app.engagement_draw_json(p_draw_id);
end $$;

-- Calls off a draw that has not started; eligible entries go back to the campaign pool.
create or replace function public.engagement_cancel_draw(p_draw_id uuid, p_reason text, p_expected_version integer default null,
  p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.draws%rowtype;
begin
  select * into v_row from public.draws where id = p_draw_id for update;
  if not found then raise exception 'DRAW_NOT_FOUND: %', p_draw_id; end if;
  perform app.engagement_require_permission(v_row.organization_id, 'draw.manage');
  if p_expected_version is not null and v_row.version <> p_expected_version then
    raise exception 'CONFLICT: draw version % does not match expected %', v_row.version, p_expected_version;
  end if;
  if v_row.status not in ('draft', 'scheduled', 'committed') then raise exception 'INVALID_STATE_TRANSITION: % -> cancelled', v_row.status; end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'VALIDATION_FAILED: a reason is required'; end if;
  update public.draw_entries set draw_id = null, participant_key = null where draw_id = p_draw_id and status = 'eligible';
  update public.draws set status = 'cancelled', cancelled_at = now(), cancel_reason = btrim(p_reason) where id = p_draw_id;
  perform app.append_event('DrawCancelled', 1, v_row.organization_id, auth.uid(), jsonb_build_object(
    'organizationId', v_row.organization_id, 'drawId', p_draw_id, 'campaignId', v_row.campaign_id,
    'reason', btrim(p_reason), 'cancelledAt', app.engagement_iso(now())), p_correlation_id, null);
  return app.engagement_draw_json(p_draw_id);
end $$;

-- -----------------------------------------------------------------------------
-- Entries
-- -----------------------------------------------------------------------------
-- Entries from a RewardGranted (worker): idempotent on the event id; a merged customer resolves to the
-- survivor; a named draw takes the entry only while it accepts entries, otherwise the campaign pool.
create or replace function public.engagement_add_grant_entry(p_id uuid, p_org uuid, p_campaign_id uuid, p_requested_draw_id uuid,
  p_customer_id uuid, p_weight integer, p_source_ref text, p_source_invoice_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.draw_entries%rowtype; v_customer uuid; v_draw uuid;
begin
  perform app.engagement_require_worker();
  select * into v_row from public.draw_entries where source = 'reward' and source_ref = p_source_ref;
  if found then return to_jsonb(v_row); end if;
  v_customer := app.customers_resolve_merged(p_org, p_customer_id);
  if not exists (select 1 from public.customers where id = v_customer and organization_id = p_org) then
    raise exception 'NOT_FOUND: customer %', p_customer_id;
  end if;
  if p_requested_draw_id is not null then
    select id into v_draw from public.draws
     where id = p_requested_draw_id and organization_id = p_org and campaign_id = p_campaign_id
       and status in ('draft', 'scheduled') and now() < entries_close_at;
  end if;
  insert into public.draw_entries (id, organization_id, campaign_id, draw_id, customer_id, source, source_ref, source_invoice_id, weight)
  values (p_id, p_org, p_campaign_id, v_draw, v_customer, 'reward', p_source_ref, p_source_invoice_id, least(greatest(coalesce(p_weight, 1), 1), 1000))
  on conflict (source, source_ref) do nothing;
  select * into v_row from public.draw_entries where source = 'reward' and source_ref = p_source_ref;
  return to_jsonb(v_row);
end $$;

-- The no-purchase route (server-side after the CAPTCHA): one free entry per customer per draw.
create or replace function public.engagement_add_free_entry(p_entry_id uuid, p_draw_id uuid, p_customer_id uuid, p_user_id uuid,
  p_region_code text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_draw public.draws%rowtype; v_row public.draw_entries%rowtype;
begin
  perform app.engagement_require_worker();
  select * into v_draw from public.draws where id = p_draw_id;
  if not found then raise exception 'DRAW_NOT_FOUND: %', p_draw_id; end if;
  if v_draw.status <> 'scheduled' or now() >= v_draw.entries_close_at then raise exception 'DRAW_ENTRIES_CLOSED: %', p_draw_id; end if;
  if not v_draw.free_entry_enabled then raise exception 'FREE_ENTRY_DISABLED: %', p_draw_id; end if;
  if not exists (select 1 from public.customers where id = p_customer_id and organization_id = v_draw.organization_id
                  and user_id = p_user_id and status = 'active') then
    raise exception 'ENGAGEMENT_NOT_A_CUSTOMER: %', v_draw.organization_id;
  end if;
  begin
    insert into public.draw_entries (id, organization_id, campaign_id, draw_id, customer_id, source, source_ref, weight)
    values (p_entry_id, v_draw.organization_id, v_draw.campaign_id, p_draw_id, p_customer_id, 'free_entry', p_entry_id::text, 1)
    returning * into v_row;
    insert into public.free_entries (organization_id, draw_id, customer_id, entry_id, user_id, region_code)
    values (v_draw.organization_id, p_draw_id, p_customer_id, p_entry_id, p_user_id, upper(p_region_code));
  exception when unique_violation then
    raise exception 'FREE_ENTRY_DUPLICATE: %', p_draw_id;
  end;
  return to_jsonb(v_row);
end $$;

-- InvoiceVoided (worker): eligible entries from the invoice stop counting, except in started draws.
create or replace function public.engagement_mark_invoice_voided(p_org uuid, p_invoice_id uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  perform app.engagement_require_worker();
  update public.draw_entries e set status = 'ineligible', ineligible_reason = 'invoice_voided'
   where e.organization_id = p_org and e.source_invoice_id = p_invoice_id and e.status = 'eligible'
     and not exists (select 1 from public.draws d where d.id = e.draw_id and d.status in ('running', 'completed'));
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- -----------------------------------------------------------------------------
-- Prizes and winners
-- -----------------------------------------------------------------------------
-- Stock correction under a row lock; never below zero.
create or replace function public.engagement_adjust_prize_stock(p_org uuid, p_prize_id uuid, p_delta integer, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.prizes%rowtype;
begin
  perform app.engagement_require_permission(p_org, 'gift.manage');
  if coalesce(p_delta, 0) = 0 or length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'VALIDATION_FAILED: a non-zero change and a reason are required';
  end if;
  select * into v_row from public.prizes where id = p_prize_id and organization_id = p_org and deleted_at is null for update;
  if not found then raise exception 'PRIZE_NOT_FOUND: %', p_prize_id; end if;
  if v_row.stock + p_delta < 0 then raise exception 'PRIZE_STOCK_INSUFFICIENT: stock %', v_row.stock; end if;
  update public.prizes set stock = stock + p_delta, updated_by = auth.uid() where id = p_prize_id returning * into v_row;
  return to_jsonb(v_row);
end $$;

create or replace function app.engagement_lock_winner(p_winner_id uuid, p_expected_version integer) returns public.winners
language plpgsql security definer set search_path = public as $$
declare v_row public.winners%rowtype;
begin
  select * into v_row from public.winners where id = p_winner_id for update;
  if not found then raise exception 'WINNER_NOT_FOUND: %', p_winner_id; end if;
  if p_expected_version is not null and v_row.version <> p_expected_version then
    raise exception 'CONFLICT: winner version % does not match expected %', v_row.version, p_expected_version;
  end if;
  return v_row;
end $$;

create or replace function app.engagement_winner_json(p_winner_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(w) from public.winners w where w.id = p_winner_id
$$;

-- The business checked identity and eligibility.
create or replace function public.engagement_verify_winner(p_winner_id uuid, p_expected_version integer default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.winners%rowtype;
begin
  v_row := app.engagement_lock_winner(p_winner_id, p_expected_version);
  perform app.engagement_require_permission(v_row.organization_id, 'draw.run');
  if v_row.status <> 'notified' then raise exception 'INVALID_STATE_TRANSITION: % -> verified', v_row.status; end if;
  update public.winners set status = 'verified', verified_at = now(), verified_by = auth.uid() where id = p_winner_id;
  return app.engagement_winner_json(p_winner_id);
end $$;

-- The winner claims a verified prize before the deadline: delivery address or pickup slot.
create or replace function public.engagement_claim_prize(p_winner_id uuid, p_claim jsonb, p_expected_version integer default null,
  p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.winners%rowtype; v_methods text[]; v_method text := p_claim ->> 'method';
begin
  v_row := app.engagement_lock_winner(p_winner_id, p_expected_version);
  if auth.uid() is not null and not app.engagement_is_own_customer(v_row.customer_id) then
    raise exception 'WINNER_NOT_FOUND: %', p_winner_id;
  end if;
  if auth.uid() is null then perform app.engagement_require_worker(); end if;
  if v_row.status <> 'verified' then raise exception 'INVALID_STATE_TRANSITION: % -> claimed', v_row.status; end if;
  if now() > v_row.claim_deadline then raise exception 'CLAIM_DEADLINE_PASSED: %', app.engagement_iso(v_row.claim_deadline); end if;
  select fulfilment_methods into v_methods from public.prizes where id = v_row.prize_id;
  if v_method is null or not (v_method = any (v_methods)) then raise exception 'CLAIM_METHOD_UNAVAILABLE: %', v_method; end if;
  if v_method = 'delivery' and (length(btrim(coalesce(p_claim -> 'address' ->> 'line1', ''))) = 0
       or length(btrim(coalesce(p_claim -> 'address' ->> 'city', ''))) = 0
       or coalesce(p_claim -> 'address' ->> 'pincode', '') !~ '^[1-9][0-9]{5}$') then
    raise exception 'CLAIM_DETAILS_INVALID: address';
  end if;
  if v_method = 'pickup' and (p_claim ->> 'pickupAt') is null then raise exception 'CLAIM_DETAILS_INVALID: pickupAt'; end if;
  update public.winners set status = 'claimed', claim = p_claim, claimed_at = now() where id = p_winner_id;
  perform app.append_event('PrizeClaimed', 1, v_row.organization_id, auth.uid(), jsonb_build_object(
    'organizationId', v_row.organization_id, 'winnerId', p_winner_id, 'customerId', v_row.customer_id,
    'prizeId', v_row.prize_id, 'fulfilmentMethod', v_method, 'claimedAt', app.engagement_iso(now())), p_correlation_id, null);
  return app.engagement_winner_json(p_winner_id);
end $$;

create or replace function public.engagement_start_fulfilment(p_winner_id uuid, p_details jsonb, p_expected_version integer default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.winners%rowtype;
begin
  v_row := app.engagement_lock_winner(p_winner_id, p_expected_version);
  perform app.engagement_require_permission(v_row.organization_id, 'gift.manage');
  if v_row.status <> 'claimed' then raise exception 'INVALID_STATE_TRANSITION: % -> fulfilling', v_row.status; end if;
  update public.winners set status = 'fulfilling', fulfilment = coalesce(p_details, '{}'::jsonb), fulfilling_at = now() where id = p_winner_id;
  return app.engagement_winner_json(p_winner_id);
end $$;

-- Handed over: PrizeFulfilled carries value and cost source (accounting; inventory issues one unit).
create or replace function public.engagement_mark_delivered(p_winner_id uuid, p_expected_version integer default null,
  p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.winners%rowtype; v_prize public.prizes%rowtype;
begin
  v_row := app.engagement_lock_winner(p_winner_id, p_expected_version);
  perform app.engagement_require_permission(v_row.organization_id, 'gift.manage');
  if v_row.status <> 'fulfilling' then raise exception 'INVALID_STATE_TRANSITION: % -> delivered', v_row.status; end if;
  select * into v_prize from public.prizes where id = v_row.prize_id;
  update public.winners set status = 'delivered', delivered_at = now() where id = p_winner_id;
  perform app.append_event('PrizeFulfilled', 1, v_row.organization_id, auth.uid(), jsonb_build_object(
    'organizationId', v_row.organization_id, 'winnerId', p_winner_id, 'customerId', v_row.customer_id, 'prizeId', v_row.prize_id,
    'value', jsonb_build_object('amount', v_prize.value_minor::text, 'currency', v_prize.currency),
    'costSource', v_prize.cost_source, 'productId', v_prize.product_id, 'fulfilledAt', app.engagement_iso(now())), p_correlation_id, null);
  return app.engagement_winner_json(p_winner_id);
end $$;

-- Forfeit (deadline: worker; disqualified: draw.run) and promotion of the next alternate of the tier,
-- which the caller named (CONFLICT when another alternate is next). Without one the unit returns to stock.
create or replace function public.engagement_forfeit_winner(p_winner_id uuid, p_reason text, p_detail text, p_replacement_id uuid,
  p_expected_version integer default null, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.winners%rowtype; v_alt record; v_window integer; v_prize_name text; v_deadline timestamptz;
begin
  v_row := app.engagement_lock_winner(p_winner_id, p_expected_version);
  if p_reason = 'deadline' then
    perform app.engagement_require_worker();
    if v_row.status not in ('notified', 'verified') or now() <= v_row.claim_deadline then
      raise exception 'CLAIM_DEADLINE_PASSED: deadline not reached yet';
    end if;
  elsif p_reason = 'disqualified' then
    perform app.engagement_require_permission(v_row.organization_id, 'draw.run');
    if v_row.status not in ('notified', 'verified', 'claimed') then
      raise exception 'INVALID_STATE_TRANSITION: % -> forfeited', v_row.status;
    end if;
  else
    raise exception 'VALIDATION_FAILED: reason';
  end if;
  if v_row.draw_id is not null then
    select r.winner_id, r.customer_id into v_alt from public.draw_results r
     where r.draw_id = v_row.draw_id and r.tier_no = v_row.tier_no and r.is_alternate
       and not exists (select 1 from public.winners x where x.id = r.winner_id)
     order by r.rank limit 1;
  end if;
  if v_alt.winner_id is distinct from p_replacement_id then raise exception 'CONFLICT: the next alternate changed'; end if;
  update public.winners set status = 'forfeited', forfeited_at = now(), forfeit_reason = coalesce(p_detail, p_reason) where id = p_winner_id;
  select claim_window_days, name into v_window, v_prize_name from public.prizes where id = v_row.prize_id;
  if v_alt.winner_id is not null then
    v_deadline := date_trunc('milliseconds', now()) + make_interval(days => v_window);
    insert into public.winners (id, organization_id, draw_id, customer_id, prize_id, tier_no, status, announced_at, claim_deadline)
    values (v_alt.winner_id, v_row.organization_id, v_row.draw_id, app.customers_resolve_merged(v_row.organization_id, v_alt.customer_id),
            v_row.prize_id, v_row.tier_no, 'notified', date_trunc('milliseconds', now()), v_deadline);
  else
    update public.prizes set stock = stock + 1 where id = v_row.prize_id;
  end if;
  perform app.append_event('PrizeForfeited', 1, v_row.organization_id, auth.uid(), jsonb_build_object(
    'organizationId', v_row.organization_id, 'winnerId', p_winner_id, 'drawId', v_row.draw_id, 'customerId', v_row.customer_id,
    'prizeId', v_row.prize_id, 'reason', p_reason, 'replacementWinnerId', v_alt.winner_id, 'forfeitedAt', app.engagement_iso(now())),
    p_correlation_id, null);
  if v_alt.winner_id is not null then
    perform app.append_event('WinnerAnnounced', 1, v_row.organization_id, auth.uid(), jsonb_build_object(
      'organizationId', v_row.organization_id, 'drawId', v_row.draw_id, 'winnerId', v_alt.winner_id,
      'customerId', app.customers_resolve_merged(v_row.organization_id, v_alt.customer_id), 'prizeId', v_row.prize_id,
      'prizeName', v_prize_name, 'claimDeadline', app.engagement_iso(v_deadline)), p_correlation_id, null);
  end if;
  return jsonb_build_object('forfeited', app.engagement_winner_json(p_winner_id),
                            'replacement', case when v_alt.winner_id is null then null else app.engagement_winner_json(v_alt.winner_id) end);
end $$;

-- The winner opts in or out of the photo and testimonial on the public wall.
create or replace function public.engagement_set_winner_publicity(p_winner_id uuid, p_opt_in boolean, p_photo_file_id uuid,
  p_testimonial text, p_expected_version integer default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.winners%rowtype;
begin
  v_row := app.engagement_lock_winner(p_winner_id, p_expected_version);
  if not app.engagement_is_own_customer(v_row.customer_id) then raise exception 'WINNER_NOT_FOUND: %', p_winner_id; end if;
  if v_row.status = 'forfeited' then raise exception 'WINNER_NOT_FOUND: %', p_winner_id; end if;
  if p_opt_in then
    update public.winners set photo_opt_in = true, photo_file_id = p_photo_file_id, testimonial = nullif(btrim(coalesce(p_testimonial, '')), '')
     where id = p_winner_id;
  else
    update public.winners set photo_opt_in = false, photo_file_id = null, testimonial = null where id = p_winner_id;
  end if;
  return app.engagement_winner_json(p_winner_id);
end $$;

-- -----------------------------------------------------------------------------
-- Instant win
-- -----------------------------------------------------------------------------
-- Creates or replaces a campaign's game (expected version 0 creates); spend and plays carry over.
create or replace function public.engagement_configure_instant_win(p_org uuid, p_config jsonb, p_expected_version integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_campaign uuid := (p_config ->> 'campaignId')::uuid; v_row public.instant_win_configs%rowtype; v_user uuid := auth.uid();
begin
  perform app.engagement_require_permission(p_org, 'gift.manage');
  if (select coalesce(sum((s ->> 'oddsBp')::integer), -1) from jsonb_array_elements(p_config -> 'segments') s) <> 10000 then
    raise exception 'INSTANT_WIN_CONFIG_INVALID: odds must add up to 10000';
  end if;
  if not exists (select 1 from jsonb_array_elements(p_config -> 'segments') s
                  where s ->> 'prizeId' is null and s ->> 'voucherValue' is null and (s ->> 'oddsBp')::integer > 0) then
    raise exception 'INSTANT_WIN_CONFIG_INVALID: a losing segment is required';
  end if;
  if exists (select 1 from jsonb_array_elements(p_config -> 'segments') s
              where s ->> 'prizeId' is not null and not exists (
                select 1 from public.prizes p where p.id = (s ->> 'prizeId')::uuid and p.organization_id = p_org and p.deleted_at is null)) then
    raise exception 'PRIZE_NOT_FOUND: segment prize';
  end if;
  select * into v_row from public.instant_win_configs where campaign_id = v_campaign for update;
  if not found then
    if coalesce(p_expected_version, 0) <> 0 then raise exception 'CONFLICT: no configuration yet'; end if;
    insert into public.instant_win_configs (campaign_id, organization_id, game, segments, budget_minor, currency, plays_cap, is_active, created_by, updated_by)
    values (v_campaign, p_org, p_config ->> 'game', p_config -> 'segments', (p_config ->> 'budgetMinor')::bigint,
            coalesce(p_config ->> 'currency', 'INR'), (p_config ->> 'playsCap')::integer, (p_config ->> 'isActive')::boolean, v_user, v_user)
    returning * into v_row;
  else
    if v_row.organization_id <> p_org then raise exception 'INSTANT_WIN_NOT_CONFIGURED: %', v_campaign; end if;
    if v_row.config_version <> p_expected_version then
      raise exception 'CONFLICT: configuration version % does not match expected %', v_row.config_version, p_expected_version;
    end if;
    if (p_config ->> 'budgetMinor')::bigint < v_row.spent_minor then
      raise exception 'INSTANT_WIN_CONFIG_INVALID: budget is below what was already spent';
    end if;
    update public.instant_win_configs set game = p_config ->> 'game', segments = p_config -> 'segments',
           budget_minor = (p_config ->> 'budgetMinor')::bigint, plays_cap = (p_config ->> 'playsCap')::integer,
           is_active = (p_config ->> 'isActive')::boolean, config_version = config_version + 1, updated_by = v_user
     where campaign_id = v_campaign returning * into v_row;
  end if;
  return to_jsonb(v_row);
end $$;

-- A granted play lands in the wallet as pending (worker); idempotent on the grant.
create or replace function public.engagement_grant_play(p_play_id uuid, p_org uuid, p_campaign_id uuid, p_customer_id uuid, p_grant_ref text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.instant_win_plays%rowtype; v_customer uuid;
begin
  perform app.engagement_require_worker();
  select * into v_row from public.instant_win_plays where grant_id = p_grant_ref;
  if found then return to_jsonb(v_row); end if;
  v_customer := app.customers_resolve_merged(p_org, p_customer_id);
  insert into public.instant_win_plays (id, organization_id, campaign_id, customer_id, grant_id)
  values (p_play_id, p_org, p_campaign_id, v_customer, p_grant_ref)
  on conflict (grant_id) do nothing;
  select * into v_row from public.instant_win_plays where grant_id = p_grant_ref;
  return to_jsonb(v_row);
end $$;

-- Records a play decided by the server's RandomnessSource. Under row locks on the play, the
-- configuration and the prize it re-derives the outcome from the rolls (segment by cumulative odds; a
-- win the budget or stock cannot cover falls back to a losing segment) and refuses anything else:
-- a second play, a stale configuration, or an outcome that no longer holds (INSTANT_WIN_EXHAUSTED).
create or replace function public.engagement_play_instant_win(p_play_id uuid, p_roll integer, p_fallback_roll integer,
  p_config_version integer, p_segment_index integer, p_outcome text, p_winner_id uuid, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_play public.instant_win_plays%rowtype; v_cfg public.instant_win_configs%rowtype; v_prize public.prizes%rowtype;
  v_idx integer; v_seg jsonb; v_outcome text := 'lose'; v_cost bigint := 0; v_prize_id uuid; v_voucher bigint; v_deadline timestamptz;
begin
  perform app.engagement_require_worker();
  if p_roll not between 0 and 9999 or p_fallback_roll not between 0 and 9999 then raise exception 'VALIDATION_FAILED: rolls'; end if;
  select * into v_play from public.instant_win_plays where id = p_play_id for update;
  if not found then raise exception 'INSTANT_WIN_PLAY_NOT_FOUND: %', p_play_id; end if;
  if v_play.status <> 'pending' then raise exception 'INSTANT_WIN_ALREADY_PLAYED: %', p_play_id; end if;
  select * into v_cfg from public.instant_win_configs where campaign_id = v_play.campaign_id for update;
  if not found then raise exception 'INSTANT_WIN_NOT_CONFIGURED: %', v_play.campaign_id; end if;
  if v_cfg.config_version <> p_config_version then raise exception 'CONFLICT: the game configuration changed'; end if;
  if not v_cfg.is_active then raise exception 'INSTANT_WIN_INACTIVE: %', v_play.campaign_id; end if;
  if v_cfg.plays_cap is not null and v_cfg.plays_used >= v_cfg.plays_cap then
    raise exception 'INSTANT_WIN_PLAYS_CAP_REACHED: %', v_cfg.plays_cap;
  end if;
  v_idx := app.engagement_segment_for_roll(v_cfg.segments, p_roll);
  v_seg := v_cfg.segments -> v_idx;
  if v_seg ->> 'prizeId' is not null then
    select * into v_prize from public.prizes where id = (v_seg ->> 'prizeId')::uuid for update;
    if found and v_prize.stock >= 1 and v_prize.is_active and v_prize.deleted_at is null
       and v_prize.value_minor <= v_cfg.budget_minor - v_cfg.spent_minor then
      v_outcome := 'win'; v_cost := v_prize.value_minor; v_prize_id := v_prize.id;
    end if;
  elsif v_seg ->> 'voucherValue' is not null then
    if (v_seg -> 'voucherValue' ->> 'amount')::bigint <= v_cfg.budget_minor - v_cfg.spent_minor then
      v_outcome := 'win'; v_cost := (v_seg -> 'voucherValue' ->> 'amount')::bigint; v_voucher := v_cost;
    end if;
  end if;
  if v_outcome = 'lose' and (v_seg ->> 'prizeId' is not null or v_seg ->> 'voucherValue' is not null) then
    v_idx := app.engagement_fallback_segment(v_cfg.segments, p_fallback_roll);
  end if;
  if v_idx <> p_segment_index or v_outcome <> p_outcome then
    raise exception 'INSTANT_WIN_EXHAUSTED: the outcome no longer holds';
  end if;
  update public.instant_win_configs set spent_minor = spent_minor + v_cost, plays_used = plays_used + 1 where campaign_id = v_cfg.campaign_id;
  if v_prize_id is not null then
    if p_winner_id is null then raise exception 'VALIDATION_FAILED: a prize win needs a winner id'; end if;
    update public.prizes set stock = stock - 1 where id = v_prize_id;
    v_deadline := date_trunc('milliseconds', now()) + make_interval(days => v_prize.claim_window_days);
    insert into public.winners (id, organization_id, play_id, customer_id, prize_id, status, announced_at, claim_deadline)
    values (p_winner_id, v_play.organization_id, p_play_id, v_play.customer_id, v_prize_id, 'notified', date_trunc('milliseconds', now()), v_deadline);
  end if;
  update public.instant_win_plays
     set status = 'played', game = v_cfg.game, outcome = v_outcome, winning_segment = v_idx, roll = p_roll, fallback_roll = p_fallback_roll,
         prize_id = v_prize_id, voucher_value_minor = v_voucher, currency = v_cfg.currency,
         winner_id = case when v_prize_id is null then null else p_winner_id end, played_at = now(),
         segments = (select coalesce(jsonb_agg(jsonb_build_object('label', s ->> 'label',
                       'isWinning', (s ->> 'prizeId' is not null or s ->> 'voucherValue' is not null)) order by o), '[]'::jsonb)
                       from jsonb_array_elements(v_cfg.segments) with ordinality as x(s, o))
   where id = p_play_id returning * into v_play;
  perform app.append_event('InstantWinPlayed', 1, v_play.organization_id, null, jsonb_build_object(
    'organizationId', v_play.organization_id, 'playId', p_play_id, 'campaignId', v_play.campaign_id, 'customerId', v_play.customer_id,
    'game', v_cfg.game, 'outcome', v_outcome, 'prizeId', v_prize_id, 'voucherId', null, 'playedAt', app.engagement_iso(now())),
    p_correlation_id, null);
  if v_voucher is not null then
    perform app.append_event('InstantWinVoucherWon', 1, v_play.organization_id, null, jsonb_build_object(
      'organizationId', v_play.organization_id, 'playId', p_play_id, 'campaignId', v_play.campaign_id, 'customerId', v_play.customer_id,
      'value', jsonb_build_object('amount', v_voucher::text, 'currency', v_cfg.currency), 'wonAt', app.engagement_iso(now())),
      p_correlation_id, null);
  end if;
  if v_prize_id is not null then
    perform app.append_event('WinnerAnnounced', 1, v_play.organization_id, null, jsonb_build_object(
      'organizationId', v_play.organization_id, 'drawId', p_play_id, 'winnerId', p_winner_id, 'customerId', v_play.customer_id,
      'prizeId', v_prize_id, 'prizeName', v_prize.name, 'claimDeadline', app.engagement_iso(v_deadline)), p_correlation_id, null);
  end if;
  return to_jsonb(v_play);
end $$;

-- -----------------------------------------------------------------------------
-- Loyalty: lock the account row, move lots FIFO, write immutable ledger rows with running balances
-- -----------------------------------------------------------------------------
create or replace function public.engagement_configure_loyalty(p_org uuid, p_program jsonb, p_expected_version integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.loyalty_programs%rowtype; v_user uuid := auth.uid();
begin
  perform app.engagement_require_permission(p_org, 'loyalty.manage');
  select * into v_row from public.loyalty_programs where organization_id = p_org for update;
  if (case when found then v_row.version else 0 end) <> coalesce(p_expected_version, 0) then
    raise exception 'CONFLICT: loyalty program version % does not match expected %', case when found then v_row.version else 0 end, p_expected_version;
  end if;
  insert into public.loyalty_programs (organization_id, earn_rate_bp, visit_points, min_spend_minor, currency, redeem_value_minor_per_point,
                                       min_redeem_points, tiers, expiry_months, void_policy, referral, is_active, created_by, updated_by)
  values (p_org, (p_program ->> 'earnRateBp')::integer, (p_program ->> 'visitPoints')::integer, (p_program ->> 'minSpendMinor')::bigint,
          coalesce(p_program ->> 'currency', 'INR'), (p_program ->> 'redeemValueMinorPerPoint')::bigint, (p_program ->> 'minRedeemPoints')::integer,
          p_program -> 'tiers', (p_program ->> 'expiryMonths')::integer, p_program ->> 'voidPolicy', p_program -> 'referral',
          (p_program ->> 'isActive')::boolean, v_user, v_user)
  on conflict (organization_id) do update set
    earn_rate_bp = excluded.earn_rate_bp, visit_points = excluded.visit_points, min_spend_minor = excluded.min_spend_minor,
    currency = excluded.currency, redeem_value_minor_per_point = excluded.redeem_value_minor_per_point,
    min_redeem_points = excluded.min_redeem_points, tiers = excluded.tiers, expiry_months = excluded.expiry_months,
    void_policy = excluded.void_policy, referral = excluded.referral, is_active = excluded.is_active, updated_by = v_user
  returning * into v_row;
  return to_jsonb(v_row);
end $$;

create or replace function app.engagement_lock_account(p_org uuid, p_customer uuid) returns public.loyalty_accounts
language plpgsql security definer set search_path = public as $$
declare v_row public.loyalty_accounts%rowtype;
begin
  insert into public.loyalty_accounts (organization_id, customer_id) values (p_org, p_customer)
  on conflict (organization_id, customer_id) do nothing;
  select * into v_row from public.loyalty_accounts where organization_id = p_org and customer_id = p_customer for update;
  return v_row;
end $$;

-- Takes points from the lots: the targeted lot first, then soonest expiry, oldest, id. Returns what no
-- lot covered (consume() in domain/loyalty/lots.ts).
create or replace function app.engagement_consume_lots(p_org uuid, p_customer uuid, p_points bigint, p_target uuid) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_left bigint := p_points; v_lot record; v_take bigint;
begin
  for v_lot in
    select id, remaining from public.points_lots
     where organization_id = p_org and customer_id = p_customer and remaining > 0
     order by coalesce(id = p_target, false) desc, expires_at asc nulls last, created_at, id
     for update
  loop
    exit when v_left <= 0;
    v_take := least(v_lot.remaining, v_left);
    update public.points_lots set remaining = remaining - v_take where id = v_lot.id;
    v_left := v_left - v_take;
  end loop;
  return greatest(v_left, 0);
end $$;

-- One immutable ledger row; moves the account balance and records the running balance.
create or replace function app.engagement_ledger(p_id uuid, p_org uuid, p_customer uuid, p_delta bigint, p_kind text, p_source_type text,
  p_source_id text, p_invoice uuid, p_campaign uuid, p_lot uuid, p_expires timestamptz, p_details jsonb) returns public.points_ledger
language plpgsql security definer set search_path = public as $$
declare v_balance bigint; v_row public.points_ledger%rowtype;
begin
  update public.loyalty_accounts set balance = balance + p_delta, last_activity_at = now()
   where organization_id = p_org and customer_id = p_customer returning balance into v_balance;
  insert into public.points_ledger (id, organization_id, customer_id, delta, balance_after, kind, source_type, source_id,
                                    source_invoice_id, campaign_id, lot_id, expires_at, details)
  values (coalesce(p_id, gen_random_uuid()), p_org, p_customer, p_delta, v_balance, p_kind, p_source_type, p_source_id,
          p_invoice, p_campaign, p_lot, p_expires, coalesce(p_details, '{}'::jsonb))
  returning * into v_row;
  return v_row;
end $$;

-- Re-evaluates the tier from lifetime points and the reward floor; appends LoyaltyTierChanged on a move.
create or replace function app.engagement_apply_tier(p_org uuid, p_customer uuid, p_reason text, p_correlation_id text) returns text
language plpgsql security definer set search_path = public as $$
declare v_acc public.loyalty_accounts%rowtype; v_next text;
begin
  select * into v_acc from public.loyalty_accounts where organization_id = p_org and customer_id = p_customer;
  v_next := app.engagement_tier_for((select tiers from public.loyalty_programs where organization_id = p_org), v_acc.lifetime_points, v_acc.tier_floor_key);
  if v_next is null or v_next is not distinct from v_acc.tier_key then return v_acc.tier_key; end if;
  update public.loyalty_accounts set tier_key = v_next, tier_since = now() where organization_id = p_org and customer_id = p_customer;
  perform app.append_event('LoyaltyTierChanged', 1, p_org, auth.uid(), jsonb_build_object(
    'organizationId', p_org, 'customerId', p_customer, 'fromTierKey', v_acc.tier_key, 'toTierKey', v_next, 'reason', p_reason),
    p_correlation_id, null);
  return v_next;
end $$;

create or replace function app.engagement_account_json(p_org uuid, p_customer uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(a) || jsonb_build_object('lots', coalesce((
           select jsonb_agg(to_jsonb(l) order by l.expires_at asc nulls last, l.created_at, l.id)
             from public.points_lots l where l.organization_id = a.organization_id and l.customer_id = a.customer_id and l.remaining > 0), '[]'::jsonb))
    from public.loyalty_accounts a where a.organization_id = p_org and a.customer_id = p_customer
$$;

-- Earns points (worker): idempotent on the source; merged customers resolve to the survivor; an invoice
-- earn refuses with CONFLICT when a multiplier was recorded since the caller computed (it recomputes).
create or replace function public.engagement_earn_points(p_org uuid, p_customer uuid, p_entry_id uuid, p_points integer, p_source_type text,
  p_source_id text, p_source_invoice_id uuid, p_campaign_id uuid, p_expires_at timestamptz, p_details jsonb,
  p_expected_multiplier_bp integer default null, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_customer uuid; v_acc public.loyalty_accounts%rowtype; v_row public.points_ledger%rowtype; v_max integer;
begin
  perform app.engagement_require_worker();
  if p_points is null or p_points <= 0 then raise exception 'VALIDATION_FAILED: points must be positive'; end if;
  v_customer := app.customers_resolve_merged(p_org, p_customer);
  if not exists (select 1 from public.customers where id = v_customer and organization_id = p_org) then
    raise exception 'NOT_FOUND: customer %', p_customer;
  end if;
  v_acc := app.engagement_lock_account(p_org, v_customer);
  if p_source_id is not null then
    select * into v_row from public.points_ledger where organization_id = p_org and kind = 'earn' and source_type = p_source_type and source_id = p_source_id;
    if found then return jsonb_build_object('entries', jsonb_build_array(to_jsonb(v_row)), 'replayed', true, 'account', null); end if;
  end if;
  if p_source_type = 'invoice' and p_source_invoice_id is not null then
    select max(multiplier_bp) into v_max from public.loyalty_multipliers where organization_id = p_org and invoice_id = p_source_invoice_id;
    if v_max is distinct from p_expected_multiplier_bp then raise exception 'CONFLICT: the invoice multiplier changed'; end if;
  end if;
  v_row := app.engagement_ledger(p_entry_id, p_org, v_customer, p_points, 'earn', p_source_type, p_source_id, p_source_invoice_id,
                                 p_campaign_id, null, p_expires_at, p_details);
  insert into public.points_lots (id, organization_id, customer_id, points, remaining, expires_at, created_at)
  values (v_row.id, p_org, v_customer, p_points, greatest(p_points - greatest(-v_acc.balance, 0), 0), p_expires_at, v_row.at);
  update public.loyalty_accounts set lifetime_points = lifetime_points + p_points where organization_id = p_org and customer_id = v_customer;
  perform app.append_event('PointsEarned', 1, p_org, null, jsonb_build_object(
    'organizationId', p_org, 'customerId', v_customer, 'entryId', v_row.id, 'points', p_points, 'sourceType', p_source_type,
    'sourceId', case when p_source_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_source_id end,
    'balance', v_row.balance_after, 'expiresAt', app.engagement_iso(p_expires_at)), p_correlation_id, null);
  perform app.engagement_apply_tier(p_org, v_customer, 'points', p_correlation_id);
  return jsonb_build_object('entries', jsonb_build_array(to_jsonb(v_row)), 'replayed', false, 'account', app.engagement_account_json(p_org, v_customer));
end $$;

-- Redeems points at the counter (voucher.redeem), at checkout (the customer) or from the server. The
-- account row lock serialises redemptions; the idempotency key returns the first result.
create or replace function public.engagement_redeem_points(p_org uuid, p_customer uuid, p_entry_id uuid, p_points integer, p_invoice_id uuid,
  p_reference text, p_idempotency_key text, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_customer uuid := app.customers_resolve_merged(p_org, p_customer); v_prior jsonb; v_program public.loyalty_programs%rowtype;
  v_acc public.loyalty_accounts%rowtype; v_row public.points_ledger%rowtype; v_value bigint; v_result jsonb;
begin
  if auth.uid() is null then
    perform app.engagement_require_worker();
  elsif not (app.has_permission(p_org, 'voucher.redeem') or app.engagement_is_own_customer(v_customer)) then
    raise exception 'FORBIDDEN: voucher.redeem' using errcode = '42501';
  end if;
  if p_idempotency_key is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_org::text || ':redeem:' || p_idempotency_key, 0));
    v_prior := app.idempotency_lookup(p_org::text, 'engagement.redeem_points', p_idempotency_key);
    if v_prior is not null then return v_prior || jsonb_build_object('replayed', true); end if;
  end if;
  select * into v_program from public.loyalty_programs where organization_id = p_org;
  if not found then raise exception 'LOYALTY_NOT_CONFIGURED: %', p_org; end if;
  if not v_program.is_active then raise exception 'LOYALTY_INACTIVE: %', p_org; end if;
  if p_points is null or p_points < greatest(v_program.min_redeem_points, 1) then
    raise exception 'POINTS_BELOW_MINIMUM: %', v_program.min_redeem_points;
  end if;
  v_acc := app.engagement_lock_account(p_org, v_customer);
  if v_acc.balance < p_points then raise exception 'POINTS_INSUFFICIENT: balance %', v_acc.balance; end if;
  perform app.engagement_consume_lots(p_org, v_customer, p_points, null);
  v_value := p_points::bigint * v_program.redeem_value_minor_per_point;
  v_row := app.engagement_ledger(p_entry_id, p_org, v_customer, -p_points, 'redeem', 'redemption', p_reference, p_invoice_id, null, null, null,
                                 jsonb_build_object('value', jsonb_build_object('amount', v_value::text, 'currency', v_program.currency)));
  perform app.append_event('PointsRedeemed', 1, p_org, auth.uid(), jsonb_build_object(
    'organizationId', p_org, 'customerId', v_customer, 'entryId', v_row.id, 'points', p_points,
    'value', jsonb_build_object('amount', v_value::text, 'currency', v_program.currency), 'invoiceId', p_invoice_id,
    'balance', v_row.balance_after), p_correlation_id, null);
  v_result := jsonb_build_object('entries', jsonb_build_array(to_jsonb(v_row)), 'replayed', false,
                                 'value', jsonb_build_object('amount', v_value::text, 'currency', v_program.currency));
  if p_idempotency_key is not null then
    perform app.idempotency_store(p_org::text, 'engagement.redeem_points', p_idempotency_key, v_result);
  end if;
  return v_result || jsonb_build_object('account', app.engagement_account_json(p_org, v_customer));
end $$;

-- Takes back one credit (its lot first, then FIFO); reverse_available stops at zero. Appends PointsReversed.
create or replace function app.engagement_reverse_credit(p_credit uuid, p_policy text, p_campaign uuid, p_correlation_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_credit public.points_ledger%rowtype; v_acc public.loyalty_accounts%rowtype; v_amount bigint; v_row public.points_ledger%rowtype;
begin
  select * into v_credit from public.points_ledger where id = p_credit;
  v_acc := app.engagement_lock_account(v_credit.organization_id, v_credit.customer_id);
  if exists (select 1 from public.points_ledger where kind = 'reverse' and lot_id = p_credit) then return null; end if;
  v_amount := case when p_policy = 'reverse_available' then least(v_credit.delta, greatest(v_acc.balance, 0)) else v_credit.delta end;
  if v_amount <= 0 then return null; end if;
  perform app.engagement_consume_lots(v_credit.organization_id, v_credit.customer_id, v_amount, p_credit);
  update public.loyalty_accounts set lifetime_points = greatest(lifetime_points - v_amount, 0)
   where organization_id = v_credit.organization_id and customer_id = v_credit.customer_id;
  v_row := app.engagement_ledger(null, v_credit.organization_id, v_credit.customer_id, -v_amount, 'reverse',
                                 case when p_campaign is null then 'invoice' else 'reward' end, v_credit.source_invoice_id::text,
                                 v_credit.source_invoice_id, p_campaign, p_credit, null,
                                 jsonb_build_object('requested', v_credit.delta, 'policy', p_policy));
  perform app.append_event('PointsReversed', 1, v_credit.organization_id, null, jsonb_build_object(
    'organizationId', v_credit.organization_id, 'customerId', v_credit.customer_id, 'entryId', v_row.id, 'points', v_amount,
    'invoiceId', v_credit.source_invoice_id, 'balance', v_row.balance_after), p_correlation_id, null);
  return to_jsonb(v_row);
end $$;

-- InvoiceVoided (worker): reverses the invoice's base points and multiplier bonuses per the policy.
create or replace function public.engagement_reverse_invoice_points(p_org uuid, p_invoice_id uuid, p_policy text, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_credit record; v_entry jsonb; v_result jsonb := '[]'::jsonb;
begin
  perform app.engagement_require_worker();
  if p_policy not in ('reverse_full', 'reverse_available') then return v_result; end if;
  for v_credit in
    select l.id from public.points_ledger l
     where l.organization_id = p_org and l.kind = 'earn' and l.source_invoice_id = p_invoice_id and l.source_type in ('invoice', 'invoice_multiplier')
       and not exists (select 1 from public.points_ledger r where r.kind = 'reverse' and r.lot_id = l.id)
     order by l.seq
  loop
    v_entry := app.engagement_reverse_credit(v_credit.id, p_policy, null, p_correlation_id);
    if v_entry is not null then v_result := v_result || jsonb_build_array(v_entry); end if;
  end loop;
  return v_result;
end $$;

-- RewardRevoked (worker): reverses one matching reward credit of the campaign, if any is left.
create or replace function public.engagement_reverse_reward_points(p_org uuid, p_customer uuid, p_campaign_id uuid, p_invoice_id uuid,
  p_points integer, p_policy text, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_customer uuid := app.customers_resolve_merged(p_org, p_customer); v_credit uuid;
begin
  perform app.engagement_require_worker();
  select l.id into v_credit from public.points_ledger l
   where l.organization_id = p_org and l.customer_id = v_customer and l.kind = 'earn' and l.source_type = 'reward'
     and l.campaign_id = p_campaign_id and l.source_invoice_id is not distinct from p_invoice_id
     and (p_points is null or l.delta = p_points)
     and not exists (select 1 from public.points_ledger r where r.kind = 'reverse' and r.lot_id = l.id)
   order by l.seq limit 1;
  if v_credit is null then return null; end if;
  return app.engagement_reverse_credit(v_credit, p_policy, p_campaign_id, p_correlation_id);
end $$;

-- Daily job: every lot past its expiry loses what is left, oldest first, one expire row per lot.
create or replace function public.engagement_expire_points(p_now timestamptz default now(), p_limit integer default 1000) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_lot record; v_remaining bigint; v_row public.points_ledger%rowtype; v_result jsonb := '[]'::jsonb;
begin
  perform app.engagement_require_worker();
  for v_lot in
    select * from public.points_lots where remaining > 0 and expires_at <= p_now order by expires_at, created_at, id limit greatest(p_limit, 1)
  loop
    perform app.engagement_lock_account(v_lot.organization_id, v_lot.customer_id);
    select remaining into v_remaining from public.points_lots where id = v_lot.id for update;
    continue when v_remaining <= 0;
    update public.points_lots set remaining = 0 where id = v_lot.id;
    v_row := app.engagement_ledger(null, v_lot.organization_id, v_lot.customer_id, -v_remaining, 'expire', 'points_lot', v_lot.id::text,
                                   null, null, v_lot.id, null, jsonb_build_object('expiredAt', app.engagement_iso(v_lot.expires_at)));
    perform app.append_event('PointsExpired', 1, v_lot.organization_id, null, jsonb_build_object(
      'organizationId', v_lot.organization_id, 'customerId', v_lot.customer_id, 'entryId', v_row.id, 'points', v_remaining,
      'balance', v_row.balance_after), null, null);
    v_result := v_result || jsonb_build_array(to_jsonb(v_row));
  end loop;
  return v_result;
end $$;

-- tier_upgrade reward (worker): raises the floor, never lowers it.
create or replace function public.engagement_upgrade_tier(p_org uuid, p_customer uuid, p_tier_key text, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_customer uuid := app.customers_resolve_merged(p_org, p_customer); v_tiers jsonb; v_acc public.loyalty_accounts%rowtype; v_target bigint; v_floor bigint;
begin
  perform app.engagement_require_worker();
  select tiers into v_tiers from public.loyalty_programs where organization_id = p_org;
  if not found then raise exception 'LOYALTY_NOT_CONFIGURED: %', p_org; end if;
  select (t ->> 'threshold')::bigint into v_target from jsonb_array_elements(v_tiers) t where t ->> 'key' = p_tier_key;
  if v_target is null then raise exception 'TIER_UNKNOWN: %', p_tier_key; end if;
  v_acc := app.engagement_lock_account(p_org, v_customer);
  select (t ->> 'threshold')::bigint into v_floor from jsonb_array_elements(v_tiers) t where t ->> 'key' = v_acc.tier_floor_key;
  if v_floor is null or v_target > v_floor then
    update public.loyalty_accounts set tier_floor_key = p_tier_key where organization_id = p_org and customer_id = v_customer;
  end if;
  perform app.engagement_apply_tier(p_org, v_customer, 'reward', p_correlation_id);
  return jsonb_build_object('entries', '[]'::jsonb, 'replayed', false, 'account', app.engagement_account_json(p_org, v_customer));
end $$;

-- Re-evaluates a customer's tier against the current program (loyalty.manage, or the server).
create or replace function public.engagement_evaluate_tier(p_org uuid, p_customer uuid, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_customer uuid := app.customers_resolve_merged(p_org, p_customer);
begin
  perform app.engagement_require_permission(p_org, 'loyalty.manage');
  if not exists (select 1 from public.loyalty_programs where organization_id = p_org) then raise exception 'LOYALTY_NOT_CONFIGURED: %', p_org; end if;
  perform app.engagement_lock_account(p_org, v_customer);
  perform app.engagement_apply_tier(p_org, v_customer, 'manual', p_correlation_id);
  return jsonb_build_object('entries', '[]'::jsonb, 'replayed', false, 'account', app.engagement_account_json(p_org, v_customer));
end $$;

-- A campaign's invoice multiplier (worker): recorded once per grant under the account lock, so it
-- serialises with the invoice's earn; returns the largest multiplier of the invoice.
create or replace function public.engagement_add_multiplier(p_org uuid, p_customer uuid, p_invoice_id uuid, p_multiplier_bp integer, p_grant_ref text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_inserted integer;
begin
  perform app.engagement_require_worker();
  perform app.engagement_lock_account(p_org, app.customers_resolve_merged(p_org, p_customer));
  insert into public.loyalty_multipliers (organization_id, invoice_id, multiplier_bp, grant_ref)
  values (p_org, p_invoice_id, p_multiplier_bp, p_grant_ref) on conflict (grant_ref) do nothing;
  get diagnostics v_inserted = row_count;
  return jsonb_build_object('inserted', v_inserted > 0,
    'maxBp', (select max(multiplier_bp) from public.loyalty_multipliers where organization_id = p_org and invoice_id = p_invoice_id));
end $$;

-- -----------------------------------------------------------------------------
-- Referrals
-- -----------------------------------------------------------------------------
-- A customer's code (loyalty.manage, the customer, or the server); a taken code is CONFLICT (retry).
create or replace function public.engagement_create_referral_code(p_org uuid, p_customer uuid, p_code_id uuid, p_code text, p_device_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.referral_codes%rowtype;
begin
  if auth.uid() is null then
    perform app.engagement_require_worker();
  elsif not (app.has_permission(p_org, 'loyalty.manage') or app.engagement_is_own_customer(p_customer)) then
    raise exception 'FORBIDDEN: loyalty.manage' using errcode = '42501';
  end if;
  if coalesce((select referral ->> 'enabled' from public.loyalty_programs where organization_id = p_org), 'false') <> 'true' then
    raise exception 'REFERRALS_DISABLED: %', p_org;
  end if;
  select * into v_row from public.referral_codes where organization_id = p_org and customer_id = p_customer;
  if found then return to_jsonb(v_row); end if;
  begin
    insert into public.referral_codes (id, organization_id, customer_id, code, link_slug, device_id)
    values (p_code_id, p_org, p_customer, p_code, lower(p_code), p_device_id) returning * into v_row;
  exception when unique_violation then
    raise exception 'CONFLICT: referral code taken';
  end;
  return to_jsonb(v_row);
end $$;

-- Stores a referral after the server ran the fraud rules: pending, or rejected with its flags.
create or replace function public.engagement_apply_referral(p_referral jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.referrals%rowtype; v_org uuid := (p_referral ->> 'organizationId')::uuid; v_code public.referral_codes%rowtype;
begin
  perform app.engagement_require_worker();
  select * into v_code from public.referral_codes where id = (p_referral ->> 'codeId')::uuid and organization_id = v_org;
  if not found then raise exception 'REFERRAL_CODE_NOT_FOUND'; end if;
  begin
    insert into public.referrals (id, organization_id, code_id, referrer_customer_id, referred_customer_id, status, referred_device_id,
                                  fraud_flags, reject_reason)
    values ((p_referral ->> 'id')::uuid, v_org, v_code.id, app.customers_resolve_merged(v_org, (p_referral ->> 'referrerCustomerId')::uuid),
            (p_referral ->> 'referredCustomerId')::uuid, p_referral ->> 'status', p_referral ->> 'referredDeviceId',
            coalesce(p_referral -> 'fraudFlags', '[]'::jsonb), p_referral ->> 'rejectReason')
    returning * into v_row;
  exception when unique_violation then
    raise exception 'REFERRAL_ALREADY_REFERRED';
  end;
  return to_jsonb(v_row);
end $$;

-- The referred customer's first qualifying invoice (worker): emits ReferralCompleted for rewards.
create or replace function public.engagement_qualify_referral(p_referral_id uuid, p_invoice_id uuid, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.referrals%rowtype;
begin
  perform app.engagement_require_worker();
  select * into v_row from public.referrals where id = p_referral_id for update;
  if not found then raise exception 'REFERRAL_NOT_FOUND: %', p_referral_id; end if;
  if v_row.status <> 'pending' then raise exception 'INVALID_STATE_TRANSITION: % -> qualified', v_row.status; end if;
  update public.referrals set status = 'qualified', qualifying_invoice_id = p_invoice_id, qualified_at = now()
   where id = p_referral_id returning * into v_row;
  perform app.append_event('ReferralCompleted', 1, v_row.organization_id, null, jsonb_build_object(
    'organizationId', v_row.organization_id, 'referralId', v_row.id, 'referrerCustomerId', v_row.referrer_customer_id,
    'referredCustomerId', v_row.referred_customer_id, 'qualifyingInvoiceId', p_invoice_id), p_correlation_id, null);
  return to_jsonb(v_row);
end $$;

create or replace function public.engagement_reject_referral(p_referral_id uuid, p_flags jsonb, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.referrals%rowtype;
begin
  perform app.engagement_require_worker();
  select * into v_row from public.referrals where id = p_referral_id for update;
  if not found then raise exception 'REFERRAL_NOT_FOUND: %', p_referral_id; end if;
  if v_row.status not in ('pending', 'qualified') then raise exception 'INVALID_STATE_TRANSITION: % -> rejected', v_row.status; end if;
  update public.referrals
     set status = 'rejected', reject_reason = p_reason,
         fraud_flags = (select coalesce(jsonb_agg(distinct f), '[]'::jsonb) from jsonb_array_elements(v_row.fraud_flags || coalesce(p_flags, '[]'::jsonb)) f)
   where id = p_referral_id returning * into v_row;
  return to_jsonb(v_row);
end $$;

create or replace function public.engagement_mark_referral_rewarded(p_referral_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.referrals%rowtype;
begin
  perform app.engagement_require_worker();
  select * into v_row from public.referrals where id = p_referral_id for update;
  if not found then raise exception 'REFERRAL_NOT_FOUND: %', p_referral_id; end if;
  if v_row.status = 'qualified' then
    update public.referrals set status = 'rewarded', rewarded_at = now() where id = p_referral_id returning * into v_row;
  elsif v_row.status <> 'rewarded' then
    raise exception 'INVALID_STATE_TRANSITION: % -> rewarded', v_row.status;
  end if;
  return to_jsonb(v_row);
end $$;

-- -----------------------------------------------------------------------------
-- CustomerMerged (ADR-0075): fold per-customer rows into the survivor, idempotently
-- -----------------------------------------------------------------------------
create or replace function public.engagement_fold_customers(p_org uuid, p_survivor uuid, p_losers uuid[], p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_losers uuid[] := array(select distinct x from unnest(coalesce(p_losers, '{}')) x where x is not null and x <> p_survivor order by x);
  v_loser uuid; v_acc public.loyalty_accounts%rowtype; v_out public.points_ledger%rowtype; v_in public.points_ledger%rowtype;
  v_entries jsonb := '[]'::jsonb; v_folded integer := 0; v_rows integer := 0; v_n integer; v_rejected integer := 0;
  v_tiers jsonb; v_balance bigint; v_excess bigint; v_floor text;
begin
  perform app.engagement_require_worker();
  if cardinality(v_losers) = 0 then
    return jsonb_build_object('accountsFolded', 0, 'ledgerEntries', v_entries, 'rowsRepointed', 0, 'referralsRejected', 0, 'account', null);
  end if;
  select tiers into v_tiers from public.loyalty_programs where organization_id = p_org;
  -- every account involved, locked in customer order
  perform 1 from public.loyalty_accounts where organization_id = p_org and customer_id = any (array[p_survivor] || v_losers) order by customer_id for update;
  foreach v_loser in array v_losers loop
    select * into v_acc from public.loyalty_accounts where organization_id = p_org and customer_id = v_loser;
    continue when not found or v_acc.merged_into_customer_id is not null;
    perform app.engagement_lock_account(p_org, p_survivor);
    if v_acc.balance <> 0 then
      v_out := app.engagement_ledger(null, p_org, v_loser, -v_acc.balance, 'transfer', 'customer_merge', p_survivor::text, null, null, null, null,
                                     jsonb_build_object('toCustomerId', p_survivor));
      v_in := app.engagement_ledger(null, p_org, p_survivor, v_acc.balance, 'transfer', 'customer_merge', v_loser::text, null, null, null, null,
                                    jsonb_build_object('fromCustomerId', v_loser));
      v_entries := v_entries || jsonb_build_array(to_jsonb(v_out), to_jsonb(v_in));
    end if;
    update public.points_lots set customer_id = p_survivor where organization_id = p_org and customer_id = v_loser and remaining > 0;
    select key into v_floor from (
      select t ->> 'key' as key, (t ->> 'threshold')::bigint as threshold
        from jsonb_array_elements(coalesce(v_tiers, '[]'::jsonb)) t
       where t ->> 'key' in (v_acc.tier_floor_key, (select tier_floor_key from public.loyalty_accounts where organization_id = p_org and customer_id = p_survivor))
    ) f order by threshold desc limit 1;
    update public.loyalty_accounts set lifetime_points = lifetime_points + v_acc.lifetime_points, tier_floor_key = v_floor
     where organization_id = p_org and customer_id = p_survivor;
    update public.loyalty_accounts set merged_into_customer_id = p_survivor where organization_id = p_org and customer_id = v_loser;
    v_folded := v_folded + 1;
  end loop;
  if v_folded > 0 then
    -- a negative balance owes points: trim the lots so they add up to the balance again
    select balance into v_balance from public.loyalty_accounts where organization_id = p_org and customer_id = p_survivor;
    select coalesce(sum(remaining), 0) - greatest(v_balance, 0) into v_excess from public.points_lots where organization_id = p_org and customer_id = p_survivor;
    if v_excess > 0 then perform app.engagement_consume_lots(p_org, p_survivor, v_excess, null); end if;
    perform app.engagement_apply_tier(p_org, p_survivor, 'points', p_correlation_id);
  end if;
  update public.draw_entries set customer_id = p_survivor where organization_id = p_org and customer_id = any (v_losers);
  get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  update public.draw_results set customer_id = p_survivor where organization_id = p_org and customer_id = any (v_losers);
  get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  update public.winners set customer_id = p_survivor where organization_id = p_org and customer_id = any (v_losers);
  get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  update public.instant_win_plays set customer_id = p_survivor where organization_id = p_org and customer_id = any (v_losers);
  get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  update public.free_entries f set customer_id = p_survivor
   where f.organization_id = p_org and f.customer_id = any (v_losers)
     and not exists (select 1 from public.free_entries g where g.draw_id = f.draw_id and g.customer_id = p_survivor);
  get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  update public.referral_codes set customer_id = p_survivor
   where id = (select id from public.referral_codes where organization_id = p_org and customer_id = any (v_losers) order by created_at, id limit 1)
     and not exists (select 1 from public.referral_codes where organization_id = p_org and customer_id = p_survivor);
  get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  update public.referrals set referrer_customer_id = p_survivor where organization_id = p_org and referrer_customer_id = any (v_losers);
  get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  update public.referrals set referred_customer_id = p_survivor
   where id = (select id from public.referrals where organization_id = p_org and referred_customer_id = any (v_losers) order by created_at, id limit 1)
     and not exists (select 1 from public.referrals where organization_id = p_org and referred_customer_id = p_survivor);
  get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  update public.referrals
     set status = 'rejected', reject_reason = 'self_referral_after_merge',
         fraud_flags = case when fraud_flags ? 'self_referral_customer' then fraud_flags else fraud_flags || '["self_referral_customer"]'::jsonb end
   where organization_id = p_org and referrer_customer_id = referred_customer_id and status in ('pending', 'qualified');
  get diagnostics v_rejected = row_count;
  return jsonb_build_object('accountsFolded', v_folded, 'ledgerEntries', v_entries, 'rowsRepointed', v_rows,
                            'referralsRejected', v_rejected, 'account', app.engagement_account_json(p_org, p_survivor));
end $$;

-- -----------------------------------------------------------------------------
-- Public and customer reads
-- -----------------------------------------------------------------------------
-- Public draw page (anyone): commitments yes, seed never; masked winners once completed. Drafts are
-- not public.
create or replace function public.engagement_draw_public(p_draw_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', d.id, 'organizationId', d.organization_id, 'organizationName', o.display_name, 'campaignId', d.campaign_id,
    'name', d.name, 'description', d.description, 'status', d.status, 'mode', d.mode,
    'scheduledAt', app.engagement_iso(d.scheduled_at), 'entriesCloseAt', app.engagement_iso(d.entries_close_at),
    'entropySource', d.entropy_source, 'entropyValue', d.entropy_announced,
    'seedCommitmentHash', d.seed_commitment_hash, 'committedEntryListHash', d.committed_entry_list_hash,
    'entryListHash', d.entry_list_hash, 'algorithmVersion', d.algorithm_version,
    'compliance', jsonb_build_object('terms', d.terms, 'jurisdiction', d.jurisdiction, 'eligibleRegions', to_jsonb(d.eligible_regions),
                                     'minimumAge', d.minimum_age, 'freeEntryEnabled', d.free_entry_enabled),
    'tiers', coalesce((select jsonb_agg(jsonb_build_object('tierNo', t.tier_no, 'name', t.name, 'winnerCount', t.winner_count,
                        'prizeId', t.prize_id, 'prizeName', p.name, 'prizeImageFileIds', to_jsonb(p.image_file_ids)) order by t.tier_no)
                         from public.draw_tiers t join public.prizes p on p.id = t.prize_id where t.draw_id = d.id), '[]'::jsonb),
    'entryCount', coalesce(d.participant_count, d.committed_entry_count,
                  (select count(*) from public.draw_entries e where e.status = 'eligible'
                     and (e.draw_id = d.id or (e.draw_id is null and e.organization_id = d.organization_id and e.campaign_id = d.campaign_id)))),
    'completedAt', app.engagement_iso(d.completed_at),
    'winners', case when d.status = 'completed' then coalesce((
                 select jsonb_agg(jsonb_build_object('rank', r.rank, 'tierNo', r.tier_no, 'maskedName', app.engagement_mask_name(c.display_name)) order by r.rank)
                   from public.draw_results r join public.customers c on c.id = r.customer_id
                  where r.draw_id = d.id and not r.is_alternate), '[]'::jsonb) else '[]'::jsonb end)
    from public.draws d join public.organizations o on o.id = d.organization_id
   where d.id = p_draw_id and d.status <> 'draft'
$$;

-- The signed-in customer's entries across every business they are linked to (newest first).
create or replace function public.engagement_my_entries(p_limit integer default 25, p_before_at timestamptz default null, p_before_id uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(row order by (row ->> 'createdAt') desc, (row ->> 'entryId') desc), '[]'::jsonb) from (
    select jsonb_build_object('entryId', e.id, 'organizationId', e.organization_id, 'organizationName', o.display_name,
             'campaignId', e.campaign_id, 'drawId', e.draw_id, 'drawName', d.name, 'drawStatus', d.status,
             'scheduledAt', app.engagement_iso(d.scheduled_at), 'source', e.source, 'weight', e.weight, 'status', e.status,
             'ineligibleReason', e.ineligible_reason, 'createdAt', app.engagement_iso(e.created_at)) as row
      from public.draw_entries e
      join public.customers c on c.id = e.customer_id and c.user_id = auth.uid()
      join public.organizations o on o.id = e.organization_id
      left join public.draws d on d.id = e.draw_id
     where p_before_at is null or (e.created_at, e.id) < (p_before_at, p_before_id)
     order by e.created_at desc, e.id desc
     limit least(greatest(coalesce(p_limit, 25), 1), 101)) s
$$;

create or replace function public.engagement_my_plays(p_limit integer default 25, p_before_at timestamptz default null, p_before_id uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(row order by (row ->> 'createdAt') desc, (row ->> 'playId') desc), '[]'::jsonb) from (
    select jsonb_build_object('playId', p.id, 'organizationId', p.organization_id, 'organizationName', o.display_name,
             'campaignId', p.campaign_id, 'game', p.game, 'status', p.status, 'outcome', p.outcome, 'prizeName', z.name,
             'voucherValue', case when p.voucher_value_minor is null then null
                                  else jsonb_build_object('amount', p.voucher_value_minor::text, 'currency', p.currency) end,
             'playedAt', app.engagement_iso(p.played_at), 'createdAt', app.engagement_iso(p.created_at)) as row
      from public.instant_win_plays p
      join public.customers c on c.id = p.customer_id and c.user_id = auth.uid()
      join public.organizations o on o.id = p.organization_id
      left join public.prizes z on z.id = p.prize_id
     where p_before_at is null or (p.created_at, p.id) < (p_before_at, p_before_id)
     order by p.created_at desc, p.id desc
     limit least(greatest(coalesce(p_limit, 25), 1), 101)) s
$$;

create or replace function public.engagement_my_winnings(p_limit integer default 25, p_before_at timestamptz default null, p_before_id uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(row order by (row ->> 'announcedAt') desc, (row ->> 'winnerId') desc), '[]'::jsonb) from (
    select jsonb_build_object('winnerId', w.id, 'organizationId', w.organization_id, 'organizationName', o.display_name,
             'drawId', w.draw_id, 'drawName', d.name, 'prizeId', w.prize_id, 'prizeName', z.name,
             'fulfilmentMethods', to_jsonb(z.fulfilment_methods), 'status', w.status,
             'claimDeadline', app.engagement_iso(w.claim_deadline), 'announcedAt', app.engagement_iso(w.announced_at),
             'photoOptIn', w.photo_opt_in) as row
      from public.winners w
      join public.customers c on c.id = w.customer_id and c.user_id = auth.uid()
      join public.organizations o on o.id = w.organization_id
      join public.prizes z on z.id = w.prize_id
      left join public.draws d on d.id = w.draw_id
     where p_before_at is null or (w.announced_at, w.id) < (p_before_at, p_before_id)
     order by w.announced_at desc, w.id desc
     limit least(greatest(coalesce(p_limit, 25), 1), 101)) s
$$;

create or replace function public.engagement_my_loyalty(p_org uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('organizationId', p.organization_id, 'customerId', c.id,
           'account', app.engagement_account_json(p.organization_id, c.id),
           'tiers', p.tiers, 'redeemValueMinorPerPoint', p.redeem_value_minor_per_point::text, 'currency', p.currency, 'isActive', p.is_active)
    from public.loyalty_programs p
    join public.customers c on c.organization_id = p.organization_id and c.user_id = auth.uid() and c.status = 'active'
   where p.organization_id = p_org
   limit 1
$$;

-- -----------------------------------------------------------------------------
-- Grants. Supabase grants EXECUTE on new public functions to anon and authenticated by default, so every
-- function is revoked from all of them by name and granted back to exactly the roles meant to call it.
-- -----------------------------------------------------------------------------
revoke all on function
  public.engagement_save_draw(uuid, jsonb, integer),
  public.engagement_schedule_draw(uuid, text, text, integer),
  public.engagement_commit_candidates(uuid, timestamptz),
  public.engagement_commit_draw(uuid, uuid[], text, integer, text),
  public.engagement_start_draw(uuid, uuid[], integer),
  public.engagement_draw_secret(uuid),
  public.engagement_run_draw(uuid, text, text, jsonb, jsonb, text),
  public.engagement_cancel_draw(uuid, text, integer, text),
  public.engagement_add_grant_entry(uuid, uuid, uuid, uuid, uuid, integer, text, uuid),
  public.engagement_add_free_entry(uuid, uuid, uuid, uuid, text),
  public.engagement_mark_invoice_voided(uuid, uuid),
  public.engagement_adjust_prize_stock(uuid, uuid, integer, text),
  public.engagement_verify_winner(uuid, integer),
  public.engagement_claim_prize(uuid, jsonb, integer, text),
  public.engagement_start_fulfilment(uuid, jsonb, integer),
  public.engagement_mark_delivered(uuid, integer, text),
  public.engagement_forfeit_winner(uuid, text, text, uuid, integer, text),
  public.engagement_set_winner_publicity(uuid, boolean, uuid, text, integer),
  public.engagement_configure_instant_win(uuid, jsonb, integer),
  public.engagement_grant_play(uuid, uuid, uuid, uuid, text),
  public.engagement_play_instant_win(uuid, integer, integer, integer, integer, text, uuid, text),
  public.engagement_configure_loyalty(uuid, jsonb, integer),
  public.engagement_earn_points(uuid, uuid, uuid, integer, text, text, uuid, uuid, timestamptz, jsonb, integer, text),
  public.engagement_redeem_points(uuid, uuid, uuid, integer, uuid, text, text, text),
  public.engagement_reverse_invoice_points(uuid, uuid, text, text),
  public.engagement_reverse_reward_points(uuid, uuid, uuid, uuid, integer, text, text),
  public.engagement_expire_points(timestamptz, integer),
  public.engagement_upgrade_tier(uuid, uuid, text, text),
  public.engagement_evaluate_tier(uuid, uuid, text),
  public.engagement_add_multiplier(uuid, uuid, uuid, integer, text),
  public.engagement_create_referral_code(uuid, uuid, uuid, text, text),
  public.engagement_apply_referral(jsonb),
  public.engagement_qualify_referral(uuid, uuid, text),
  public.engagement_reject_referral(uuid, jsonb, text),
  public.engagement_mark_referral_rewarded(uuid),
  public.engagement_fold_customers(uuid, uuid, uuid[], text),
  public.engagement_draw_public(uuid),
  public.engagement_my_entries(integer, timestamptz, uuid),
  public.engagement_my_plays(integer, timestamptz, uuid),
  public.engagement_my_winnings(integer, timestamptz, uuid),
  public.engagement_my_loyalty(uuid)
from public, anon, authenticated;

-- members (permission checked inside) and customers (ownership checked inside), plus the server
grant execute on function
  public.engagement_save_draw(uuid, jsonb, integer),
  public.engagement_commit_candidates(uuid, timestamptz),
  public.engagement_commit_draw(uuid, uuid[], text, integer, text),
  public.engagement_start_draw(uuid, uuid[], integer),
  public.engagement_cancel_draw(uuid, text, integer, text),
  public.engagement_adjust_prize_stock(uuid, uuid, integer, text),
  public.engagement_verify_winner(uuid, integer),
  public.engagement_claim_prize(uuid, jsonb, integer, text),
  public.engagement_start_fulfilment(uuid, jsonb, integer),
  public.engagement_mark_delivered(uuid, integer, text),
  public.engagement_forfeit_winner(uuid, text, text, uuid, integer, text),
  public.engagement_set_winner_publicity(uuid, boolean, uuid, text, integer),
  public.engagement_configure_instant_win(uuid, jsonb, integer),
  public.engagement_configure_loyalty(uuid, jsonb, integer),
  public.engagement_redeem_points(uuid, uuid, uuid, integer, uuid, text, text, text),
  public.engagement_evaluate_tier(uuid, uuid, text),
  public.engagement_create_referral_code(uuid, uuid, uuid, text, text),
  public.engagement_my_entries(integer, timestamptz, uuid),
  public.engagement_my_plays(integer, timestamptz, uuid),
  public.engagement_my_winnings(integer, timestamptz, uuid),
  public.engagement_my_loyalty(uuid)
to authenticated, service_role;

-- server only: draw seeds and execution, the no-purchase route after its CAPTCHA, instant-win outcomes,
-- referral fraud decisions and every event-worker or scheduler function
grant execute on function
  public.engagement_schedule_draw(uuid, text, text, integer),
  public.engagement_draw_secret(uuid),
  public.engagement_run_draw(uuid, text, text, jsonb, jsonb, text),
  public.engagement_add_grant_entry(uuid, uuid, uuid, uuid, uuid, integer, text, uuid),
  public.engagement_add_free_entry(uuid, uuid, uuid, uuid, text),
  public.engagement_mark_invoice_voided(uuid, uuid),
  public.engagement_grant_play(uuid, uuid, uuid, uuid, text),
  public.engagement_play_instant_win(uuid, integer, integer, integer, integer, text, uuid, text),
  public.engagement_earn_points(uuid, uuid, uuid, integer, text, text, uuid, uuid, timestamptz, jsonb, integer, text),
  public.engagement_reverse_invoice_points(uuid, uuid, text, text),
  public.engagement_reverse_reward_points(uuid, uuid, uuid, uuid, integer, text, text),
  public.engagement_expire_points(timestamptz, integer),
  public.engagement_upgrade_tier(uuid, uuid, text, text),
  public.engagement_add_multiplier(uuid, uuid, uuid, integer, text),
  public.engagement_apply_referral(jsonb),
  public.engagement_qualify_referral(uuid, uuid, text),
  public.engagement_reject_referral(uuid, jsonb, text),
  public.engagement_mark_referral_rewarded(uuid),
  public.engagement_fold_customers(uuid, uuid, uuid[], text)
to service_role;

-- the one deliberate anonymous path: the public draw page (public fields only)
grant execute on function public.engagement_draw_public(uuid) to anon;

-- helpers: none is callable by clients except the two RLS predicates, which policies evaluate as the caller
revoke all on function
  app.engagement_iso(timestamptz),
  app.engagement_require_permission(uuid, text),
  app.engagement_require_worker(),
  app.engagement_is_own_customer(uuid),
  app.engagement_is_customer_of(uuid),
  app.engagement_mask_name(text),
  app.engagement_mask_phone(text),
  app.engagement_hmac_sha256(bytea, bytea),
  app.engagement_participant_key(uuid, uuid),
  app.engagement_tier_for(jsonb, bigint, text),
  app.engagement_segment_for_roll(jsonb, integer),
  app.engagement_fallback_segment(jsonb, integer),
  app.engagement_draw_json(uuid),
  app.engagement_entry_list_hash(uuid, boolean),
  app.engagement_run_state(uuid),
  app.engagement_lock_winner(uuid, integer),
  app.engagement_winner_json(uuid),
  app.engagement_lock_account(uuid, uuid),
  app.engagement_consume_lots(uuid, uuid, bigint, uuid),
  app.engagement_ledger(uuid, uuid, uuid, bigint, text, text, text, uuid, uuid, uuid, timestamptz, jsonb),
  app.engagement_apply_tier(uuid, uuid, text, text),
  app.engagement_account_json(uuid, uuid),
  app.engagement_reverse_credit(uuid, text, uuid, text),
  app.engagement_ledger_immutable(),
  app.engagement_results_immutable()
from public, anon, authenticated;
grant execute on function app.engagement_is_own_customer(uuid), app.engagement_is_customer_of(uuid) to authenticated;
-- functions inside a view run with the reader's EXECUTE privilege: the wall's two pure masks (no data access)
grant execute on function app.engagement_mask_name(text), app.engagement_mask_phone(text) to anon, authenticated;
