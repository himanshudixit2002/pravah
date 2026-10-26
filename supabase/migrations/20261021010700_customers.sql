-- =============================================================================
-- customers: CRM profiles, addresses, purchase stats, rule-based segments, CSV import, duplicate merge
-- and customer linking (a platform user sees a business's documents only after verifying the phone or
-- email the business recorded; never on an unverified match). Writes that span tables or append events
-- are SQL functions; plain profile edits go through RLS. See docs/modules/customers.md and ADR-0074.
-- Permissions customer.view / customer.manage / customer.export are registered by the foundation.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  display_name text not null check (length(display_name) between 1 and 120),
  -- E.164, normalised by the application (kernel Phone)
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
  email citext check (email is null or length(email::text) between 3 and 254),
  gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$'),
  is_b2b boolean not null default false,
  birthday date,
  tags text[] not null default '{}',
  notes text check (notes is null or length(notes) <= 5000),
  consent jsonb not null default '{"marketing": false, "whatsapp": false}',
  -- Set by customers_confirm_link / customers_link_by_qr once the contact is verified; never by clients
  -- (customers_guard_insert / customers_protect_columns).
  user_id uuid references auth.users (id) on delete set null,
  linked_at timestamptz,
  merged_into_id uuid,
  source text not null default 'manual' check (source in ('manual', 'pos', 'import', 'storefront', 'claim', 'link')),
  status text not null default 'active' check (status in ('active', 'merged', 'deleted')),
  version integer not null default 1,
  -- Millisecond precision: list cursors travel through JavaScript dates, and a CSV import writes every
  -- row with the same now(); a truncated cursor must still match its row exactly (keyset on created_at, id).
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  constraint customers_status_deleted_at check ((status = 'active') = (deleted_at is null)),
  constraint customers_merged_target check ((status = 'merged') = (merged_into_id is not null)),
  constraint customers_created_at_ms check (created_at = date_trunc('milliseconds', created_at)),
  -- Every row that hangs off a customer (addresses, stats, balances, merge pointers) references
  -- (id, organization_id), so no tenant can attach data to, or redirect facts into, another tenant's row.
  constraint customers_id_organization_id_key unique (id, organization_id),
  constraint customers_merged_into_fk foreign key (merged_into_id, organization_id) references public.customers (id, organization_id)
);
comment on table public.customers is 'A business''s record of one customer. The same person is a different row in every business; user_id ties them to one platform account once verified.';
-- Identity per tenant: a live row holds a phone/email at most once; retired rows free them.
create unique index customers_organization_id_phone_live_idx on public.customers (organization_id, phone) where phone is not null and deleted_at is null;
create unique index customers_organization_id_email_live_idx on public.customers (organization_id, email) where email is not null and deleted_at is null;
-- explain: lists page by keyset (created_at desc, id desc) within a tenant
create index customers_organization_id_created_at_idx on public.customers (organization_id, created_at desc, id desc);
-- explain: typo-tolerant name search and duplicate detection (pg_trgm)
create index customers_display_name_trgm_idx on public.customers using gin (display_name gin_trgm_ops);
-- explain: linking matches a verified contact across every tenant
create index customers_phone_idx on public.customers (phone) where phone is not null;
create index customers_email_idx on public.customers (email) where email is not null;
-- explain: "my linked businesses" and the owner select policy
create index customers_user_id_idx on public.customers (user_id) where user_id is not null;
-- explain: tag filters use array overlap
create index customers_tags_idx on public.customers using gin (tags);
create index customers_merged_into_id_idx on public.customers (merged_into_id) where merged_into_id is not null;
select app.add_standard_triggers('public.customers');

create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  label text check (label is null or length(label) <= 40),
  line1 text not null check (length(line1) between 1 and 200),
  line2 text check (line2 is null or length(line2) <= 200),
  city text not null check (length(city) between 1 and 100),
  state_code text check (state_code is null or length(state_code) <= 2),
  pincode text check (pincode is null or length(pincode) <= 20),
  country char(2) not null default 'IN',
  latitude double precision check (latitude is null or latitude between -90 and 90),
  longitude double precision check (longitude is null or longitude between -180 and 180),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint customer_addresses_coordinates_pair check ((latitude is null) = (longitude is null)),
  constraint customer_addresses_customer_fk foreign key (customer_id, organization_id)
    references public.customers (id, organization_id) on delete cascade
);
create index customer_addresses_customer_id_idx on public.customer_addresses (customer_id, created_at, id);
create index customer_addresses_organization_id_idx on public.customer_addresses (organization_id);
create unique index customer_addresses_one_default_idx on public.customer_addresses (customer_id) where is_default;
select app.add_standard_triggers('public.customer_addresses');

create table public.customer_stats (
  customer_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  visit_count integer not null default 0 check (visit_count >= 0),
  lifetime_spend_minor bigint not null default 0,
  outstanding_minor bigint not null default 0,
  currency char(3) not null default 'INR',
  first_purchase_at timestamptz,
  last_purchase_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint customer_stats_customer_fk foreign key (customer_id, organization_id)
    references public.customers (id, organization_id) on delete cascade
);
comment on table public.customer_stats is 'Read model re-summed from customer_invoice_balances after every sales fact (customers_record_sales_fact).';
create index customer_stats_organization_id_idx on public.customer_stats (organization_id);
select app.add_standard_triggers('public.customer_stats');

create table public.customer_invoice_balances (
  invoice_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id uuid not null,
  currency char(3) not null default 'INR',
  -- Sales facts arrive in any order (ADR-0004): whichever comes first creates the row, and the total and
  -- issue date stay null until InvoiceIssued is seen. Only issued, open rows count toward the stats.
  grand_total_minor bigint check (grand_total_minor is null or grand_total_minor >= 0),
  issued_at timestamptz,
  -- the smallest `remaining` any InvoicePaymentRecorded reported (payments only lower it); null before one
  remaining_minor bigint,
  -- InvoicePaid was seen
  fully_paid boolean not null default false,
  -- credit_note_id -> credited minor units; keyed so a redelivered credit note is recognised
  credits jsonb not null default '{}',
  -- void is sticky: an issue fact delivered after the void cannot reopen the invoice
  status text not null default 'open' check (status in ('open', 'void')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint customer_invoice_balances_issued check ((grand_total_minor is null) = (issued_at is null)),
  constraint customer_invoice_balances_customer_fk foreign key (customer_id, organization_id)
    references public.customers (id, organization_id) on delete cascade
);
comment on table public.customer_invoice_balances is 'One row per invoice a customer was billed for, so stats re-sum exactly (merges) and sales events replay safely in any order.';
create index customer_invoice_balances_customer_id_idx on public.customer_invoice_balances (customer_id);
create index customer_invoice_balances_organization_id_idx on public.customer_invoice_balances (organization_id);
select app.add_standard_triggers('public.customer_invoice_balances');

create table public.customer_segments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9-]{1,60}$'),
  name text not null check (length(name) between 1 and 80),
  conditions jsonb not null,
  is_system boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
comment on table public.customer_segments is 'Rule-based segments: {all|any: [{fact, op, value}]}. Membership is computed, never stored.';
create unique index customer_segments_organization_id_key_live_idx on public.customer_segments (organization_id, key) where deleted_at is null;
create unique index customer_segments_organization_id_name_live_idx on public.customer_segments (organization_id, lower(name)) where deleted_at is null;
create index customer_segments_organization_id_idx on public.customer_segments (organization_id, created_at, id) where deleted_at is null;
select app.add_standard_triggers('public.customer_segments');

create table public.customer_link_verifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  contact_type text not null check (contact_type in ('phone', 'email')),
  contact_value text not null,
  contact_masked text not null,
  -- sha256(id || ':' || otp) as hex; the code itself is never stored
  otp_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 5 check (max_attempts between 1 and 5),
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
-- explain: the rate limit counts a user's starts in the last hour
create index customer_link_verifications_user_id_created_at_idx on public.customer_link_verifications (user_id, created_at desc);

create table public.customer_contacts_verified (
  user_id uuid not null references auth.users (id) on delete cascade,
  contact_type text not null check (contact_type in ('phone', 'email')),
  contact_value text not null,
  verified_at timestamptz not null default now(),
  primary key (user_id, contact_type, contact_value)
);
comment on table public.customer_contacts_verified is 'Contacts a user proved they own; linking joins customers.phone/email on these.';

-- -----------------------------------------------------------------------------
-- Triggers: column guards, single default address, segment validation
-- -----------------------------------------------------------------------------
-- Clients (role authenticated) create plain active rows. Linking, merging and retiring belong to the SQL
-- functions, which run as their owner and are therefore exempt. Without this guard a member could insert
-- a row already "linked" to any user, or a "merged" row pointing at a customer whose facts it would then
-- receive.
create or replace function app.customers_guard_insert() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' then
    if new.user_id is not null or new.linked_at is not null or new.merged_into_id is not null
       or new.status is distinct from 'active' or new.deleted_at is not null then
      raise exception 'FORBIDDEN: linking, merging and retiring are managed by the platform' using errcode = '42501';
    end if;
    new.created_at := now();
    new.created_by := auth.uid();
    new.updated_by := auth.uid();
    new.version := 1;
  end if;
  new.created_at := date_trunc('milliseconds', coalesce(new.created_at, now()));
  return new;
end $$;
create trigger customers_guard_insert before insert on public.customers
  for each row execute function app.customers_guard_insert();

-- Clients may edit the profile and soft-delete; identity, linking, merging and provenance never change.
create or replace function app.customers_protect_columns() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' then
    if new.id is distinct from old.id
       or new.user_id is distinct from old.user_id
       or new.linked_at is distinct from old.linked_at
       or new.merged_into_id is distinct from old.merged_into_id
       or new.organization_id is distinct from old.organization_id
       or new.source is distinct from old.source
       or new.created_at is distinct from old.created_at then
      raise exception 'FORBIDDEN: linking, merging and provenance are managed by the platform' using errcode = '42501';
    end if;
    if new.status is distinct from old.status or new.deleted_at is distinct from old.deleted_at then
      if not (old.status = 'active' and new.status = 'deleted' and new.deleted_at is not null) then
        raise exception 'INVALID_STATE_TRANSITION: % -> %', old.status, new.status;
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger customers_protect_columns before update on public.customers
  for each row execute function app.customers_protect_columns();

-- One default per customer. Runs as the writer (RLS applies) and only ever touches the writer's tenant:
-- the composite foreign key already ties the address to a customer of the same organization.
create or replace function app.customers_single_default_address() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.is_default then
    update public.customer_addresses set is_default = false
     where customer_id = new.customer_id and organization_id = new.organization_id and is_default and id <> new.id;
  end if;
  return new;
end $$;
create trigger customer_addresses_single_default before insert or update of is_default, customer_id on public.customer_addresses
  for each row execute function app.customers_single_default_address();

-- System segments ship with the product: clients cannot create, edit or retire them, and the key other
-- modules reference never changes once written.
create or replace function app.customer_segments_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' then
      if new.is_system then
        raise exception 'SEGMENT_SYSTEM_READONLY: system segments are managed by the platform' using errcode = '42501';
      end if;
      new.version := 1;
    else
      if old.is_system then
        raise exception 'SEGMENT_SYSTEM_READONLY: %', old.id using errcode = '42501';
      end if;
      if new.id is distinct from old.id or new.organization_id is distinct from old.organization_id
         or new.key is distinct from old.key or new.is_system is distinct from old.is_system
         or new.created_at is distinct from old.created_at then
        raise exception 'FORBIDDEN: a segment''s identity and key never change' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger customer_segments_guard before insert or update on public.customer_segments
  for each row execute function app.customer_segments_guard();

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create or replace function app.customers_iso(p_at timestamptz) returns text
language sql immutable as $$
  select case when p_at is null then null else to_char(p_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end
$$;

-- Permission check for member-facing functions. Callers without a session are the worker (service
-- role) or internal code; the anon and authenticated roles always carry auth.uid().
create or replace function app.customers_require_permission(p_org uuid, p_permission text) returns void
language plpgsql security definer set search_path = public as $$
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

create or replace function app.customers_require_user() returns uuid
language plpgsql security definer set search_path = public as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'UNAUTHENTICATED: sign in' using errcode = '28000';
  end if;
  return v_user;
end $$;

-- Server-only functions (the event worker, the application server with the service role). The grant is
-- the first line of defence; this check is the second, for the day a default privilege leaks EXECUTE to
-- anon or authenticated (Supabase grants it on every new public function).
create or replace function app.customers_require_worker() returns void
language plpgsql stable set search_path = public as $$
begin
  if auth.uid() is not null or coalesce(auth.role(), '') in ('anon', 'authenticated') then
    raise exception 'FORBIDDEN: server only' using errcode = '42501';
  end if;
end $$;

-- Tags as stored: trimmed, lower-cased, de-duplicated, sorted (what the application sends).
create or replace function app.customers_tags(p_tags jsonb) returns text[]
language sql immutable as $$
  select coalesce(array_agg(distinct t order by t), '{}')
    from (select lower(btrim(value)) as t from jsonb_array_elements_text(coalesce(p_tags, '[]'::jsonb))) s
   where t <> ''
$$;

create or replace function app.customers_merge_tags(p_a text[], p_b text[]) returns text[]
language sql immutable as $$
  select coalesce(array_agg(distinct t order by t), '{}') from unnest(coalesce(p_a, '{}') || coalesce(p_b, '{}')) t
$$;

-- Consent patch: flags present in p_patch win, the rest come from p_base, then defaults.
create or replace function app.customers_consent(p_patch jsonb, p_base jsonb) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'marketing', coalesce((p_patch ->> 'marketing')::boolean, (p_base ->> 'marketing')::boolean, false),
    'whatsapp', coalesce((p_patch ->> 'whatsapp')::boolean, (p_base ->> 'whatsapp')::boolean, false))
$$;

-- Follows merged_into_id so facts and stats about a merged row land on the survivor. Every hop stays in
-- p_org (the composite foreign key makes a cross-tenant pointer impossible anyway).
create or replace function app.customers_resolve_merged(p_org uuid, p_customer uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_id uuid := p_customer; v_next uuid; v_hops integer := 0;
begin
  loop
    select merged_into_id into v_next from public.customers where id = v_id and organization_id = p_org and status = 'merged';
    exit when v_next is null or v_hops >= 10;
    v_id := v_next;
    v_hops := v_hops + 1;
  end loop;
  return v_id;
end $$;

create or replace function app.customers_credited_minor(p_credits jsonb) returns bigint
language sql immutable as $$
  select coalesce(sum(value::bigint), 0) from jsonb_each_text(coalesce(p_credits, '{}'::jsonb))
$$;

-- Re-sums a customer's stats row from the balances. Only issued, open invoices count: visit count and
-- dates follow them, lifetime spend is totals minus credit notes, outstanding is total minus paid minus
-- credited and never negative. Mirrors summarizeBalances in packages/modules/customers/src/domain/stats.ts.
create or replace function app.customers_resum_stats(p_org uuid, p_customer uuid) returns public.customer_stats
language plpgsql security definer set search_path = public as $$
declare v_row public.customer_stats%rowtype;
begin
  insert into public.customer_stats (customer_id, organization_id, visit_count, lifetime_spend_minor, outstanding_minor, currency, first_purchase_at, last_purchase_at)
  select p_customer, p_org,
         count(*) filter (where c.counted),
         coalesce(sum(greatest(c.total - c.credited, 0)) filter (where c.counted), 0),
         coalesce(sum(greatest(c.total - c.paid - c.credited, 0)) filter (where c.counted), 0),
         coalesce(min(c.currency) filter (where c.counted), 'INR'),
         min(c.issued_at) filter (where c.counted),
         max(c.issued_at) filter (where c.counted)
    from (
      select b.currency, b.issued_at, b.grand_total_minor as total,
             b.status = 'open' and b.issued_at is not null as counted,
             app.customers_credited_minor(b.credits) as credited,
             case when b.fully_paid then b.grand_total_minor
                  else least(greatest(b.grand_total_minor - coalesce(b.remaining_minor, b.grand_total_minor), 0), b.grand_total_minor)
             end as paid
        from public.customer_invoice_balances b
       where b.customer_id = p_customer and b.organization_id = p_org) c
  on conflict (customer_id) do update
    set visit_count = excluded.visit_count,
        lifetime_spend_minor = excluded.lifetime_spend_minor,
        outstanding_minor = excluded.outstanding_minor,
        currency = excluded.currency,
        first_purchase_at = excluded.first_purchase_at,
        last_purchase_at = excluded.last_purchase_at,
        updated_at = now()
  returning * into v_row;
  return v_row;
end $$;

-- The stats row, or an empty one (not stored) when the customer has no sales yet.
create or replace function app.customers_current_stats(p_org uuid, p_customer uuid) returns public.customer_stats
language plpgsql stable security definer set search_path = public as $$
declare v_row public.customer_stats%rowtype;
begin
  select * into v_row from public.customer_stats where customer_id = p_customer and organization_id = p_org;
  if not found then
    v_row.customer_id := p_customer;
    v_row.organization_id := p_org;
    v_row.visit_count := 0;
    v_row.lifetime_spend_minor := 0;
    v_row.outstanding_minor := 0;
    v_row.currency := 'INR';
    v_row.created_at := now();
    v_row.updated_at := now();
  end if;
  return v_row;
end $$;

-- -----------------------------------------------------------------------------
-- Segment DSL -> SQL (mirrors segmentToSql in packages/modules/customers/src/domain/segment-dsl.ts;
-- the shared fixtures prove both produce the same text). Values are validated and inlined as
-- standard-quoted literals; facts and operators are whitelisted, so the dynamic SQL is closed.
-- -----------------------------------------------------------------------------
create or replace function app.segment_literal(p_value text) returns text
language sql immutable as $$ select '''' || replace(p_value, '''', '''''') || '''' $$;

create or replace function app.segment_string(p_value jsonb) returns text
language plpgsql immutable as $$
declare v text;
begin
  if p_value is null or jsonb_typeof(p_value) <> 'string' then
    raise exception 'SEGMENT_INVALID_CONDITIONS: expected a short string';
  end if;
  v := regexp_replace(lower(regexp_replace(p_value #>> '{}', '^\s+|\s+$', '', 'g')), '\s+', ' ', 'g');
  if v = '' or length(v) > 100 or v ~ '[\x01-\x1f\x7f]' then
    raise exception 'SEGMENT_INVALID_CONDITIONS: expected a short string';
  end if;
  return v;
end $$;

create or replace function app.segment_string_list(p_value jsonb) returns text[]
language plpgsql immutable as $$
declare v_out text[] := '{}'; v_item jsonb; v_s text;
begin
  if p_value is null or jsonb_typeof(p_value) <> 'array' or jsonb_array_length(p_value) > 50 then
    raise exception 'SEGMENT_INVALID_CONDITIONS: expected a list of strings';
  end if;
  for v_item in select value from jsonb_array_elements(p_value) loop
    v_s := app.segment_string(v_item);
    if not (v_s = any (v_out)) then v_out := v_out || v_s; end if;
  end loop;
  return v_out;
end $$;

create or replace function app.segment_array(p_values text[]) returns text
language sql immutable as $$
  select case when coalesce(cardinality(p_values), 0) = 0 then 'array[]::text[]'
              else 'array[' || (select string_agg(app.segment_literal(x), ',' order by ord) from unnest(p_values) with ordinality as t(x, ord)) || ']::text[]' end
$$;

-- Leaves in a (structurally valid) condition tree; MAX_SEGMENT_LEAVES in the TypeScript validator.
create or replace function app.segment_leaf_count(p_node jsonb) returns integer
language plpgsql immutable as $$
declare v_key text; v_total integer := 0; v_item jsonb;
begin
  if p_node is null or jsonb_typeof(p_node) <> 'object' then return 0; end if;
  v_key := case when p_node ? 'all' then 'all' when p_node ? 'any' then 'any' else null end;
  if v_key is null then return 1; end if;
  if jsonb_typeof(p_node -> v_key) <> 'array' then return 0; end if;
  for v_item in select value from jsonb_array_elements(p_node -> v_key) loop
    v_total := v_total + app.segment_leaf_count(v_item);
  end loop;
  return v_total;
end $$;

create or replace function app.segment_to_sql(p_node jsonb, p_depth integer default 1) returns text
language plpgsql immutable as $$
declare
  v_key text; v_items jsonb; v_item jsonb; v_parts text[] := '{}'; v_sql text;
  v_fact text; v_op text; v_value jsonb; v_column text; v_list text[]; v_s text; v_contains text;
begin
  if p_node is null or jsonb_typeof(p_node) <> 'object' then
    raise exception 'SEGMENT_INVALID_CONDITIONS: expected an object';
  end if;
  v_key := case when p_node ? 'all' then 'all' when p_node ? 'any' then 'any' else null end;
  if v_key is not null then
    if p_depth > 4 then raise exception 'SEGMENT_INVALID_CONDITIONS: nested too deeply'; end if;
    v_items := p_node -> v_key;
    if jsonb_typeof(v_items) <> 'array' then raise exception 'SEGMENT_INVALID_CONDITIONS: % must be a list', v_key; end if;
    for v_item in select value from jsonb_array_elements(v_items) loop
      v_parts := v_parts || app.segment_to_sql(v_item, p_depth + 1);
    end loop;
    if v_key = 'all' then
      v_sql := case when cardinality(v_parts) = 0 then 'true' else '(' || array_to_string(v_parts, ' and ') || ')' end;
    else
      v_sql := case when cardinality(v_parts) = 0 then 'false' else '(' || array_to_string(v_parts, ' or ') || ')' end;
    end if;
    -- The tree is known to be shallow here, so counting its leaves is cheap.
    if p_depth = 1 and app.segment_leaf_count(p_node) > 50 then
      raise exception 'SEGMENT_INVALID_CONDITIONS: too many conditions';
    end if;
    return v_sql;
  end if;
  if p_depth = 1 then raise exception 'SEGMENT_INVALID_CONDITIONS: root must be an all/any group'; end if;
  v_fact := p_node ->> 'fact';
  v_op := p_node ->> 'op';
  v_value := p_node -> 'value';
  case v_fact
    when 'lifetime_spend', 'visit_count', 'last_purchase_days_ago', 'first_purchase_days_ago' then
      v_column := 'f.' || case when v_fact = 'lifetime_spend' then 'lifetime_spend_minor' else v_fact end;
      if v_op is null or v_op not in ('=', '!=', '>', '>=', '<', '<=') then
        raise exception 'SEGMENT_INVALID_CONDITIONS: bad op %', coalesce(v_op, '?');
      end if;
      if v_value is null or jsonb_typeof(v_value) <> 'number' or (v_value #>> '{}')::numeric < 0
         or (v_value #>> '{}')::numeric <> floor((v_value #>> '{}')::numeric) then
        raise exception 'SEGMENT_INVALID_CONDITIONS: expected a non-negative integer';
      end if;
      return '(' || v_column || ' ' || case when v_op = '!=' then '<>' else v_op end || ' ' || ((v_value #>> '{}')::numeric)::bigint::text || ')';
    when 'is_b2b' then
      if v_op is distinct from '=' then raise exception 'SEGMENT_INVALID_CONDITIONS: bad op %', coalesce(v_op, '?'); end if;
      if v_value is null or jsonb_typeof(v_value) <> 'boolean' then raise exception 'SEGMENT_INVALID_CONDITIONS: expected a boolean'; end if;
      return '(f.is_b2b = ' || case when (v_value #>> '{}')::boolean then 'true' else 'false' end || ')';
    when 'city' then
      if v_op in ('in', 'not_in') then
        v_list := app.segment_string_list(v_value);
        if cardinality(v_list) = 0 then
          return case when v_op = 'in' then 'false' else '(f.city is not null)' end;
        end if;
        return '(lower(f.city) ' || case when v_op = 'in' then 'in' else 'not in' end || ' ('
          || (select string_agg(app.segment_literal(x), ',' order by ord) from unnest(v_list) with ordinality as t(x, ord)) || '))';
      elsif v_op in ('=', '!=') then
        v_s := app.segment_string(v_value);
        return '(lower(f.city) ' || case when v_op = '=' then '=' else '<>' end || ' ' || app.segment_literal(v_s) || ')';
      end if;
      raise exception 'SEGMENT_INVALID_CONDITIONS: bad op %', coalesce(v_op, '?');
    when 'tags' then
      if v_op = 'contains_any' then
        return '(f.tags && ' || app.segment_array(app.segment_string_list(v_value)) || ')';
      elsif v_op in ('contains', 'not_contains') then
        v_contains := '(f.tags @> ' || app.segment_array(array[app.segment_string(v_value)]) || ')';
        return case when v_op = 'contains' then v_contains else '(not ' || v_contains || ')' end;
      end if;
      raise exception 'SEGMENT_INVALID_CONDITIONS: bad op %', coalesce(v_op, '?');
    else
      raise exception 'SEGMENT_INVALID_CONDITIONS: unknown fact %', coalesce(v_fact, '?');
  end case;
end $$;

-- Conditions are checked on every write, so a stored segment is always translatable (and readable by the
-- TypeScript validator, which applies the same depth, list and leaf limits).
create or replace function app.customer_segments_validate() returns trigger
language plpgsql as $$
begin
  perform app.segment_to_sql(new.conditions);
  return new;
end $$;
create trigger customer_segments_validate before insert or update on public.customer_segments
  for each row execute function app.customer_segments_validate();

-- The facts the DSL is evaluated against; alias `f` in the generated SQL. Live customers only. Owner-only
-- (no grants): it spans tenants and is read inside the security definer functions below.
create or replace view app.customer_segment_facts as
select c.id as customer_id,
       c.organization_id,
       coalesce(s.lifetime_spend_minor, 0) as lifetime_spend_minor,
       coalesce(s.visit_count, 0) as visit_count,
       case when s.last_purchase_at is null then null else floor(extract(epoch from (now() - s.last_purchase_at)) / 86400)::integer end as last_purchase_days_ago,
       case when s.first_purchase_at is null then null else floor(extract(epoch from (now() - s.first_purchase_at)) / 86400)::integer end as first_purchase_days_ago,
       c.tags,
       a.city,
       c.is_b2b
  from public.customers c
  left join public.customer_stats s on s.customer_id = c.id and s.organization_id = c.organization_id
  left join lateral (
    select x.city from public.customer_addresses x
     where x.customer_id = c.id and x.organization_id = c.organization_id
     order by x.is_default desc, x.created_at, x.id
     limit 1) a on true
 where c.status = 'active' and c.deleted_at is null;

-- -----------------------------------------------------------------------------
-- Functions: organization side (authenticated members; also the worker)
-- -----------------------------------------------------------------------------
-- Creates a customer and appends CustomerCreated. Raises CUSTOMER_DUPLICATE: <existing id>.
create or replace function public.customers_create(
  p_id uuid,
  p_org uuid,
  p_profile jsonb,
  p_source text default 'manual',
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_row public.customers%rowtype;
  v_existing uuid;
  v_phone text := nullif(btrim(coalesce(p_profile ->> 'phone', '')), '');
  v_email citext := nullif(lower(btrim(coalesce(p_profile ->> 'email', ''))), '')::citext;
begin
  perform app.customers_require_permission(p_org, 'customer.manage');
  select id into v_existing from public.customers
   where organization_id = p_org and deleted_at is null
     and ((v_phone is not null and phone = v_phone) or (v_email is not null and email = v_email))
   order by created_at limit 1;
  if v_existing is not null then
    raise exception 'CUSTOMER_DUPLICATE: %', v_existing;
  end if;
  insert into public.customers (id, organization_id, display_name, phone, email, gstin, is_b2b, birthday, tags, notes, consent, source, created_by, updated_by)
  values (
    coalesce(p_id, gen_random_uuid()), p_org, p_profile ->> 'displayName', v_phone, v_email,
    nullif(p_profile ->> 'gstin', ''), coalesce((p_profile ->> 'isB2b')::boolean, false), (p_profile ->> 'birthday')::date,
    app.customers_tags(p_profile -> 'tags'), nullif(p_profile ->> 'notes', ''), app.customers_consent(p_profile -> 'consent', null),
    coalesce(p_source, 'manual'), v_user, v_user)
  returning * into v_row;
  perform app.append_event('CustomerCreated', 1, p_org, v_user,
    jsonb_build_object('organizationId', p_org, 'customerId', v_row.id, 'source', v_row.source), p_correlation_id, null);
  return to_jsonb(v_row);
end $$;

-- Search (name trigram/substring, phone digits, email), filters and keyset pagination, newest first.
-- created_at is stored at millisecond precision, so a cursor taken from a JavaScript date matches its row.
create or replace function public.customers_search(
  p_org uuid,
  p_search text default null,
  p_tags text[] default null,
  p_is_b2b boolean default null,
  p_linked boolean default null,
  p_include_inactive boolean default false,
  p_after_created_at timestamptz default null,
  p_after_id uuid default null,
  p_limit integer default 26
) returns setof public.customers
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
  v_like text;
  v_digits text;
begin
  perform app.customers_require_permission(p_org, 'customer.view');
  v_like := '%' || replace(replace(replace(coalesce(v_q, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  -- Only digits (and a leading +) can be part of a stored E.164 phone; anything else would be a LIKE wildcard.
  v_digits := nullif(regexp_replace(coalesce(v_q, ''), '[^0-9+]', '', 'g'), '');
  if v_digits is not null and v_digits !~ '[0-9]' then v_digits := null; end if;
  return query
    select c.*
      from public.customers c
     where c.organization_id = p_org
       and (p_include_inactive or (c.status = 'active' and c.deleted_at is null))
       and (v_q is null
            or c.display_name ilike v_like
            or c.display_name % v_q
            or (v_digits is not null and v_q ~ '^[0-9+\s\-()]+$' and c.phone like '%' || v_digits || '%')
            or c.email::text ilike v_like)
       and (p_tags is null or c.tags && p_tags)
       and (p_is_b2b is null or c.is_b2b = p_is_b2b)
       and (p_linked is null or (c.user_id is not null) = p_linked)
       and (p_after_created_at is null
            or c.created_at < p_after_created_at
            or (c.created_at = p_after_created_at and c.id < coalesce(p_after_id, c.id)))
     order by c.created_at desc, c.id desc
     limit least(greatest(coalesce(p_limit, 26), 1), 101);
end $$;

-- Pairs of live customers with near-identical names; the application groups them. `%` (pg_trgm's 0.3
-- threshold) lets the trigram index prune candidates per row; the 0.5 cut is applied on top.
create or replace function public.customers_find_duplicates(p_org uuid, p_limit integer default 50)
returns table (customer_id_a uuid, customer_id_b uuid, score real)
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  perform app.customers_require_permission(p_org, 'customer.view');
  return query
    select a.id, b.id, similarity(a.display_name, b.display_name)
      from public.customers a
      join public.customers b
        on b.display_name % a.display_name
       and b.organization_id = a.organization_id and b.id > a.id and b.status = 'active' and b.deleted_at is null
     where a.organization_id = p_org and a.status = 'active' and a.deleted_at is null
       and similarity(a.display_name, b.display_name) >= 0.5
     order by 3 desc, 1, 2
     limit least(greatest(coalesce(p_limit, 50), 1), 200) * 10;
end $$;

-- CSV import commit: one transaction, a savepoint per row, per-row results
-- [{rowNumber, action: created|updated|failed, customerId, error}]. Matched rows (by phone or email)
-- are updated with the same precedence as applyImportUpdate in the domain.
create or replace function public.customers_upsert_import(p_org uuid, p_rows jsonb, p_correlation_id text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_row jsonb; v_profile jsonb; v_consent jsonb;
  v_phone text; v_email citext;
  v_matches uuid[]; v_existing public.customers%rowtype; v_id uuid;
  v_row_number integer;
  v_results jsonb := '[]'::jsonb;
begin
  perform app.customers_require_permission(p_org, 'customer.manage');
  if jsonb_typeof(coalesce(p_rows, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_rows, '[]'::jsonb)) > 5000 then
    raise exception 'CUSTOMER_IMPORT_TOO_LARGE: at most 5000 rows';
  end if;
  for v_row in select value from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_row_number := (v_row ->> 'rowNumber')::integer;
    v_profile := v_row -> 'profile';
    v_consent := coalesce(v_row -> 'explicitConsent', '{}'::jsonb);
    begin
      v_phone := nullif(btrim(coalesce(v_profile ->> 'phone', '')), '');
      v_email := nullif(lower(btrim(coalesce(v_profile ->> 'email', ''))), '')::citext;
      select coalesce(array_agg(distinct c.id), '{}') into v_matches
        from public.customers c
       where c.organization_id = p_org and c.status = 'active' and c.deleted_at is null
         and ((v_phone is not null and c.phone = v_phone) or (v_email is not null and c.email = v_email));
      if cardinality(v_matches) > 1 then
        raise exception 'CUSTOMER_DUPLICATE: phone and email belong to different customers';
      end if;
      if cardinality(v_matches) = 1 then
        select * into v_existing from public.customers where id = v_matches[1] for update;
        update public.customers
           set display_name = coalesce(nullif(v_profile ->> 'displayName', ''), v_existing.display_name),
               phone = coalesce(v_phone, v_existing.phone),
               email = coalesce(v_email, v_existing.email),
               gstin = coalesce(nullif(v_profile ->> 'gstin', ''), v_existing.gstin),
               is_b2b = v_existing.is_b2b or coalesce((v_profile ->> 'isB2b')::boolean, false),
               birthday = coalesce((v_profile ->> 'birthday')::date, v_existing.birthday),
               tags = app.customers_merge_tags(v_existing.tags, app.customers_tags(v_profile -> 'tags')),
               notes = coalesce(nullif(v_profile ->> 'notes', ''), v_existing.notes),
               consent = app.customers_consent(v_consent, v_existing.consent),
               updated_by = v_user
         where id = v_existing.id;
        v_results := v_results || jsonb_build_object('rowNumber', v_row_number, 'action', 'updated', 'customerId', v_existing.id, 'error', null);
      else
        v_id := gen_random_uuid();
        insert into public.customers (id, organization_id, display_name, phone, email, gstin, is_b2b, birthday, tags, notes, consent, source, created_by, updated_by)
        values (
          v_id, p_org, v_profile ->> 'displayName', v_phone, v_email,
          nullif(v_profile ->> 'gstin', ''), coalesce((v_profile ->> 'isB2b')::boolean, false), (v_profile ->> 'birthday')::date,
          app.customers_tags(v_profile -> 'tags'), nullif(v_profile ->> 'notes', ''), app.customers_consent(v_profile -> 'consent', null),
          'import', v_user, v_user);
        perform app.append_event('CustomerCreated', 1, p_org, v_user,
          jsonb_build_object('organizationId', p_org, 'customerId', v_id, 'source', 'import'), p_correlation_id, null);
        v_results := v_results || jsonb_build_object('rowNumber', v_row_number, 'action', 'created', 'customerId', v_id, 'error', null);
      end if;
    exception when others then
      v_results := v_results || jsonb_build_object('rowNumber', v_row_number, 'action', 'failed', 'customerId', null, 'error', sqlerrm);
    end;
  end loop;
  return v_results;
end $$;

-- Merge: retires the losers, repoints every customer_id reference that exists, applies the survivor
-- patch the application computed (planMerge), re-sums stats and appends CustomerMerged. Every row is
-- locked in id order first (two merges over the same rows cannot deadlock), and p_expected_versions
-- ({customerId: version}, what the plan was computed from) turns a concurrent edit into CONFLICT instead
-- of silently overwriting it.
create or replace function public.customers_merge(
  p_org uuid,
  p_survivor uuid,
  p_losers uuid[],
  p_profile jsonb,
  p_correlation_id text default null,
  p_expected_versions jsonb default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_survivor public.customers%rowtype;
  v_loser public.customers%rowtype;
  v_user_id uuid; v_linked_at timestamptz;
  -- the losers without repeats, in the order given (the event lists them that way)
  v_distinct uuid[] := array(select x from unnest(coalesce(p_losers, '{}')) with ordinality as t(x, ord) where x is not null group by x order by min(ord));
  v_table text;
begin
  perform app.customers_require_permission(p_org, 'customer.manage');
  if cardinality(v_distinct) = 0 then raise exception 'CUSTOMER_MERGE_INVALID: nothing to merge'; end if;
  if cardinality(v_distinct) > 20 then raise exception 'CUSTOMER_MERGE_INVALID: at most 20 customers'; end if;
  if p_survivor = any (v_distinct) then raise exception 'CUSTOMER_MERGE_INVALID: survivor cannot be a loser'; end if;
  perform 1 from public.customers where id = any (array[p_survivor] || v_distinct) and organization_id = p_org order by id for update;
  select * into v_survivor from public.customers where id = p_survivor and organization_id = p_org;
  if v_survivor.id is null then raise exception 'CUSTOMER_NOT_FOUND: %', p_survivor; end if;
  if v_survivor.status <> 'active' or v_survivor.deleted_at is not null then
    raise exception 'CUSTOMER_MERGE_INVALID: survivor is not active';
  end if;
  if (select count(*) from public.customers where id = any (v_distinct) and organization_id = p_org) <> cardinality(v_distinct) then
    raise exception 'CUSTOMER_NOT_FOUND: loser';
  end if;
  v_user_id := v_survivor.user_id;
  v_linked_at := v_survivor.linked_at;
  for v_loser in select * from public.customers where id = any (v_distinct) and organization_id = p_org order by id loop
    if v_loser.status <> 'active' or v_loser.deleted_at is not null then
      raise exception 'CUSTOMER_MERGE_INVALID: loser % is not active', v_loser.id;
    end if;
    if v_loser.user_id is not null and v_user_id is not null and v_loser.user_id <> v_user_id then
      raise exception 'CUSTOMER_MERGE_INVALID: linked to different accounts';
    end if;
    if v_user_id is null and v_loser.user_id is not null then
      v_user_id := v_loser.user_id;
      v_linked_at := v_loser.linked_at;
    end if;
  end loop;
  if p_expected_versions is not null then
    for v_loser in select * from public.customers where id = any (array[p_survivor] || v_distinct) and organization_id = p_org order by id loop
      if (p_expected_versions ->> v_loser.id::text) is not null
         and (p_expected_versions ->> v_loser.id::text)::integer <> v_loser.version then
        raise exception 'CONFLICT: customer % changed since the merge was planned', v_loser.id;
      end if;
    end loop;
  end if;
  -- Later waves add tables that reference customers; repoint whichever exist (migration order free).
  -- Only plain references belong here. A table keyed by customer (one row per customer, such as loyalty
  -- accounts or per-customer counters) would collide with the survivor's own row, and an immutable one
  -- cannot be updated, so their owners fold the losers' rows when they consume CustomerMerged (ADR-0075).
  foreach v_table in array array[
      'public.quotations', 'public.sales_orders', 'public.invoices', 'public.credit_notes', 'public.invoice_payments',
      'public.orders', 'public.claims', 'public.vouchers', 'public.draw_entries', 'public.reviews',
      'public.storefront_orders'] loop
    if to_regclass(v_table) is not null and exists (
      select 1 from information_schema.columns
       where table_schema = split_part(v_table, '.', 1) and table_name = split_part(v_table, '.', 2) and column_name = 'customer_id') then
      execute format('update %s set customer_id = $1 where customer_id = any ($2)', v_table) using p_survivor, v_distinct;
    end if;
  end loop;
  -- Retire first so the losers' phone/email leave the unique partial indexes before the survivor takes them.
  update public.customers
     set status = 'merged', merged_into_id = p_survivor, deleted_at = now(), updated_by = v_user
   where id = any (v_distinct) and organization_id = p_org;
  update public.customer_addresses set customer_id = p_survivor, is_default = false
   where customer_id = any (v_distinct) and organization_id = p_org;
  update public.customer_invoice_balances set customer_id = p_survivor
   where customer_id = any (v_distinct) and organization_id = p_org;
  delete from public.customer_stats where customer_id = any (v_distinct) and organization_id = p_org;
  update public.customers
     set display_name = coalesce(nullif(p_profile ->> 'displayName', ''), display_name),
         phone = nullif(btrim(coalesce(p_profile ->> 'phone', '')), ''),
         email = nullif(lower(btrim(coalesce(p_profile ->> 'email', ''))), '')::citext,
         gstin = nullif(p_profile ->> 'gstin', ''),
         is_b2b = coalesce((p_profile ->> 'isB2b')::boolean, is_b2b),
         birthday = (p_profile ->> 'birthday')::date,
         tags = app.customers_tags(p_profile -> 'tags'),
         notes = nullif(p_profile ->> 'notes', ''),
         consent = app.customers_consent(p_profile -> 'consent', consent),
         user_id = v_user_id,
         linked_at = v_linked_at,
         updated_by = v_user
   where id = p_survivor
  returning * into v_survivor;
  if exists (select 1 from public.customer_invoice_balances where customer_id = p_survivor)
     or exists (select 1 from public.customer_stats where customer_id = p_survivor) then
    perform app.customers_resum_stats(p_org, p_survivor);
  end if;
  perform app.append_event('CustomerMerged', 1, p_org, v_user,
    jsonb_build_object('organizationId', p_org, 'survivorCustomerId', p_survivor, 'mergedCustomerIds', to_jsonb(v_distinct)),
    p_correlation_id, null);
  return to_jsonb(v_survivor);
end $$;

-- customerId -> userId for linked customers (members see their own tenants; the worker sees all).
create or replace function public.customers_user_ids(p_customer_ids uuid[])
returns table (customer_id uuid, user_id uuid)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null and coalesce(auth.role(), '') in ('anon', 'authenticated') then
    raise exception 'UNAUTHENTICATED: sign in' using errcode = '28000';
  end if;
  return query
    select c.id, c.user_id
      from public.customers c
     where c.id = any (p_customer_ids) and c.user_id is not null
       and (auth.uid() is null or app.has_permission(c.organization_id, 'customer.view'));
end $$;

-- Segment preview before saving: {count, sample: [customer rows]} newest first (sample capped at 50).
create or replace function public.customers_segment_preview(p_org uuid, p_conditions jsonb, p_sample integer default 10)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_sql text; v_count bigint; v_sample jsonb;
begin
  perform app.customers_require_permission(p_org, 'customer.view');
  v_sql := app.segment_to_sql(p_conditions);
  execute format('select count(*) from app.customer_segment_facts f where f.organization_id = $1 and (%s)', v_sql)
     into v_count using p_org;
  execute format(
    'select coalesce(jsonb_agg(to_jsonb(s) order by s.created_at desc, s.id desc), ''[]''::jsonb)
       from (select c.* from public.customers c
              join app.customer_segment_facts f on f.customer_id = c.id
             where f.organization_id = $1 and (%s)
             order by c.created_at desc, c.id desc
             limit $2) s', v_sql)
     into v_sample using p_org, least(greatest(coalesce(p_sample, 10), 0), 50);
  return jsonb_build_object('count', v_count, 'sample', v_sample);
end $$;

-- Customer ids in a saved segment, evaluated now.
create or replace function public.customers_in_segment(p_segment_id uuid, p_org uuid default null)
returns table (customer_id uuid)
language plpgsql stable security definer set search_path = public as $$
declare v_segment public.customer_segments%rowtype;
begin
  select * into v_segment from public.customer_segments
   where id = p_segment_id and (p_org is null or organization_id = p_org) and deleted_at is null;
  if v_segment.id is null then raise exception 'SEGMENT_NOT_FOUND: %', p_segment_id; end if;
  perform app.customers_require_permission(v_segment.organization_id, 'customer.view');
  return query execute format(
    'select f.customer_id from app.customer_segment_facts f where f.organization_id = $1 and (%s) order by f.customer_id',
    app.segment_to_sql(v_segment.conditions)) using v_segment.organization_id;
end $$;

-- Everything the rewards rule engine asks about a customer, in one round trip. Null when unknown.
create or replace function public.customers_facts(p_org uuid, p_customer uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_customer public.customers%rowtype;
  v_stats public.customer_stats%rowtype;
  v_segment record;
  v_match boolean;
  v_ids jsonb := '[]'::jsonb;
  v_keys jsonb := '[]'::jsonb;
begin
  perform app.customers_require_permission(p_org, 'customer.view');
  select * into v_customer from public.customers
   where id = app.customers_resolve_merged(p_org, p_customer) and organization_id = p_org;
  if v_customer.id is null then return null; end if;
  v_stats := app.customers_current_stats(p_org, v_customer.id);
  for v_segment in
    select id, key, conditions from public.customer_segments
     where organization_id = p_org and deleted_at is null order by created_at, id
  loop
    execute format('select exists (select 1 from app.customer_segment_facts f where f.customer_id = $1 and (%s))',
                   app.segment_to_sql(v_segment.conditions))
       into v_match using v_customer.id;
    if v_match then
      v_ids := v_ids || to_jsonb(v_segment.id);
      v_keys := v_keys || to_jsonb(v_segment.key);
    end if;
  end loop;
  return jsonb_build_object(
    'organizationId', p_org,
    'customerId', v_customer.id,
    'visitCount', v_stats.visit_count,
    'lifetimeSpend', jsonb_build_object('amount', v_stats.lifetime_spend_minor::text, 'currency', v_stats.currency),
    'outstanding', jsonb_build_object('amount', v_stats.outstanding_minor::text, 'currency', v_stats.currency),
    'firstPurchaseAt', app.customers_iso(v_stats.first_purchase_at),
    'lastPurchaseAt', app.customers_iso(v_stats.last_purchase_at),
    'segmentIds', v_ids,
    'segmentKeys', v_keys,
    'tags', to_jsonb(v_customer.tags),
    'isB2b', v_customer.is_b2b,
    'birthday', v_customer.birthday::text,
    'linkedUserId', v_customer.user_id);
end $$;

-- -----------------------------------------------------------------------------
-- Functions: worker side (service role) - sales facts keep the stats read model current
-- -----------------------------------------------------------------------------
-- p_kind: issued (amount = grand total, at = issued_at) | payment (amount = remaining) | paid | voided
--       | credit_note (amount = total, ref = credit note id). Idempotent per fact and independent of
--       delivery order (ADR-0004): the first fact about an invoice creates its row, each fact sets only
--       its own column, and only issued, open rows count. Facts about a merged customer land on the
--       survivor. Mirrors the reducers in packages/modules/customers/src/domain/stats.ts.
create or replace function public.customers_record_sales_fact(
  p_org uuid,
  p_customer uuid,
  p_invoice uuid,
  p_kind text,
  p_amount_minor bigint default null,
  p_currency char(3) default null,
  p_at timestamptz default null,
  p_ref text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_customer uuid;
  v_balance public.customer_invoice_balances%rowtype;
begin
  perform app.customers_require_worker();
  if p_kind is null or p_kind not in ('issued', 'payment', 'paid', 'voided', 'credit_note') then
    raise exception 'VALIDATION_FAILED: kind %', coalesce(p_kind, '?');
  end if;
  if p_kind in ('issued', 'payment', 'credit_note') and p_amount_minor is null then
    raise exception 'VALIDATION_FAILED: amount';
  end if;
  if p_kind = 'credit_note' and coalesce(p_ref, '') = '' then raise exception 'VALIDATION_FAILED: credit note id'; end if;
  v_customer := app.customers_resolve_merged(p_org, p_customer);
  if not exists (select 1 from public.customers where id = v_customer and organization_id = p_org) then
    raise exception 'CUSTOMER_NOT_FOUND: %', p_customer;
  end if;
  insert into public.customer_invoice_balances (invoice_id, organization_id, customer_id, currency)
  values (p_invoice, p_org, v_customer, coalesce(p_currency, 'INR'))
  on conflict (invoice_id) do nothing;
  select * into v_balance from public.customer_invoice_balances where invoice_id = p_invoice and organization_id = p_org for update;
  if v_balance.invoice_id is null then
    raise exception 'CONFLICT: invoice % belongs to another organization', p_invoice;
  end if;
  case p_kind
    when 'issued' then
      -- the first issue fact wins; a redelivery (or a late duplicate) changes nothing
      update public.customer_invoice_balances
         set grand_total_minor = p_amount_minor, issued_at = coalesce(p_at, now()), currency = coalesce(p_currency, currency)
       where invoice_id = p_invoice and issued_at is null;
    when 'payment' then
      -- remaining comes from the event, so the smallest one seen is the latest state: replay-safe
      update public.customer_invoice_balances
         set remaining_minor = least(coalesce(remaining_minor, p_amount_minor), p_amount_minor)
       where invoice_id = p_invoice;
    when 'paid' then
      update public.customer_invoice_balances set fully_paid = true where invoice_id = p_invoice and not fully_paid;
    when 'voided' then
      update public.customer_invoice_balances set status = 'void' where invoice_id = p_invoice and status <> 'void';
    when 'credit_note' then
      update public.customer_invoice_balances
         set credits = credits || jsonb_build_object(p_ref, p_amount_minor)
       where invoice_id = p_invoice and not (credits ? p_ref);
  end case;
  return to_jsonb(app.customers_resum_stats(p_org, v_balance.customer_id));
end $$;

-- -----------------------------------------------------------------------------
-- Functions: application server (service role) - issuing link codes and QR linking (ADR-0074)
-- -----------------------------------------------------------------------------
-- Stores a verification for p_user_id: the server minted the code, sends it to the contact and passes
-- only its salted hash. Never callable by the user: whoever chooses the hash knows the code, so a user
-- who could call this could "verify" someone else's phone and be linked to every business's record of it.
-- At most 3 starts per user per rolling hour (serialised per user). A start for a contact no business
-- recorded counts toward that limit but is stored exhausted ({matched: false}), so probing for which
-- phones are on the platform stays bounded. Expiry and attempts are capped at 10 minutes and 5.
create or replace function public.customers_start_link(
  p_user_id uuid,
  p_id uuid,
  p_contact_type text,
  p_contact_value text,
  p_contact_masked text,
  p_otp_hash text,
  p_expires_at timestamptz default null,
  p_max_attempts integer default 5
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_recent integer;
  v_matched boolean;
  v_max_attempts integer := least(greatest(coalesce(p_max_attempts, 5), 1), 5);
  v_latest_expiry timestamptz := now() + interval '10 minutes';
  v_row public.customer_link_verifications%rowtype;
begin
  perform app.customers_require_worker();
  if p_user_id is null then raise exception 'VALIDATION_FAILED: user'; end if;
  if p_contact_type is null or p_contact_type not in ('phone', 'email') then raise exception 'VALIDATION_FAILED: contact type'; end if;
  if coalesce(p_contact_value, '') = '' or coalesce(p_otp_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'VALIDATION_FAILED: contact and hash';
  end if;
  perform pg_advisory_xact_lock(hashtext('customers_start_link:' || p_user_id::text));
  select count(*) into v_recent from public.customer_link_verifications
   where user_id = p_user_id and created_at > now() - interval '1 hour';
  if v_recent >= 3 then raise exception 'LINK_RATE_LIMITED: 3 per hour'; end if;
  v_matched := case p_contact_type
    when 'phone' then exists (select 1 from public.customers where phone = p_contact_value and status = 'active' and deleted_at is null)
    else exists (select 1 from public.customers where email = p_contact_value::citext and status = 'active' and deleted_at is null)
  end;
  insert into public.customer_link_verifications (id, user_id, contact_type, contact_value, contact_masked, otp_hash, expires_at, attempts, max_attempts)
  values (coalesce(p_id, gen_random_uuid()), p_user_id, p_contact_type, p_contact_value, coalesce(p_contact_masked, ''), p_otp_hash,
          least(coalesce(p_expires_at, v_latest_expiry), v_latest_expiry),
          case when v_matched then 0 else v_max_attempts end, v_max_attempts)
  returning * into v_row;
  return (to_jsonb(v_row) - 'otp_hash' - 'contact_value') || jsonb_build_object('matched', v_matched);
end $$;

-- Invoice QR (after the server verified the QR signature): links at once when the row's contact is one
-- p_user_id already verified, otherwise names the contact so the server can send it a code. The full
-- contact goes to the server only; a user calling this directly could read any customer's phone.
create or replace function public.customers_link_by_qr(p_user_id uuid, p_customer_id uuid, p_correlation_id text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c public.customers%rowtype;
  v_now timestamptz := now();
  v_verified boolean := false;
begin
  perform app.customers_require_worker();
  if p_user_id is null then raise exception 'VALIDATION_FAILED: user'; end if;
  select * into c from public.customers where id = p_customer_id for update;
  if c.id is null or c.status <> 'active' or c.deleted_at is not null then
    raise exception 'CUSTOMER_NOT_FOUND: %', p_customer_id;
  end if;
  if c.user_id = p_user_id then
    return jsonb_build_object('outcome', 'already_linked', 'organizationId', c.organization_id, 'customerId', c.id, 'contact', null);
  end if;
  if c.user_id is not null then raise exception 'CUSTOMER_ALREADY_LINKED: %', c.id; end if;
  v_verified := (c.phone is not null and exists (
                   select 1 from public.customer_contacts_verified v
                    where v.user_id = p_user_id and v.contact_type = 'phone' and v.contact_value = c.phone))
             or (c.email is not null and exists (
                   select 1 from public.customer_contacts_verified v
                    where v.user_id = p_user_id and v.contact_type = 'email' and v.contact_value::citext = c.email));
  if v_verified then
    update public.customers set user_id = p_user_id, linked_at = v_now, updated_by = p_user_id where id = c.id;
    perform app.append_event('CustomerLinked', 1, c.organization_id, p_user_id,
      jsonb_build_object('organizationId', c.organization_id, 'customerId', c.id, 'userId', p_user_id,
                         'via', 'invoice_qr', 'linkedAt', app.customers_iso(v_now)),
      p_correlation_id, null);
    return jsonb_build_object('outcome', 'linked', 'organizationId', c.organization_id, 'customerId', c.id, 'contact', null);
  end if;
  if c.phone is not null then
    return jsonb_build_object('outcome', 'verification_required', 'organizationId', c.organization_id, 'customerId', c.id,
                              'contact', jsonb_build_object('type', 'phone', 'value', c.phone));
  elsif c.email is not null then
    return jsonb_build_object('outcome', 'verification_required', 'organizationId', c.organization_id, 'customerId', c.id,
                              'contact', jsonb_build_object('type', 'email', 'value', c.email::text));
  end if;
  raise exception 'LINK_CONTACT_MISSING: %', c.id;
end $$;

-- -----------------------------------------------------------------------------
-- Functions: customer side (the signed-in platform user; auth.uid())
-- -----------------------------------------------------------------------------
-- Checks the code. Rejections are returned as values so the attempt counter commits:
-- {status: rejected, code, attemptsRemaining}. On success every live, unlinked row holding the contact
-- in any organization is linked and a CustomerLinked event appended per row:
-- {status: linked, linked: [{organizationId, customerId}]}.
create or replace function public.customers_confirm_link(p_verification_id uuid, p_otp text, p_correlation_id text default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_user uuid := app.customers_require_user();
  v public.customer_link_verifications%rowtype;
  v_customer public.customers%rowtype;
  v_hash text;
  v_via text;
  v_now timestamptz := now();
  v_linked jsonb := '[]'::jsonb;
begin
  select * into v from public.customer_link_verifications where id = p_verification_id and user_id = v_user for update;
  if v.id is null then raise exception 'LINK_VERIFICATION_NOT_FOUND: %', p_verification_id; end if;
  if v.verified_at is not null then
    return jsonb_build_object('status', 'rejected', 'code', 'LINK_ALREADY_VERIFIED', 'attemptsRemaining', greatest(v.max_attempts - v.attempts, 0));
  end if;
  if v_now >= v.expires_at then
    return jsonb_build_object('status', 'rejected', 'code', 'LINK_OTP_EXPIRED', 'attemptsRemaining', greatest(v.max_attempts - v.attempts, 0));
  end if;
  if v.attempts >= v.max_attempts then
    return jsonb_build_object('status', 'rejected', 'code', 'LINK_OTP_MAX_ATTEMPTS', 'attemptsRemaining', 0);
  end if;
  v_hash := encode(digest(v.id::text || ':' || coalesce(p_otp, ''), 'sha256'), 'hex');
  if v_hash <> v.otp_hash then
    update public.customer_link_verifications set attempts = attempts + 1 where id = v.id returning * into v;
    return jsonb_build_object(
      'status', 'rejected',
      'code', case when v.attempts >= v.max_attempts then 'LINK_OTP_MAX_ATTEMPTS' else 'LINK_OTP_INVALID' end,
      'attemptsRemaining', greatest(v.max_attempts - v.attempts, 0));
  end if;
  update public.customer_link_verifications set verified_at = v_now where id = v.id;
  insert into public.customer_contacts_verified (user_id, contact_type, contact_value, verified_at)
  values (v_user, v.contact_type, v.contact_value, v_now)
  on conflict do nothing;
  v_via := case v.contact_type when 'phone' then 'phone_otp' else 'email_otp' end;
  for v_customer in
    select c.* from public.customers c
     where c.status = 'active' and c.deleted_at is null and c.user_id is null
       and ((v.contact_type = 'phone' and c.phone = v.contact_value)
            or (v.contact_type = 'email' and c.email = v.contact_value::citext))
     order by c.created_at, c.id
     for update
  loop
    update public.customers set user_id = v_user, linked_at = v_now, updated_by = v_user where id = v_customer.id;
    perform app.append_event('CustomerLinked', 1, v_customer.organization_id, v_user,
      jsonb_build_object('organizationId', v_customer.organization_id, 'customerId', v_customer.id, 'userId', v_user,
                         'via', v_via, 'linkedAt', app.customers_iso(v_now)),
      p_correlation_id, null);
    v_linked := v_linked || jsonb_build_object('organizationId', v_customer.organization_id, 'customerId', v_customer.id);
  end loop;
  return jsonb_build_object('status', 'linked', 'linked', v_linked);
end $$;

-- "My linked businesses": the caller's linked rows joined with the organization (which the caller is
-- usually not a member of, hence security definer).
create or replace function public.customers_my_linked_businesses()
returns table (organization_id uuid, organization_slug text, organization_name text, customer_id uuid, linked_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.organization_id, o.slug::text, o.display_name, c.id, coalesce(c.linked_at, c.updated_at)
    from public.customers c
    join public.organizations o on o.id = c.organization_id
   where c.user_id = app.customers_require_user()
     and c.status = 'active' and c.deleted_at is null and o.deleted_at is null
   order by coalesce(c.linked_at, c.updated_at) desc, c.id
$$;

-- -----------------------------------------------------------------------------
-- Grants. Supabase's default privileges grant EXECUTE on every new public function to anon,
-- authenticated and service_role directly (not through PUBLIC), so each function is revoked from all
-- of them and granted back to exactly the roles meant to call it.
-- -----------------------------------------------------------------------------
revoke all on function
  public.customers_create(uuid, uuid, jsonb, text, text),
  public.customers_search(uuid, text, text[], boolean, boolean, boolean, timestamptz, uuid, integer),
  public.customers_find_duplicates(uuid, integer),
  public.customers_upsert_import(uuid, jsonb, text),
  public.customers_merge(uuid, uuid, uuid[], jsonb, text, jsonb),
  public.customers_user_ids(uuid[]),
  public.customers_segment_preview(uuid, jsonb, integer),
  public.customers_in_segment(uuid, uuid),
  public.customers_facts(uuid, uuid),
  public.customers_record_sales_fact(uuid, uuid, uuid, text, bigint, char, timestamptz, text),
  public.customers_start_link(uuid, uuid, text, text, text, text, timestamptz, integer),
  public.customers_link_by_qr(uuid, uuid, text),
  public.customers_confirm_link(uuid, text, text),
  public.customers_my_linked_businesses()
from public, anon, authenticated, service_role;
-- members (permission checked inside) and the worker
grant execute on function
  public.customers_create(uuid, uuid, jsonb, text, text),
  public.customers_search(uuid, text, text[], boolean, boolean, boolean, timestamptz, uuid, integer),
  public.customers_find_duplicates(uuid, integer),
  public.customers_upsert_import(uuid, jsonb, text),
  public.customers_merge(uuid, uuid, uuid[], jsonb, text, jsonb),
  public.customers_user_ids(uuid[]),
  public.customers_segment_preview(uuid, jsonb, integer),
  public.customers_in_segment(uuid, uuid),
  public.customers_facts(uuid, uuid)
to authenticated, service_role;
-- the signed-in customer: both act on auth.uid() only, so the service role has no use for them
grant execute on function
  public.customers_confirm_link(uuid, text, text),
  public.customers_my_linked_businesses()
to authenticated;
-- server only: the event worker and the application server
grant execute on function
  public.customers_record_sales_fact(uuid, uuid, uuid, text, bigint, char, timestamptz, text),
  public.customers_start_link(uuid, uuid, text, text, text, text, timestamptz, integer),
  public.customers_link_by_qr(uuid, uuid, text)
to service_role;
revoke all on function
  app.customers_require_permission(uuid, text),
  app.customers_require_user(),
  app.customers_require_worker(),
  app.customers_resolve_merged(uuid, uuid),
  app.customers_resum_stats(uuid, uuid),
  app.customers_current_stats(uuid, uuid),
  app.customers_guard_insert(),
  app.customers_protect_columns(),
  app.customers_single_default_address(),
  app.customer_segments_guard(),
  app.customer_segments_validate()
from public, anon, authenticated, service_role;
revoke all on app.customer_segment_facts from public, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
alter table public.customers enable row level security;
alter table public.customer_addresses enable row level security;
alter table public.customer_stats enable row level security;
alter table public.customer_invoice_balances enable row level security;
alter table public.customer_segments enable row level security;
alter table public.customer_link_verifications enable row level security;
alter table public.customer_contacts_verified enable row level security;

-- customers: members with customer.view read; customer.manage writes; a linked user reads their own row.
-- No delete policy: customers are soft-deleted.
create policy customers_select_members_or_owner on public.customers for select to authenticated
  using (app.has_permission(organization_id, 'customer.view') or user_id = auth.uid());
create policy customers_insert_managers on public.customers for insert to authenticated
  with check (app.has_permission(organization_id, 'customer.manage'));
create policy customers_update_managers on public.customers for update to authenticated
  using (app.has_permission(organization_id, 'customer.manage'))
  with check (app.has_permission(organization_id, 'customer.manage'));

create policy customer_addresses_select_members on public.customer_addresses for select to authenticated
  using (app.has_permission(organization_id, 'customer.view'));
create policy customer_addresses_write_managers on public.customer_addresses for all to authenticated
  using (app.has_permission(organization_id, 'customer.manage'))
  with check (app.has_permission(organization_id, 'customer.manage'));

-- stats: members read; a linked user reads the stats of their own row; writes are worker-only.
create policy customer_stats_select_members_or_owner on public.customer_stats for select to authenticated
  using (app.has_permission(organization_id, 'customer.view')
         or exists (select 1 from public.customers c where c.id = customer_id and c.user_id = auth.uid()));

create policy customer_invoice_balances_select_members on public.customer_invoice_balances for select to authenticated
  using (app.has_permission(organization_id, 'customer.view'));

-- segments are soft-deleted (deleted_at): rewards and notifications reference them by id and key.
create policy customer_segments_select_members on public.customer_segments for select to authenticated
  using (app.has_permission(organization_id, 'customer.view'));
create policy customer_segments_insert_managers on public.customer_segments for insert to authenticated
  with check (app.has_permission(organization_id, 'customer.manage'));
create policy customer_segments_update_managers on public.customer_segments for update to authenticated
  using (app.has_permission(organization_id, 'customer.manage'))
  with check (app.has_permission(organization_id, 'customer.manage'));

-- verifications: the owner may read the safe columns; the hash and the full contact never leave; all
-- writes go through the functions.
create policy customer_link_verifications_select_owner on public.customer_link_verifications for select to authenticated
  using (user_id = auth.uid());

create policy customer_contacts_verified_select_owner on public.customer_contacts_verified for select to authenticated
  using (user_id = auth.uid());

-- Table privileges. Nothing here is public: anonymous callers get no table privileges at all
-- (Supabase's default privileges would otherwise hand anon and authenticated every privilege, leaving
-- RLS as the only barrier). Members keep exactly the operations their policies allow. Revoking a table
-- privilege also drops its column grants, so the safe-column grant on verifications comes after it.
revoke all on public.customers, public.customer_addresses, public.customer_stats, public.customer_invoice_balances,
  public.customer_segments, public.customer_link_verifications, public.customer_contacts_verified
from anon, authenticated;
grant select, insert, update on public.customers, public.customer_segments to authenticated;
grant select, insert, update, delete on public.customer_addresses to authenticated;
grant select on public.customer_stats, public.customer_invoice_balances, public.customer_contacts_verified to authenticated;
grant select (id, user_id, contact_type, contact_masked, expires_at, attempts, max_attempts, verified_at, created_at)
  on public.customer_link_verifications to authenticated;
