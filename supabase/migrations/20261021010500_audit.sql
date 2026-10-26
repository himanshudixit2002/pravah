-- =============================================================================
-- audit: append-only audit log of sensitive actions (who, what, when, before/after, diff, IP or
-- device, correlation id), platform-level audit and impersonation sessions with consent.
-- Writes go through SQL functions only; rows are never updated or deleted except by the
-- retention purge. See docs/modules/audit.md and ADR-0122.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helpers (mirrored in @pravah/audit: computeShallowDiff, FINANCIAL_ACTION_PREFIXES)
-- -----------------------------------------------------------------------------

-- Shallow diff of two snapshots: top-level fields whose value changed, nested values compared
-- structurally but reported whole. A missing side next to an object is a create or a delete.
create or replace function app.audit_shallow_diff(p_before jsonb, p_after jsonb) returns jsonb
language plpgsql immutable as $$
declare
  v_before jsonb;
  v_after jsonb;
  v_key text;
  v_from jsonb;
  v_to jsonb;
  v_diff jsonb := '{}'::jsonb;
begin
  if p_before is null and p_after is null then
    return null;
  end if;
  if (p_before is not null and jsonb_typeof(p_before) <> 'object')
     or (p_after is not null and jsonb_typeof(p_after) <> 'object') then
    if p_before is not distinct from p_after then
      return '{}'::jsonb;
    end if;
    return jsonb_build_object('$value', jsonb_build_object(
      'before', coalesce(p_before, 'null'::jsonb), 'after', coalesce(p_after, 'null'::jsonb)));
  end if;
  v_before := coalesce(p_before, '{}'::jsonb);
  v_after := coalesce(p_after, '{}'::jsonb);
  for v_key in
    select distinct k from (
      select jsonb_object_keys(v_before) as k
      union all
      select jsonb_object_keys(v_after) as k
    ) keys
    order by k
  loop
    v_from := coalesce(v_before -> v_key, 'null'::jsonb);
    v_to := coalesce(v_after -> v_key, 'null'::jsonb);
    if v_from <> v_to then
      v_diff := v_diff || jsonb_build_object(v_key, jsonb_build_object('before', v_from, 'after', v_to));
    end if;
  end loop;
  return v_diff;
end $$;

-- Actions whose entries fall under the financial retention period (prefix match).
create or replace function app.audit_is_financial_action(p_action text) returns boolean
language sql immutable as $$
  select exists (
    select 1 from unnest(array[
      'invoice.', 'credit_note.', 'debit_note.', 'payment.', 'refund.', 'journal.', 'ledger.',
      'accounting_period.', 'bank.', 'subscription.', 'billing.', 'expense.', 'purchase.',
      'vendor_bill.', 'wallet.', 'payout.', 'tax.', 'voucher.', 'coupon.',
      -- reward claims, draws and prizes decide who receives something of value
      'claim.', 'draw.', 'prize.', 'reward.'
    ]) as prefix
    where starts_with(p_action, prefix)
  )
$$;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------

-- Append-only: no updated_at/updated_by/version, because nothing ever changes a row. `occurred_at`
-- is when the audited action happened (event time for handlers); `created_at` is the insert time.
-- `occurred_at` is the keyset pagination key and is stored at millisecond precision: JavaScript
-- clients round-trip timestamps as ms, so a cursor built from a row must compare equal to that row
-- (several entries written in one transaction share `now()` and differ only in the microseconds
-- a Date cannot carry). `app.audit_append` truncates; the check keeps direct writers honest.
create table public.audit_entries (
  id uuid primary key default gen_random_uuid(),
  -- null for platform-level actions (admin console, retention jobs)
  organization_id uuid references public.organizations (id),
  -- no FK to auth.users: the log must outlive deleted accounts
  actor_id uuid,
  actor_type text not null check (actor_type in ('user', 'service', 'system')),
  action text not null check (action ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$' and length(action) <= 200),
  subject_type text not null check (subject_type ~ '^[a-z][a-z0-9_]*$' and length(subject_type) <= 200),
  subject_id text not null check (length(subject_id) between 1 and 200),
  before jsonb,
  after jsonb,
  diff jsonb,
  ip inet,
  device text check (device is null or length(device) <= 500),
  correlation_id text not null check (length(correlation_id) between 1 and 200),
  event_id uuid,
  occurred_at timestamptz not null default date_trunc('milliseconds', now()),
  created_at timestamptz not null default now(),
  check (actor_type <> 'user' or actor_id is not null),
  check (occurred_at = date_trunc('milliseconds', occurred_at))
);
comment on table public.audit_entries is 'Append-only audit log. Insert through audit_record; updates and deletes raise AUDIT_ENTRIES_IMMUTABLE.';

create index audit_entries_organization_occurred_idx on public.audit_entries (organization_id, occurred_at desc, id desc);
-- explain: keyset listing of one organization, newest first; id breaks ties
create index audit_entries_organization_action_idx on public.audit_entries (organization_id, action, occurred_at desc);
-- explain: filter by exact action within an organization
create index audit_entries_subject_idx on public.audit_entries (subject_type, subject_id, occurred_at desc);
-- explain: "history of this record" drawer on any screen
create index audit_entries_actor_occurred_idx on public.audit_entries (actor_id, occurred_at desc) where actor_id is not null;
-- explain: "what did this person do"; system entries have no actor and are excluded
create index audit_entries_platform_occurred_idx on public.audit_entries (occurred_at desc, id desc) where organization_id is null;
-- explain: the admin console's platform scope reads only null-organization rows
create index audit_entries_correlation_id_idx on public.audit_entries (correlation_id);
-- explain: trace every entry of one request across modules
create index audit_entries_occurred_at_idx on public.audit_entries (occurred_at);
-- explain: the retention purge scans by age across all tenants
create unique index audit_entries_event_id_action_idx on public.audit_entries (event_id, action) where event_id is not null;
-- explain: at-least-once event delivery must never produce two entries for one event

-- Only the retention purge may delete, and only while it holds the transaction-local flag.
create or replace function app.audit_entries_immutable() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' and current_setting('app.audit_purge', true) = 'on' then
    return old;
  end if;
  raise exception 'AUDIT_ENTRIES_IMMUTABLE: audit entries cannot be %', lower(tg_op);
end $$;
create trigger audit_entries_immutable before update or delete on public.audit_entries
  for each row execute function app.audit_entries_immutable();
create trigger audit_entries_no_truncate before truncate on public.audit_entries
  for each statement execute function app.audit_entries_immutable();

create table public.impersonation_sessions (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid not null references auth.users (id),
  organization_id uuid not null references public.organizations (id),
  target_user_id uuid not null references auth.users (id),
  consent_reference text not null check (length(consent_reference) between 1 and 200),
  reason text not null check (length(reason) between 1 and 1000),
  status text not null default 'active' check (status in ('active', 'ended')),
  -- keyset key, millisecond precision for the same reason as audit_entries.occurred_at
  started_at timestamptz not null default date_trunc('milliseconds', now()),
  expires_at timestamptz not null,
  ended_at timestamptz,
  ended_by uuid,
  ip inet,
  device text check (device is null or length(device) <= 500),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (expires_at > started_at),
  check ((status = 'ended') = (ended_at is not null)),
  check (ended_at is null or ended_at >= started_at),
  check (admin_user_id <> target_user_id),
  check (started_at = date_trunc('milliseconds', started_at))
);
comment on table public.impersonation_sessions is 'Platform admin "view as" sessions. Written only by audit_start_impersonation / audit_end_impersonation.';
create index impersonation_sessions_organization_started_idx on public.impersonation_sessions (organization_id, started_at desc, id desc);
-- explain: an organization lists the sessions that targeted it, newest first
create index impersonation_sessions_admin_started_idx on public.impersonation_sessions (admin_user_id, started_at desc);
create index impersonation_sessions_target_started_idx on public.impersonation_sessions (target_user_id, started_at desc);
create index impersonation_sessions_active_idx on public.impersonation_sessions (expires_at) where status = 'active';
-- explain: "currently active" view in the admin console
select app.add_standard_triggers('public.impersonation_sessions');

-- -----------------------------------------------------------------------------
-- Internal append (no auth checks): other modules' security-definer functions call this inside
-- their own transaction; the public RPC validates the caller first and then delegates here.
-- -----------------------------------------------------------------------------
create or replace function app.audit_append(
  p_organization_id uuid,
  p_actor_id uuid,
  p_actor_type text,
  p_action text,
  p_subject_type text,
  p_subject_id text,
  p_before jsonb default null,
  p_after jsonb default null,
  p_ip inet default null,
  p_device text default null,
  p_correlation_id text default null,
  p_event_id uuid default null,
  p_occurred_at timestamptz default null
) returns public.audit_entries
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := gen_random_uuid();
  v_row public.audit_entries;
begin
  if p_event_id is not null then
    select * into v_row from public.audit_entries where event_id = p_event_id and action = p_action;
    if found then
      return v_row;
    end if;
  end if;
  insert into public.audit_entries (
    id, organization_id, actor_id, actor_type, action, subject_type, subject_id,
    before, after, diff, ip, device, correlation_id, event_id, occurred_at)
  values (
    v_id, p_organization_id, p_actor_id,
    coalesce(p_actor_type, case when p_actor_id is null then 'system' else 'user' end),
    p_action, p_subject_type, p_subject_id,
    p_before, p_after, app.audit_shallow_diff(p_before, p_after),
    p_ip, p_device, coalesce(p_correlation_id, v_id::text), p_event_id,
    date_trunc('milliseconds', coalesce(p_occurred_at, now())))
  on conflict (event_id, action) where event_id is not null do nothing
  returning * into v_row;
  if v_row.id is null then
    -- a concurrent handler won the race for the same event
    select * into v_row from public.audit_entries where event_id = p_event_id and action = p_action;
  end if;
  return v_row;
end $$;
-- Supabase grants EXECUTE on new functions to anon/authenticated/service_role through default
-- privileges; `revoke ... from public` does not undo those per-role grants, so revoke them by name.
revoke all on function app.audit_append(uuid, uuid, text, text, text, text, jsonb, jsonb, inet, text, text, uuid, timestamptz) from public, anon, authenticated;
grant execute on function app.audit_append(uuid, uuid, text, text, text, text, jsonb, jsonb, inet, text, text, uuid, timestamptz) to service_role;

-- -----------------------------------------------------------------------------
-- Public RPCs
-- -----------------------------------------------------------------------------

-- Records one entry. Signed-in users are always the actor and may write only to organizations they
-- belong to (platform admins: any organization, and platform-level entries). The service role may
-- name the actor and the time, which is how event handlers record on behalf of the real actor.
create or replace function public.audit_record(
  p_action text,
  p_subject_type text,
  p_subject_id text,
  p_organization_id uuid default null,
  p_before jsonb default null,
  p_after jsonb default null,
  p_actor_id uuid default null,
  p_actor_type text default null,
  p_ip inet default null,
  p_device text default null,
  p_correlation_id text default null,
  p_event_id uuid default null,
  p_occurred_at timestamptz default null
) returns public.audit_entries
language plpgsql security definer set search_path = public as $$
declare
  v_role text := auth.role();
  v_uid uuid := auth.uid();
begin
  if v_role = 'service_role' then
    return app.audit_append(
      p_organization_id, p_actor_id,
      coalesce(p_actor_type, case when p_actor_id is null then 'service' else 'user' end),
      p_action, p_subject_type, p_subject_id, p_before, p_after, p_ip, p_device,
      p_correlation_id, p_event_id, p_occurred_at);
  end if;
  if v_role is distinct from 'authenticated' or v_uid is null then
    raise exception 'UNAUTHENTICATED: sign in to record audit entries' using errcode = '28000';
  end if;
  if p_organization_id is null then
    if not app.is_platform_admin() then
      raise exception 'FORBIDDEN: platform-level entries need a platform admin';
    end if;
  elsif not (app.is_member(p_organization_id) or app.is_platform_admin()) then
    raise exception 'FORBIDDEN: not a member of this organization';
  end if;
  -- recording needs membership only, never audit.view: a cashier's actions are logged too.
  -- The event id is ignored like the other overrides: (event_id, action) is unique platform-wide,
  -- so a member who learned an event id could otherwise pre-record it and turn the real handler's
  -- entry into a no-op that returns their row.
  return app.audit_append(
    p_organization_id, v_uid, 'user', p_action, p_subject_type, p_subject_id,
    p_before, p_after, p_ip, p_device, p_correlation_id, null, null);
end $$;
revoke all on function public.audit_record(text, text, text, uuid, jsonb, jsonb, uuid, text, inet, text, text, uuid, timestamptz) from public, anon;
grant execute on function public.audit_record(text, text, text, uuid, jsonb, jsonb, uuid, text, inet, text, text, uuid, timestamptz) to authenticated, service_role;

-- Lists entries newest first with keyset pagination. Security invoker: RLS applies on top of the
-- explicit checks, which exist so a caller learns "forbidden" instead of an empty page.
create or replace function public.audit_list_entries(
  p_scope text default 'organization',
  p_organization_id uuid default null,
  p_id uuid default null,
  p_actor_id uuid default null,
  p_actor_type text default null,
  p_action text default null,
  p_action_prefix text default null,
  p_subject_type text default null,
  p_subject_id text default null,
  p_correlation_id text default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_cursor_occurred_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 26
) returns setof public.audit_entries
language plpgsql stable set search_path = public as $$
declare
  v_service boolean := auth.role() = 'service_role';
begin
  if not v_service and auth.uid() is null then
    raise exception 'UNAUTHENTICATED: sign in to read the audit log' using errcode = '28000';
  end if;
  if p_scope = 'organization' then
    if p_organization_id is null then
      raise exception 'VALIDATION_FAILED: organization required for the organization scope';
    end if;
    if not (v_service or app.is_platform_admin() or app.has_permission(p_organization_id, 'audit.view')) then
      raise exception 'FORBIDDEN: audit.view is required';
    end if;
  elsif p_scope in ('platform', 'all') then
    if not (v_service or app.is_platform_admin()) then
      raise exception 'FORBIDDEN: platform audit is for platform admins';
    end if;
  else
    raise exception 'VALIDATION_FAILED: unknown scope %', p_scope;
  end if;
  return query
    select e.*
    from public.audit_entries e
    where (p_scope <> 'organization' or e.organization_id = p_organization_id)
      and (p_scope <> 'platform' or e.organization_id is null)
      and (p_id is null or e.id = p_id)
      and (p_actor_id is null or e.actor_id = p_actor_id)
      and (p_actor_type is null or e.actor_type = p_actor_type)
      and (p_action is null or e.action = p_action)
      and (p_action_prefix is null or starts_with(e.action, p_action_prefix))
      and (p_subject_type is null or e.subject_type = p_subject_type)
      and (p_subject_id is null or e.subject_id = p_subject_id)
      and (p_correlation_id is null or e.correlation_id = p_correlation_id)
      and (p_from is null or e.occurred_at >= p_from)
      and (p_to is null or e.occurred_at < p_to)
      -- exact comparison is safe: occurred_at is stored at the millisecond precision cursors carry
      and (p_cursor_occurred_at is null or p_cursor_id is null
           or (e.occurred_at, e.id) < (p_cursor_occurred_at, p_cursor_id))
    order by e.occurred_at desc, e.id desc
    limit least(greatest(coalesce(p_limit, 26), 1), 101);
end $$;
revoke all on function public.audit_list_entries(text, uuid, uuid, uuid, text, text, text, text, text, text, timestamptz, timestamptz, timestamptz, uuid, integer) from public, anon;
grant execute on function public.audit_list_entries(text, uuid, uuid, uuid, text, text, text, text, text, text, timestamptz, timestamptz, timestamptz, uuid, integer) to authenticated, service_role;

-- Retention: deletes entries older than their period and records the purge as a platform entry.
-- Floors mirror MIN_RETENTION_DAYS / MIN_FINANCIAL_RETENTION_DAYS in @pravah/audit. The purge is
-- platform-wide, so it is for the scheduled job only: the grant below is the first line and the
-- role check in the body the second, in case a grant ever leaks (Supabase default privileges).
create or replace function public.audit_purge_expired(
  p_default_days integer default 1095,
  p_financial_days integer default 2555,
  p_limit integer default 10000
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_deleted integer := 0;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'FORBIDDEN: the retention purge runs with the service role only';
  end if;
  if p_default_days is null or p_default_days < 365 or p_financial_days is null or p_financial_days < 2555 then
    raise exception 'AUDIT_RETENTION_BELOW_MINIMUM: default >= 365 days and financial >= 2555 days';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100000 then
    raise exception 'VALIDATION_FAILED: limit must be between 1 and 100000';
  end if;
  perform set_config('app.audit_purge', 'on', true);
  with doomed as (
    select e.id
    from public.audit_entries e
    where e.occurred_at < now() - make_interval(days =>
      case when app.audit_is_financial_action(e.action) then p_financial_days else p_default_days end)
    order by e.occurred_at
    limit p_limit
    for update skip locked
  )
  delete from public.audit_entries a using doomed where a.id = doomed.id;
  get diagnostics v_deleted = row_count;
  perform set_config('app.audit_purge', 'off', true);
  if v_deleted > 0 then
    perform app.audit_append(
      null, null, 'system', 'platform.audit.purged', 'audit_log', 'retention', null,
      jsonb_build_object('deleted', v_deleted, 'defaultDays', p_default_days, 'financialDays', p_financial_days),
      null, null, 'purge-' || to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), null, null);
  end if;
  return v_deleted;
end $$;
revoke all on function public.audit_purge_expired(integer, integer, integer) from public, anon, authenticated;
grant execute on function public.audit_purge_expired(integer, integer, integer) to service_role;

-- Starts a "view as" session. Only a signed-in platform admin (never the service role) may do so,
-- the target must be an active member of the organization, and consent must be on record.
create or replace function public.audit_start_impersonation(
  p_organization_id uuid,
  p_target_user_id uuid,
  p_consent_reference text,
  p_reason text,
  p_max_minutes integer default 60,
  p_ip inet default null,
  p_device text default null,
  p_correlation_id text default null
) returns public.impersonation_sessions
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid := auth.uid();
  v_started timestamptz := date_trunc('milliseconds', now());
  v_session public.impersonation_sessions;
begin
  if auth.role() is distinct from 'authenticated' or v_admin is null then
    raise exception 'UNAUTHENTICATED: sign in as a platform admin' using errcode = '28000';
  end if;
  if not app.is_platform_admin() then
    raise exception 'FORBIDDEN: impersonation is for platform admins';
  end if;
  if p_target_user_id = v_admin then
    raise exception 'AUDIT_SELF_IMPERSONATION: you cannot impersonate yourself';
  end if;
  if coalesce(length(trim(p_consent_reference)), 0) = 0 or length(trim(p_consent_reference)) > 200 then
    raise exception 'AUDIT_CONSENT_REQUIRED: a consent reference is required';
  end if;
  if coalesce(length(trim(p_reason)), 0) = 0 or length(trim(p_reason)) > 1000 then
    raise exception 'VALIDATION_FAILED: reason is required (max 1000 characters)';
  end if;
  if p_max_minutes is null or p_max_minutes < 1 or p_max_minutes > 240 then
    raise exception 'AUDIT_INVALID_IMPERSONATION_DURATION: 1 to 240 minutes';
  end if;
  if not exists (select 1 from public.organizations where id = p_organization_id) then
    raise exception 'NOT_FOUND: organization';
  end if;
  if not exists (
    select 1 from public.organization_members
    where organization_id = p_organization_id and user_id = p_target_user_id and status = 'active'
  ) then
    raise exception 'NOT_FOUND: target user is not an active member of the organization';
  end if;
  insert into public.impersonation_sessions (
    admin_user_id, organization_id, target_user_id, consent_reference, reason, status,
    started_at, expires_at, ip, device, created_by, updated_by)
  values (
    v_admin, p_organization_id, p_target_user_id, trim(p_consent_reference), trim(p_reason), 'active',
    v_started, v_started + make_interval(mins => p_max_minutes), p_ip, p_device, v_admin, v_admin)
  returning * into v_session;
  perform app.audit_append(
    p_organization_id, v_admin, 'user', 'platform.impersonation.started', 'user', p_target_user_id::text,
    null,
    jsonb_build_object(
      'sessionId', v_session.id, 'organizationId', p_organization_id,
      'consentReference', v_session.consent_reference, 'reason', v_session.reason,
      'expiresAt', to_char(v_session.expires_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
    p_ip, p_device, p_correlation_id, null, null);
  return v_session;
end $$;
revoke all on function public.audit_start_impersonation(uuid, uuid, text, text, integer, inet, text, text) from public, anon, service_role;
grant execute on function public.audit_start_impersonation(uuid, uuid, text, text, integer, inet, text, text) to authenticated;

-- Ends an active session early. Any platform admin may end any session; expiry needs no call.
create or replace function public.audit_end_impersonation(
  p_session_id uuid,
  p_correlation_id text default null
) returns public.impersonation_sessions
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid := auth.uid();
  v_session public.impersonation_sessions;
begin
  if auth.role() is distinct from 'authenticated' or v_admin is null then
    raise exception 'UNAUTHENTICATED: sign in as a platform admin' using errcode = '28000';
  end if;
  if not app.is_platform_admin() then
    raise exception 'FORBIDDEN: impersonation is for platform admins';
  end if;
  select * into v_session from public.impersonation_sessions where id = p_session_id for update;
  if not found then
    raise exception 'AUDIT_IMPERSONATION_NOT_FOUND: no such session';
  end if;
  if v_session.status <> 'active' or v_session.expires_at <= now() then
    raise exception 'AUDIT_IMPERSONATION_NOT_ACTIVE: the session already ended or expired';
  end if;
  update public.impersonation_sessions
  set status = 'ended', ended_at = now(), ended_by = v_admin, updated_by = v_admin
  where id = p_session_id
  returning * into v_session;
  perform app.audit_append(
    v_session.organization_id, v_admin, 'user', 'platform.impersonation.ended', 'user', v_session.target_user_id::text,
    jsonb_build_object('sessionId', v_session.id, 'status', 'active'),
    jsonb_build_object(
      'sessionId', v_session.id, 'status', 'ended',
      'durationSeconds', round(extract(epoch from (v_session.ended_at - v_session.started_at)))::integer),
    null, null, p_correlation_id, null, null);
  return v_session;
end $$;
revoke all on function public.audit_end_impersonation(uuid, text) from public, anon, service_role;
grant execute on function public.audit_end_impersonation(uuid, text) to authenticated;

-- Lists sessions newest first. Platform admins see everything; organization members with
-- audit.view see the sessions that targeted their organization.
create or replace function public.audit_list_impersonation_sessions(
  p_organization_id uuid default null,
  p_id uuid default null,
  p_admin_user_id uuid default null,
  p_target_user_id uuid default null,
  p_active_only boolean default false,
  p_cursor_started_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 26
) returns setof public.impersonation_sessions
language plpgsql stable set search_path = public as $$
declare
  v_service boolean := auth.role() = 'service_role';
begin
  if not v_service and auth.uid() is null then
    raise exception 'UNAUTHENTICATED: sign in to read impersonation sessions' using errcode = '28000';
  end if;
  if not (v_service or app.is_platform_admin()) then
    if p_organization_id is null then
      raise exception 'VALIDATION_FAILED: organization required';
    end if;
    if not app.has_permission(p_organization_id, 'audit.view') then
      raise exception 'FORBIDDEN: audit.view is required';
    end if;
  end if;
  return query
    select s.*
    from public.impersonation_sessions s
    where (p_organization_id is null or s.organization_id = p_organization_id)
      and (p_id is null or s.id = p_id)
      and (p_admin_user_id is null or s.admin_user_id = p_admin_user_id)
      and (p_target_user_id is null or s.target_user_id = p_target_user_id)
      and (not coalesce(p_active_only, false) or (s.status = 'active' and s.expires_at > now()))
      and (p_cursor_started_at is null or p_cursor_id is null
           or (s.started_at, s.id) < (p_cursor_started_at, p_cursor_id))
    order by s.started_at desc, s.id desc
    limit least(greatest(coalesce(p_limit, 26), 1), 101);
end $$;
revoke all on function public.audit_list_impersonation_sessions(uuid, uuid, uuid, uuid, boolean, timestamptz, uuid, integer) from public, anon;
grant execute on function public.audit_list_impersonation_sessions(uuid, uuid, uuid, uuid, boolean, timestamptz, uuid, integer) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Row Level Security and privileges
-- -----------------------------------------------------------------------------
alter table public.audit_entries enable row level security;
alter table public.impersonation_sessions enable row level security;

-- Reading needs audit.view on the organization; platform admins read everything, including
-- platform-level entries. There are deliberately no insert/update/delete policies.
create policy audit_entries_select_viewers on public.audit_entries for select to authenticated
  using (app.is_platform_admin() or (organization_id is not null and app.has_permission(organization_id, 'audit.view')));

create policy impersonation_sessions_select_viewers on public.impersonation_sessions for select to authenticated
  using (app.is_platform_admin() or app.has_permission(organization_id, 'audit.view'));

-- Table privileges. Supabase's default privileges grant every privilege on every new table to anon,
-- authenticated and service_role directly, leaving RLS as the only barrier, so both tables are revoked
-- by name and granted back exactly: nothing for anon; select for members (the policies above decide
-- the rows). Inserts go only through the security-definer functions, for every role including the
-- service role, which reads the log (audit_list_entries runs as the caller) but never writes it
-- directly; the immutability trigger covers superusers for update/delete as well. Sessions are
-- written by audit_start_impersonation / audit_end_impersonation; the service role keeps its default
-- table privileges there.
revoke all on public.audit_entries, public.impersonation_sessions from anon, authenticated;
revoke all on public.audit_entries from service_role;
grant select on public.audit_entries, public.impersonation_sessions to authenticated;
grant select on public.audit_entries to service_role;
