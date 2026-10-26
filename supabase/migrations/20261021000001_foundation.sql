-- =============================================================================
-- Foundation: extensions, helper schema, tenancy (organizations, branches, roles, members),
-- RLS helpers, transactional outbox on pgmq, idempotency keys, gapless document numbers.
-- Every later migration builds on this file. See docs/modules/organizations.md and ADR-0004..0006.
-- =============================================================================

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;
create extension if not exists citext;
create extension if not exists btree_gist;

-- Queue and scheduler extensions exist on Supabase; the ephemeral test database may lack them.
do $$
begin
  begin
    create extension if not exists pgmq;
  exception when others then
    raise notice 'pgmq unavailable (%): outbox will fall back to polling outbox_events', sqlerrm;
  end;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron unavailable (%): scheduled jobs are registered by supabase/seed/cron.sql in environments that have it', sqlerrm;
  end;
  begin
    create extension if not exists pg_net;
  exception when others then
    raise notice 'pg_net unavailable (%)', sqlerrm;
  end;
end $$;

-- `app` holds helpers that are not part of the PostgREST API surface.
create schema if not exists app;
grant usage on schema app to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Generic triggers
-- -----------------------------------------------------------------------------
create or replace function app.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  if to_jsonb(new) ? 'updated_by' and new.updated_by is null then
    new.updated_by := auth.uid();
  end if;
  return new;
end $$;

create or replace function app.bump_version() returns trigger
language plpgsql as $$
begin
  if to_jsonb(old) ? 'version' then
    new.version := old.version + 1;
  end if;
  return new;
end $$;

create or replace function app.set_created_by() returns trigger
language plpgsql as $$
begin
  if to_jsonb(new) ? 'created_by' and new.created_by is null then
    new.created_by := auth.uid();
  end if;
  if to_jsonb(new) ? 'updated_by' and new.updated_by is null then
    new.updated_by := auth.uid();
  end if;
  return new;
end $$;

-- Attaches the standard audit/version triggers to a table. Modules call this for every table.
create or replace function app.add_standard_triggers(p_table regclass) returns void
language plpgsql as $$
declare
  v_name text := replace(p_table::text, '.', '_');
  v_has_version boolean;
begin
  execute format('drop trigger if exists %I on %s', v_name || '_set_updated_at', p_table);
  execute format('create trigger %I before update on %s for each row execute function app.set_updated_at()', v_name || '_set_updated_at', p_table);
  execute format('drop trigger if exists %I on %s', v_name || '_set_created_by', p_table);
  execute format('create trigger %I before insert on %s for each row execute function app.set_created_by()', v_name || '_set_created_by', p_table);
  select exists (
    select 1 from pg_attribute where attrelid = p_table and attname = 'version' and not attisdropped
  ) into v_has_version;
  if v_has_version then
    execute format('drop trigger if exists %I on %s', v_name || '_bump_version', p_table);
    execute format('create trigger %I before update on %s for each row execute function app.bump_version()', v_name || '_bump_version', p_table);
  end if;
end $$;

-- Indian fiscal year label for a date: 2026-04-01 -> '2026-27'.
create or replace function app.fiscal_year(p_date date, p_start_month int default 4) returns text
language sql immutable as $$
  select case
    when extract(month from p_date) >= p_start_month
      then extract(year from p_date)::int::text || '-' || lpad(((extract(year from p_date)::int + 1) % 100)::text, 2, '0')
    else (extract(year from p_date)::int - 1)::text || '-' || lpad((extract(year from p_date)::int % 100)::text, 2, '0')
  end
$$;

-- -----------------------------------------------------------------------------
-- Tenancy
-- -----------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  slug citext not null unique,
  display_name text not null check (length(display_name) between 2 and 120),
  legal_name text not null,
  status text not null default 'onboarding' check (status in ('onboarding', 'active', 'suspended', 'closed')),
  plan_code text not null default 'starter',
  business_type text not null default 'retail',
  category_keys text[] not null default '{}',
  story text,
  gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$'),
  pan text check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]{1}$'),
  state_code char(2),
  timezone text not null default 'Asia/Kolkata',
  currency char(3) not null default 'INR',
  locale text not null default 'en-IN',
  fiscal_year_start_month int not null default 4 check (fiscal_year_start_month between 1 and 12),
  logo_file_id uuid,
  brand_color text check (brand_color is null or brand_color ~ '^#[0-9a-fA-F]{6}$'),
  contact jsonb not null default '{}',
  settings jsonb not null default '{}',
  onboarding jsonb not null default '{}',
  verified_at timestamptz,
  owner_user_id uuid not null references auth.users (id),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
comment on table public.organizations is 'Tenants. Every tenant-owned row references organizations(id).';
create index organizations_owner_user_id_idx on public.organizations (owner_user_id);
create index organizations_status_idx on public.organizations (status) where deleted_at is null;
create index organizations_display_name_trgm_idx on public.organizations using gin (display_name gin_trgm_ops);
select app.add_standard_triggers('public.organizations');

create table public.branches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  code text not null,
  is_default boolean not null default false,
  is_active boolean not null default true,
  address jsonb not null default '{}',
  latitude double precision,
  longitude double precision,
  phone text,
  email text,
  opening_hours jsonb not null default '{}',
  gstin text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  unique (organization_id, code)
);
create index branches_organization_id_idx on public.branches (organization_id);
create unique index branches_one_default_per_org_idx on public.branches (organization_id) where is_default and deleted_at is null;
select app.add_standard_triggers('public.branches');

-- Permission catalog: data, not code. Modules insert their keys in their own migrations.
create table public.permissions (
  key text primary key,
  group_key text not null,
  description text not null,
  created_at timestamptz not null default now()
);

-- Roles: system roles have organization_id null; custom roles belong to one organization.
create table public.roles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations (id) on delete cascade,
  key text not null,
  name text not null,
  description text,
  is_system boolean not null default false,
  permissions text[] not null default '{}',
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique nulls not distinct (organization_id, key)
);
create index roles_organization_id_idx on public.roles (organization_id);
select app.add_standard_triggers('public.roles');

create table public.organization_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role_id uuid not null references public.roles (id),
  -- null means every branch; otherwise the member sees only these branches
  branch_ids uuid[],
  status text not null default 'active' check (status in ('invited', 'active', 'suspended')),
  title text,
  joined_at timestamptz not null default now(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (organization_id, user_id)
);
create index organization_members_user_id_idx on public.organization_members (user_id) where status = 'active';
create index organization_members_organization_id_idx on public.organization_members (organization_id);
select app.add_standard_triggers('public.organization_members');

create table public.organization_invites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email citext,
  phone text,
  role_id uuid not null references public.roles (id),
  branch_ids uuid[],
  token text not null unique default encode(gen_random_bytes(24), 'hex'),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'expired', 'revoked')),
  expires_at timestamptz not null default now() + interval '7 days',
  invited_by uuid references auth.users (id),
  accepted_user_id uuid references auth.users (id),
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (email is not null or phone is not null)
);
create index organization_invites_organization_id_idx on public.organization_invites (organization_id);
select app.add_standard_triggers('public.organization_invites');

create table public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  granted_by uuid,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- RLS helpers (security definer so policies never recurse into RLS-protected tables)
-- -----------------------------------------------------------------------------
create or replace function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid())
$$;

create or replace function app.is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = p_org and m.user_id = auth.uid() and m.status = 'active'
  )
$$;

create or replace function app.has_permission(p_org uuid, p_permission text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.organization_members m
    join public.roles r on r.id = m.role_id
    where m.organization_id = p_org
      and m.user_id = auth.uid()
      and m.status = 'active'
      and ('*' = any (r.permissions) or p_permission = any (r.permissions))
  )
$$;

create or replace function app.has_branch_access(p_org uuid, p_branch uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = p_org and m.user_id = auth.uid() and m.status = 'active'
      and (m.branch_ids is null or p_branch is null or p_branch = any (m.branch_ids))
  )
$$;

create or replace function app.member_organization_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select organization_id from public.organization_members where user_id = auth.uid() and status = 'active'
$$;

revoke all on function app.is_platform_admin() from public;
grant execute on function app.is_platform_admin(), app.is_member(uuid), app.has_permission(uuid, text), app.has_branch_access(uuid, uuid), app.member_organization_ids() to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Transactional outbox + queue
-- -----------------------------------------------------------------------------
create table public.outbox_events (
  id uuid primary key,
  name text not null,
  version integer not null,
  occurred_at timestamptz not null,
  organization_id uuid,
  actor_id uuid,
  correlation_id text not null,
  causation_id text,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  dispatched_at timestamptz,
  attempts integer not null default 0,
  last_error text
);
create index outbox_events_undispatched_idx on public.outbox_events (created_at) where dispatched_at is null;
create index outbox_events_organization_id_idx on public.outbox_events (organization_id, occurred_at desc);
create index outbox_events_name_idx on public.outbox_events (name, occurred_at desc);

create table public.processed_events (
  event_id uuid not null,
  handler_name text not null,
  processed_at timestamptz not null default now(),
  primary key (event_id, handler_name)
);

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pgmq') then
    perform pgmq.create('domain_events');
  end if;
end $$;

-- Appends an event inside the caller's transaction. SQL functions that change state call this so the
-- state change and the event commit (or roll back) together.
create or replace function app.append_event(
  p_name text,
  p_version integer,
  p_organization_id uuid,
  p_actor_id uuid,
  p_payload jsonb,
  p_correlation_id text default null,
  p_causation_id text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := gen_random_uuid();
  v_now timestamptz := now();
  v_envelope jsonb;
begin
  v_envelope := jsonb_build_object(
    'id', v_id,
    'name', p_name,
    'version', p_version,
    'occurredAt', to_char(v_now at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'organizationId', p_organization_id,
    'actorId', p_actor_id,
    'correlationId', coalesce(p_correlation_id, v_id::text),
    'causationId', p_causation_id,
    'payload', p_payload
  );
  insert into public.outbox_events (id, name, version, occurred_at, organization_id, actor_id, correlation_id, causation_id, payload)
  values (v_id, p_name, p_version, v_now, p_organization_id, p_actor_id, coalesce(p_correlation_id, v_id::text), p_causation_id, p_payload);
  if exists (select 1 from pg_extension where extname = 'pgmq') then
    perform pgmq.send('domain_events', v_envelope);
    update public.outbox_events set published_at = v_now where id = v_id;
  end if;
  return v_id;
end $$;
revoke all on function app.append_event(text, integer, uuid, uuid, jsonb, text, text) from public;
grant execute on function app.append_event(text, integer, uuid, uuid, jsonb, text, text) to service_role;

-- Worker helpers: claim a batch of undispatched outbox rows (fallback when the queue is unavailable).
create or replace function app.claim_outbox_batch(p_limit integer default 50) returns setof public.outbox_events
language plpgsql security definer set search_path = public as $$
begin
  return query
    update public.outbox_events o
    set attempts = o.attempts + 1
    where o.id in (
      select id from public.outbox_events
      where dispatched_at is null and attempts < 10
      order by created_at
      limit p_limit
      for update skip locked
    )
    returning o.*;
end $$;

create or replace function app.mark_event_dispatched(p_event_id uuid, p_error text default null) returns void
language sql security definer set search_path = public as $$
  update public.outbox_events
  set dispatched_at = case when p_error is null then now() else dispatched_at end,
      last_error = p_error
  where id = p_event_id
$$;

create or replace function app.mark_event_processed(p_event_id uuid, p_handler text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  insert into public.processed_events (event_id, handler_name) values (p_event_id, p_handler);
  return true;
exception when unique_violation then
  return false;
end $$;
revoke all on function app.claim_outbox_batch(integer), app.mark_event_dispatched(uuid, text), app.mark_event_processed(uuid, text) from public;
grant execute on function app.claim_outbox_batch(integer), app.mark_event_dispatched(uuid, text), app.mark_event_processed(uuid, text) to service_role;

-- -----------------------------------------------------------------------------
-- Idempotency keys and gapless document numbers
-- -----------------------------------------------------------------------------
create table public.idempotency_keys (
  owner_key text not null,          -- organization id or user id as text
  scope text not null,              -- e.g. 'sales.issue_invoice'
  key text not null,                -- client supplied
  request_hash text,
  response jsonb,
  created_at timestamptz not null default now(),
  primary key (owner_key, scope, key)
);
create index idempotency_keys_created_at_idx on public.idempotency_keys (created_at);

-- Returns the stored response when the key was seen before, else null. Callers store with app.idempotency_store.
create or replace function app.idempotency_lookup(p_owner text, p_scope text, p_key text) returns jsonb
language sql security definer set search_path = public as $$
  select response from public.idempotency_keys where owner_key = p_owner and scope = p_scope and key = p_key
$$;

create or replace function app.idempotency_store(p_owner text, p_scope text, p_key text, p_response jsonb, p_request_hash text default null) returns void
language sql security definer set search_path = public as $$
  insert into public.idempotency_keys (owner_key, scope, key, response, request_hash)
  values (p_owner, p_scope, p_key, p_response, p_request_hash)
  on conflict (owner_key, scope, key) do nothing
$$;

create table public.document_sequences (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  series_key text not null,
  fiscal_year text not null,
  prefix text not null,
  padding integer not null default 4,
  next_number bigint not null default 1,
  updated_at timestamptz not null default now(),
  primary key (organization_id, series_key, fiscal_year)
);

-- Gapless, concurrency-safe numbering: the upsert takes a row lock, so concurrent callers serialise.
-- Call it in the same transaction as the document insert so a rollback also rolls back the counter.
create or replace function app.next_document_number(
  p_org uuid,
  p_series text,
  p_fiscal_year text,
  p_prefix text default null,
  p_padding integer default 4
) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_number bigint;
  v_prefix text;
  v_padding integer;
begin
  insert into public.document_sequences (organization_id, series_key, fiscal_year, prefix, padding, next_number)
  values (p_org, p_series, p_fiscal_year, coalesce(p_prefix, upper(p_series)), coalesce(p_padding, 4), 2)
  on conflict (organization_id, series_key, fiscal_year)
    do update set next_number = public.document_sequences.next_number + 1, updated_at = now()
  returning next_number - 1, prefix, padding into v_number, v_prefix, v_padding;
  return v_prefix || '/' || p_fiscal_year || '/' || lpad(v_number::text, v_padding, '0');
end $$;

-- -----------------------------------------------------------------------------
-- Organization creation (transactional: org + default branch + owner membership + event)
-- -----------------------------------------------------------------------------
create or replace function public.create_organization(
  p_display_name text,
  p_slug text,
  p_plan_code text default 'starter',
  p_business_type text default 'retail',
  p_category_keys text[] default '{}',
  p_legal_name text default null,
  p_timezone text default 'Asia/Kolkata',
  p_state_code char(2) default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_org uuid;
  v_owner_role uuid;
  v_branch uuid;
begin
  if v_user is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  select id into v_owner_role from public.roles where organization_id is null and key = 'owner';
  if v_owner_role is null then
    raise exception 'SYSTEM_ROLE_MISSING: owner';
  end if;
  insert into public.organizations (display_name, legal_name, slug, plan_code, business_type, category_keys, timezone, state_code, owner_user_id, created_by, updated_by)
  values (p_display_name, coalesce(p_legal_name, p_display_name), p_slug, p_plan_code, p_business_type, p_category_keys, p_timezone, p_state_code, v_user, v_user, v_user)
  returning id into v_org;
  insert into public.branches (organization_id, name, code, is_default, created_by, updated_by)
  values (v_org, 'Main', 'MAIN', true, v_user, v_user)
  returning id into v_branch;
  insert into public.organization_members (organization_id, user_id, role_id, status, created_by, updated_by)
  values (v_org, v_user, v_owner_role, 'active', v_user, v_user);
  perform app.append_event(
    'OrganizationCreated', 1, v_org, v_user,
    jsonb_build_object('organizationId', v_org, 'name', p_display_name, 'slug', p_slug, 'planCode', p_plan_code, 'ownerUserId', v_user, 'categoryKeys', to_jsonb(p_category_keys))
  );
  perform app.append_event(
    'BranchCreated', 1, v_org, v_user,
    jsonb_build_object('organizationId', v_org, 'branchId', v_branch, 'name', 'Main', 'isDefault', true)
  );
  return v_org;
end $$;
grant execute on function public.create_organization(text, text, text, text, text[], text, text, char) to authenticated;

-- -----------------------------------------------------------------------------
-- Permission catalog and system roles
-- -----------------------------------------------------------------------------
insert into public.permissions (key, group_key, description) values
  ('organization.manage', 'organization', 'Edit company profile, branches and settings'),
  ('organization.close', 'organization', 'Export data and close the account'),
  ('team.view', 'team', 'See team members'),
  ('team.manage', 'team', 'Invite, remove and change roles of team members'),
  ('billing.manage', 'billing', 'Change plan and manage platform billing'),
  ('audit.view', 'organization', 'View and export the audit log'),
  ('product.view', 'catalog', 'View products'),
  ('product.manage', 'catalog', 'Create, edit, import and delete products'),
  ('product.publish', 'catalog', 'Publish products to the marketplace'),
  ('inventory.view', 'inventory', 'View stock'),
  ('inventory.adjust', 'inventory', 'Adjust stock and record movements'),
  ('inventory.transfer', 'inventory', 'Transfer stock between branches'),
  ('customer.view', 'customers', 'View customers'),
  ('customer.manage', 'customers', 'Create, edit, merge and import customers'),
  ('customer.export', 'customers', 'Export customer data'),
  ('quotation.manage', 'sales', 'Create and send quotations and sales orders'),
  ('invoice.view', 'sales', 'View invoices'),
  ('invoice.create', 'sales', 'Create draft invoices'),
  ('invoice.issue', 'sales', 'Issue invoices'),
  ('invoice.void', 'sales', 'Void invoices and issue credit notes'),
  ('payment.record', 'sales', 'Record customer payments'),
  ('pos.use', 'sales', 'Use the point of sale'),
  ('order.view', 'orders', 'View storefront orders'),
  ('order.manage', 'orders', 'Confirm, pack, ship and deliver orders'),
  ('purchase.manage', 'purchasing', 'Manage vendors, purchase orders and bills'),
  ('expense.manage', 'purchasing', 'Record expenses'),
  ('ledger.view', 'accounting', 'View ledgers and financial reports'),
  ('ledger.post', 'accounting', 'Post manual journals'),
  ('period.lock', 'accounting', 'Lock and unlock accounting periods'),
  ('bank.reconcile', 'accounting', 'Import statements and reconcile bank accounts'),
  ('report.view', 'reporting', 'View reports'),
  ('report.export', 'reporting', 'Export and schedule reports'),
  ('campaign.view', 'rewards', 'View campaigns'),
  ('campaign.manage', 'rewards', 'Create and edit campaigns'),
  ('campaign.publish', 'rewards', 'Activate, pause and end campaigns'),
  ('voucher.redeem', 'rewards', 'Redeem vouchers and coupons at checkout'),
  ('claim.review', 'rewards', 'Approve or reject customer claims'),
  ('draw.manage', 'engagement', 'Configure lucky draws and prizes'),
  ('draw.run', 'engagement', 'Run draws and announce winners'),
  ('gift.manage', 'engagement', 'Manage gifts, prize stock and fulfilment'),
  ('loyalty.manage', 'engagement', 'Configure loyalty and referral programs'),
  ('announcement.publish', 'marketplace', 'Publish announcements and targeted messages'),
  ('storefront.manage', 'marketplace', 'Edit the public storefront'),
  ('review.reply', 'reviews', 'Reply to and report reviews'),
  ('file.upload', 'files', 'Upload files'),
  ('notification.manage', 'notifications', 'Manage notification settings');

insert into public.roles (organization_id, key, name, description, is_system, permissions) values
  (null, 'owner', 'Owner', 'Full access including billing and account closure', true, array['*']),
  (null, 'admin', 'Admin', 'Everything except billing and closing the account', true,
    (select array_agg(key) from public.permissions where key not in ('billing.manage', 'organization.close'))),
  (null, 'manager', 'Manager', 'Runs day-to-day operations', true, array[
    'team.view','product.view','product.manage','product.publish','inventory.view','inventory.adjust','inventory.transfer',
    'customer.view','customer.manage','quotation.manage','invoice.view','invoice.create','invoice.issue','invoice.void','payment.record','pos.use',
    'order.view','order.manage','purchase.manage','expense.manage','report.view','campaign.view','campaign.manage','campaign.publish',
    'voucher.redeem','claim.review','draw.manage','draw.run','gift.manage','announcement.publish','storefront.manage','review.reply','file.upload']),
  (null, 'accountant', 'Accountant', 'Books, GST and reports', true, array[
    'invoice.view','customer.view','purchase.manage','expense.manage','ledger.view','ledger.post','period.lock','bank.reconcile','report.view','report.export','audit.view','file.upload']),
  (null, 'cashier', 'Cashier', 'Billing at the counter', true, array[
    'product.view','inventory.view','customer.view','customer.manage','invoice.view','invoice.create','invoice.issue','payment.record','pos.use','voucher.redeem','order.view','order.manage','file.upload']),
  (null, 'inventory', 'Inventory', 'Stock and purchasing', true, array[
    'product.view','product.manage','inventory.view','inventory.adjust','inventory.transfer','purchase.manage','order.view','order.manage','file.upload']),
  (null, 'marketing', 'Marketing', 'Campaigns, rewards, storefront and reviews', true, array[
    'product.view','product.publish','customer.view','campaign.view','campaign.manage','campaign.publish','claim.review','draw.manage','draw.run','gift.manage',
    'loyalty.manage','announcement.publish','storefront.manage','review.reply','report.view','file.upload']),
  (null, 'viewer', 'Viewer', 'Read-only access', true, array[
    'team.view','product.view','inventory.view','customer.view','invoice.view','order.view','ledger.view','report.view','campaign.view']);

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
alter table public.organizations enable row level security;
alter table public.branches enable row level security;
alter table public.permissions enable row level security;
alter table public.roles enable row level security;
alter table public.organization_members enable row level security;
alter table public.organization_invites enable row level security;
alter table public.platform_admins enable row level security;
alter table public.outbox_events enable row level security;
alter table public.processed_events enable row level security;
alter table public.idempotency_keys enable row level security;
alter table public.document_sequences enable row level security;

create policy organizations_select_members on public.organizations for select to authenticated
  using (app.is_member(id) or app.is_platform_admin());
create policy organizations_update_managers on public.organizations for update to authenticated
  using (app.has_permission(id, 'organization.manage') or app.is_platform_admin())
  with check (app.has_permission(id, 'organization.manage') or app.is_platform_admin());

create policy branches_select_members on public.branches for select to authenticated
  using (app.is_member(organization_id) or app.is_platform_admin());
create policy branches_write_managers on public.branches for all to authenticated
  using (app.has_permission(organization_id, 'organization.manage'))
  with check (app.has_permission(organization_id, 'organization.manage'));

create policy permissions_select_all on public.permissions for select to authenticated using (true);

create policy roles_select on public.roles for select to authenticated
  using (organization_id is null or app.is_member(organization_id) or app.is_platform_admin());
create policy roles_write_team_managers on public.roles for all to authenticated
  using (organization_id is not null and app.has_permission(organization_id, 'team.manage'))
  with check (organization_id is not null and app.has_permission(organization_id, 'team.manage') and not is_system);

create policy members_select on public.organization_members for select to authenticated
  using (user_id = auth.uid() or app.is_member(organization_id) or app.is_platform_admin());
create policy members_write_team_managers on public.organization_members for all to authenticated
  using (app.has_permission(organization_id, 'team.manage'))
  with check (app.has_permission(organization_id, 'team.manage'));

create policy invites_team_managers on public.organization_invites for all to authenticated
  using (app.has_permission(organization_id, 'team.manage'))
  with check (app.has_permission(organization_id, 'team.manage'));

create policy platform_admins_select_self on public.platform_admins for select to authenticated
  using (user_id = auth.uid() or app.is_platform_admin());

-- outbox, processed_events, idempotency_keys, document_sequences: service role only (no policies).

-- Members can accept an invite addressed to them through this function.
create or replace function public.accept_invite(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_invite public.organization_invites%rowtype;
  v_email citext;
  v_phone text;
begin
  if v_user is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  select email, phone into v_email, v_phone from auth.users where id = v_user;
  select * into v_invite from public.organization_invites where token = p_token for update;
  if v_invite.id is null or v_invite.status <> 'pending' or v_invite.expires_at < now() then
    raise exception 'INVITE_INVALID';
  end if;
  if (v_invite.email is not null and v_invite.email <> v_email) and (v_invite.phone is not null and v_invite.phone <> v_phone) then
    raise exception 'INVITE_NOT_FOR_USER';
  end if;
  insert into public.organization_members (organization_id, user_id, role_id, branch_ids, status, created_by, updated_by)
  values (v_invite.organization_id, v_user, v_invite.role_id, v_invite.branch_ids, 'active', v_invite.invited_by, v_user)
  on conflict (organization_id, user_id) do update set role_id = excluded.role_id, branch_ids = excluded.branch_ids, status = 'active';
  update public.organization_invites set status = 'accepted', accepted_user_id = v_user, accepted_at = now() where id = v_invite.id;
  perform app.append_event('MemberJoined', 1, v_invite.organization_id, v_user,
    jsonb_build_object('organizationId', v_invite.organization_id, 'userId', v_user,
      'roleKey', (select key from public.roles where id = v_invite.role_id), 'branchIds', coalesce(to_jsonb(v_invite.branch_ids), '[]'::jsonb)));
  return v_invite.organization_id;
end $$;
grant execute on function public.accept_invite(text) to authenticated;

-- -----------------------------------------------------------------------------
-- Grants. Supabase's default privileges grant EXECUTE on every new public function, and every
-- privilege on every new table and sequence, to anon, authenticated and service_role directly (not
-- through PUBLIC), leaving RLS as the only barrier. So every function and table here is revoked from
-- the API roles by name and granted back to exactly its callers; supabase/tests/foundation.sql checks
-- the matrix. The app.* helpers keep their grants above: RLS policies and the definer functions of
-- every module call them.
-- -----------------------------------------------------------------------------
-- Both act on auth.uid() only: the signed-in user (tests.create_org and org_create_organization
-- reach create_organization the same way), never visitors or the service role.
revoke all on function
  public.create_organization(text, text, text, text, text[], text, text, char),
  public.accept_invite(text)
from public, anon, authenticated, service_role;
grant execute on function
  public.create_organization(text, text, text, text, text[], text, text, char),
  public.accept_invite(text)
to authenticated;

-- Tables: nothing here is public, so anon holds none (visitors reach organizations through
-- org_public_profile). Members keep exactly the operations their policies allow; the outbox,
-- processed events, idempotency keys and document sequences have no policies and belong to the
-- service role and the definer functions alone.
revoke all on public.organizations, public.branches, public.permissions, public.roles, public.organization_members,
  public.organization_invites, public.platform_admins, public.outbox_events, public.processed_events,
  public.idempotency_keys, public.document_sequences
from anon, authenticated;
grant select, update on public.organizations to authenticated;
grant select, insert, update, delete on public.branches, public.roles, public.organization_members,
  public.organization_invites
to authenticated;
grant select on public.permissions, public.platform_admins to authenticated;
grant select, insert, update, delete on public.organizations, public.branches, public.permissions, public.roles,
  public.organization_members, public.organization_invites, public.platform_admins, public.outbox_events,
  public.processed_events, public.idempotency_keys, public.document_sequences
to service_role;

-- Later tables: these duplicate Supabase's own default privileges (which also include anon), so every
-- module still revokes its tables from anon and authenticated by name and grants back what its
-- policies allow.
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
