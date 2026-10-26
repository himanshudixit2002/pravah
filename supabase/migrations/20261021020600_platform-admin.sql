-- =============================================================================
-- platform-admin: the platform owner's console. Global settings, the category taxonomy,
-- moderation cases, risk signals and blocklists (anti-fraud), "view as" impersonation tokens,
-- scheduled-job runs and the admin action log, plus the SQL functions behind every admin write.
-- Platform-wide data: platform admins (app.is_platform_admin()) and the service role only, apart
-- from the public taxonomy, public settings and users' own reports.
-- Every admin write records an audit entry (app.audit_append) and a platform_admin_actions row in
-- the same transaction; for the sensitive events of ADR-0122 the entry carries the event id so the
-- audit.on<Event> handler collapses into it (ADR-0128). See docs/modules/platform-admin.md.
-- Convention: functions raise 'CODE: message'; the TypeScript adapters map CODE to domain errors.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Membership helpers: members of suspended, closed or deleted organizations lose access.
-- Same signatures as the foundation (create or replace keeps the grants); platform admins keep
-- access through the `or app.is_platform_admin()` arm of every policy.
-- -----------------------------------------------------------------------------
create or replace function app.is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.organization_members m
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = p_org and m.user_id = auth.uid() and m.status = 'active'
      and o.status in ('active', 'onboarding') and o.deleted_at is null
  )
$$;

create or replace function app.has_permission(p_org uuid, p_permission text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.organization_members m
    join public.roles r on r.id = m.role_id
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = p_org
      and m.user_id = auth.uid()
      and m.status = 'active'
      and o.status in ('active', 'onboarding') and o.deleted_at is null
      and ('*' = any (r.permissions) or p_permission = any (r.permissions))
  )
$$;

create or replace function app.has_branch_access(p_org uuid, p_branch uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.organization_members m
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = p_org and m.user_id = auth.uid() and m.status = 'active'
      and o.status in ('active', 'onboarding') and o.deleted_at is null
      and (m.branch_ids is null or p_branch is null or p_branch = any (m.branch_ids))
  )
$$;

create or replace function app.member_organization_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select m.organization_id
  from public.organization_members m
  join public.organizations o on o.id = m.organization_id
  where m.user_id = auth.uid() and m.status = 'active'
    and o.status in ('active', 'onboarding') and o.deleted_at is null
$$;

-- -----------------------------------------------------------------------------
-- Small helpers
-- -----------------------------------------------------------------------------
create or replace function app.admin_iso(p_at timestamptz) returns text
language sql immutable as $$
  select to_char(p_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

-- The signed-in platform admin, or an error: every admin console function starts here.
create or replace function app.admin_require_platform_admin() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null or auth.role() is distinct from 'authenticated' then
    raise exception 'UNAUTHENTICATED: sign in as a platform admin' using errcode = '28000';
  end if;
  if not app.is_platform_admin() then
    raise exception 'FORBIDDEN: platform admin only' using errcode = '42501';
  end if;
  return v_user;
end $$;

create or replace function app.admin_require_reason(p_reason text, p_field text default 'reason') returns text
language plpgsql immutable as $$
declare v text := btrim(coalesce(p_reason, ''));
begin
  if length(v) < 3 then
    raise exception 'ADMIN_REASON_REQUIRED: % needs at least 3 characters', p_field;
  end if;
  if length(v) > 500 then
    raise exception 'VALIDATION_FAILED: % is at most 500 characters', p_field;
  end if;
  return v;
end $$;

-- Mirrors normalizeBlocklistValue in TypeScript (kernel Phone / Email rules, Postgres inet text,
-- canonical uuid). Null means "not a valid value of this kind".
create or replace function app.admin_normalize_blocklist_value(p_kind text, p_value text) returns text
language plpgsql immutable as $$
declare
  v text := btrim(coalesce(p_value, ''));
  v_national text;
begin
  if v = '' then
    return null;
  end if;
  if p_kind = 'phone' then
    v := regexp_replace(v, '[\s\-().]', '', 'g');
    if left(v, 2) = '00' then
      v := '+' || substr(v, 3);
    end if;
    if left(v, 1) <> '+' then
      v_national := regexp_replace(v, '^0+', '');
      if left(v_national, 2) = '91' and length(v_national) = 12 then
        v_national := substr(v_national, 3);
      end if;
      return case when v_national ~ '^[6-9][0-9]{9}$' then '+91' || v_national end;
    end if;
    if v !~ '^\+[1-9][0-9]{6,14}$' then
      return null;
    end if;
    if left(v, 3) = '+91' and substr(v, 4) !~ '^[6-9][0-9]{9}$' then
      return null;
    end if;
    return v;
  elsif p_kind = 'email' then
    v := lower(v);
    return case when length(v) <= 254 and v ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then v end;
  elsif p_kind = 'device' then
    return case when length(v) <= 200 then v end;
  elsif p_kind = 'ip' then
    if v ~ '[/%\s]' then
      return null;
    end if;
    begin
      return host(v::inet);
    exception when others then
      return null;
    end;
  elsif p_kind = 'user' then
    begin
      return v::uuid::text;
    exception when others then
      return null;
    end;
  end if;
  return null;
end $$;

-- "View as" tokens are stored as their SHA-256 (same hex as WebCryptoTokenHasher).
create or replace function app.admin_token_hash(p_token text) returns text
language sql immutable as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
$$;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------

-- Global settings as key/value rows, each versioned for optimistic concurrency. The value shapes
-- are owned by the Zod schemas in contracts/settings.ts and re-checked by app.admin_check_setting.
create table public.platform_settings (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,63}$'),
  value jsonb not null,
  is_public boolean not null default false,
  description text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.platform_settings is 'Global platform settings (support contacts, trial length, fees, maintenance). Writes through admin_update_settings only.';
select app.add_standard_triggers('public.platform_settings');

-- The category taxonomy organizations and the catalog use (keys are stable identifiers).
create table public.platform_categories (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  parent_key text references public.platform_categories (key),
  name_en text not null check (length(btrim(name_en)) between 1 and 80),
  name_hi text not null check (length(btrim(name_hi)) between 1 and 80),
  icon text check (icon is null or icon ~ '^[a-z0-9-]{1,40}$'),
  sort_order integer not null default 0 check (sort_order >= 0),
  is_active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (parent_key is null or parent_key <> key)
);
comment on table public.platform_categories is 'Platform category taxonomy (ADR-0001 launch tree). Public read of active rows; writes through admin_upsert_category / admin_reorder_categories.';
-- explain: tree building and sibling reorders read children of one parent in display order
create index platform_categories_parent_idx on public.platform_categories (parent_key, sort_order, key);
select app.add_standard_triggers('public.platform_categories');

-- One report about one piece of content. Cases about the same subject are decided together.
create table public.moderation_cases (
  id uuid primary key default gen_random_uuid(),
  subject_type text not null check (subject_type in ('review', 'listing', 'product', 'business', 'campaign', 'announcement')),
  subject_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  reporter_user_id uuid references auth.users (id) on delete set null,
  reason text not null check (reason in ('spam', 'offensive', 'fraud', 'misleading', 'prohibited', 'privacy', 'other')),
  details text check (details is null or length(details) <= 2000),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  decision text check (decision is null or decision in ('hide', 'remove')),
  decision_note text check (decision_note is null or length(decision_note) <= 500),
  decided_by uuid references auth.users (id),
  decided_at timestamptz,
  version integer not null default 1,
  -- keyset key at millisecond precision (cursors round-trip through JavaScript Dates; ADR-0122 #9)
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check ((status = 'open') = (decided_at is null)),
  check (status = 'open' or decided_by is not null),
  check ((status = 'actioned') = (decision is not null)),
  check (subject_type <> 'business' or subject_id = organization_id),
  check (created_at = date_trunc('milliseconds', created_at))
);
comment on table public.moderation_cases is 'Reports of reviews, listings, campaigns and announcements; decided by platform admins (admin_decide_moderation).';
-- explain: the moderation queue by status, oldest first for open cases
create index moderation_cases_status_created_idx on public.moderation_cases (status, created_at, id);
-- explain: all reports about one subject (decided together, counted in the queue)
create index moderation_cases_subject_idx on public.moderation_cases (subject_type, subject_id) where status = 'open';
-- explain: "my reports" and the per-reporter hourly rate limit
create index moderation_cases_reporter_idx on public.moderation_cases (reporter_user_id, created_at desc);
create index moderation_cases_organization_idx on public.moderation_cases (organization_id, status);
-- explain: one open report per reporter and subject
create unique index moderation_cases_one_open_per_reporter_idx on public.moderation_cases (reporter_user_id, subject_type, subject_id) where status = 'open';
select app.add_standard_triggers('public.moderation_cases');

-- Suspicious activity other modules noticed (RiskSignalSink), waiting for platform triage.
create table public.risk_signals (
  id uuid primary key default gen_random_uuid(),
  -- null for platform-level signals (suspicious logins)
  organization_id uuid references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('claim', 'redemption', 'referral', 'login')),
  subject_type text not null check (subject_type ~ '^[a-z][a-z0-9_]{1,39}$'),
  subject_id text not null check (length(subject_id) between 1 and 200),
  customer_id uuid,
  score integer not null check (score between 0 and 100),
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  source text not null check (source ~ '^[a-z][a-z0-9_-]{1,39}$'),
  dedupe_key text check (dedupe_key is null or length(dedupe_key) between 1 and 200),
  status text not null default 'open' check (status in ('open', 'resolved', 'blocked')),
  resolution_note text check (resolution_note is null or length(resolution_note) <= 500),
  resolved_by uuid references auth.users (id),
  resolved_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  -- a signal can only name a customer of its own organization
  constraint risk_signals_customer_fk foreign key (customer_id, organization_id) references public.customers (id, organization_id),
  check ((status = 'open') = (resolved_at is null)),
  check (status = 'open' or resolved_by is not null),
  check (created_at = date_trunc('milliseconds', created_at))
);
comment on table public.risk_signals is 'Flagged claims, suspicious redemptions, referral abuse and logins for triage; written through admin_record_risk_signal (service role).';
-- explain: the triage queue, highest score first
create index risk_signals_triage_idx on public.risk_signals (status, score desc, created_at desc, id desc);
create index risk_signals_organization_idx on public.risk_signals (organization_id, created_at desc);
-- explain: CustomerMerged repoints by customer
create index risk_signals_customer_idx on public.risk_signals (customer_id) where customer_id is not null;
-- explain: the sink is idempotent per producing module and key
create unique index risk_signals_source_dedupe_idx on public.risk_signals (source, dedupe_key) where dedupe_key is not null;
select app.add_standard_triggers('public.risk_signals');

-- Anti-fraud blocklists (BlocklistLookup). Values are always stored normalised.
create table public.blocklist_entries (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('phone', 'email', 'device', 'ip', 'user')),
  value text not null check (length(value) between 1 and 320),
  reason text not null check (length(reason) between 3 and 500),
  added_by uuid references auth.users (id),
  -- null blocks forever
  expires_at timestamptz,
  risk_signal_id uuid references public.risk_signals (id) on delete set null,
  version integer not null default 1,
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (kind, value),
  check (value = app.admin_normalize_blocklist_value(kind, value)),
  check (created_at = date_trunc('milliseconds', created_at))
);
comment on table public.blocklist_entries is 'Blocked phones, emails, devices, IPs and users; matched by rewards and engagement through admin_blocklist_match.';
create index blocklist_entries_created_idx on public.blocklist_entries (created_at desc, id desc);
create index blocklist_entries_expiry_idx on public.blocklist_entries (expires_at) where expires_at is not null;
select app.add_standard_triggers('public.blocklist_entries');

-- "View as" tokens: the audit module owns impersonation_sessions; this table holds the hash of
-- the bearer token the web app keeps in an http-only cookie.
create table public.impersonation_tokens (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.impersonation_sessions (id),
  admin_user_id uuid not null references auth.users (id),
  target_user_id uuid not null references auth.users (id),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  consent_reference text not null check (length(consent_reference) between 1 and 200),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  ended_at timestamptz,
  ended_by uuid references auth.users (id),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (admin_user_id <> target_user_id),
  check (expires_at > created_at),
  check ((ended_at is null) = (ended_by is null))
);
comment on table public.impersonation_tokens is 'Hashes of "view as" bearer tokens (30-minute sessions in audit.impersonation_sessions).';
create index impersonation_tokens_admin_idx on public.impersonation_tokens (admin_user_id) where ended_at is null;
create index impersonation_tokens_organization_idx on public.impersonation_tokens (organization_id, created_at desc);
select app.add_standard_triggers('public.impersonation_tokens');

-- Runs of every scheduled job (RecordJobRun).
create table public.admin_jobs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name ~ '^[a-z][a-z0-9_.:-]{1,79}$'),
  started_at timestamptz not null default date_trunc('milliseconds', now()),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'ok', 'failed')),
  error text check (error is null or length(error) <= 4000),
  meta jsonb not null default '{}' check (jsonb_typeof(meta) = 'object'),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check ((status = 'running') = (finished_at is null)),
  check (finished_at is null or finished_at >= started_at),
  check (status <> 'failed' or error is not null),
  check (started_at = date_trunc('milliseconds', started_at))
);
comment on table public.admin_jobs is 'Scheduled job runs (name, start, finish, status, error); written by admin_record_job (service role).';
-- explain: job history per job name, newest first
create index admin_jobs_name_started_idx on public.admin_jobs (name, started_at desc);
create index admin_jobs_started_idx on public.admin_jobs (started_at desc, id desc);
create index admin_jobs_running_idx on public.admin_jobs (started_at) where status = 'running';
select app.add_standard_triggers('public.admin_jobs');

-- The console's fast admin audit view, written with every admin change. Append-only like
-- audit_entries: no updated_*/version (rows never change) and created_by = admin_user_id.
create table public.platform_admin_actions (
  id uuid primary key default gen_random_uuid(),
  -- no FK to auth.users: the log outlives deleted accounts
  admin_user_id uuid not null,
  action text not null check (action ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$' and length(action) <= 200),
  target_type text not null check (target_type ~ '^[a-z][a-z0-9_]*$'),
  target_id text not null check (length(target_id) between 1 and 200),
  organization_id uuid references public.organizations (id),
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  correlation_id text,
  audit_entry_id uuid references public.audit_entries (id),
  at timestamptz not null default date_trunc('milliseconds', now()),
  created_at timestamptz not null default now(),
  created_by uuid,
  check (at = date_trunc('milliseconds', at))
);
comment on table public.platform_admin_actions is 'Append-only log of admin actions (the audit module keeps the full immutable record).';
create index platform_admin_actions_at_idx on public.platform_admin_actions (at desc, id desc);
create index platform_admin_actions_admin_idx on public.platform_admin_actions (admin_user_id, at desc);
create index platform_admin_actions_organization_idx on public.platform_admin_actions (organization_id, at desc) where organization_id is not null;

create or replace function app.admin_actions_immutable() returns trigger
language plpgsql as $$
begin
  raise exception 'ADMIN_ACTIONS_IMMUTABLE: admin actions cannot be %', lower(tg_op);
end $$;
create trigger platform_admin_actions_immutable before update or delete on public.platform_admin_actions
  for each row execute function app.admin_actions_immutable();
create trigger platform_admin_actions_no_truncate before truncate on public.platform_admin_actions
  for each statement execute function app.admin_actions_immutable();

-- -----------------------------------------------------------------------------
-- Seed data: settings defaults (DEFAULT_GLOBAL_SETTINGS) and the ADR-0001 launch taxonomy
-- (LAUNCH_TAXONOMY); the TypeScript constants hold the same values.
-- -----------------------------------------------------------------------------
insert into public.platform_settings (key, value, is_public, description) values
  ('support_email', '"support@pravah.app"', true, 'Where customers and businesses write for help'),
  ('support_phone', 'null', true, 'Support phone in E.164, or null'),
  ('default_trial_days', '14', true, 'Default free-trial length offered at registration'),
  ('fees', '{"marketplaceCommissionBasisPoints":0,"paymentProcessingBasisPoints":200,"fixedFee":{"amount":"0","currency":"INR"}}', false, 'Platform fees in basis points plus a fixed fee in minor units'),
  ('maintenance', '{"enabled":false,"message":null}', true, 'Maintenance banner shown by the apps'),
  ('report_rate_limit_per_hour', '10', false, 'Content reports one user may file per hour');

insert into public.platform_categories (key, parent_key, name_en, name_hi, icon, sort_order) values
  ('retail', null, 'Retail', 'खुदरा', 'shopping-bag', 0),
  ('food_beverage', null, 'Food and beverage', 'खान-पान', 'utensils', 1),
  ('services', null, 'Services', 'सेवाएँ', 'briefcase', 2),
  ('grocery', 'retail', 'Grocery', 'किराना', 'shopping-basket', 0),
  ('fashion', 'retail', 'Fashion', 'फ़ैशन', 'shirt', 1),
  ('electronics', 'retail', 'Electronics', 'इलेक्ट्रॉनिक्स', 'smartphone', 2),
  ('pharmacy', 'retail', 'Pharmacy', 'दवा की दुकान', 'pill', 3),
  ('cafe', 'food_beverage', 'Café', 'कैफ़े', 'coffee', 0),
  ('restaurant', 'food_beverage', 'Restaurant', 'रेस्टोरेंट', 'chef-hat', 1),
  ('bakery', 'food_beverage', 'Bakery', 'बेकरी', 'croissant', 2),
  ('sweets', 'food_beverage', 'Sweets', 'मिठाई', 'candy', 3),
  ('salon_spa', 'services', 'Salon and spa', 'सैलून और स्पा', 'scissors', 0),
  ('repairs', 'services', 'Repairs', 'मरम्मत', 'wrench', 1),
  ('fitness', 'services', 'Fitness', 'फ़िटनेस', 'dumbbell', 2),
  ('education', 'services', 'Education', 'शिक्षा', 'graduation-cap', 3);

-- -----------------------------------------------------------------------------
-- Row Level Security and privileges. Writes go through the security-definer functions below
-- (which audit), so no write policy exists except users filing their own reports.
-- -----------------------------------------------------------------------------
alter table public.platform_settings enable row level security;
alter table public.platform_categories enable row level security;
alter table public.moderation_cases enable row level security;
alter table public.risk_signals enable row level security;
alter table public.blocklist_entries enable row level security;
alter table public.impersonation_tokens enable row level security;
alter table public.admin_jobs enable row level security;
alter table public.platform_admin_actions enable row level security;

create policy platform_settings_select_admins on public.platform_settings for select to authenticated
  using (app.is_platform_admin());
create policy platform_categories_select_public on public.platform_categories for select to anon, authenticated
  using (is_active or app.is_platform_admin());
create policy moderation_cases_select_admins_or_reporter on public.moderation_cases for select to authenticated
  using (app.is_platform_admin() or reporter_user_id = auth.uid());
create policy moderation_cases_insert_reporters on public.moderation_cases for insert to authenticated
  with check (
    reporter_user_id = auth.uid() and status = 'open' and decision is null and decision_note is null
    and decided_by is null and decided_at is null
  );
create policy risk_signals_select_admins on public.risk_signals for select to authenticated
  using (app.is_platform_admin());
create policy blocklist_entries_select_admins on public.blocklist_entries for select to authenticated
  using (app.is_platform_admin());
create policy impersonation_tokens_select_admins on public.impersonation_tokens for select to authenticated
  using (app.is_platform_admin());
create policy admin_jobs_select_admins on public.admin_jobs for select to authenticated
  using (app.is_platform_admin());
create policy platform_admin_actions_select_admins on public.platform_admin_actions for select to authenticated
  using (app.is_platform_admin());

-- Supabase's default privileges hand anon and authenticated every table privilege; RLS decides
-- rows, these grants decide operations: exactly what a policy exists for, nothing else.
revoke all on public.platform_settings, public.platform_categories, public.moderation_cases, public.risk_signals,
  public.blocklist_entries, public.impersonation_tokens, public.admin_jobs, public.platform_admin_actions
from anon, authenticated;
grant select on public.platform_categories to anon;
grant select on public.platform_settings, public.platform_categories, public.moderation_cases, public.risk_signals,
  public.blocklist_entries, public.impersonation_tokens, public.admin_jobs, public.platform_admin_actions
to authenticated;
grant insert on public.moderation_cases to authenticated;
-- the admin log is written only by the functions, for every role
revoke insert, update, delete, truncate on public.platform_admin_actions from service_role;

-- -----------------------------------------------------------------------------
-- Admin action log + audit entry in the caller's transaction
-- -----------------------------------------------------------------------------
create or replace function app.admin_record_action(
  p_admin uuid,
  p_action text,
  p_target_type text,
  p_target_id text,
  p_organization_id uuid,
  p_before jsonb,
  p_after jsonb,
  p_correlation_id text,
  p_event_id uuid default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_entry public.audit_entries;
  v_id uuid;
begin
  v_entry := app.audit_append(
    p_organization_id, p_admin, 'user', p_action, p_target_type, p_target_id, p_before, p_after,
    null, null, p_correlation_id, p_event_id, null);
  insert into public.platform_admin_actions (
    admin_user_id, action, target_type, target_id, organization_id, details, correlation_id, audit_entry_id, created_by)
  values (
    p_admin, p_action, p_target_type, p_target_id, p_organization_id,
    jsonb_build_object('before', p_before, 'after', p_after), p_correlation_id, v_entry.id, p_admin)
  returning id into v_id;
  return v_id;
end $$;

-- An admin action whose audit entry another function wrote (impersonation) or that is audited
-- through its own event elsewhere (plan overrides: SubscriptionChanged).
create or replace function app.admin_log_only(
  p_admin uuid,
  p_action text,
  p_target_type text,
  p_target_id text,
  p_organization_id uuid,
  p_after jsonb,
  p_correlation_id text,
  p_audit_entry_id uuid default null
) returns public.platform_admin_actions
language plpgsql security definer set search_path = public as $$
declare v_row public.platform_admin_actions;
begin
  insert into public.platform_admin_actions (
    admin_user_id, action, target_type, target_id, organization_id, details, correlation_id, audit_entry_id, created_by)
  values (
    p_admin, p_action, p_target_type, p_target_id, p_organization_id,
    jsonb_build_object('before', null, 'after', coalesce(p_after, '{}'::jsonb)), p_correlation_id, p_audit_entry_id, p_admin)
  returning * into v_row;
  return v_row;
end $$;

-- -----------------------------------------------------------------------------
-- Businesses
-- -----------------------------------------------------------------------------
create or replace function app.admin_business_json(o public.organizations) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'slug', o.slug, 'display_name', o.display_name, 'legal_name', o.legal_name,
    'status', o.status, 'plan_code', o.plan_code, 'business_type', o.business_type,
    'category_keys', to_jsonb(o.category_keys), 'gstin', o.gstin, 'verified_at', o.verified_at,
    'owner_user_id', o.owner_user_id, 'owner_name', p.display_name, 'owner_email', p.email::text,
    'owner_phone', p.phone,
    'member_count', (select count(*) from public.organization_members m where m.organization_id = o.id and m.status = 'active'),
    'created_at', o.created_at, 'updated_at', o.updated_at)
  from (select 1) as one
  left join public.user_profiles p on p.id = o.owner_user_id
$$;

create or replace function public.admin_search_businesses(
  p_query text default null,
  p_status text default null,
  p_plan_code text default null,
  p_verified boolean default null,
  p_business_type text default null,
  p_cursor_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 26
) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := nullif(btrim(coalesce(p_query, '')), '');
  v_like text;
begin
  perform app.admin_require_platform_admin();
  v_like := '%' || replace(replace(replace(coalesce(v_q, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query
    select app.admin_business_json(o)
    from public.organizations o
    where (v_q is null
           or o.display_name ilike v_like or o.legal_name ilike v_like or o.slug::text ilike v_like
           or o.id::text = lower(v_q) or upper(coalesce(o.gstin, '')) = upper(v_q))
      and (p_status is null or o.status = p_status)
      and (p_plan_code is null or o.plan_code = p_plan_code)
      and (p_verified is null or (o.verified_at is not null) = p_verified)
      and (p_business_type is null or o.business_type = p_business_type)
      -- organizations.created_at carries microseconds; compare at the millisecond precision cursors carry
      and (p_cursor_at is null or p_cursor_id is null
           or (date_trunc('milliseconds', o.created_at), o.id) < (p_cursor_at, p_cursor_id))
    order by date_trunc('milliseconds', o.created_at) desc, o.id desc
    limit least(greatest(coalesce(p_limit, 26), 1), 101);
end $$;

create or replace function public.admin_business_overview(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_org public.organizations;
begin
  perform app.admin_require_platform_admin();
  select * into v_org from public.organizations where id = p_org;
  if not found then
    return null;
  end if;
  return app.admin_business_json(v_org) || jsonb_build_object(
    'branch_count', (select count(*) from public.branches b where b.organization_id = p_org and b.is_active and b.deleted_at is null),
    'suspended_member_count', (select count(*) from public.organization_members m where m.organization_id = p_org and m.status = 'suspended'),
    'pending_verification_id', (select v.id from public.verification_requests v where v.organization_id = p_org and v.status = 'pending' limit 1),
    'open_moderation_cases', (select count(*) from public.moderation_cases c where c.organization_id = p_org and c.status = 'open'),
    'open_risk_signals', (select count(*) from public.risk_signals s where s.organization_id = p_org and s.status = 'open'),
    'closure_requested_at', v_org.closure_requested_at,
    'suspension_reason', case when v_org.status = 'suspended' then (
      select a.details -> 'after' ->> 'reason' from public.platform_admin_actions a
      where a.organization_id = p_org and a.action = 'organization.suspended'
      order by a.at desc, a.id desc limit 1) end);
end $$;

create or replace function public.admin_suspend_org(p_org uuid, p_reason text, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid;
  v_org public.organizations;
  v_reason text;
  v_payload jsonb;
  v_event uuid;
begin
  v_admin := app.admin_require_platform_admin();
  select * into v_org from public.organizations where id = p_org and deleted_at is null for update;
  if not found then
    raise exception 'ADMIN_BUSINESS_NOT_FOUND: %', p_org;
  end if;
  if v_org.status = 'closed' then
    raise exception 'ADMIN_BUSINESS_CLOSED: %', p_org;
  end if;
  if v_org.status <> 'active' then
    raise exception 'INVALID_STATE_TRANSITION: a % business cannot be suspended', v_org.status;
  end if;
  v_reason := app.admin_require_reason(p_reason);
  update public.organizations set status = 'suspended', updated_by = v_admin where id = p_org returning * into v_org;
  v_payload := jsonb_build_object('organizationId', p_org, 'reason', v_reason, 'suspendedBy', v_admin, 'suspendedAt', app.admin_iso(now()));
  v_event := app.append_event('OrganizationSuspended', 1, p_org, v_admin, v_payload, p_correlation_id);
  perform app.admin_record_action(v_admin, 'organization.suspended', 'organization', p_org::text, p_org,
    jsonb_build_object('status', 'active'), v_payload || jsonb_build_object('status', 'suspended'), p_correlation_id, v_event);
  return app.admin_business_json(v_org);
end $$;

create or replace function public.admin_reactivate_org(p_org uuid, p_reason text, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid;
  v_org public.organizations;
  v_reason text;
  v_payload jsonb;
  v_event uuid;
begin
  v_admin := app.admin_require_platform_admin();
  select * into v_org from public.organizations where id = p_org and deleted_at is null for update;
  if not found then
    raise exception 'ADMIN_BUSINESS_NOT_FOUND: %', p_org;
  end if;
  if v_org.status = 'closed' then
    raise exception 'ADMIN_BUSINESS_CLOSED: %', p_org;
  end if;
  if v_org.status <> 'suspended' then
    raise exception 'INVALID_STATE_TRANSITION: a % business cannot be reactivated', v_org.status;
  end if;
  v_reason := app.admin_require_reason(p_reason);
  update public.organizations set status = 'active', updated_by = v_admin where id = p_org returning * into v_org;
  v_payload := jsonb_build_object('organizationId', p_org, 'reactivatedBy', v_admin, 'reactivatedAt', app.admin_iso(now()));
  v_event := app.append_event('OrganizationReactivated', 1, p_org, v_admin, v_payload, p_correlation_id);
  perform app.admin_record_action(v_admin, 'organization.reactivated', 'organization', p_org::text, p_org,
    jsonb_build_object('status', 'suspended'), v_payload || jsonb_build_object('status', 'active', 'reason', v_reason), p_correlation_id, v_event);
  return app.admin_business_json(v_org);
end $$;

-- Changes made through another module's API (plan overrides via billing-plans) are audited by
-- that module's event; this only adds the admin log row. Allow-listed actions only.
create or replace function public.admin_log_action(
  p_action text,
  p_target_type text,
  p_target_id text,
  p_organization_id uuid,
  p_details jsonb,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid;
  v_row public.platform_admin_actions;
begin
  v_admin := app.admin_require_platform_admin();
  if p_action is null or p_action not in ('plan.overridden') then
    raise exception 'VALIDATION_FAILED: % is not logged through admin_log_action', p_action;
  end if;
  if p_details is not null and jsonb_typeof(p_details) <> 'object' then
    raise exception 'VALIDATION_FAILED: details must be an object';
  end if;
  v_row := app.admin_log_only(v_admin, p_action, p_target_type, p_target_id, p_organization_id, p_details, p_correlation_id, null);
  return to_jsonb(v_row);
end $$;

-- -----------------------------------------------------------------------------
-- Verification queue (rows owned by organizations; platform admins decide them)
-- -----------------------------------------------------------------------------
create or replace function public.admin_list_verification_requests(
  p_status text default 'pending',
  p_organization_id uuid default null,
  p_id uuid default null,
  p_cursor_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 26
) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_status text := coalesce(p_status, 'pending');
  v_asc boolean := coalesce(p_status, 'pending') = 'pending';
begin
  perform app.admin_require_platform_admin();
  if v_status not in ('pending', 'approved', 'rejected', 'all') then
    raise exception 'VALIDATION_FAILED: unknown status %', v_status;
  end if;
  return query
    select to_jsonb(v) || jsonb_build_object('business_name', o.display_name, 'business_slug', o.slug, 'business_status', o.status)
    from public.verification_requests v
    join public.organizations o on o.id = v.organization_id
    where (p_id is null or v.id = p_id)
      and (v_status = 'all' or v.status = v_status)
      and (p_organization_id is null or v.organization_id = p_organization_id)
      and (p_cursor_at is null or p_cursor_id is null
           or (v_asc and (date_trunc('milliseconds', v.created_at), v.id) > (p_cursor_at, p_cursor_id))
           or (not v_asc and (date_trunc('milliseconds', v.created_at), v.id) < (p_cursor_at, p_cursor_id)))
    order by
      case when v_asc then date_trunc('milliseconds', v.created_at) end asc,
      case when v_asc then v.id end asc,
      case when not v_asc then date_trunc('milliseconds', v.created_at) end desc,
      case when not v_asc then v.id end desc
    limit least(greatest(coalesce(p_limit, 26), 1), 101);
end $$;

create or replace function public.admin_decide_verification(
  p_request_id uuid,
  p_decision text,
  p_reason text default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid;
  v_req public.verification_requests;
  v_org public.organizations;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_payload jsonb;
  v_event uuid;
  v_now timestamptz := now();
begin
  v_admin := app.admin_require_platform_admin();
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'VALIDATION_FAILED: decision must be approved or rejected';
  end if;
  select * into v_req from public.verification_requests where id = p_request_id for update;
  if not found then
    raise exception 'ADMIN_VERIFICATION_NOT_FOUND: %', p_request_id;
  end if;
  if v_req.status <> 'pending' then
    raise exception 'ADMIN_VERIFICATION_ALREADY_DECIDED: %', p_request_id;
  end if;
  select * into v_org from public.organizations where id = v_req.organization_id;
  if v_org.status = 'closed' then
    raise exception 'ADMIN_BUSINESS_CLOSED: %', v_org.id;
  end if;
  if p_decision = 'rejected' then
    v_reason := app.admin_require_reason(v_reason);
  elsif v_reason is not null and length(v_reason) > 500 then
    raise exception 'VALIDATION_FAILED: reason is at most 500 characters';
  end if;
  update public.verification_requests
  set status = p_decision, decided_by = v_admin, decided_at = v_now, reason = v_reason, updated_by = v_admin
  where id = p_request_id returning * into v_req;
  v_payload := jsonb_build_object(
    'organizationId', v_req.organization_id, 'requestId', v_req.id, 'decision', p_decision,
    'reason', v_reason, 'decidedBy', v_admin, 'decidedAt', app.admin_iso(v_now));
  v_event := app.append_event('VerificationDecided', 1, v_req.organization_id, v_admin, v_payload, p_correlation_id);
  if p_decision = 'approved' then
    perform app.append_event('OrganizationVerified', 1, v_req.organization_id, v_admin,
      jsonb_build_object('organizationId', v_req.organization_id, 'verifiedAt', app.admin_iso(v_now)), p_correlation_id);
  end if;
  perform app.admin_record_action(v_admin, 'verification.decided', 'verification_request', v_req.id::text,
    v_req.organization_id, jsonb_build_object('status', 'pending'), v_payload, p_correlation_id, v_event);
  return to_jsonb(v_req) || jsonb_build_object('business_name', v_org.display_name, 'business_slug', v_org.slug, 'business_status', v_org.status);
end $$;

-- -----------------------------------------------------------------------------
-- Platform admins
-- -----------------------------------------------------------------------------
create or replace function app.admin_platform_admin_json(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('user_id', a.user_id, 'granted_by', a.granted_by, 'granted_at', a.created_at,
                            'display_name', p.display_name, 'email', p.email::text)
  from public.platform_admins a
  left join public.user_profiles p on p.id = a.user_id
  where a.user_id = p_user
$$;

create or replace function public.admin_list_platform_admins() returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.admin_require_platform_admin();
  return query
    select app.admin_platform_admin_json(a.user_id)
    from public.platform_admins a
    order by a.created_at, a.user_id;
end $$;

create or replace function public.admin_grant_platform_admin(p_user uuid, p_reason text, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid;
  v_reason text;
begin
  v_admin := app.admin_require_platform_admin();
  v_reason := app.admin_require_reason(p_reason);
  if not exists (select 1 from auth.users where id = p_user) then
    raise exception 'ADMIN_USER_NOT_FOUND: %', p_user;
  end if;
  if exists (select 1 from public.platform_admins where user_id = p_user) then
    raise exception 'ADMIN_ALREADY_PLATFORM_ADMIN: %', p_user;
  end if;
  insert into public.platform_admins (user_id, granted_by) values (p_user, v_admin);
  perform app.admin_record_action(v_admin, 'platform_admin.granted', 'user', p_user::text, null,
    null, jsonb_build_object('userId', p_user, 'reason', v_reason), p_correlation_id);
  return app.admin_platform_admin_json(p_user);
end $$;

-- Ends the revoked admin's open "view as" sessions too: access and sessions go together.
create or replace function public.admin_revoke_platform_admin(p_user uuid, p_reason text, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid;
  v_reason text;
  v_token public.impersonation_tokens;
begin
  v_admin := app.admin_require_platform_admin();
  v_reason := app.admin_require_reason(p_reason);
  if p_user = v_admin then
    raise exception 'ADMIN_CANNOT_REVOKE_SELF: ask another platform admin';
  end if;
  -- serialise revocations so two admins cannot remove each other at the same time
  perform 1 from public.platform_admins order by user_id for update;
  if not exists (select 1 from public.platform_admins where user_id = p_user) then
    raise exception 'ADMIN_NOT_PLATFORM_ADMIN: %', p_user;
  end if;
  if (select count(*) from public.platform_admins) <= 1 then
    raise exception 'ADMIN_LAST_PLATFORM_ADMIN: at least one platform admin must remain';
  end if;
  delete from public.platform_admins where user_id = p_user;
  for v_token in
    select * from public.impersonation_tokens where admin_user_id = p_user and ended_at is null for update
  loop
    update public.impersonation_tokens set ended_at = now(), ended_by = v_admin, updated_by = v_admin where id = v_token.id;
    if exists (select 1 from public.impersonation_sessions s where s.id = v_token.session_id and s.status = 'active' and s.expires_at > now()) then
      perform public.audit_end_impersonation(v_token.session_id, p_correlation_id);
    end if;
  end loop;
  perform app.admin_record_action(v_admin, 'platform_admin.revoked', 'user', p_user::text, null,
    jsonb_build_object('userId', p_user), jsonb_build_object('userId', p_user, 'reason', v_reason), p_correlation_id);
  return jsonb_build_object('user_id', p_user);
end $$;

-- -----------------------------------------------------------------------------
-- Global settings
-- -----------------------------------------------------------------------------
-- Mirrors SETTING_VALUE_SCHEMAS (contracts/settings.ts); unknown keys are refused.
create or replace function app.admin_check_setting(p_key text, p_value jsonb) returns void
language plpgsql immutable as $$
declare
  v_ok boolean;
  bp constant text := '^(0|[1-9][0-9]{0,3}|10000)$';
begin
  if p_key = 'support_email' then
    v_ok := jsonb_typeof(p_value) = 'string' and length(p_value #>> '{}') <= 254
      and (p_value #>> '{}') = lower(p_value #>> '{}') and (p_value #>> '{}') ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$';
  elsif p_key = 'support_phone' then
    v_ok := jsonb_typeof(p_value) = 'null' or (jsonb_typeof(p_value) = 'string' and (p_value #>> '{}') ~ '^\+[1-9][0-9]{6,14}$');
  elsif p_key = 'default_trial_days' then
    v_ok := jsonb_typeof(p_value) = 'number' and p_value::text ~ '^[0-9]{1,3}$' and p_value::text::integer <= 365;
  elsif p_key = 'report_rate_limit_per_hour' then
    v_ok := jsonb_typeof(p_value) = 'number' and p_value::text ~ '^[0-9]{1,3}$' and p_value::text::integer between 1 and 100;
  elsif p_key = 'maintenance' then
    v_ok := jsonb_typeof(p_value) = 'object'
      and jsonb_typeof(p_value -> 'enabled') = 'boolean'
      and (jsonb_typeof(p_value -> 'message') = 'null'
           or (jsonb_typeof(p_value -> 'message') = 'string' and length(p_value ->> 'message') <= 280));
  elsif p_key = 'fees' then
    v_ok := jsonb_typeof(p_value) = 'object'
      and jsonb_typeof(p_value -> 'marketplaceCommissionBasisPoints') = 'number'
      and (p_value -> 'marketplaceCommissionBasisPoints')::text ~ bp
      and jsonb_typeof(p_value -> 'paymentProcessingBasisPoints') = 'number'
      and (p_value -> 'paymentProcessingBasisPoints')::text ~ bp
      and jsonb_typeof(p_value -> 'fixedFee') = 'object'
      and (p_value #>> '{fixedFee,amount}') ~ '^[0-9]{1,15}$'
      and (p_value #>> '{fixedFee,currency}') = 'INR';
  else
    raise exception 'ADMIN_SETTING_UNKNOWN: %', p_key;
  end if;
  if not coalesce(v_ok, false) then
    raise exception 'ADMIN_SETTING_INVALID: %', p_key;
  end if;
end $$;

-- p_changes: [{ key, value, expectedVersion }]. All or nothing; one audit entry per key.
create or replace function public.admin_update_settings(p_changes jsonb, p_correlation_id text default null) returns setof jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid;
  v_change jsonb;
  v_key text;
  v_expected integer;
  v_row public.platform_settings;
  v_before jsonb;
begin
  v_admin := app.admin_require_platform_admin();
  if p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) = 0 then
    raise exception 'VALIDATION_FAILED: changes must be a non-empty array';
  end if;
  for v_change in select value from jsonb_array_elements(p_changes) loop
    v_key := v_change ->> 'key';
    if v_key is null or not (v_change ? 'value') or (v_change ->> 'expectedVersion') !~ '^[0-9]+$' then
      raise exception 'VALIDATION_FAILED: every change needs key, value and expectedVersion';
    end if;
    v_expected := (v_change ->> 'expectedVersion')::integer;
    select * into v_row from public.platform_settings where key = v_key for update;
    if not found then
      raise exception 'ADMIN_SETTING_UNKNOWN: %', v_key;
    end if;
    if v_row.version <> v_expected then
      raise exception 'CONFLICT: setting % is at version %, not %', v_key, v_row.version, v_expected;
    end if;
    perform app.admin_check_setting(v_key, v_change -> 'value');
    v_before := v_row.value;
    update public.platform_settings set value = v_change -> 'value', updated_by = v_admin
    where key = v_key returning * into v_row;
    perform app.admin_record_action(v_admin, 'platform_setting.updated', 'platform_setting', v_key, null,
      jsonb_build_object('value', v_before), jsonb_build_object('value', v_row.value), p_correlation_id);
    return next to_jsonb(v_row);
  end loop;
end $$;

-- The public settings for anyone, anonymous visitors included (support contacts, trial, banner).
create or replace function public.platform_public_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from public.platform_settings where is_public
$$;

-- -----------------------------------------------------------------------------
-- Category taxonomy
-- -----------------------------------------------------------------------------
create or replace function public.admin_upsert_category(
  p_key text,
  p_parent_key text,
  p_name_en text,
  p_name_hi text,
  p_icon text default null,
  p_sort_order integer default 0,
  p_is_active boolean default true,
  p_expected_version integer default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid;
  v_current public.platform_categories;
  v_row public.platform_categories;
  v_exists boolean;
  v_cycle boolean;
  v_parent_depth integer := 0;
  v_height integer := 1;
begin
  v_admin := app.admin_require_platform_admin();
  if p_key is null or p_key !~ '^[a-z][a-z0-9_]{1,39}$' then
    raise exception 'VALIDATION_FAILED: category key';
  end if;
  if length(btrim(coalesce(p_name_en, ''))) not between 1 and 80 or length(btrim(coalesce(p_name_hi, ''))) not between 1 and 80 then
    raise exception 'VALIDATION_FAILED: names are 1-80 characters';
  end if;
  if p_icon is not null and p_icon !~ '^[a-z0-9-]{1,40}$' then
    raise exception 'VALIDATION_FAILED: icon';
  end if;
  if p_sort_order is null or p_sort_order < 0 then
    raise exception 'VALIDATION_FAILED: sort order';
  end if;
  -- taxonomy edits are rare: one at a time keeps the cycle and depth checks race-free
  perform pg_advisory_xact_lock(hashtext('public.platform_categories'));
  select * into v_current from public.platform_categories where key = p_key for update;
  v_exists := found;
  if p_expected_version is null and v_exists then
    raise exception 'ADMIN_CATEGORY_EXISTS: %', p_key;
  end if;
  if p_expected_version is not null and not v_exists then
    raise exception 'ADMIN_CATEGORY_NOT_FOUND: %', p_key;
  end if;
  if v_exists and v_current.version <> p_expected_version then
    raise exception 'CONFLICT: category % is at version %, not %', p_key, v_current.version, p_expected_version;
  end if;
  if p_parent_key is not null then
    if p_parent_key = p_key then
      raise exception 'ADMIN_CATEGORY_CYCLE: %', p_key;
    end if;
    if not exists (select 1 from public.platform_categories where key = p_parent_key) then
      raise exception 'ADMIN_CATEGORY_NOT_FOUND: %', p_parent_key;
    end if;
    with recursive up as (
      select key, parent_key, 1 as depth from public.platform_categories where key = p_parent_key
      union all
      select c.key, c.parent_key, up.depth + 1 from public.platform_categories c join up on c.key = up.parent_key
      where up.depth < 20
    )
    select bool_or(key = p_key), max(depth) into v_cycle, v_parent_depth from up;
    if v_cycle then
      raise exception 'ADMIN_CATEGORY_CYCLE: %', p_key;
    end if;
  end if;
  if v_exists then
    with recursive down as (
      select key, 1 as level from public.platform_categories where key = p_key
      union all
      select c.key, down.level + 1 from public.platform_categories c join down on c.parent_key = down.key
      where down.level < 20
    )
    select max(level) into v_height from down;
  end if;
  if v_parent_depth + v_height > 3 then
    raise exception 'ADMIN_CATEGORY_TOO_DEEP: categories nest at most three levels';
  end if;
  if v_exists then
    update public.platform_categories
    set parent_key = p_parent_key, name_en = btrim(p_name_en), name_hi = btrim(p_name_hi), icon = p_icon,
        sort_order = p_sort_order, is_active = coalesce(p_is_active, true), updated_by = v_admin
    where key = p_key returning * into v_row;
  else
    insert into public.platform_categories (key, parent_key, name_en, name_hi, icon, sort_order, is_active, created_by, updated_by)
    values (p_key, p_parent_key, btrim(p_name_en), btrim(p_name_hi), p_icon, p_sort_order, coalesce(p_is_active, true), v_admin, v_admin)
    returning * into v_row;
  end if;
  perform app.admin_record_action(v_admin,
    case when v_exists then 'platform_category.updated' else 'platform_category.created' end,
    'platform_category', p_key, null,
    case when v_exists then to_jsonb(v_current) end, to_jsonb(v_row), p_correlation_id);
  return to_jsonb(v_row);
end $$;

create or replace function public.admin_reorder_categories(
  p_parent_key text,
  p_keys text[],
  p_correlation_id text default null
) returns setof jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid;
  v_siblings text[];
begin
  v_admin := app.admin_require_platform_admin();
  perform pg_advisory_xact_lock(hashtext('public.platform_categories'));
  if p_parent_key is not null and not exists (select 1 from public.platform_categories where key = p_parent_key) then
    raise exception 'ADMIN_CATEGORY_NOT_FOUND: %', p_parent_key;
  end if;
  select coalesce(array_agg(key order by key), '{}') into v_siblings
  from public.platform_categories where parent_key is not distinct from p_parent_key;
  if p_keys is null
     or cardinality(p_keys) <> cardinality(v_siblings)
     or (select count(distinct k) from unnest(p_keys) as k) <> cardinality(p_keys)
     or exists (select 1 from unnest(p_keys) as k where not (k = any (v_siblings))) then
    raise exception 'ADMIN_CATEGORY_ORDER_MISMATCH: list every sibling exactly once';
  end if;
  update public.platform_categories c set sort_order = t.ord - 1, updated_by = v_admin
  from unnest(p_keys) with ordinality as t(k, ord)
  where c.key = t.k and c.sort_order <> t.ord - 1;
  perform app.admin_record_action(v_admin, 'platform_category.reordered', 'platform_category',
    coalesce(p_parent_key, 'root'), null, null,
    jsonb_build_object('parentKey', p_parent_key, 'orderedKeys', to_jsonb(p_keys)), p_correlation_id);
  return query
    select to_jsonb(c) from public.platform_categories c
    where c.parent_key is not distinct from p_parent_key
    order by c.sort_order, c.key;
end $$;

-- -----------------------------------------------------------------------------
-- Moderation
-- -----------------------------------------------------------------------------
-- One open report per reporter and subject, and the hourly rate limit; serialised per reporter.
create or replace function app.admin_check_report_allowed(p_reporter uuid, p_subject_type text, p_subject_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_limit integer;
  v_recent integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('admin_report:' || p_reporter::text, 0));
  if exists (
    select 1 from public.moderation_cases
    where reporter_user_id = p_reporter and subject_type = p_subject_type and subject_id = p_subject_id and status = 'open') then
    raise exception 'ADMIN_REPORT_DUPLICATE: already reported';
  end if;
  select case when jsonb_typeof(value) = 'number' then value::text::integer end into v_limit
  from public.platform_settings where key = 'report_rate_limit_per_hour';
  select count(*) into v_recent from public.moderation_cases
  where reporter_user_id = p_reporter and created_at > now() - interval '1 hour';
  if v_recent >= coalesce(v_limit, 10) then
    raise exception 'ADMIN_REPORT_RATE_LIMITED: at most % reports per hour', coalesce(v_limit, 10);
  end if;
end $$;

-- The same limits for the signed-in caller only (no reporter parameter: nobody can probe whether
-- someone else reported a subject). Used by the guard below for direct inserts.
create or replace function app.admin_check_my_report(p_subject_type text, p_subject_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED: sign in to report content' using errcode = '28000';
  end if;
  perform app.admin_check_report_allowed(auth.uid(), p_subject_type, p_subject_id);
end $$;

-- Direct inserts through PostgREST (the RLS insert policy) obey the same limits as the RPC.
-- Security invoker on purpose: current_user is then the caller, so inserts made by
-- admin_report_content (which runs as its owner and checked already) are not checked twice.
create or replace function app.admin_moderation_cases_guard() returns trigger
language plpgsql as $$
begin
  if current_user = 'authenticated' then
    perform app.admin_check_my_report(new.subject_type, new.subject_id);
    new.created_at := date_trunc('milliseconds', now());
  end if;
  return new;
end $$;
create trigger moderation_cases_guard before insert on public.moderation_cases
  for each row execute function app.admin_moderation_cases_guard();

create or replace function app.admin_case_json(c public.moderation_cases) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(c) || jsonb_build_object('open_reports_for_subject',
    case when c.status = 'open' then (
      select count(*) from public.moderation_cases o
      where o.subject_type = c.subject_type and o.subject_id = c.subject_id and o.status = 'open')
    else 0 end)
$$;

create or replace function public.admin_report_content(
  p_subject_type text,
  p_subject_id uuid,
  p_organization_id uuid,
  p_reason text,
  p_details text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_case public.moderation_cases;
  v_details text := nullif(btrim(coalesce(p_details, '')), '');
begin
  if v_user is null or auth.role() is distinct from 'authenticated' then
    raise exception 'UNAUTHENTICATED: sign in to report content' using errcode = '28000';
  end if;
  if p_subject_type is null or p_subject_type not in ('review', 'listing', 'product', 'business', 'campaign', 'announcement') then
    raise exception 'VALIDATION_FAILED: unknown subject type';
  end if;
  if p_reason is null or p_reason not in ('spam', 'offensive', 'fraud', 'misleading', 'prohibited', 'privacy', 'other') then
    raise exception 'VALIDATION_FAILED: unknown reason';
  end if;
  if p_subject_id is null or (p_subject_type = 'business' and p_subject_id <> p_organization_id) then
    raise exception 'VALIDATION_FAILED: subject';
  end if;
  if v_details is not null and length(v_details) > 2000 then
    raise exception 'VALIDATION_FAILED: details are at most 2000 characters';
  end if;
  if not exists (select 1 from public.organizations where id = p_organization_id) then
    raise exception 'ADMIN_BUSINESS_NOT_FOUND: %', p_organization_id;
  end if;
  perform app.admin_check_report_allowed(v_user, p_subject_type, p_subject_id);
  insert into public.moderation_cases (subject_type, subject_id, organization_id, reporter_user_id, reason, details, created_by, updated_by)
  values (p_subject_type, p_subject_id, p_organization_id, v_user, p_reason, v_details, v_user, v_user)
  returning * into v_case;
  return app.admin_case_json(v_case);
end $$;

create or replace function public.admin_list_moderation_cases(
  p_status text default 'open',
  p_subject_type text default null,
  p_organization_id uuid default null,
  p_id uuid default null,
  p_cursor_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 26
) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
-- open cases: oldest first; any other status (or all of them): newest first
declare v_asc boolean := coalesce(p_status = 'open', false);
begin
  perform app.admin_require_platform_admin();
  return query
    select app.admin_case_json(c)
    from public.moderation_cases c
    where (p_id is null or c.id = p_id)
      and (p_status is null or c.status = p_status)
      and (p_subject_type is null or c.subject_type = p_subject_type)
      and (p_organization_id is null or c.organization_id = p_organization_id)
      and (p_cursor_at is null or p_cursor_id is null
           or (v_asc and (c.created_at, c.id) > (p_cursor_at, p_cursor_id))
           or (not v_asc and (c.created_at, c.id) < (p_cursor_at, p_cursor_id)))
    order by
      case when v_asc then c.created_at end asc, case when v_asc then c.id end asc,
      case when not v_asc then c.created_at end desc, case when not v_asc then c.id end desc
    limit least(greatest(coalesce(p_limit, 26), 1), 101);
end $$;

-- A user's own reports. Invoker: RLS shows a reporter only their rows.
create or replace function public.admin_list_my_reports(
  p_cursor_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 26
) returns setof jsonb
language plpgsql stable set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED: sign in to see your reports' using errcode = '28000';
  end if;
  return query
    select to_jsonb(c) || jsonb_build_object('open_reports_for_subject', 0)
    from public.moderation_cases c
    where c.reporter_user_id = auth.uid()
      and (p_cursor_at is null or p_cursor_id is null or (c.created_at, c.id) < (p_cursor_at, p_cursor_id))
    order by c.created_at desc, c.id desc
    limit least(greatest(coalesce(p_limit, 26), 1), 101);
end $$;

-- Decides every open report about the subject. Reviews: ReviewModerated + review.moderated with
-- the event id (the audit handler collapses into it); other subjects: moderation_case.decided.
create or replace function public.admin_decide_moderation(
  p_case_id uuid,
  p_outcome text,
  p_action text default null,
  p_note text default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid;
  v_case public.moderation_cases;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_ids uuid[];
  v_payload jsonb;
  v_event uuid;
  v_after jsonb;
begin
  v_admin := app.admin_require_platform_admin();
  if p_outcome is null or p_outcome not in ('actioned', 'dismissed') then
    raise exception 'VALIDATION_FAILED: outcome must be actioned or dismissed';
  end if;
  if p_outcome = 'actioned' then
    if p_action is null or p_action not in ('hide', 'remove') then
      raise exception 'VALIDATION_FAILED: choose hide or remove';
    end if;
    v_note := app.admin_require_reason(v_note, 'note');
  else
    if p_action is not null then
      raise exception 'VALIDATION_FAILED: a dismissal takes no action';
    end if;
    if v_note is not null and length(v_note) > 500 then
      raise exception 'VALIDATION_FAILED: note is at most 500 characters';
    end if;
  end if;
  select * into v_case from public.moderation_cases where id = p_case_id for update;
  if not found then
    raise exception 'ADMIN_MODERATION_CASE_NOT_FOUND: %', p_case_id;
  end if;
  if v_case.status <> 'open' then
    raise exception 'ADMIN_MODERATION_ALREADY_DECIDED: %', p_case_id;
  end if;
  select array_agg(id order by id) into v_ids from (
    select id from public.moderation_cases
    where subject_type = v_case.subject_type and subject_id = v_case.subject_id and status = 'open'
    order by id for update) as open_cases;
  update public.moderation_cases
  set status = p_outcome, decision = p_action, decision_note = v_note, decided_by = v_admin, decided_at = now(), updated_by = v_admin
  where id = any (v_ids);
  v_after := jsonb_build_object('subjectType', v_case.subject_type, 'subjectId', v_case.subject_id,
    'outcome', p_outcome, 'decision', p_action, 'note', v_note, 'caseIds', to_jsonb(v_ids));
  if v_case.subject_type = 'review' then
    v_payload := jsonb_build_object(
      'organizationId', v_case.organization_id, 'reviewId', v_case.subject_id,
      'action', case when p_outcome = 'dismissed' then 'approved' when p_action = 'remove' then 'removed' else 'hidden' end,
      'reason', v_note, 'moderatedBy', v_admin::text);
    v_event := app.append_event('ReviewModerated', 1, v_case.organization_id, v_admin, v_payload, p_correlation_id);
    perform app.admin_record_action(v_admin, 'review.moderated', 'review', v_case.subject_id::text, v_case.organization_id,
      jsonb_build_object('status', 'open', 'reports', cardinality(v_ids)), v_payload || v_after, p_correlation_id, v_event);
  else
    perform app.admin_record_action(v_admin, 'moderation_case.decided', 'moderation_case', v_case.id::text, v_case.organization_id,
      jsonb_build_object('status', 'open', 'reports', cardinality(v_ids)), v_after, p_correlation_id);
  end if;
  select * into v_case from public.moderation_cases where id = p_case_id;
  return app.admin_case_json(v_case) || jsonb_build_object('closed_reports', cardinality(v_ids));
end $$;

-- -----------------------------------------------------------------------------
-- Fraud and risk: signals and blocklists
-- -----------------------------------------------------------------------------
-- In-transaction entry point for other modules' SQL functions (rewards' claim submission);
-- idempotent per (source, dedupe key).
create or replace function app.admin_append_risk_signal(
  p_organization_id uuid,
  p_kind text,
  p_subject_type text,
  p_subject_id text,
  p_customer_id uuid,
  p_score integer,
  p_details jsonb,
  p_source text,
  p_dedupe_key text default null
) returns public.risk_signals
language plpgsql security definer set search_path = public as $$
declare
  v_row public.risk_signals;
  v_key text := nullif(btrim(coalesce(p_dedupe_key, '')), '');
  v_details jsonb := coalesce(p_details, '{}'::jsonb);
begin
  if v_key is not null then
    select * into v_row from public.risk_signals where source = p_source and dedupe_key = v_key;
    if found then
      return v_row;
    end if;
  end if;
  if jsonb_typeof(v_details) <> 'object' or (select count(*) from jsonb_object_keys(v_details)) > 50 then
    raise exception 'VALIDATION_FAILED: details must be an object with at most 50 keys';
  end if;
  insert into public.risk_signals (organization_id, kind, subject_type, subject_id, customer_id, score, details, source, dedupe_key)
  values (p_organization_id, p_kind, p_subject_type, btrim(p_subject_id), p_customer_id, p_score, v_details, p_source, v_key)
  on conflict (source, dedupe_key) where dedupe_key is not null do nothing
  returning * into v_row;
  if v_row.id is null then
    -- a concurrent producer recorded the same key first
    select * into v_row from public.risk_signals where source = p_source and dedupe_key = v_key;
  end if;
  return v_row;
end $$;

create or replace function public.admin_record_risk_signal(
  p_organization_id uuid,
  p_kind text,
  p_subject_type text,
  p_subject_id text,
  p_customer_id uuid,
  p_score integer,
  p_details jsonb,
  p_source text,
  p_dedupe_key text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'FORBIDDEN: risk signals are recorded with the service role' using errcode = '42501';
  end if;
  return to_jsonb(app.admin_append_risk_signal(
    p_organization_id, p_kind, p_subject_type, p_subject_id, p_customer_id, p_score, p_details, p_source, p_dedupe_key));
end $$;

create or replace function public.admin_list_risk_signals(
  p_status text default 'open',
  p_kind text default null,
  p_organization_id uuid default null,
  p_min_score integer default null,
  p_id uuid default null,
  p_cursor_score integer default null,
  p_cursor_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 26
) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.admin_require_platform_admin();
  return query
    select to_jsonb(s)
    from public.risk_signals s
    where (p_id is null or s.id = p_id)
      and (p_status is null or s.status = p_status)
      and (p_kind is null or s.kind = p_kind)
      and (p_organization_id is null or s.organization_id = p_organization_id)
      and (p_min_score is null or s.score >= p_min_score)
      and (p_cursor_score is null or p_cursor_at is null or p_cursor_id is null
           or (s.score, s.created_at, s.id) < (p_cursor_score, p_cursor_at, p_cursor_id))
    order by s.score desc, s.created_at desc, s.id desc
    limit least(greatest(coalesce(p_limit, 26), 1), 101);
end $$;

-- p_block: [{ kind, value, expiresAt }] (required with 'blocked', empty with 'resolved').
create or replace function public.admin_resolve_risk_signal(
  p_signal_id uuid,
  p_resolution text,
  p_note text,
  p_block jsonb default '[]',
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid;
  v_note text;
  v_blocks jsonb := coalesce(p_block, '[]'::jsonb);
  v_signal public.risk_signals;
  v_block jsonb;
  v_value text;
  v_expires timestamptz;
  v_entry public.blocklist_entries;
  v_entries jsonb := '[]'::jsonb;
  v_payload jsonb;
  v_event uuid;
begin
  v_admin := app.admin_require_platform_admin();
  if p_resolution is null or p_resolution not in ('resolved', 'blocked') then
    raise exception 'VALIDATION_FAILED: resolution must be resolved or blocked';
  end if;
  v_note := app.admin_require_reason(p_note, 'note');
  if jsonb_typeof(v_blocks) <> 'array' or jsonb_array_length(v_blocks) > 10 then
    raise exception 'VALIDATION_FAILED: block must be an array of at most 10 entries';
  end if;
  if p_resolution = 'blocked' and jsonb_array_length(v_blocks) = 0 then
    raise exception 'VALIDATION_FAILED: add at least one blocklist entry to block';
  end if;
  if p_resolution = 'resolved' and jsonb_array_length(v_blocks) > 0 then
    raise exception 'VALIDATION_FAILED: blocklist entries only come with a block';
  end if;
  select * into v_signal from public.risk_signals where id = p_signal_id for update;
  if not found then
    raise exception 'ADMIN_RISK_SIGNAL_NOT_FOUND: %', p_signal_id;
  end if;
  if v_signal.status <> 'open' then
    raise exception 'ADMIN_RISK_SIGNAL_RESOLVED: %', p_signal_id;
  end if;
  for v_block in select value from jsonb_array_elements(v_blocks) loop
    if (v_block ->> 'kind') is null or (v_block ->> 'kind') not in ('phone', 'email', 'device', 'ip', 'user') then
      raise exception 'VALIDATION_FAILED: blocklist kind';
    end if;
    v_value := app.admin_normalize_blocklist_value(v_block ->> 'kind', v_block ->> 'value');
    if v_value is null then
      raise exception 'ADMIN_BLOCKLIST_VALUE_INVALID: %', v_block ->> 'kind';
    end if;
    v_expires := nullif(v_block ->> 'expiresAt', '')::timestamptz;
    if v_expires is not null and v_expires <= now() then
      raise exception 'ADMIN_BLOCKLIST_VALUE_INVALID: expiry must be in the future';
    end if;
    insert into public.blocklist_entries (kind, value, reason, added_by, expires_at, risk_signal_id, created_by, updated_by)
    values (v_block ->> 'kind', v_value, v_note, v_admin, v_expires, v_signal.id, v_admin, v_admin)
    on conflict (kind, value) do update
      set expires_at = case
            when public.blocklist_entries.expires_at is null or excluded.expires_at is null then null
            else greatest(public.blocklist_entries.expires_at, excluded.expires_at) end,
          updated_by = v_admin
    returning * into v_entry;
    v_entries := v_entries || jsonb_build_array(to_jsonb(v_entry));
  end loop;
  update public.risk_signals
  set status = p_resolution, resolution_note = v_note, resolved_by = v_admin, resolved_at = now(), updated_by = v_admin
  where id = p_signal_id returning * into v_signal;
  v_payload := jsonb_build_object(
    'signalId', v_signal.id, 'organizationId', v_signal.organization_id, 'kind', v_signal.kind,
    'subjectType', v_signal.subject_type, 'subjectId', v_signal.subject_id, 'customerId', v_signal.customer_id,
    'resolution', p_resolution, 'resolvedBy', v_admin, 'resolvedAt', app.admin_iso(v_signal.resolved_at));
  v_event := app.append_event('RiskSignalResolved', 1, v_signal.organization_id, v_admin, v_payload, p_correlation_id);
  perform app.admin_record_action(v_admin, 'risk_signal.resolved', 'risk_signal', v_signal.id::text, v_signal.organization_id,
    jsonb_build_object('status', 'open'),
    jsonb_build_object('status', p_resolution, 'note', v_note, 'block', v_blocks), p_correlation_id, v_event);
  return jsonb_build_object('signal', to_jsonb(v_signal), 'entries', v_entries);
end $$;

-- CustomerMerged (ADR-0075): the worker repoints the losers' signals to the survivor.
create or replace function public.admin_repoint_merged_customers(p_org uuid, p_survivor uuid, p_merged uuid[]) returns integer
language plpgsql security definer set search_path = public as $$
declare v_moved integer;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'FORBIDDEN: the customer merge handler runs with the service role' using errcode = '42501';
  end if;
  update public.risk_signals set customer_id = p_survivor
  where organization_id = p_org and customer_id = any (p_merged) and customer_id <> p_survivor;
  get diagnostics v_moved = row_count;
  return v_moved;
end $$;

-- For other modules' SQL functions (rewards' claim submission) inside their own transaction.
create or replace function app.admin_is_blocked(p_kind text, p_value text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.blocklist_entries
    where kind = p_kind and value = app.admin_normalize_blocklist_value(p_kind, p_value)
      and (expires_at is null or expires_at > now()))
$$;

-- BlocklistLookup: active entries matching any normalised candidate. Service role (anti-fraud in
-- workers and server actions) or platform admins; end users may not probe the blocklist.
create or replace function public.admin_blocklist_match(p_candidates jsonb) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.role() is distinct from 'service_role' then
    perform app.admin_require_platform_admin();
  end if;
  if p_candidates is null or jsonb_typeof(p_candidates) <> 'array' then
    raise exception 'VALIDATION_FAILED: candidates must be an array';
  end if;
  return query
    select to_jsonb(e)
    from public.blocklist_entries e
    join (
      select distinct c ->> 'kind' as kind, app.admin_normalize_blocklist_value(c ->> 'kind', c ->> 'value') as value
      from jsonb_array_elements(p_candidates) as c
    ) as n on n.kind = e.kind and n.value = e.value
    where e.expires_at is null or e.expires_at > now()
    order by e.kind, e.value;
end $$;

create or replace function public.admin_add_to_blocklist(
  p_kind text,
  p_value text,
  p_reason text,
  p_expires_at timestamptz default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid;
  v_reason text;
  v_value text;
  v_entry public.blocklist_entries;
begin
  v_admin := app.admin_require_platform_admin();
  if p_kind is null or p_kind not in ('phone', 'email', 'device', 'ip', 'user') then
    raise exception 'VALIDATION_FAILED: blocklist kind';
  end if;
  v_value := app.admin_normalize_blocklist_value(p_kind, p_value);
  if v_value is null then
    raise exception 'ADMIN_BLOCKLIST_VALUE_INVALID: %', p_kind;
  end if;
  v_reason := app.admin_require_reason(p_reason);
  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'ADMIN_BLOCKLIST_VALUE_INVALID: expiry must be in the future';
  end if;
  begin
    insert into public.blocklist_entries (kind, value, reason, added_by, expires_at, created_by, updated_by)
    values (p_kind, v_value, v_reason, v_admin, p_expires_at, v_admin, v_admin)
    returning * into v_entry;
  exception when unique_violation then
    raise exception 'ADMIN_BLOCKLIST_ENTRY_EXISTS: % is already blocked', p_kind;
  end;
  perform app.admin_record_action(v_admin, 'blocklist_entry.added', 'blocklist_entry', v_entry.id::text, null,
    null, to_jsonb(v_entry), p_correlation_id);
  return to_jsonb(v_entry);
end $$;

create or replace function public.admin_remove_from_blocklist(p_id uuid, p_reason text, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid;
  v_reason text;
  v_entry public.blocklist_entries;
begin
  v_admin := app.admin_require_platform_admin();
  v_reason := app.admin_require_reason(p_reason);
  delete from public.blocklist_entries where id = p_id returning * into v_entry;
  if not found then
    raise exception 'ADMIN_BLOCKLIST_ENTRY_NOT_FOUND: %', p_id;
  end if;
  perform app.admin_record_action(v_admin, 'blocklist_entry.removed', 'blocklist_entry', p_id::text, null,
    to_jsonb(v_entry), jsonb_build_object('removed', true, 'reason', v_reason), p_correlation_id);
  return to_jsonb(v_entry);
end $$;

create or replace function public.admin_list_blocklist(
  p_kind text default null,
  p_query text default null,
  p_include_expired boolean default false,
  p_cursor_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 26
) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_q text := nullif(lower(btrim(coalesce(p_query, ''))), '');
begin
  perform app.admin_require_platform_admin();
  return query
    select to_jsonb(e)
    from public.blocklist_entries e
    where (p_kind is null or e.kind = p_kind)
      and (v_q is null or strpos(lower(e.value), v_q) > 0)
      and (coalesce(p_include_expired, false) or e.expires_at is null or e.expires_at > now())
      and (p_cursor_at is null or p_cursor_id is null or (e.created_at, e.id) < (p_cursor_at, p_cursor_id))
    order by e.created_at desc, e.id desc
    limit least(greatest(coalesce(p_limit, 26), 1), 101);
end $$;

-- -----------------------------------------------------------------------------
-- "View as" impersonation
-- -----------------------------------------------------------------------------
create or replace function app.admin_grant_json(t public.impersonation_tokens) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'token_id', t.id, 'session_id', t.session_id, 'admin_user_id', t.admin_user_id,
    'target_user_id', t.target_user_id, 'organization_id', t.organization_id,
    'consent_reference', t.consent_reference, 'expires_at', t.expires_at, 'ended_at', t.ended_at)
$$;

-- Opens the audit session (30 minutes, consent on record) and issues a token whose hash only is kept.
create or replace function public.admin_start_impersonation(
  p_organization_id uuid,
  p_target_user_id uuid,
  p_consent_reference text,
  p_reason text,
  p_ip inet default null,
  p_device text default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid;
  v_consent text := btrim(coalesce(p_consent_reference, ''));
  v_session public.impersonation_sessions;
  v_token text;
  v_row public.impersonation_tokens;
begin
  v_admin := app.admin_require_platform_admin();
  if p_target_user_id = v_admin then
    raise exception 'ADMIN_SELF_IMPERSONATION: you cannot view as yourself';
  end if;
  if length(v_consent) = 0 or length(v_consent) > 200 then
    raise exception 'ADMIN_CONSENT_REQUIRED: record the consent reference first';
  end if;
  if not exists (
    select 1 from public.organization_members m
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = p_organization_id and m.user_id = p_target_user_id and m.status = 'active'
      and o.status in ('active', 'onboarding') and o.deleted_at is null) then
    raise exception 'ADMIN_IMPERSONATION_TARGET_INVALID: not an active member of an active business';
  end if;
  v_session := public.audit_start_impersonation(p_organization_id, p_target_user_id, v_consent, p_reason, 30, p_ip, p_device, p_correlation_id);
  -- core functions only: 244 random bits from two v4 uuids, hashed to 64 hex characters
  v_token := encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')), 'hex');
  insert into public.impersonation_tokens (
    session_id, admin_user_id, target_user_id, organization_id, consent_reference, token_hash, expires_at, created_by, updated_by)
  values (
    v_session.id, v_admin, p_target_user_id, p_organization_id, v_session.consent_reference,
    app.admin_token_hash(v_token), v_session.expires_at, v_admin, v_admin)
  returning * into v_row;
  perform app.admin_log_only(v_admin, 'platform.impersonation.started', 'user', p_target_user_id::text, p_organization_id,
    jsonb_build_object('sessionId', v_session.id, 'tokenId', v_row.id, 'consentReference', v_row.consent_reference),
    p_correlation_id,
    (select e.id from public.audit_entries e
     where e.action = 'platform.impersonation.started' and e.subject_id = p_target_user_id::text
       and e.after ->> 'sessionId' = v_session.id::text
     order by e.occurred_at desc limit 1));
  return app.admin_grant_json(v_row) || jsonb_build_object('token', v_token);
end $$;

-- The usable token or an error: caller (service role, or the admin who started it), not ended,
-- not expired, admin still an admin, target still an active member of an active business.
create or replace function app.admin_usable_token(p_token text) returns public.impersonation_tokens
language plpgsql stable security definer set search_path = public as $$
declare
  v_service boolean := auth.role() = 'service_role';
  v_uid uuid := auth.uid();
  v_row public.impersonation_tokens;
begin
  if not v_service then
    if v_uid is null or auth.role() is distinct from 'authenticated' then
      raise exception 'UNAUTHENTICATED: sign in as a platform admin' using errcode = '28000';
    end if;
    if not app.is_platform_admin() then
      raise exception 'FORBIDDEN: platform admin only' using errcode = '42501';
    end if;
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'ADMIN_IMPERSONATION_TOKEN_INVALID: malformed token';
  end if;
  select * into v_row from public.impersonation_tokens where token_hash = app.admin_token_hash(p_token);
  if not found then
    raise exception 'ADMIN_IMPERSONATION_TOKEN_INVALID: unknown token';
  end if;
  if not v_service and v_row.admin_user_id <> v_uid then
    raise exception 'FORBIDDEN: only the admin who started the session' using errcode = '42501';
  end if;
  if v_row.ended_at is not null
     or exists (select 1 from public.impersonation_sessions s where s.id = v_row.session_id and s.status = 'ended') then
    raise exception 'ADMIN_IMPERSONATION_ENDED: the session has ended';
  end if;
  if v_row.expires_at <= now() then
    raise exception 'ADMIN_IMPERSONATION_EXPIRED: the session expired';
  end if;
  if not exists (select 1 from public.platform_admins where user_id = v_row.admin_user_id) then
    raise exception 'ADMIN_IMPERSONATION_TOKEN_INVALID: the admin lost access';
  end if;
  if not exists (
    select 1 from public.organization_members m
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = v_row.organization_id and m.user_id = v_row.target_user_id and m.status = 'active'
      and o.status in ('active', 'onboarding') and o.deleted_at is null) then
    raise exception 'ADMIN_IMPERSONATION_TARGET_INVALID: the user is no longer an active member';
  end if;
  return v_row;
end $$;

create or replace function public.admin_validate_impersonation(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  return app.admin_grant_json(app.admin_usable_token(p_token));
end $$;

create or replace function public.admin_end_impersonation(
  p_session_id uuid default null,
  p_token text default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid;
  v_row public.impersonation_tokens;
begin
  v_admin := app.admin_require_platform_admin();
  if (p_session_id is null) = (p_token is null) then
    raise exception 'VALIDATION_FAILED: give either a session id or a token';
  end if;
  select * into v_row from public.impersonation_tokens
  where (p_session_id is not null and session_id = p_session_id)
     or (p_token is not null and token_hash = app.admin_token_hash(p_token))
  for update;
  if not found then
    raise exception 'ADMIN_IMPERSONATION_TOKEN_INVALID: unknown session';
  end if;
  if v_row.ended_at is not null then
    raise exception 'ADMIN_IMPERSONATION_ENDED: the session has ended';
  end if;
  if v_row.expires_at <= now() then
    raise exception 'ADMIN_IMPERSONATION_EXPIRED: the session expired';
  end if;
  update public.impersonation_tokens set ended_at = now(), ended_by = v_admin, updated_by = v_admin
  where id = v_row.id returning * into v_row;
  if exists (select 1 from public.impersonation_sessions s where s.id = v_row.session_id and s.status = 'active' and s.expires_at > now()) then
    perform public.audit_end_impersonation(v_row.session_id, p_correlation_id);
  end if;
  perform app.admin_log_only(v_admin, 'platform.impersonation.ended', 'user', v_row.target_user_id::text, v_row.organization_id,
    jsonb_build_object('sessionId', v_row.session_id, 'tokenId', v_row.id), p_correlation_id,
    (select e.id from public.audit_entries e
     where e.action = 'platform.impersonation.ended' and e.subject_id = v_row.target_user_id::text
       and e.after ->> 'sessionId' = v_row.session_id::text
     order by e.occurred_at desc limit 1));
  return app.admin_grant_json(v_row);
end $$;

-- Audits one action taken while viewing (in the target organization, actor = the admin).
create or replace function public.admin_record_impersonated_action(
  p_token text,
  p_action text,
  p_subject_type text default null,
  p_subject_id text default null,
  p_details jsonb default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_row public.impersonation_tokens;
  v_entry public.audit_entries;
begin
  v_row := app.admin_usable_token(p_token);
  if p_action is null or p_action !~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$' then
    raise exception 'VALIDATION_FAILED: action must be subject.verb';
  end if;
  if (p_subject_type is null) <> (p_subject_id is null) then
    raise exception 'VALIDATION_FAILED: give both subject type and id, or neither';
  end if;
  if p_details is not null and jsonb_typeof(p_details) <> 'object' then
    raise exception 'VALIDATION_FAILED: details must be an object';
  end if;
  v_entry := app.audit_append(
    v_row.organization_id, v_row.admin_user_id, 'user', 'platform.impersonation.action',
    coalesce(p_subject_type, 'user'), coalesce(p_subject_id, v_row.target_user_id::text), null,
    jsonb_build_object('sessionId', v_row.session_id, 'targetUserId', v_row.target_user_id, 'action', p_action,
                       'details', coalesce(p_details, '{}'::jsonb)),
    null, null, p_correlation_id, null, null);
  perform app.admin_log_only(v_row.admin_user_id, 'platform.impersonation.action', coalesce(p_subject_type, 'user'),
    coalesce(p_subject_id, v_row.target_user_id::text), v_row.organization_id,
    jsonb_build_object('sessionId', v_row.session_id, 'action', p_action), p_correlation_id, v_entry.id);
  return jsonb_build_object('audit_entry_id', v_entry.id);
end $$;

-- -----------------------------------------------------------------------------
-- Operations: health, failed events, job runs, webhook logs, admin action log
-- -----------------------------------------------------------------------------
-- Guarded reads: pgmq and pg_cron may be missing (local and test databases).
create or replace function public.admin_system_health() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_queue jsonb := jsonb_build_object('available', false, 'depth', null, 'oldest_message_age_seconds', null, 'total_messages', null);
  v_cron jsonb := jsonb_build_object('available', false, 'failures_last_24h', 0, 'recent_runs', '[]'::jsonb);
begin
  if auth.role() is distinct from 'service_role' then
    perform app.admin_require_platform_admin();
  end if;
  if exists (select 1 from pg_extension where extname = 'pgmq') then
    begin
      execute $q$
        select jsonb_build_object('available', true, 'depth', queue_length,
          'oldest_message_age_seconds', oldest_msg_age_sec, 'total_messages', total_messages)
        from pgmq.metrics('domain_events')$q$ into v_queue;
    exception when others then
      v_queue := jsonb_build_object('available', false, 'depth', null, 'oldest_message_age_seconds', null, 'total_messages', null);
    end;
  end if;
  if to_regclass('cron.job_run_details') is not null and to_regclass('cron.job') is not null then
    begin
      execute $q$
        select jsonb_build_object('available', true,
          'failures_last_24h', (select count(*) from cron.job_run_details d where d.status = 'failed' and d.start_time > now() - interval '24 hours'),
          'recent_runs', coalesce((select jsonb_agg(r) from (
              select coalesce(j.jobname, d.jobid::text) as job_name, d.status, d.start_time as started_at,
                     d.end_time as finished_at, d.return_message as message
              from cron.job_run_details d left join cron.job j on j.jobid = d.jobid
              order by d.start_time desc nulls last limit 20) as r), '[]'::jsonb))$q$ into v_cron;
    exception when others then
      v_cron := jsonb_build_object('available', false, 'failures_last_24h', 0, 'recent_runs', '[]'::jsonb);
    end;
  end if;
  return jsonb_build_object(
    'generated_at', now(),
    'queue', v_queue,
    'outbox', (
      select jsonb_build_object(
        'undispatched', count(*) filter (where dispatched_at is null),
        'failed', count(*) filter (where dispatched_at is null and last_error is not null),
        'oldest_undispatched_at', min(created_at) filter (where dispatched_at is null))
      from public.outbox_events),
    'cron', v_cron,
    'jobs', coalesce((
      select jsonb_agg(j order by j.name) from (
        select distinct on (a.name) a.name, a.status as last_status, a.started_at as last_started_at,
          a.finished_at as last_finished_at,
          (select count(*) from public.admin_jobs f where f.name = a.name and f.status = 'failed' and f.started_at > now() - interval '24 hours') as failures_last_24h,
          (select count(*) from public.admin_jobs r where r.name = a.name and r.status = 'running') as running
        from public.admin_jobs a
        order by a.name, a.started_at desc, a.id desc) as j), '[]'::jsonb));
end $$;

create or replace function public.admin_list_failed_events(
  p_cursor_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 26
) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.admin_require_platform_admin();
  return query
    select jsonb_build_object('id', e.id, 'name', e.name, 'version', e.version, 'organization_id', e.organization_id,
      'occurred_at', e.occurred_at, 'attempts', e.attempts, 'last_error', e.last_error, 'created_at', e.created_at)
    from public.outbox_events e
    where e.dispatched_at is null and e.last_error is not null
      and (p_cursor_at is null or p_cursor_id is null
           or (date_trunc('milliseconds', e.created_at), e.id) < (p_cursor_at, p_cursor_id))
    order by date_trunc('milliseconds', e.created_at) desc, e.id desc
    limit least(greatest(coalesce(p_limit, 26), 1), 101);
end $$;

-- Another delivery round for a failed event; handlers deduplicate by event id.
create or replace function public.admin_retry_event(p_event_id uuid, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid;
  v_event public.outbox_events;
  v_requeued boolean := false;
begin
  v_admin := app.admin_require_platform_admin();
  select * into v_event from public.outbox_events where id = p_event_id for update;
  if not found then
    raise exception 'ADMIN_EVENT_NOT_FOUND: %', p_event_id;
  end if;
  if v_event.dispatched_at is not null or v_event.last_error is null then
    raise exception 'ADMIN_EVENT_NOT_FAILED: %', p_event_id;
  end if;
  update public.outbox_events set attempts = 0, last_error = null where id = p_event_id;
  if exists (select 1 from pg_extension where extname = 'pgmq') then
    execute 'select pgmq.send($1, $2)' using 'domain_events', jsonb_build_object(
      'id', v_event.id, 'name', v_event.name, 'version', v_event.version,
      'occurredAt', app.admin_iso(v_event.occurred_at), 'organizationId', v_event.organization_id,
      'actorId', v_event.actor_id, 'correlationId', v_event.correlation_id,
      'causationId', v_event.causation_id, 'payload', v_event.payload);
    v_requeued := true;
  end if;
  perform app.admin_record_action(v_admin, 'outbox_event.retried', 'outbox_event', p_event_id::text, v_event.organization_id,
    jsonb_build_object('attempts', v_event.attempts, 'lastError', v_event.last_error),
    jsonb_build_object('attempts', 0, 'lastError', null, 'name', v_event.name, 'requeued', v_requeued), p_correlation_id);
  return jsonb_build_object('event_id', p_event_id, 'requeued', v_requeued);
end $$;

-- Every scheduled job reports here (service role): start (p_status running), finish (an outcome
-- for an existing id) or complete (an outcome with p_started_at). Idempotent per run id.
create or replace function public.admin_record_job(
  p_id uuid,
  p_name text,
  p_status text,
  p_started_at timestamptz default null,
  p_finished_at timestamptz default null,
  p_error text default null,
  p_meta jsonb default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_run public.admin_jobs;
  v_error text := left(nullif(btrim(coalesce(p_error, '')), ''), 4000);
  v_meta jsonb := coalesce(p_meta, '{}'::jsonb);
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'FORBIDDEN: job runs are recorded with the service role' using errcode = '42501';
  end if;
  if p_name is null or p_name !~ '^[a-z][a-z0-9_.:-]{1,79}$' then
    raise exception 'VALIDATION_FAILED: job name';
  end if;
  if p_status is null or p_status not in ('running', 'ok', 'failed') then
    raise exception 'VALIDATION_FAILED: status must be running, ok or failed';
  end if;
  if jsonb_typeof(v_meta) <> 'object' then
    raise exception 'VALIDATION_FAILED: meta must be an object';
  end if;
  if p_status = 'failed' and v_error is null then
    raise exception 'VALIDATION_FAILED: a failed run needs an error message';
  end if;
  if p_status <> 'failed' then
    v_error := null;
  end if;
  select * into v_run from public.admin_jobs where id = p_id for update;
  if found then
    if v_run.name <> p_name then
      raise exception 'VALIDATION_FAILED: run id belongs to another job';
    end if;
    if p_status = 'running' then
      return to_jsonb(v_run);
    end if;
    if v_run.status <> 'running' then
      if v_run.status = p_status and v_run.error is not distinct from v_error then
        return to_jsonb(v_run);
      end if;
      raise exception 'ADMIN_JOB_RUN_FINISHED: %', p_id;
    end if;
    update public.admin_jobs
    set status = p_status, error = v_error, meta = meta || v_meta,
        finished_at = greatest(started_at, date_trunc('milliseconds', coalesce(p_finished_at, now())))
    where id = p_id returning * into v_run;
    return to_jsonb(v_run);
  end if;
  if p_status <> 'running' and p_started_at is null then
    raise exception 'ADMIN_JOB_RUN_NOT_FOUND: %', p_id;
  end if;
  insert into public.admin_jobs (id, name, status, started_at, finished_at, error, meta)
  values (
    coalesce(p_id, gen_random_uuid()), p_name, p_status,
    date_trunc('milliseconds', least(coalesce(p_started_at, now()), now())),
    case when p_status = 'running' then null else date_trunc('milliseconds', now()) end,
    v_error, v_meta)
  returning * into v_run;
  return to_jsonb(v_run);
end $$;

create or replace function public.admin_list_job_runs(
  p_name text default null,
  p_status text default null,
  p_cursor_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 26
) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.admin_require_platform_admin();
  return query
    select to_jsonb(r)
    from public.admin_jobs r
    where (p_name is null or r.name = p_name)
      and (p_status is null or r.status = p_status)
      and (p_cursor_at is null or p_cursor_id is null or (r.started_at, r.id) < (p_cursor_at, p_cursor_id))
    order by r.started_at desc, r.id desc
    limit least(greatest(coalesce(p_limit, 26), 1), 101);
end $$;

-- payment_events belongs to the payments module (a later migration): read it only when present,
-- with the columns this function relies on; otherwise there is nothing to list.
create or replace function public.admin_list_webhook_logs(
  p_provider text default null,
  p_event_type text default null,
  p_state text default null,
  p_cursor_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 26
) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.admin_require_platform_admin();
  if p_state is not null and p_state not in ('processed', 'failed', 'pending') then
    raise exception 'VALIDATION_FAILED: unknown state %', p_state;
  end if;
  if to_regclass('public.payment_events') is null or (
    select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'payment_events'
      and column_name in ('id', 'provider', 'event_type', 'received_at')) < 4 then
    return;
  end if;
  return query execute $q$
    select to_jsonb(e) from public.payment_events e
    where ($1::text is null or e.provider = $1)
      and ($2::text is null or e.event_type = $2)
      and ($3::text is null
           or ($3 = 'failed' and to_jsonb(e) ->> 'processing_error' is not null)
           or ($3 = 'pending' and to_jsonb(e) ->> 'processing_error' is null and to_jsonb(e) ->> 'processed_at' is null)
           or ($3 = 'processed' and to_jsonb(e) ->> 'processing_error' is null and to_jsonb(e) ->> 'processed_at' is not null))
      and ($4::timestamptz is null or $5::uuid is null
           or (date_trunc('milliseconds', e.received_at), e.id) < ($4, $5))
    order by date_trunc('milliseconds', e.received_at) desc, e.id desc
    limit $6$q$
    using p_provider, p_event_type, p_state, p_cursor_at, p_cursor_id, least(greatest(coalesce(p_limit, 26), 1), 101);
end $$;

create or replace function public.admin_list_actions(
  p_admin_user_id uuid default null,
  p_organization_id uuid default null,
  p_action_prefix text default null,
  p_cursor_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 26
) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.admin_require_platform_admin();
  return query
    select to_jsonb(a)
    from public.platform_admin_actions a
    where (p_admin_user_id is null or a.admin_user_id = p_admin_user_id)
      and (p_organization_id is null or a.organization_id = p_organization_id)
      and (p_action_prefix is null or starts_with(a.action, p_action_prefix))
      and (p_cursor_at is null or p_cursor_id is null or (a.at, a.id) < (p_cursor_at, p_cursor_id))
    order by a.at desc, a.id desc
    limit least(greatest(coalesce(p_limit, 26), 1), 101);
end $$;

-- -----------------------------------------------------------------------------
-- Grants. Supabase's default privileges grant EXECUTE to anon, authenticated and service_role;
-- `revoke ... from public` does not undo those, so every function is revoked by name and granted
-- back only to who needs it.
-- -----------------------------------------------------------------------------
revoke all on function
  app.admin_iso(timestamptz),
  app.admin_require_platform_admin(),
  app.admin_require_reason(text, text),
  app.admin_normalize_blocklist_value(text, text),
  app.admin_token_hash(text),
  app.admin_actions_immutable(),
  app.admin_record_action(uuid, text, text, text, uuid, jsonb, jsonb, text, uuid),
  app.admin_log_only(uuid, text, text, text, uuid, jsonb, text, uuid),
  app.admin_business_json(public.organizations),
  app.admin_platform_admin_json(uuid),
  app.admin_check_setting(text, jsonb),
  app.admin_check_report_allowed(uuid, text, uuid),
  app.admin_check_my_report(text, uuid),
  app.admin_moderation_cases_guard(),
  app.admin_case_json(public.moderation_cases),
  app.admin_append_risk_signal(uuid, text, text, text, uuid, integer, jsonb, text, text),
  app.admin_is_blocked(text, text),
  app.admin_grant_json(public.impersonation_tokens),
  app.admin_usable_token(text)
from public, anon, authenticated, service_role;

revoke all on function
  public.admin_search_businesses(text, text, text, boolean, text, timestamptz, uuid, integer),
  public.admin_business_overview(uuid),
  public.admin_suspend_org(uuid, text, text),
  public.admin_reactivate_org(uuid, text, text),
  public.admin_log_action(text, text, text, uuid, jsonb, text),
  public.admin_list_verification_requests(text, uuid, uuid, timestamptz, uuid, integer),
  public.admin_decide_verification(uuid, text, text, text),
  public.admin_list_platform_admins(),
  public.admin_grant_platform_admin(uuid, text, text),
  public.admin_revoke_platform_admin(uuid, text, text),
  public.admin_update_settings(jsonb, text),
  public.platform_public_settings(),
  public.admin_upsert_category(text, text, text, text, text, integer, boolean, integer, text),
  public.admin_reorder_categories(text, text[], text),
  public.admin_report_content(text, uuid, uuid, text, text),
  public.admin_list_moderation_cases(text, text, uuid, uuid, timestamptz, uuid, integer),
  public.admin_list_my_reports(timestamptz, uuid, integer),
  public.admin_decide_moderation(uuid, text, text, text, text),
  public.admin_record_risk_signal(uuid, text, text, text, uuid, integer, jsonb, text, text),
  public.admin_list_risk_signals(text, text, uuid, integer, uuid, integer, timestamptz, uuid, integer),
  public.admin_resolve_risk_signal(uuid, text, text, jsonb, text),
  public.admin_repoint_merged_customers(uuid, uuid, uuid[]),
  public.admin_blocklist_match(jsonb),
  public.admin_add_to_blocklist(text, text, text, timestamptz, text),
  public.admin_remove_from_blocklist(uuid, text, text),
  public.admin_list_blocklist(text, text, boolean, timestamptz, uuid, integer),
  public.admin_start_impersonation(uuid, uuid, text, text, inet, text, text),
  public.admin_validate_impersonation(text),
  public.admin_end_impersonation(uuid, text, text),
  public.admin_record_impersonated_action(text, text, text, text, jsonb, text),
  public.admin_system_health(),
  public.admin_list_failed_events(timestamptz, uuid, integer),
  public.admin_retry_event(uuid, text),
  public.admin_record_job(uuid, text, text, timestamptz, timestamptz, text, jsonb),
  public.admin_list_job_runs(text, text, timestamptz, uuid, integer),
  public.admin_list_webhook_logs(text, text, text, timestamptz, uuid, integer),
  public.admin_list_actions(uuid, uuid, text, timestamptz, uuid, integer)
from public, anon, authenticated, service_role;

-- The blocklist check constraint evaluates the normaliser as the writing role.
grant execute on function app.admin_normalize_blocklist_value(text, text) to service_role;
-- The moderation guard runs as the inserting user (direct reports through RLS).
grant execute on function app.admin_check_my_report(text, uuid) to authenticated;
-- Other modules' SQL functions call these in their own transaction; workers may too.
grant execute on function
  app.admin_append_risk_signal(uuid, text, text, text, uuid, integer, jsonb, text, text),
  app.admin_is_blocked(text, text)
to service_role;

-- Admin console (signed-in platform admins; every function checks app.is_platform_admin()).
grant execute on function
  public.admin_search_businesses(text, text, text, boolean, text, timestamptz, uuid, integer),
  public.admin_business_overview(uuid),
  public.admin_suspend_org(uuid, text, text),
  public.admin_reactivate_org(uuid, text, text),
  public.admin_log_action(text, text, text, uuid, jsonb, text),
  public.admin_list_verification_requests(text, uuid, uuid, timestamptz, uuid, integer),
  public.admin_decide_verification(uuid, text, text, text),
  public.admin_list_platform_admins(),
  public.admin_grant_platform_admin(uuid, text, text),
  public.admin_revoke_platform_admin(uuid, text, text),
  public.admin_update_settings(jsonb, text),
  public.admin_upsert_category(text, text, text, text, text, integer, boolean, integer, text),
  public.admin_reorder_categories(text, text[], text),
  public.admin_list_moderation_cases(text, text, uuid, uuid, timestamptz, uuid, integer),
  public.admin_decide_moderation(uuid, text, text, text, text),
  public.admin_list_risk_signals(text, text, uuid, integer, uuid, integer, timestamptz, uuid, integer),
  public.admin_resolve_risk_signal(uuid, text, text, jsonb, text),
  public.admin_add_to_blocklist(text, text, text, timestamptz, text),
  public.admin_remove_from_blocklist(uuid, text, text),
  public.admin_list_blocklist(text, text, boolean, timestamptz, uuid, integer),
  public.admin_start_impersonation(uuid, uuid, text, text, inet, text, text),
  public.admin_end_impersonation(uuid, text, text),
  public.admin_list_failed_events(timestamptz, uuid, integer),
  public.admin_retry_event(uuid, text),
  public.admin_list_job_runs(text, text, timestamptz, uuid, integer),
  public.admin_list_webhook_logs(text, text, text, timestamptz, uuid, integer),
  public.admin_list_actions(uuid, uuid, text, timestamptz, uuid, integer)
to authenticated;

-- Any signed-in user: reporting and their own reports.
grant execute on function
  public.admin_report_content(text, uuid, uuid, text, text),
  public.admin_list_my_reports(timestamptz, uuid, integer)
to authenticated;

-- Platform admins on their session and the service role (server-side composition roots, monitors).
grant execute on function
  public.admin_validate_impersonation(text),
  public.admin_record_impersonated_action(text, text, text, text, jsonb, text),
  public.admin_system_health(),
  public.admin_blocklist_match(jsonb)
to authenticated, service_role;

-- Workers only.
grant execute on function
  public.admin_record_risk_signal(uuid, text, text, text, uuid, integer, jsonb, text, text),
  public.admin_record_job(uuid, text, text, timestamptz, timestamptz, text, jsonb),
  public.admin_repoint_merged_customers(uuid, uuid, uuid[])
to service_role;

-- Everyone, anonymous visitors included.
grant execute on function public.platform_public_settings() to anon, authenticated, service_role;
