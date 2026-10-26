-- =============================================================================
-- notifications: push token registry, in-app inbox, per-category preferences and delivery tracking.
-- Writes that span tables (enqueue) and user-scoped reads/writes (mark read, unread count, token
-- registration) are SQL functions; everything else goes through RLS. See docs/modules/notifications.md.
-- =============================================================================

insert into public.permissions (key, group_key, description) values
  ('notification.dispatch', 'notifications', 'Run notification delivery jobs (send pending, digests, receipts)')
on conflict (key) do nothing;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  token text not null unique check (length(token) between 1 and 512),
  platform text not null check (platform in ('android', 'ios', 'web')),
  device_id text check (device_id is null or length(device_id) <= 200),
  app_version text check (app_version is null or length(app_version) <= 50),
  last_seen_at timestamptz not null default now(),
  -- Set on logout or when the provider reports the device is gone; re-registration clears it.
  invalidated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.push_tokens is 'One row per device token. A token belongs to exactly one user at a time.';
-- explain: fan-out loads the active devices of each recipient
create index push_tokens_user_id_active_idx on public.push_tokens (user_id) where invalidated_at is null;
select app.add_standard_triggers('public.push_tokens');

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  organization_id uuid references public.organizations (id) on delete set null,
  template_key text not null check (length(template_key) between 1 and 100),
  template_version integer not null check (template_version > 0),
  category text not null check (category in (
    'orders', 'claims', 'vouchers', 'draws', 'inventory', 'invoices', 'plan', 'team', 'security', 'announcements')),
  title text not null,
  body text not null,
  deep_link text,
  data jsonb not null default '{}',
  read_at timestamptz,
  created_at timestamptz not null default now(),
  -- Pending until this instant (quiet hours, digest window, reminder); null means immediate.
  scheduled_for timestamptz,
  dedupe_key text check (dedupe_key is null or length(dedupe_key) <= 200),
  -- Set when a digest push summarised this row together with others.
  batch_id uuid,
  -- When the row surfaces in the inbox: deferred rows appear only once due.
  visible_at timestamptz generated always as (coalesce(scheduled_for, created_at)) stored,
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.notifications is 'In-app inbox. Also the anchor every delivery (push, email, ...) hangs off.';
create index notifications_user_id_created_at_idx on public.notifications (user_id, created_at desc);
-- explain: badge count = unread rows of one user
create index notifications_user_id_unread_idx on public.notifications (user_id) where read_at is null;
-- explain: inbox keyset pagination orders by (visible_at desc, id desc)
create index notifications_user_id_visible_at_idx on public.notifications (user_id, visible_at desc, id desc);
-- explain: dedupe looks up the newest row with the same key inside a time window
create index notifications_user_id_dedupe_key_idx on public.notifications (user_id, dedupe_key, created_at desc) where dedupe_key is not null;
-- explain: the send-pending and digest jobs scan rows that are scheduled and not yet batched
create index notifications_scheduled_for_idx on public.notifications (scheduled_for) where scheduled_for is not null and batch_id is null;
create index notifications_batch_id_idx on public.notifications (batch_id) where batch_id is not null;
select app.add_standard_triggers('public.notifications');

create table public.notification_preferences (
  user_id uuid not null references auth.users (id) on delete cascade,
  category text not null check (category in (
    'orders', 'claims', 'vouchers', 'draws', 'inventory', 'invoices', 'plan', 'team', 'security', 'announcements')),
  push boolean not null default true,
  in_app boolean not null default true,
  email boolean not null default false,
  quiet_hours_start time,
  quiet_hours_end time,
  timezone text check (timezone is null or length(timezone) between 1 and 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (user_id, category),
  constraint notification_preferences_quiet_hours_pair check ((quiet_hours_start is null) = (quiet_hours_end is null)),
  constraint notification_preferences_quiet_hours_distinct check (quiet_hours_start is null or quiet_hours_start <> quiet_hours_end),
  -- The inbox toggle is the category master switch: push and email cannot be on without it.
  constraint notification_preferences_in_app_master check (in_app or (not push and not email))
);
comment on table public.notification_preferences is 'Per-user, per-category channel toggles and quiet hours. Missing rows mean defaults.';
select app.add_standard_triggers('public.notification_preferences');

create table public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications (id) on delete cascade,
  channel text not null check (channel in ('push', 'in_app', 'email', 'sms', 'whatsapp')),
  provider text not null,
  -- Push token, email address or phone the delivery targets; null for the inbox.
  recipient text,
  provider_message_id text,
  status text not null default 'queued' check (status in ('queued', 'sent', 'delivered', 'failed', 'invalid_token')),
  error text,
  attempts integer not null default 0 check (attempts >= 0),
  sent_at timestamptz,
  receipt_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.notification_deliveries is 'One attempt-tracking row per (notification, channel, recipient). Worker-only.';
create index notification_deliveries_notification_id_idx on public.notification_deliveries (notification_id);
-- explain: the due scan asks "does this notification still have a queued delivery?"
create index notification_deliveries_queued_idx on public.notification_deliveries (notification_id) where status = 'queued';
-- explain: the receipt job polls sent pushes whose receipt was never checked, oldest first
create index notification_deliveries_awaiting_receipt_idx on public.notification_deliveries (provider, sent_at)
  where status = 'sent' and receipt_checked_at is null and provider_message_id is not null;
create index notification_deliveries_provider_message_id_idx on public.notification_deliveries (provider_message_id) where provider_message_id is not null;
select app.add_standard_triggers('public.notification_deliveries');

-- -----------------------------------------------------------------------------
-- Row Level Security: users see and touch only their own rows; the worker (service role) does the rest.
-- -----------------------------------------------------------------------------
alter table public.push_tokens enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.notification_deliveries enable row level security;

create policy push_tokens_select_owner on public.push_tokens for select to authenticated
  using (user_id = auth.uid());
create policy push_tokens_insert_owner on public.push_tokens for insert to authenticated
  with check (user_id = auth.uid());
create policy push_tokens_update_owner on public.push_tokens for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy push_tokens_delete_owner on public.push_tokens for delete to authenticated
  using (user_id = auth.uid());

create policy notifications_select_owner on public.notifications for select to authenticated
  using (user_id = auth.uid());
create policy notifications_update_owner on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy notification_preferences_all_owner on public.notification_preferences for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Table privileges: nothing here is public, so anon holds none (Supabase's default privileges would
-- otherwise hand it every privilege, leaving RLS as the only barrier). Users keep exactly the
-- operations their policies allow. Revoking a table privilege also drops its column grants, so the
-- read-marker column grant comes after the revoke.
revoke all on public.push_tokens, public.notifications, public.notification_preferences, public.notification_deliveries
from anon, authenticated;
grant select, insert, update, delete on public.push_tokens, public.notification_preferences to authenticated;
-- Inserts come from the worker only; users may change nothing but the read marker.
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
-- notification_deliveries: service role only (no policies, no grants to users).

-- -----------------------------------------------------------------------------
-- Functions: user-facing (authenticated)
-- -----------------------------------------------------------------------------

-- Marks the caller's notifications read; ids of other users are ignored. Returns rows changed.
create or replace function public.notifications_mark_read(p_ids uuid[]) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_count integer;
begin
  if v_user is null then
    raise exception 'UNAUTHENTICATED: sign in' using errcode = '28000';
  end if;
  update public.notifications
     set read_at = now(), updated_by = v_user
   where user_id = v_user and id = any (coalesce(p_ids, '{}')) and read_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- Marks every visible, unread notification of the caller read. Returns rows changed.
create or replace function public.notifications_mark_all_read() returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_count integer;
begin
  if v_user is null then
    raise exception 'UNAUTHENTICATED: sign in' using errcode = '28000';
  end if;
  update public.notifications
     set read_at = now(), updated_by = v_user
   where user_id = v_user and read_at is null and visible_at <= now();
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- Badge count: unread rows that are already visible (deferred rows do not count until due).
create or replace function public.notifications_unread_count() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::integer
    from public.notifications
   where user_id = auth.uid() and read_at is null and visible_at <= now()
$$;

-- Upsert by token. A token that belonged to another user moves to the caller (shared device, new login).
create or replace function public.notifications_register_push_token(
  p_id uuid,
  p_token text,
  p_platform text,
  p_device_id text default null,
  p_app_version text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_token text := btrim(coalesce(p_token, ''));
  v_row public.push_tokens%rowtype;
begin
  if v_user is null then
    raise exception 'UNAUTHENTICATED: sign in' using errcode = '28000';
  end if;
  if v_token = '' or length(v_token) > 512 then
    raise exception 'NOTIFICATION_PUSH_TOKEN_INVALID: token length';
  end if;
  if p_platform is null or p_platform not in ('android', 'ios', 'web') then
    raise exception 'VALIDATION_FAILED: platform';
  end if;
  insert into public.push_tokens (id, user_id, token, platform, device_id, app_version, last_seen_at, created_by, updated_by)
  values (coalesce(p_id, gen_random_uuid()), v_user, v_token, p_platform, p_device_id, p_app_version, now(), v_user, v_user)
  on conflict (token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        device_id = excluded.device_id,
        app_version = excluded.app_version,
        last_seen_at = now(),
        invalidated_at = null,
        updated_by = excluded.user_id
  returning * into v_row;
  return to_jsonb(v_row);
end $$;

-- Logout: hides the device from the caller's pushes. True when a row changed.
create or replace function public.notifications_unregister_push_token(p_token text) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_count integer;
begin
  if v_user is null then
    raise exception 'UNAUTHENTICATED: sign in' using errcode = '28000';
  end if;
  update public.push_tokens
     set invalidated_at = now(), updated_by = v_user
   where token = btrim(coalesce(p_token, '')) and user_id = v_user and invalidated_at is null;
  get diagnostics v_count = row_count;
  return v_count > 0;
end $$;

-- Supabase's default privileges grant EXECUTE on every new public function to anon, authenticated and
-- service_role directly (not through PUBLIC), so each function is revoked from all of them by name and
-- granted back to exactly its callers; supabase/tests/notifications.sql checks the matrix. These act
-- on auth.uid() only, so they belong to the signed-in user alone.
revoke all on function
  public.notifications_mark_read(uuid[]),
  public.notifications_mark_all_read(),
  public.notifications_unread_count(),
  public.notifications_register_push_token(uuid, text, text, text, text),
  public.notifications_unregister_push_token(text)
from public, anon, authenticated, service_role;
grant execute on function
  public.notifications_mark_read(uuid[]),
  public.notifications_mark_all_read(),
  public.notifications_unread_count(),
  public.notifications_register_push_token(uuid, text, text, text, text),
  public.notifications_unregister_push_token(text)
to authenticated;

-- -----------------------------------------------------------------------------
-- Functions: worker side (service role)
-- -----------------------------------------------------------------------------

-- One unit of work: dedupe check, inbox row, delivery rows and the NotificationDispatched event.
-- Returns {notification, deliveries, deduplicated}. The dedupe lock serialises concurrent enqueues of
-- the same key for the same user so two workers cannot both insert.
create or replace function public.notifications_enqueue(
  p_id uuid,
  p_user_id uuid,
  p_organization_id uuid,
  p_template_key text,
  p_template_version integer,
  p_category text,
  p_title text,
  p_body text,
  p_deep_link text,
  p_data jsonb,
  p_created_at timestamptz,
  p_scheduled_for timestamptz,
  p_dedupe_key text,
  p_dedupe_since timestamptz,
  p_deliveries jsonb,
  p_correlation_id text default null,
  p_causation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_existing public.notifications%rowtype;
  v_notification public.notifications%rowtype;
  v_delivery jsonb;
  v_channels text[];
  v_created timestamptz := coalesce(p_created_at, now());
begin
  if p_user_id is null then
    raise exception 'VALIDATION_FAILED: user_id is required';
  end if;
  if p_dedupe_key is not null and p_dedupe_since is not null then
    perform pg_advisory_xact_lock(hashtext(p_user_id::text || ':' || p_dedupe_key));
    select * into v_existing
      from public.notifications
     where user_id = p_user_id and dedupe_key = p_dedupe_key and created_at >= p_dedupe_since
     order by created_at desc
     limit 1;
    if found then
      return jsonb_build_object(
        'notification', to_jsonb(v_existing),
        'deliveries', (select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at, d.id), '[]'::jsonb)
                         from public.notification_deliveries d where d.notification_id = v_existing.id),
        'deduplicated', true);
    end if;
  end if;

  insert into public.notifications (
    id, user_id, organization_id, template_key, template_version, category, title, body, deep_link, data,
    created_at, scheduled_for, dedupe_key)
  values (
    coalesce(p_id, gen_random_uuid()), p_user_id, p_organization_id, p_template_key, p_template_version, p_category,
    p_title, p_body, p_deep_link, coalesce(p_data, '{}'::jsonb), v_created, p_scheduled_for, p_dedupe_key)
  returning * into v_notification;

  for v_delivery in select value from jsonb_array_elements(coalesce(p_deliveries, '[]'::jsonb)) loop
    insert into public.notification_deliveries (id, notification_id, channel, provider, recipient, status, sent_at, created_at)
    values (
      coalesce((v_delivery ->> 'id')::uuid, gen_random_uuid()),
      v_notification.id,
      v_delivery ->> 'channel',
      coalesce(v_delivery ->> 'provider', 'unknown'),
      v_delivery ->> 'recipient',
      coalesce(v_delivery ->> 'status', 'queued'),
      case when v_delivery ->> 'status' = 'delivered' then v_created else null end,
      v_created);
  end loop;

  select coalesce(array_agg(distinct channel), '{}') into v_channels
    from public.notification_deliveries where notification_id = v_notification.id;

  perform app.append_event(
    'NotificationDispatched', 1, p_organization_id, null,
    jsonb_build_object(
      'notificationId', v_notification.id,
      'userId', p_user_id,
      'templateKey', p_template_key,
      'channels', to_jsonb(v_channels),
      'at', to_char(v_created at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
    p_correlation_id, p_causation_id);

  return jsonb_build_object(
    'notification', to_jsonb(v_notification),
    'deliveries', (select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at, d.id), '[]'::jsonb)
                     from public.notification_deliveries d where d.notification_id = v_notification.id),
    'deduplicated', false);
end $$;

-- Not-yet-batched notifications that need a send: scheduled ones whose time has come, plus immediate
-- ones a failed attempt left queued. Immediate rows with attempts = 0 belong to the caller that just
-- enqueued them, so a concurrent job never double-sends.
create or replace function public.notifications_due(p_now timestamptz, p_limit integer default 200)
returns setof public.notifications
language sql stable security definer set search_path = public as $$
  select n.*
    from public.notifications n
   where n.batch_id is null
     and exists (
       select 1 from public.notification_deliveries d
        where d.notification_id = n.id and d.status = 'queued'
          and (case when n.scheduled_for is not null then n.scheduled_for <= p_now else d.attempts > 0 end))
   order by n.visible_at, n.id
   limit greatest(coalesce(p_limit, 200), 1)
$$;

-- Active members holding a permission (owners hold '*').
create or replace function public.notifications_member_user_ids(p_org uuid, p_permission text)
returns table (user_id uuid)
language sql stable security definer set search_path = public as $$
  select distinct m.user_id
    from public.organization_members m
    join public.roles r on r.id = m.role_id
   where m.organization_id = p_org and m.status = 'active'
     and ('*' = any (r.permissions) or p_permission = any (r.permissions))
$$;

-- Email, phone, locale and zone per user. The identity profile table is optional at migration time.
create or replace function public.notifications_user_contacts(p_user_ids uuid[])
returns table (user_id uuid, email text, phone text, locale text, timezone text)
language plpgsql stable security definer set search_path = public as $$
begin
  if to_regclass('public.user_profiles') is not null then
    begin
      return query execute
        'select u.id, u.email::text, u.phone::text, p.locale::text, p.timezone::text
           from auth.users u
           left join public.user_profiles p on p.id = u.id
          where u.id = any ($1)'
        using p_user_ids;
      return;
    exception when undefined_column then
      null; -- profile table without these columns: fall through to the bare lookup
    end;
  end if;
  return query
    select u.id, u.email::text, u.phone::text, null::text, null::text
      from auth.users u
     where u.id = any (p_user_ids);
end $$;

-- The account behind an email or phone, for invites that address people rather than ids.
create or replace function public.notifications_user_by_contact(p_email text, p_phone text)
returns uuid
language sql stable security definer set search_path = public as $$
  select u.id
    from auth.users u
   where (p_email is not null and btrim(p_email) <> '' and lower(u.email::text) = lower(btrim(p_email)))
      or (p_phone is not null and btrim(p_phone) <> '' and u.phone::text = btrim(p_phone))
   order by u.created_at
   limit 1
$$;

-- customerId -> userId for linked customers. The customers table is optional at migration time.
create or replace function public.notifications_customer_users(p_customer_ids uuid[])
returns table (customer_id uuid, user_id uuid)
language plpgsql stable security definer set search_path = public as $$
begin
  if to_regclass('public.customers') is null then
    return;
  end if;
  begin
    return query execute
      'select c.id, c.user_id from public.customers c where c.id = any ($1) and c.user_id is not null'
      using p_customer_ids;
  exception when undefined_column then
    return;
  end;
end $$;

-- Worker only: these read contacts and memberships across users and tenants, and write any inbox.
revoke all on function
  public.notifications_enqueue(uuid, uuid, uuid, text, integer, text, text, text, text, jsonb, timestamptz, timestamptz, text, timestamptz, jsonb, text, text),
  public.notifications_due(timestamptz, integer),
  public.notifications_member_user_ids(uuid, text),
  public.notifications_user_contacts(uuid[]),
  public.notifications_user_by_contact(text, text),
  public.notifications_customer_users(uuid[])
from public, anon, authenticated, service_role;
grant execute on function
  public.notifications_enqueue(uuid, uuid, uuid, text, integer, text, text, text, text, jsonb, timestamptz, timestamptz, text, timestamptz, jsonb, text, text),
  public.notifications_due(timestamptz, integer),
  public.notifications_member_user_ids(uuid, text),
  public.notifications_user_contacts(uuid[]),
  public.notifications_user_by_contact(text, text),
  public.notifications_customer_users(uuid[])
to service_role;
