-- =============================================================================
-- organizations: settings, onboarding steps, closure and verification requests, and the SQL
-- functions behind every multi-table write of the context (team, roles, settings, branches).
-- Builds on the foundation tenancy tables. See docs/modules/organizations.md.
-- Convention: functions raise 'CODE: message'; the TypeScript adapters map CODE to domain errors.
-- =============================================================================

alter table public.organizations add column if not exists closure_requested_at timestamptz;

-- -----------------------------------------------------------------------------
-- Column protection: RLS is row-level, so a manager with organization.manage could otherwise
-- flip status, plan or verification through PostgREST. SQL functions run as their owner and
-- platform admins / the service role are exempt.
-- -----------------------------------------------------------------------------
create or replace function app.org_protect_columns() returns trigger
language plpgsql as $$
begin
  if current_user = 'authenticated' and not app.is_platform_admin() then
    if new.status is distinct from old.status
       or new.plan_code is distinct from old.plan_code
       or new.verified_at is distinct from old.verified_at
       or new.owner_user_id is distinct from old.owner_user_id
       or new.closure_requested_at is distinct from old.closure_requested_at
       or new.slug is distinct from old.slug
       or new.deleted_at is distinct from old.deleted_at then
      raise exception 'FORBIDDEN: status, plan, verification, owner, slug and deletion are managed by the platform'
        using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists organizations_protect_columns on public.organizations;
create trigger organizations_protect_columns before update on public.organizations
  for each row execute function app.org_protect_columns();

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.organization_settings (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  -- Section documents are owned by the TypeScript contracts (camelCase keys); SQL reads only the
  -- few keys it writes through to the organization row.
  document_series jsonb not null check (jsonb_typeof(document_series) = 'object'),
  fiscal jsonb not null check (jsonb_typeof(fiscal) = 'object'),
  tax jsonb not null check (jsonb_typeof(tax) = 'object'),
  locale jsonb not null check (jsonb_typeof(locale) = 'object'),
  payment_terms jsonb not null check (jsonb_typeof(payment_terms) = 'object'),
  delivery jsonb not null check (jsonb_typeof(delivery) = 'object'),
  templates jsonb not null check (jsonb_typeof(templates) = 'object'),
  notification_prefs jsonb not null check (jsonb_typeof(notification_prefs) = 'object'),
  sample_data_loaded_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.organization_settings is 'Sectioned tenant settings; one row per organization, versioned for optimistic concurrency.';
select app.add_standard_triggers('public.organization_settings');

create table public.organization_onboarding_steps (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  step_key text not null check (step_key ~ '^[a-z_]{2,40}$'),
  completed_at timestamptz,
  data jsonb not null default '{}' check (jsonb_typeof(data) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (organization_id, step_key)
);
comment on table public.organization_onboarding_steps is 'Wizard progress; completing every required step activates the organization.';
select app.add_standard_triggers('public.organization_onboarding_steps');

create table public.organization_closure_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  requested_by uuid not null references auth.users (id),
  status text not null default 'pending' check (status in ('pending', 'completed', 'cancelled')),
  export_file_id uuid,
  scheduled_for timestamptz not null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (status <> 'completed' or (export_file_id is not null and completed_at is not null))
);
create index organization_closure_requests_organization_id_idx on public.organization_closure_requests (organization_id, created_at desc);
-- explain: one open request per tenant; also what the export worker scans
create unique index organization_closure_requests_one_pending_idx on public.organization_closure_requests (organization_id) where status = 'pending';
-- explain: the closure worker picks due requests in schedule order
create index organization_closure_requests_due_idx on public.organization_closure_requests (scheduled_for) where status = 'pending';
select app.add_standard_triggers('public.organization_closure_requests');

create table public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  document_file_ids uuid[] not null check (cardinality(document_file_ids) between 1 and 10),
  notes text check (notes is null or length(notes) <= 1000),
  requested_by uuid references auth.users (id),
  decided_by uuid references auth.users (id),
  decided_at timestamptz,
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (status = 'pending' or (decided_by is not null and decided_at is not null))
);
comment on table public.verification_requests is 'Verified-badge requests; created here, decided by platform-admin.';
create index verification_requests_organization_id_idx on public.verification_requests (organization_id, created_at desc);
-- explain: one request under review per tenant
create unique index verification_requests_one_pending_idx on public.verification_requests (organization_id) where status = 'pending';
-- explain: the admin review queue reads pending requests oldest first
create index verification_requests_queue_idx on public.verification_requests (created_at) where status = 'pending';
select app.add_standard_triggers('public.verification_requests');

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
alter table public.organization_settings enable row level security;
alter table public.organization_onboarding_steps enable row level security;
alter table public.organization_closure_requests enable row level security;
alter table public.verification_requests enable row level security;

create policy organization_settings_select_members on public.organization_settings for select to authenticated
  using (app.is_member(organization_id) or app.is_platform_admin());
create policy organization_settings_insert_managers on public.organization_settings for insert to authenticated
  with check (app.has_permission(organization_id, 'organization.manage'));
create policy organization_settings_update_managers on public.organization_settings for update to authenticated
  using (app.has_permission(organization_id, 'organization.manage'))
  with check (app.has_permission(organization_id, 'organization.manage'));

create policy organization_onboarding_steps_select_members on public.organization_onboarding_steps for select to authenticated
  using (app.is_member(organization_id) or app.is_platform_admin());
create policy organization_onboarding_steps_insert_managers on public.organization_onboarding_steps for insert to authenticated
  with check (app.has_permission(organization_id, 'organization.manage'));
create policy organization_onboarding_steps_update_managers on public.organization_onboarding_steps for update to authenticated
  using (app.has_permission(organization_id, 'organization.manage'))
  with check (app.has_permission(organization_id, 'organization.manage'));

create policy organization_closure_requests_select_members on public.organization_closure_requests for select to authenticated
  using (app.is_member(organization_id) or app.is_platform_admin());
create policy organization_closure_requests_insert_closers on public.organization_closure_requests for insert to authenticated
  with check (app.has_permission(organization_id, 'organization.close'));
create policy organization_closure_requests_update_admins on public.organization_closure_requests for update to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

create policy verification_requests_select_members on public.verification_requests for select to authenticated
  using (app.is_member(organization_id) or app.is_platform_admin());
create policy verification_requests_insert_managers on public.verification_requests for insert to authenticated
  with check (app.has_permission(organization_id, 'organization.manage'));
create policy verification_requests_update_admins on public.verification_requests for update to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

-- -----------------------------------------------------------------------------
-- Helpers (app schema, called only from the functions below)
-- -----------------------------------------------------------------------------
create or replace function app.org_require_permission(p_org uuid, p_permission text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not app.has_permission(p_org, p_permission) then
    raise exception 'FORBIDDEN: % required', p_permission using errcode = '42501';
  end if;
  return v_user;
end $$;

create or replace function app.org_iso(p_at timestamptz) returns text
language sql immutable as $$
  select to_char(p_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

create or replace function app.org_check_settings(p_settings jsonb) returns void
language plpgsql immutable as $$
declare v_key text;
begin
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'VALIDATION_FAILED: settings must be an object';
  end if;
  foreach v_key in array array['document_series', 'fiscal', 'tax', 'locale', 'payment_terms', 'delivery', 'templates', 'notification_prefs'] loop
    if jsonb_typeof(p_settings -> v_key) is distinct from 'object' then
      raise exception 'VALIDATION_FAILED: settings.% must be an object', v_key;
    end if;
  end loop;
end $$;

-- Custom-role permissions: known keys, no wildcard, and nothing the author does not hold.
create or replace function app.org_check_permissions(p_org uuid, p_permissions text[]) returns text[]
language plpgsql security definer set search_path = public as $$
declare v_key text; v_out text[];
begin
  if p_permissions is null or cardinality(p_permissions) = 0 then
    raise exception 'VALIDATION_FAILED: grant at least one permission';
  end if;
  select array_agg(distinct k order by k) into v_out from unnest(p_permissions) k;
  foreach v_key in array v_out loop
    if v_key = '*' or not exists (select 1 from public.permissions where key = v_key) then
      raise exception 'ORG_UNKNOWN_PERMISSION: %', v_key;
    end if;
    if not app.has_permission(p_org, v_key) then
      raise exception 'FORBIDDEN: cannot grant %', v_key using errcode = '42501';
    end if;
  end loop;
  return v_out;
end $$;

revoke all on function app.org_require_permission(uuid, text), app.org_check_settings(jsonb), app.org_check_permissions(uuid, text[]) from public;

-- Mirror of domain/onboarding.ts (ONBOARDING_STEPS). Held server-side so a caller cannot activate an
-- organization with a required-step list of their own choosing; keep both lists in sync.
create or replace function app.org_onboarding_step_keys() returns text[]
language sql immutable as $$
  select array['business_type', 'profile', 'branding', 'tax_details', 'address', 'opening_hours',
               'payout_details', 'first_product', 'first_invoice', 'first_campaign']
$$;

create or replace function app.org_required_onboarding_steps() returns text[]
language sql immutable as $$ select array['business_type', 'profile', 'address'] $$;

-- -----------------------------------------------------------------------------
-- Direct-write guards. RLS is row-level: a manager with team.manage could otherwise promote
-- themselves to owner, delete the owner of record, suspend the last owner or hand a custom role the
-- wildcard straight through PostgREST. These triggers re-apply the rules of org_change_member_role,
-- org_remove_member and app.org_check_permissions for `authenticated` callers. SQL functions run as
-- their owner, and platform admins / the service role are exempt (same shape as org_protect_columns).
-- The checks live in definer helpers so they never depend on what RLS lets the caller see.
-- -----------------------------------------------------------------------------
create or replace function app.org_guard_member_write(
  p_op text, p_old public.organization_members, p_new public.organization_members
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := coalesce(p_new.organization_id, p_old.organization_id);
  v_owner_role uuid;
  v_owner_of_record uuid;
  v_leaves_owner_seat boolean := false;
begin
  select id into v_owner_role from public.roles where organization_id is null and key = 'owner';
  select owner_user_id into v_owner_of_record from public.organizations where id = v_org;
  if p_op <> 'DELETE' then
    if p_op = 'UPDATE' and (p_new.organization_id <> p_old.organization_id or p_new.user_id <> p_old.user_id) then
      raise exception 'FORBIDDEN: a seat cannot move to another organization or user' using errcode = '42501';
    end if;
    if not exists (select 1 from public.roles where id = p_new.role_id and (organization_id is null or organization_id = v_org)) then
      raise exception 'ORG_ROLE_NOT_FOUND: %', p_new.role_id;
    end if;
    if p_new.role_id = v_owner_role and (p_op = 'INSERT' or p_old.role_id <> v_owner_role)
       and not app.has_permission(v_org, '*') then
      raise exception 'FORBIDDEN: only an owner can assign the owner role' using errcode = '42501';
    end if;
  end if;
  if p_op = 'INSERT' then
    return;
  end if;
  -- Removal, suspension and demotion rules (p_old exists from here on).
  if p_old.user_id = v_owner_of_record
     and (p_op = 'DELETE' or (p_old.status = 'active' and p_new.status <> 'active')) then
    raise exception 'ORG_OWNER_CANNOT_BE_REMOVED: owner of record';
  end if;
  if p_old.role_id = v_owner_role and p_old.status = 'active' then
    v_leaves_owner_seat := p_op = 'DELETE' or p_new.role_id <> v_owner_role or p_new.status <> 'active';
  end if;
  if v_leaves_owner_seat and not exists (
    select 1 from public.organization_members
    where organization_id = v_org and status = 'active' and role_id = v_owner_role and id <> p_old.id) then
    raise exception 'ORG_LAST_OWNER_REQUIRED: %',
      case when p_op = 'DELETE' then 'remove' when p_new.role_id <> v_owner_role then 'demote' else 'suspend' end;
  end if;
end $$;

-- Returns the normalised permission set for inserts/updates (null for deletes).
create or replace function app.org_guard_role_write(p_op text, p_old public.roles, p_new public.roles) returns text[]
language plpgsql security definer set search_path = public as $$
begin
  if p_op = 'DELETE' then
    if p_old.is_system then
      raise exception 'ORG_SYSTEM_ROLE_IMMUTABLE: %', p_old.key;
    end if;
    if exists (select 1 from public.organization_members where role_id = p_old.id)
       or exists (select 1 from public.organization_invites where role_id = p_old.id and status = 'pending') then
      raise exception 'ORG_ROLE_IN_USE: %', p_old.key;
    end if;
    return null;
  end if;
  if p_new.is_system or p_new.organization_id is null
     or (p_op = 'UPDATE' and (p_old.is_system or p_new.organization_id <> p_old.organization_id)) then
    raise exception 'FORBIDDEN: built-in roles are managed by the platform' using errcode = '42501';
  end if;
  if p_new.key !~ '^[a-z][a-z0-9_]{1,39}$' then
    raise exception 'VALIDATION_FAILED: key must be 2-40 lowercase letters, digits or underscores';
  end if;
  if exists (select 1 from public.roles where organization_id is null and key = p_new.key) then
    raise exception 'ORG_ROLE_KEY_TAKEN: %', p_new.key;
  end if;
  return app.org_check_permissions(p_new.organization_id, p_new.permissions);
end $$;

-- The trigger functions stay invoker-rights so current_user tells a direct write from a definer call.
create or replace function app.org_members_guard() returns trigger
language plpgsql as $$
begin
  if current_user = 'authenticated' and not app.is_platform_admin() then
    perform app.org_guard_member_write(tg_op, old, new);
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end $$;

create or replace function app.org_roles_guard() returns trigger
language plpgsql as $$
begin
  if current_user = 'authenticated' and not app.is_platform_admin() then
    if tg_op = 'DELETE' then
      perform app.org_guard_role_write(tg_op, old, new);
    else
      new.permissions := app.org_guard_role_write(tg_op, old, new);
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end $$;

revoke all on function
  app.org_onboarding_step_keys(), app.org_required_onboarding_steps(),
  app.org_guard_member_write(text, public.organization_members, public.organization_members),
  app.org_guard_role_write(text, public.roles, public.roles)
from public;
grant execute on function
  app.org_guard_member_write(text, public.organization_members, public.organization_members),
  app.org_guard_role_write(text, public.roles, public.roles)
to authenticated;

drop trigger if exists organization_members_guard on public.organization_members;
create trigger organization_members_guard before insert or update or delete on public.organization_members
  for each row execute function app.org_members_guard();
drop trigger if exists roles_guard on public.roles;
create trigger roles_guard before insert or update or delete on public.roles
  for each row execute function app.org_roles_guard();

-- -----------------------------------------------------------------------------
-- Public reads
-- -----------------------------------------------------------------------------
-- RLS hides other tenants, so slug availability needs a definer function.
create or replace function public.org_slug_available(p_slug text) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.organizations where slug = p_slug)
$$;

-- The marketplace's safe subset: active organizations only, public columns only (ADR-0006).
create or replace function public.org_public_profile(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id,
    'slug', o.slug,
    'display_name', o.display_name,
    'story', o.story,
    'business_type', o.business_type,
    'category_keys', to_jsonb(o.category_keys),
    'logo_file_id', o.logo_file_id,
    'brand_color', o.brand_color,
    'contact', o.contact,
    'is_verified', o.verified_at is not null,
    'timezone', o.timezone,
    'delivery', coalesce(s.delivery, '{"mode":"enquiry","serviceAreas":[],"deliveryFeeMinor":0,"minimumOrderMinor":0,"currency":"INR"}'::jsonb),
    'branches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'name', b.name, 'code', b.code, 'address', b.address, 'latitude', b.latitude,
        'longitude', b.longitude, 'phone', b.phone, 'opening_hours', b.opening_hours)
        order by b.is_default desc, b.name)
      from public.branches b
      where b.organization_id = o.id and b.is_active and b.deleted_at is null), '[]'::jsonb)
  )
  from public.organizations o
  left join public.organization_settings s on s.organization_id = o.id
  where o.slug = p_slug and o.status = 'active' and o.deleted_at is null
$$;
revoke all on function public.org_slug_available(text), public.org_public_profile(text) from public;
grant execute on function public.org_slug_available(text), public.org_public_profile(text) to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Organization creation: wraps the foundation function and seeds settings + checklist
-- -----------------------------------------------------------------------------
create or replace function public.org_create_organization(
  p_display_name text,
  p_slug text,
  p_plan_code text,
  p_business_type text,
  p_category_keys text[],
  p_legal_name text,
  p_timezone text,
  p_state_code char(2),
  p_settings jsonb,
  p_onboarding_steps text[]
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_org uuid;
  v_branch uuid;
  v_bad_steps text;
begin
  if v_user is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if p_slug !~ '^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$' then
    raise exception 'ORG_SLUG_INVALID: %', p_slug;
  end if;
  if exists (select 1 from public.organizations where slug = p_slug) then
    raise exception 'ORG_SLUG_TAKEN: %', p_slug;
  end if;
  perform app.org_check_settings(p_settings);
  select string_agg(s, ', ') into v_bad_steps
  from unnest(coalesce(p_onboarding_steps, '{}')) s where not (s = any (app.org_onboarding_step_keys()));
  if v_bad_steps is not null then
    raise exception 'ORG_ONBOARDING_STEP_UNKNOWN: %', v_bad_steps;
  end if;
  begin
    v_org := public.create_organization(
      p_display_name, p_slug, coalesce(p_plan_code, 'starter'), coalesce(p_business_type, 'retail'),
      coalesce(p_category_keys, '{}'), p_legal_name, coalesce(p_timezone, 'Asia/Kolkata'), p_state_code);
  exception when unique_violation then
    raise exception 'ORG_SLUG_TAKEN: %', p_slug;
  end;
  select id into v_branch from public.branches where organization_id = v_org and is_default;
  insert into public.organization_settings (
    organization_id, document_series, fiscal, tax, locale, payment_terms, delivery, templates, notification_prefs, created_by, updated_by)
  values (
    v_org, p_settings -> 'document_series', p_settings -> 'fiscal', p_settings -> 'tax', p_settings -> 'locale',
    p_settings -> 'payment_terms', p_settings -> 'delivery', p_settings -> 'templates', p_settings -> 'notification_prefs', v_user, v_user);
  insert into public.organization_onboarding_steps (organization_id, step_key, created_by, updated_by)
  select v_org, s, v_user, v_user from unnest(coalesce(p_onboarding_steps, '{}')) as s;
  return jsonb_build_object(
    'organization', (select to_jsonb(o) from public.organizations o where o.id = v_org),
    'branch', (select to_jsonb(b) from public.branches b where b.id = v_branch));
end $$;

-- -----------------------------------------------------------------------------
-- Settings and onboarding
-- -----------------------------------------------------------------------------
-- Replaces one section under optimistic concurrency. A missing row counts as version 0 and is
-- seeded from p_defaults (organizations created before this module shipped). Tax, fiscal and
-- locale values are written through to the organization row so other modules read one truth.
create or replace function public.org_update_settings(
  p_org uuid,
  p_section text,
  p_value jsonb,
  p_expected_version integer,
  p_defaults jsonb default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid;
  v_row public.organization_settings%rowtype;
  v_seed jsonb;
begin
  v_user := app.org_require_permission(p_org, 'organization.manage');
  if p_section not in ('document_series', 'fiscal', 'tax', 'locale', 'payment_terms', 'delivery', 'templates', 'notification_prefs') then
    raise exception 'ORG_SETTINGS_SECTION_UNKNOWN: %', p_section;
  end if;
  if p_value is null or jsonb_typeof(p_value) <> 'object' then
    raise exception 'VALIDATION_FAILED: section value must be an object';
  end if;
  select * into v_row from public.organization_settings where organization_id = p_org for update;
  if not found then
    if p_defaults is null then
      raise exception 'NOT_FOUND: organization_settings';
    end if;
    if coalesce(p_expected_version, 0) <> 0 then
      raise exception 'CONFLICT: settings version 0 does not match expected %', p_expected_version;
    end if;
    v_seed := p_defaults || jsonb_build_object(p_section, p_value);
    perform app.org_check_settings(v_seed);
    insert into public.organization_settings (
      organization_id, document_series, fiscal, tax, locale, payment_terms, delivery, templates, notification_prefs, created_by, updated_by)
    values (
      p_org, v_seed -> 'document_series', v_seed -> 'fiscal', v_seed -> 'tax', v_seed -> 'locale',
      v_seed -> 'payment_terms', v_seed -> 'delivery', v_seed -> 'templates', v_seed -> 'notification_prefs', v_user, v_user);
  else
    if v_row.version <> p_expected_version then
      raise exception 'CONFLICT: settings version % does not match expected %', v_row.version, p_expected_version;
    end if;
    execute format('update public.organization_settings set %I = $1, updated_by = $2 where organization_id = $3', p_section)
      using p_value, v_user, p_org;
  end if;
  if p_section = 'tax' then
    update public.organizations
    set gstin = nullif(p_value ->> 'gstin', ''), pan = nullif(p_value ->> 'pan', ''),
        state_code = nullif(p_value ->> 'stateCode', ''), updated_by = v_user
    where id = p_org;
  elsif p_section = 'fiscal' then
    update public.organizations set fiscal_year_start_month = (p_value ->> 'startMonth')::int, updated_by = v_user where id = p_org;
  elsif p_section = 'locale' then
    update public.organizations
    set currency = p_value ->> 'currency', locale = p_value ->> 'locale', timezone = p_value ->> 'timezone', updated_by = v_user
    where id = p_org;
  end if;
  select * into v_row from public.organization_settings where organization_id = p_org;
  return to_jsonb(v_row);
end $$;

create or replace function public.org_mark_sample_data_loaded(p_org uuid, p_at timestamptz, p_defaults jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_row public.organization_settings%rowtype;
begin
  v_user := app.org_require_permission(p_org, 'organization.manage');
  select * into v_row from public.organization_settings where organization_id = p_org for update;
  if not found then
    perform app.org_check_settings(p_defaults);
    insert into public.organization_settings (
      organization_id, document_series, fiscal, tax, locale, payment_terms, delivery, templates, notification_prefs, created_by, updated_by)
    values (
      p_org, p_defaults -> 'document_series', p_defaults -> 'fiscal', p_defaults -> 'tax', p_defaults -> 'locale',
      p_defaults -> 'payment_terms', p_defaults -> 'delivery', p_defaults -> 'templates', p_defaults -> 'notification_prefs', v_user, v_user)
    returning * into v_row;
  end if;
  if v_row.sample_data_loaded_at is not null then
    raise exception 'ORG_SAMPLE_DATA_ALREADY_LOADED: %', app.org_iso(v_row.sample_data_loaded_at);
  end if;
  update public.organization_settings set sample_data_loaded_at = coalesce(p_at, now()), updated_by = v_user
  where organization_id = p_org returning * into v_row;
  return to_jsonb(v_row);
end $$;

-- Upserts the step; when every required step is done an onboarding organization becomes active.
-- The step catalogue, the required list and the completion time are the server's: the caller only
-- names a known step and attaches its data.
drop function if exists public.org_complete_onboarding_step(uuid, text, jsonb, timestamptz, text[]);
create or replace function public.org_complete_onboarding_step(p_org uuid, p_step text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_status text; v_activated boolean := false;
begin
  v_user := app.org_require_permission(p_org, 'organization.manage');
  if p_step is null or not (p_step = any (app.org_onboarding_step_keys())) then
    raise exception 'ORG_ONBOARDING_STEP_UNKNOWN: %', coalesce(p_step, '<null>');
  end if;
  if p_data is not null and jsonb_typeof(p_data) <> 'object' then
    raise exception 'VALIDATION_FAILED: step data must be an object';
  end if;
  insert into public.organization_onboarding_steps (organization_id, step_key, completed_at, data, created_by, updated_by)
  values (p_org, p_step, now(), coalesce(p_data, '{}'), v_user, v_user)
  on conflict (organization_id, step_key) do update
    set completed_at = coalesce(public.organization_onboarding_steps.completed_at, excluded.completed_at),
        data = excluded.data, updated_by = v_user;
  select status into v_status from public.organizations where id = p_org for update;
  if v_status = 'onboarding' and not exists (
    select 1 from unnest(app.org_required_onboarding_steps()) r
    where not exists (
      select 1 from public.organization_onboarding_steps s
      where s.organization_id = p_org and s.step_key = r and s.completed_at is not null)) then
    update public.organizations set status = 'active', updated_by = v_user where id = p_org;
    v_activated := true;
  end if;
  return jsonb_build_object(
    'steps', coalesce((
      select jsonb_agg(jsonb_build_object('step_key', step_key, 'completed_at', completed_at, 'data', data) order by created_at)
      from public.organization_onboarding_steps where organization_id = p_org), '[]'::jsonb),
    'activated', v_activated);
end $$;

-- -----------------------------------------------------------------------------
-- Branches
-- -----------------------------------------------------------------------------
create or replace function public.org_create_branch(
  p_id uuid,
  p_org uuid,
  p_name text,
  p_code text,
  p_address jsonb,
  p_latitude double precision,
  p_longitude double precision,
  p_phone text,
  p_email text,
  p_opening_hours jsonb,
  p_gstin text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_id uuid;
begin
  v_user := app.org_require_permission(p_org, 'organization.manage');
  if exists (select 1 from public.branches where organization_id = p_org and code = upper(p_code)) then
    raise exception 'ORG_BRANCH_CODE_TAKEN: %', upper(p_code);
  end if;
  begin
    insert into public.branches (
      id, organization_id, name, code, is_default, address, latitude, longitude, phone, email, opening_hours, gstin, created_by, updated_by)
    values (
      coalesce(p_id, gen_random_uuid()), p_org, p_name, upper(p_code), false, coalesce(p_address, '{}'), p_latitude, p_longitude,
      p_phone, p_email, coalesce(p_opening_hours, '{}'), p_gstin, v_user, v_user)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'ORG_BRANCH_CODE_TAKEN: %', upper(p_code);
  end;
  perform app.append_event('BranchCreated', 1, p_org, v_user,
    jsonb_build_object('organizationId', p_org, 'branchId', v_id, 'name', p_name, 'isDefault', false));
  return (select to_jsonb(b) from public.branches b where b.id = v_id);
end $$;

-- -----------------------------------------------------------------------------
-- Team
-- -----------------------------------------------------------------------------
-- The accept token is always generated here (never taken from the caller, so a team manager cannot
-- plant a guessable one). Core functions only: two strong-random uuids hashed, 48 hex characters,
-- so the function does not depend on where pgcrypto is installed.
drop function if exists public.org_invite_member(uuid, uuid, text, text, uuid, uuid[], text, timestamptz);
create or replace function public.org_invite_member(
  p_id uuid,
  p_org uuid,
  p_email text,
  p_phone text,
  p_role_id uuid,
  p_branch_ids uuid[],
  p_expires_at timestamptz
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid; v_role public.roles%rowtype; v_invite public.organization_invites%rowtype;
  v_token text := left(encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'hex'), 48);
begin
  v_user := app.org_require_permission(p_org, 'team.manage');
  if p_email is null and p_phone is null then
    raise exception 'ORG_INVITE_CONTACT_REQUIRED: email or phone';
  end if;
  select * into v_role from public.roles where id = p_role_id and (organization_id is null or organization_id = p_org);
  if not found then
    raise exception 'ORG_ROLE_NOT_FOUND: %', p_role_id;
  end if;
  if v_role.is_system and v_role.key = 'owner' and not app.has_permission(p_org, '*') then
    raise exception 'FORBIDDEN: only an owner can assign the owner role' using errcode = '42501';
  end if;
  if p_branch_ids is not null and exists (
    select 1 from unnest(p_branch_ids) b
    where not exists (select 1 from public.branches where id = b and organization_id = p_org and deleted_at is null)) then
    raise exception 'ORG_BRANCH_NOT_FOUND: branch outside the organization';
  end if;
  if exists (
    select 1 from public.organization_invites i
    where i.organization_id = p_org and i.status = 'pending' and i.expires_at >= now()
      -- citext vs text compares case-sensitively, so cast the parameter
      and ((p_email is not null and i.email = p_email::citext) or (p_phone is not null and i.phone = p_phone))) then
    raise exception 'ORG_INVITE_ALREADY_PENDING: %', coalesce(p_email, p_phone);
  end if;
  insert into public.organization_invites (id, organization_id, email, phone, role_id, branch_ids, token, expires_at, invited_by, created_by, updated_by)
  values (coalesce(p_id, gen_random_uuid()), p_org, p_email, p_phone, p_role_id, p_branch_ids,
          v_token, coalesce(p_expires_at, now() + interval '7 days'), v_user, v_user, v_user)
  returning * into v_invite;
  perform app.append_event('MemberInvited', 1, p_org, v_user, jsonb_build_object(
    'organizationId', p_org, 'inviteId', v_invite.id, 'email', v_invite.email::text, 'phone', v_invite.phone,
    'roleKey', v_role.key, 'branchIds', case when v_invite.branch_ids is null then 'null'::jsonb else to_jsonb(v_invite.branch_ids) end,
    'invitedBy', v_user, 'expiresAt', app.org_iso(v_invite.expires_at), 'token', v_invite.token));
  return to_jsonb(v_invite);
end $$;

create or replace function public.org_change_member_role(p_org uuid, p_member_id uuid, p_role_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_member public.organization_members%rowtype; v_role public.roles%rowtype; v_owner_role uuid;
begin
  v_user := app.org_require_permission(p_org, 'team.manage');
  select * into v_member from public.organization_members where id = p_member_id and organization_id = p_org for update;
  if not found then
    raise exception 'ORG_MEMBER_NOT_FOUND: %', p_member_id;
  end if;
  select * into v_role from public.roles where id = p_role_id and (organization_id is null or organization_id = p_org);
  if not found then
    raise exception 'ORG_ROLE_NOT_FOUND: %', p_role_id;
  end if;
  select id into v_owner_role from public.roles where organization_id is null and key = 'owner';
  if v_role.id = v_owner_role and not app.has_permission(p_org, '*') then
    raise exception 'FORBIDDEN: only an owner can assign the owner role' using errcode = '42501';
  end if;
  if v_member.role_id = v_owner_role and v_role.id <> v_owner_role and v_member.status = 'active'
     and (select count(*) from public.organization_members where organization_id = p_org and status = 'active' and role_id = v_owner_role) <= 1 then
    raise exception 'ORG_LAST_OWNER_REQUIRED: demote';
  end if;
  update public.organization_members set role_id = p_role_id, updated_by = v_user where id = p_member_id returning * into v_member;
  return to_jsonb(v_member);
end $$;

create or replace function public.org_remove_member(p_org uuid, p_member_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_member public.organization_members%rowtype; v_owner_role uuid;
begin
  v_user := app.org_require_permission(p_org, 'team.manage');
  select * into v_member from public.organization_members where id = p_member_id and organization_id = p_org for update;
  if not found then
    raise exception 'ORG_MEMBER_NOT_FOUND: %', p_member_id;
  end if;
  if v_member.user_id = (select owner_user_id from public.organizations where id = p_org) then
    raise exception 'ORG_OWNER_CANNOT_BE_REMOVED: owner of record';
  end if;
  select id into v_owner_role from public.roles where organization_id is null and key = 'owner';
  if v_member.role_id = v_owner_role and v_member.status = 'active'
     and (select count(*) from public.organization_members where organization_id = p_org and status = 'active' and role_id = v_owner_role) <= 1 then
    raise exception 'ORG_LAST_OWNER_REQUIRED: remove';
  end if;
  delete from public.organization_members where id = p_member_id;
  perform app.append_event('MemberRemoved', 1, p_org, v_user, jsonb_build_object('organizationId', p_org, 'userId', v_member.user_id));
end $$;

-- -----------------------------------------------------------------------------
-- Custom roles
-- -----------------------------------------------------------------------------
create or replace function public.org_create_custom_role(
  p_id uuid, p_org uuid, p_key text, p_name text, p_description text, p_permissions text[]
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_role public.roles%rowtype; v_permissions text[];
begin
  v_user := app.org_require_permission(p_org, 'team.manage');
  if p_key !~ '^[a-z][a-z0-9_]{1,39}$' then
    raise exception 'VALIDATION_FAILED: key must be 2-40 lowercase letters, digits or underscores';
  end if;
  if exists (select 1 from public.roles where organization_id is null and key = p_key) then
    raise exception 'ORG_ROLE_KEY_TAKEN: %', p_key;
  end if;
  v_permissions := app.org_check_permissions(p_org, p_permissions);
  begin
    insert into public.roles (id, organization_id, key, name, description, is_system, permissions, created_by, updated_by)
    values (coalesce(p_id, gen_random_uuid()), p_org, p_key, p_name, p_description, false, v_permissions, v_user, v_user)
    returning * into v_role;
  exception when unique_violation then
    raise exception 'ORG_ROLE_KEY_TAKEN: %', p_key;
  end;
  return to_jsonb(v_role);
end $$;

create or replace function public.org_update_custom_role(
  p_org uuid, p_role_id uuid, p_name text, p_description text, p_permissions text[], p_expected_version integer
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_role public.roles%rowtype; v_permissions text[];
begin
  v_user := app.org_require_permission(p_org, 'team.manage');
  select * into v_role from public.roles where id = p_role_id for update;
  if not found or v_role.organization_id is distinct from p_org then
    if found and v_role.is_system then
      raise exception 'ORG_SYSTEM_ROLE_IMMUTABLE: %', v_role.key;
    end if;
    raise exception 'ORG_ROLE_NOT_FOUND: %', p_role_id;
  end if;
  if v_role.version <> p_expected_version then
    raise exception 'CONFLICT: role version % does not match expected %', v_role.version, p_expected_version;
  end if;
  v_permissions := app.org_check_permissions(p_org, coalesce(p_permissions, v_role.permissions));
  update public.roles
  set name = coalesce(p_name, name), description = p_description, permissions = v_permissions, updated_by = v_user
  where id = p_role_id returning * into v_role;
  return to_jsonb(v_role);
end $$;

create or replace function public.org_delete_custom_role(p_org uuid, p_role_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_role public.roles%rowtype;
begin
  perform app.org_require_permission(p_org, 'team.manage');
  select * into v_role from public.roles where id = p_role_id for update;
  if found and v_role.is_system then
    raise exception 'ORG_SYSTEM_ROLE_IMMUTABLE: %', v_role.key;
  end if;
  if not found or v_role.organization_id is distinct from p_org then
    raise exception 'ORG_ROLE_NOT_FOUND: %', p_role_id;
  end if;
  if exists (select 1 from public.organization_members where role_id = p_role_id)
     or exists (select 1 from public.organization_invites where role_id = p_role_id and status = 'pending') then
    raise exception 'ORG_ROLE_IN_USE: %', v_role.key;
  end if;
  delete from public.roles where id = p_role_id;
end $$;

-- -----------------------------------------------------------------------------
-- Verification and closure requests
-- -----------------------------------------------------------------------------
create or replace function public.org_request_verification(p_id uuid, p_org uuid, p_file_ids uuid[], p_notes text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_req public.verification_requests%rowtype;
begin
  v_user := app.org_require_permission(p_org, 'organization.manage');
  if p_file_ids is null or cardinality(p_file_ids) = 0 then
    raise exception 'ORG_VERIFICATION_DOCUMENTS_REQUIRED: upload at least one document';
  end if;
  if (select verified_at from public.organizations where id = p_org) is not null then
    raise exception 'ORG_ALREADY_VERIFIED: %', p_org;
  end if;
  if exists (select 1 from public.verification_requests where organization_id = p_org and status = 'pending') then
    raise exception 'ORG_VERIFICATION_PENDING: %', p_org;
  end if;
  begin
    insert into public.verification_requests (id, organization_id, document_file_ids, notes, requested_by, created_by, updated_by)
    values (coalesce(p_id, gen_random_uuid()), p_org, (select array_agg(distinct f) from unnest(p_file_ids) f), p_notes, v_user, v_user, v_user)
    returning * into v_req;
  exception when unique_violation then
    raise exception 'ORG_VERIFICATION_PENDING: %', p_org;
  end;
  perform app.append_event('VerificationRequested', 1, p_org, v_user,
    jsonb_build_object('organizationId', p_org, 'requestId', v_req.id, 'requestedAt', app.org_iso(v_req.created_at)));
  return to_jsonb(v_req);
end $$;

create or replace function public.org_request_closure(p_id uuid, p_org uuid, p_scheduled_for timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_status text; v_req public.organization_closure_requests%rowtype;
begin
  v_user := app.org_require_permission(p_org, 'organization.close');
  select status into v_status from public.organizations where id = p_org for update;
  if v_status = 'closed' then
    raise exception 'ORG_CLOSED: %', p_org;
  end if;
  if exists (select 1 from public.organization_closure_requests where organization_id = p_org and status = 'pending') then
    raise exception 'ORG_CLOSURE_ALREADY_REQUESTED: %', p_org;
  end if;
  insert into public.organization_closure_requests (id, organization_id, requested_by, scheduled_for, created_by, updated_by)
  values (coalesce(p_id, gen_random_uuid()), p_org, v_user, coalesce(p_scheduled_for, now() + interval '30 days'), v_user, v_user)
  returning * into v_req;
  update public.organizations set closure_requested_at = v_req.created_at, updated_by = v_user where id = p_org;
  return to_jsonb(v_req);
end $$;

create or replace function public.org_cancel_closure(p_org uuid, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_req public.organization_closure_requests%rowtype;
begin
  v_user := app.org_require_permission(p_org, 'organization.close');
  select * into v_req from public.organization_closure_requests
  where id = p_request_id and organization_id = p_org and status = 'pending' for update;
  if not found then
    raise exception 'ORG_CLOSURE_NOT_FOUND: %', p_request_id;
  end if;
  update public.organization_closure_requests set status = 'cancelled', updated_by = v_user where id = p_request_id returning * into v_req;
  update public.organizations set closure_requested_at = null, updated_by = v_user where id = p_org;
  return to_jsonb(v_req);
end $$;

-- The export finished: attach it and close the organization. The export worker calls this with the
-- service role (no uid); a signed-in caller must be a platform admin. An anonymous caller has no uid
-- either, so the anon role is refused by name (second line of defence behind the revoked EXECUTE).
create or replace function public.org_complete_closure(p_request_id uuid, p_export_file_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_req public.organization_closure_requests%rowtype;
begin
  if coalesce(auth.role(), '') = 'anon' or (auth.uid() is not null and not app.is_platform_admin()) then
    raise exception 'FORBIDDEN: platform admin required' using errcode = '42501';
  end if;
  select * into v_req from public.organization_closure_requests where id = p_request_id for update;
  if not found then
    raise exception 'ORG_CLOSURE_NOT_FOUND: %', p_request_id;
  end if;
  if v_req.status <> 'pending' then
    raise exception 'INVALID_STATE_TRANSITION: closure request is %', v_req.status;
  end if;
  update public.organization_closure_requests
  set status = 'completed', export_file_id = p_export_file_id, completed_at = now()
  where id = p_request_id returning * into v_req;
  update public.organizations set status = 'closed' where id = v_req.organization_id and status <> 'closed';
  return to_jsonb(v_req);
end $$;

-- -----------------------------------------------------------------------------
-- Worker side (service role): decisions other contexts made, persisted by the consumed-event
-- handlers. `organizations.markVerified` / `applyVerificationDecision` call org_set_verified (the
-- first stamp wins, so redelivery is harmless); `organizations.syncPlanCode` calls org_set_plan_code.
-- Profile saves through PostgREST never touch these columns (org_protect_columns).
-- -----------------------------------------------------------------------------
create or replace function public.org_set_verified(p_org uuid, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.organizations%rowtype;
begin
  update public.organizations set verified_at = coalesce(verified_at, p_at, now())
  where id = p_org and deleted_at is null returning * into v_row;
  if not found then
    raise exception 'ORG_NOT_FOUND: %', p_org;
  end if;
  return to_jsonb(v_row);
end $$;

create or replace function public.org_set_plan_code(p_org uuid, p_plan_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row public.organizations%rowtype;
begin
  if p_plan_code is null or length(trim(p_plan_code)) = 0 then
    raise exception 'VALIDATION_FAILED: plan code is required';
  end if;
  update public.organizations set plan_code = p_plan_code
  where id = p_org and deleted_at is null returning * into v_row;
  if not found then
    raise exception 'ORG_NOT_FOUND: %', p_org;
  end if;
  return to_jsonb(v_row);
end $$;

-- -----------------------------------------------------------------------------
-- Grants. Supabase's default privileges grant EXECUTE on every new public function, and every
-- privilege on every new table, to anon, authenticated and service_role directly (not through
-- PUBLIC). So every function and table of this migration is revoked from all of them by name and
-- granted back to exactly its callers; supabase/tests/organizations.sql checks the matrix.
-- -----------------------------------------------------------------------------
revoke all on function
  public.org_slug_available(text),
  public.org_public_profile(text),
  public.org_create_organization(text, text, text, text, text[], text, text, char, jsonb, text[]),
  public.org_update_settings(uuid, text, jsonb, integer, jsonb),
  public.org_mark_sample_data_loaded(uuid, timestamptz, jsonb),
  public.org_complete_onboarding_step(uuid, text, jsonb),
  public.org_create_branch(uuid, uuid, text, text, jsonb, double precision, double precision, text, text, jsonb, text),
  public.org_invite_member(uuid, uuid, text, text, uuid, uuid[], timestamptz),
  public.org_change_member_role(uuid, uuid, uuid),
  public.org_remove_member(uuid, uuid),
  public.org_create_custom_role(uuid, uuid, text, text, text, text[]),
  public.org_update_custom_role(uuid, uuid, text, text, text[], integer),
  public.org_delete_custom_role(uuid, uuid),
  public.org_request_verification(uuid, uuid, uuid[], text),
  public.org_request_closure(uuid, uuid, timestamptz),
  public.org_cancel_closure(uuid, uuid),
  public.org_complete_closure(uuid, uuid),
  public.org_set_verified(uuid, timestamptz),
  public.org_set_plan_code(uuid, text)
from public, anon, authenticated, service_role;

-- Visitors (sign-up slug check, marketplace storefront): a boolean and the public profile subset.
grant execute on function public.org_slug_available(text), public.org_public_profile(text)
to anon, authenticated, service_role;

-- Members: each function requires a signed-in user and checks the permission inside
-- (app.org_require_permission), so the service role (no user) has no use for them.
grant execute on function
  public.org_create_organization(text, text, text, text, text[], text, text, char, jsonb, text[]),
  public.org_update_settings(uuid, text, jsonb, integer, jsonb),
  public.org_mark_sample_data_loaded(uuid, timestamptz, jsonb),
  public.org_complete_onboarding_step(uuid, text, jsonb),
  public.org_create_branch(uuid, uuid, text, text, jsonb, double precision, double precision, text, text, jsonb, text),
  public.org_invite_member(uuid, uuid, text, text, uuid, uuid[], timestamptz),
  public.org_change_member_role(uuid, uuid, uuid),
  public.org_remove_member(uuid, uuid),
  public.org_create_custom_role(uuid, uuid, text, text, text, text[]),
  public.org_update_custom_role(uuid, uuid, text, text, text[], integer),
  public.org_delete_custom_role(uuid, uuid),
  public.org_request_verification(uuid, uuid, uuid[], text),
  public.org_request_closure(uuid, uuid, timestamptz),
  public.org_cancel_closure(uuid, uuid)
to authenticated;

-- The export worker (service role) or a platform admin on their own session (checked inside).
grant execute on function public.org_complete_closure(uuid, uuid) to authenticated, service_role;

-- Consumed-event setters: only the worker (service role) persists other contexts' decisions.
grant execute on function public.org_set_verified(uuid, timestamptz), public.org_set_plan_code(uuid, text) to service_role;

-- Helpers run only inside the definer functions above (as their owner) or as trigger functions,
-- which need no EXECUTE grant. The two write guards are the exception: the invoker-rights triggers
-- call them as `authenticated`.
revoke all on function
  app.org_protect_columns(), app.org_members_guard(), app.org_roles_guard(), app.org_iso(timestamptz),
  app.org_require_permission(uuid, text), app.org_check_settings(jsonb), app.org_check_permissions(uuid, text[]),
  app.org_onboarding_step_keys(), app.org_required_onboarding_steps(),
  app.org_guard_member_write(text, public.organization_members, public.organization_members),
  app.org_guard_role_write(text, public.roles, public.roles)
from public, anon, authenticated, service_role;
grant execute on function
  app.org_guard_member_write(text, public.organization_members, public.organization_members),
  app.org_guard_role_write(text, public.roles, public.roles)
to authenticated;

-- Tables: nothing here is public (visitors read org_public_profile). Members keep exactly the
-- operations their RLS policies allow: select, insert and update; nobody deletes through the API.
revoke all on public.organization_settings, public.organization_onboarding_steps,
  public.organization_closure_requests, public.verification_requests
from anon, authenticated;
grant select, insert, update on public.organization_settings, public.organization_onboarding_steps,
  public.organization_closure_requests, public.verification_requests
to authenticated;
