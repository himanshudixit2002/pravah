-- =============================================================================
-- identity-access: user profiles (+ preferences), sessions and devices, data export jobs,
-- auth.users triggers, RLS and the identity_* SQL functions. See docs/modules/identity-access.md.
-- Supabase Auth owns credentials, OTPs, tokens and MFA secrets (ADR-0013); nothing here stores them.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.user_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (length(display_name) between 1 and 80),
  avatar_file_id uuid,
  -- Denormalised from auth.users by the triggers below so other modules can match verified
  -- contacts without reading the auth schema. Never written by clients (see the column guard).
  email citext,
  phone text,
  email_verified_at timestamptz,
  phone_verified_at timestamptz,
  locale text not null default 'en-IN' check (locale in ('en-IN', 'hi-IN')),
  timezone text not null default 'Asia/Kolkata',
  theme text not null default 'system' check (theme in ('system', 'light', 'dark')),
  -- Open-ended preferences ({ "reducedMotion": bool, ... }); shape documented by PreferencesDtoSchema.
  preferences jsonb not null default '{}',
  marketing_consent boolean not null default false,
  -- Append-only [{ key, granted, at, source }]; the DPDP accountability trail.
  consent_log jsonb not null default '[]',
  -- Null until RegisterUser ran; the auth trigger creates the row before that.
  registered_at timestamptz,
  registration_method text check (
    registration_method is null or registration_method in ('password', 'magic_link', 'phone_otp', 'google')
  ),
  deletion_requested_at timestamptz,
  deleted_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (deleted_at is null or deletion_requested_at is not null)
);
comment on table public.user_profiles is 'One row per auth user: profile, preferences, consent and account lifecycle.';
-- explain: the customers module links users to customer records by verified phone/email.
create index user_profiles_email_idx on public.user_profiles (email) where email is not null;
create index user_profiles_phone_idx on public.user_profiles (phone) where phone is not null;
-- explain: the deletion sweeper scans only profiles with a pending deletion.
create index user_profiles_deletion_due_idx on public.user_profiles (deletion_requested_at)
  where deletion_requested_at is not null and deleted_at is null;
select app.add_standard_triggers('public.user_profiles');

create table public.user_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The session_id claim of the Supabase JWT (one per refresh-token family). Not a secret.
  supabase_session_id text not null check (length(supabase_session_id) between 1 and 128),
  device_label text check (device_label is null or length(device_label) <= 120),
  platform text not null check (platform in ('web', 'android', 'ios')),
  user_agent text check (user_agent is null or length(user_agent) <= 512),
  ip_address inet,
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (user_id, supabase_session_id)
);
comment on table public.user_sessions is 'Device/session metadata for the "active sessions" screen and new-login alerts. Tokens live in Supabase Auth only.';
-- explain: device list ordered by recency and the 30-day new-device window scan share this index.
create index user_sessions_user_id_last_seen_idx on public.user_sessions (user_id, last_seen_at desc);
create index user_sessions_user_id_active_idx on public.user_sessions (user_id) where revoked_at is null;
select app.add_standard_triggers('public.user_sessions');

create table public.data_export_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  file_id uuid,
  requested_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  error text check (error is null or length(error) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (status <> 'done' or file_id is not null)
);
comment on table public.data_export_jobs is '"Export my data" requests; a worker fulfils them and stores the archive through the files module.';
create index data_export_jobs_user_id_requested_at_idx on public.data_export_jobs (user_id, requested_at desc);
-- explain: the worker polls the oldest pending job.
create index data_export_jobs_pending_idx on public.data_export_jobs (requested_at)
  where status in ('queued', 'running');
-- explain: one pending export per user is a constraint, not just a check inside the function.
create unique index data_export_jobs_one_pending_per_user_idx on public.data_export_jobs (user_id)
  where status in ('queued', 'running');
select app.add_standard_triggers('public.data_export_jobs');

-- -----------------------------------------------------------------------------
-- Column guard: clients may edit profile fields, never contact, registration or lifecycle columns.
-- Security definer functions run as their owner, so they (and the service role) pass through.
-- -----------------------------------------------------------------------------
create or replace function app.identity_protect_profile_columns() returns trigger
language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') and (
    new.id <> old.id
    or new.email is distinct from old.email
    or new.phone is distinct from old.phone
    or new.email_verified_at is distinct from old.email_verified_at
    or new.phone_verified_at is distinct from old.phone_verified_at
    or new.registered_at is distinct from old.registered_at
    or new.registration_method is distinct from old.registration_method
    or new.deletion_requested_at is distinct from old.deletion_requested_at
    or new.deleted_at is distinct from old.deleted_at
    or new.created_at <> old.created_at
    or new.created_by is distinct from old.created_by
  ) then
    raise exception 'FORBIDDEN: identity columns are managed by the platform' using errcode = '42501';
  end if;
  if old.deleted_at is not null and current_user in ('authenticated', 'anon') then
    raise exception 'IDENTITY_ACCOUNT_DELETED: this account has been deleted';
  end if;
  return new;
end $$;
create trigger user_profiles_protect_columns before update on public.user_profiles
  for each row execute function app.identity_protect_profile_columns();

-- -----------------------------------------------------------------------------
-- auth.users triggers: a profile row exists for every auth user; contact columns follow auth.
-- `to_jsonb(new)` keeps the functions valid on the stub auth schema that lacks the *_confirmed_at columns.
-- -----------------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb := to_jsonb(new);
  v_meta jsonb := coalesce(v_row -> 'raw_user_meta_data', '{}'::jsonb);
  v_name text;
begin
  v_name := nullif(trim(coalesce(v_meta ->> 'display_name', v_meta ->> 'full_name', v_meta ->> 'name', '')), '');
  if v_name is null then
    v_name := coalesce(
      nullif(split_part(coalesce(v_row ->> 'email', ''), '@', 1), ''),
      case when v_row ->> 'phone' is not null then 'User ' || right(v_row ->> 'phone', 4) end,
      'New user'
    );
  end if;
  insert into public.user_profiles (id, display_name, email, phone, email_verified_at, phone_verified_at)
  values (
    (v_row ->> 'id')::uuid,
    left(v_name, 80),
    v_row ->> 'email',
    v_row ->> 'phone',
    (v_row ->> 'email_confirmed_at')::timestamptz,
    (v_row ->> 'phone_confirmed_at')::timestamptz
  )
  on conflict (id) do nothing;
  return new;
end $$;

create or replace function public.handle_user_updated() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb := to_jsonb(new);
begin
  update public.user_profiles p
  set email = v_row ->> 'email',
      phone = v_row ->> 'phone',
      email_verified_at = (v_row ->> 'email_confirmed_at')::timestamptz,
      phone_verified_at = (v_row ->> 'phone_confirmed_at')::timestamptz
  where p.id = (v_row ->> 'id')::uuid
    and p.deleted_at is null
    and (
      p.email is distinct from (v_row ->> 'email')::citext
      or p.phone is distinct from (v_row ->> 'phone')
      or p.email_verified_at is distinct from (v_row ->> 'email_confirmed_at')::timestamptz
      or p.phone_verified_at is distinct from (v_row ->> 'phone_confirmed_at')::timestamptz
    );
  return new;
end $$;

do $$
begin
  if exists (select 1 from pg_tables where schemaname = 'auth' and tablename = 'users') then
    drop trigger if exists on_auth_user_created on auth.users;
    create trigger on_auth_user_created after insert on auth.users
      for each row execute function public.handle_new_user();
    drop trigger if exists on_auth_user_updated on auth.users;
    create trigger on_auth_user_updated after update on auth.users
      for each row execute function public.handle_user_updated();
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create or replace function app.identity_iso(p_at timestamptz) returns text
language sql immutable as $$
  select to_char(p_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

create or replace function app.identity_require_user() returns uuid
language plpgsql stable as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'UNAUTHENTICATED: sign in first' using errcode = '28000';
  end if;
  return v_user;
end $$;

-- -----------------------------------------------------------------------------
-- identity_register_user: completes the trigger-created row (or inserts it) and appends
-- UserRegistered exactly once. Safe to call on every sign-in.
-- -----------------------------------------------------------------------------
create or replace function public.identity_register_user(
  p_display_name text,
  p_method text,
  p_locale text default 'en-IN',
  p_timezone text default 'Asia/Kolkata',
  p_email text default null,
  p_phone text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := app.identity_require_user();
  v_auth jsonb;
  v_email text;
  v_phone text;
  v_name text := left(regexp_replace(trim(coalesce(p_display_name, '')), '\s+', ' ', 'g'), 80);
  v_unregistered boolean;
  v_row public.user_profiles%rowtype;
begin
  if p_method not in ('password', 'magic_link', 'phone_otp', 'google') then
    raise exception 'VALIDATION_FAILED: method must be password, magic_link, phone_otp or google';
  end if;
  if p_locale not in ('en-IN', 'hi-IN') then
    raise exception 'VALIDATION_FAILED: unsupported locale';
  end if;
  if v_name = '' then
    raise exception 'VALIDATION_FAILED: display name is required';
  end if;
  begin
    perform now() at time zone p_timezone;
  exception when others then
    raise exception 'VALIDATION_FAILED: unknown timezone';
  end;
  -- Serialise concurrent first sign-ins of the same user so the event is appended once.
  perform pg_advisory_xact_lock(hashtext('identity_register_user:' || v_user::text));
  select to_jsonb(u) into v_auth from auth.users u where u.id = v_user;
  v_email := coalesce(v_auth ->> 'email', p_email);
  v_phone := coalesce(v_auth ->> 'phone', p_phone);
  select registered_at is null into v_unregistered from public.user_profiles where id = v_user for update;
  if not found then
    v_unregistered := true;
  end if;
  if exists (select 1 from public.user_profiles where id = v_user and deleted_at is not null) then
    raise exception 'IDENTITY_ACCOUNT_DELETED: this account has been deleted';
  end if;
  insert into public.user_profiles (
    id, display_name, email, phone, email_verified_at, phone_verified_at, locale, timezone,
    registered_at, registration_method, created_by, updated_by
  ) values (
    v_user, v_name, v_email, v_phone,
    (v_auth ->> 'email_confirmed_at')::timestamptz, (v_auth ->> 'phone_confirmed_at')::timestamptz,
    p_locale, p_timezone, now(), p_method, v_user, v_user
  )
  on conflict (id) do update set
    display_name = case when public.user_profiles.registered_at is null then excluded.display_name else public.user_profiles.display_name end,
    locale = case when public.user_profiles.registered_at is null then excluded.locale else public.user_profiles.locale end,
    timezone = case when public.user_profiles.registered_at is null then excluded.timezone else public.user_profiles.timezone end,
    email = coalesce(public.user_profiles.email, excluded.email),
    phone = coalesce(public.user_profiles.phone, excluded.phone),
    registered_at = coalesce(public.user_profiles.registered_at, excluded.registered_at),
    registration_method = coalesce(public.user_profiles.registration_method, excluded.registration_method),
    updated_by = v_user
  returning * into v_row;
  if v_unregistered then
    perform app.append_event(
      'UserRegistered', 1, null, v_user,
      jsonb_build_object('userId', v_user, 'email', v_row.email, 'phone', v_row.phone, 'method', p_method)
    );
  end if;
  return jsonb_build_object('profile', to_jsonb(v_row), 'created', v_unregistered);
end $$;

-- -----------------------------------------------------------------------------
-- identity_record_login: upserts the device row; a label unseen for 30 days is a new device and
-- appends NewLoginDetected in the same transaction. A revoked session is returned untouched so
-- the app can sign that device out.
-- -----------------------------------------------------------------------------
create or replace function public.identity_record_login(
  p_supabase_session_id text,
  p_device_label text default null,
  p_platform text default 'web',
  p_user_agent text default null,
  p_ip text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := app.identity_require_user();
  v_label text := nullif(left(regexp_replace(trim(coalesce(p_device_label, '')), '\s+', ' ', 'g'), 120), '');
  v_agent text := left(p_user_agent, 512);
  v_ip inet;
  v_is_new boolean := false;
  v_row public.user_sessions%rowtype;
begin
  if p_platform not in ('web', 'android', 'ios') then
    raise exception 'VALIDATION_FAILED: platform must be web, android or ios';
  end if;
  if nullif(trim(coalesce(p_supabase_session_id, '')), '') is null or length(p_supabase_session_id) > 128 then
    raise exception 'VALIDATION_FAILED: supabase session id is required';
  end if;
  if exists (select 1 from public.user_profiles where id = v_user and deleted_at is not null) then
    raise exception 'IDENTITY_ACCOUNT_DELETED: this account has been deleted';
  end if;
  begin
    v_ip := nullif(trim(coalesce(p_ip, '')), '')::inet;
  exception when others then
    v_ip := null;  -- a malformed address is dropped rather than failing the login
  end;
  perform pg_advisory_xact_lock(hashtext('identity_record_login:' || v_user::text));
  select * into v_row from public.user_sessions
  where user_id = v_user and supabase_session_id = p_supabase_session_id;
  if found then
    if v_row.revoked_at is null then
      update public.user_sessions
      set last_seen_at = now(),
          ip_address = coalesce(v_ip, ip_address),
          user_agent = coalesce(v_agent, user_agent),
          updated_by = v_user
      where id = v_row.id
      returning * into v_row;
    end if;
  else
    v_is_new := not exists (
      select 1 from public.user_sessions s
      where s.user_id = v_user
        and lower(coalesce(s.device_label, '')) = lower(coalesce(v_label, ''))
        and s.last_seen_at >= now() - interval '30 days'
    );
    insert into public.user_sessions (user_id, supabase_session_id, device_label, platform, user_agent, ip_address, created_by, updated_by)
    values (v_user, p_supabase_session_id, v_label, p_platform, v_agent, v_ip, v_user, v_user)
    returning * into v_row;
    if v_is_new then
      perform app.append_event(
        'NewLoginDetected', 1, null, v_user,
        jsonb_build_object(
          'userId', v_user, 'sessionId', v_row.id, 'deviceLabel', v_label,
          'ipAddress', host(v_ip), 'at', app.identity_iso(now())
        )
      );
    end if;
  end if;
  return jsonb_build_object('sessionId', v_row.id, 'isNewDevice', v_is_new, 'session', to_jsonb(v_row));
end $$;

create or replace function public.identity_revoke_session(p_session_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := app.identity_require_user();
  v_row public.user_sessions%rowtype;
begin
  select * into v_row from public.user_sessions where id = p_session_id and user_id = v_user for update;
  if not found then
    raise exception 'IDENTITY_SESSION_NOT_FOUND: session not found';
  end if;
  if v_row.revoked_at is not null then
    raise exception 'INVALID_STATE_TRANSITION: session already revoked';
  end if;
  update public.user_sessions set revoked_at = now(), updated_by = v_user where id = v_row.id returning * into v_row;
  return to_jsonb(v_row);
end $$;

create or replace function public.identity_revoke_other_sessions(p_keep_supabase_session_id text default null) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := app.identity_require_user();
  v_count integer;
begin
  update public.user_sessions
  set revoked_at = now(), updated_by = v_user
  where user_id = v_user
    and revoked_at is null
    and (p_keep_supabase_session_id is null or supabase_session_id <> p_keep_supabase_session_id);
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- -----------------------------------------------------------------------------
-- Account deletion: soft, with a 30-day grace period. The worker finalises through
-- identity_due_deletions + identity_finalize_deletion (service role).
-- -----------------------------------------------------------------------------
create or replace function public.identity_request_deletion(p_source text default 'account_settings') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := app.identity_require_user();
  v_row public.user_profiles%rowtype;
begin
  select * into v_row from public.user_profiles where id = v_user for update;
  if not found then
    raise exception 'IDENTITY_PROFILE_NOT_FOUND: profile not found';
  end if;
  if v_row.deleted_at is not null or v_row.deletion_requested_at is not null then
    raise exception 'INVALID_STATE_TRANSITION: deletion already requested';
  end if;
  update public.user_profiles
  set deletion_requested_at = now(),
      consent_log = consent_log || jsonb_build_array(jsonb_build_object(
        'key', 'account_deletion', 'granted', true, 'at', app.identity_iso(now()), 'source', left(coalesce(p_source, 'account_settings'), 60)
      )),
      updated_by = v_user
  where id = v_user
  returning * into v_row;
  return to_jsonb(v_row);
end $$;

create or replace function public.identity_cancel_deletion(p_source text default 'account_settings') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := app.identity_require_user();
  v_row public.user_profiles%rowtype;
begin
  select * into v_row from public.user_profiles where id = v_user for update;
  if not found then
    raise exception 'IDENTITY_PROFILE_NOT_FOUND: profile not found';
  end if;
  if v_row.deleted_at is not null or v_row.deletion_requested_at is null then
    raise exception 'INVALID_STATE_TRANSITION: no deletion scheduled';
  end if;
  update public.user_profiles
  set deletion_requested_at = null,
      consent_log = consent_log || jsonb_build_array(jsonb_build_object(
        'key', 'account_deletion', 'granted', false, 'at', app.identity_iso(now()), 'source', left(coalesce(p_source, 'account_settings'), 60)
      )),
      updated_by = v_user
  where id = v_user
  returning * into v_row;
  return to_jsonb(v_row);
end $$;

-- Worker: profiles whose grace period ended before p_before, oldest request first.
create or replace function public.identity_due_deletions(p_before timestamptz default now(), p_limit integer default 100)
returns setof public.user_profiles
language sql security definer set search_path = public as $$
  select * from public.user_profiles
  where deletion_requested_at is not null
    and deleted_at is null
    and deletion_requested_at + interval '30 days' <= p_before
  order by deletion_requested_at
  limit greatest(coalesce(p_limit, 100), 1)
$$;

-- Worker: anonymises the profile and revokes every session in one transaction.
create or replace function public.identity_finalize_deletion(p_user_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_row public.user_profiles%rowtype;
begin
  select * into v_row from public.user_profiles where id = p_user_id for update;
  if not found then
    raise exception 'IDENTITY_PROFILE_NOT_FOUND: profile not found';
  end if;
  if v_row.deleted_at is not null or v_row.deletion_requested_at is null then
    raise exception 'INVALID_STATE_TRANSITION: no deletion scheduled';
  end if;
  if v_row.deletion_requested_at + interval '30 days' > now() then
    raise exception 'INVALID_STATE_TRANSITION: grace period not over';
  end if;
  update public.user_profiles
  set display_name = 'Deleted user',
      avatar_file_id = null,
      email = null,
      phone = null,
      email_verified_at = null,
      phone_verified_at = null,
      marketing_consent = false,
      deleted_at = now()
  where id = p_user_id
  returning * into v_row;
  update public.user_sessions set revoked_at = now() where user_id = p_user_id and revoked_at is null;
  return to_jsonb(v_row);
end $$;

-- -----------------------------------------------------------------------------
-- Data export: one pending job per user; the function returns the pending one instead of a second.
-- -----------------------------------------------------------------------------
create or replace function public.identity_request_data_export() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := app.identity_require_user();
  v_row public.data_export_jobs%rowtype;
begin
  if exists (select 1 from public.user_profiles where id = v_user and deleted_at is not null) then
    raise exception 'IDENTITY_ACCOUNT_DELETED: this account has been deleted';
  end if;
  select * into v_row from public.data_export_jobs
  where user_id = v_user and status in ('queued', 'running')
  order by requested_at desc limit 1;
  if found then
    return to_jsonb(v_row);
  end if;
  begin
    insert into public.data_export_jobs (user_id, created_by, updated_by)
    values (v_user, v_user, v_user)
    returning * into v_row;
  exception when unique_violation then
    -- A concurrent request won the race; hand back the job it created.
    select * into v_row from public.data_export_jobs
    where user_id = v_user and status in ('queued', 'running')
    order by requested_at desc limit 1;
  end;
  return to_jsonb(v_row);
end $$;

-- -----------------------------------------------------------------------------
-- Grants. Supabase's default privileges grant EXECUTE on every new public function to anon,
-- authenticated and service_role directly (not through PUBLIC), so each function is revoked from all
-- of them by name and granted back to exactly its callers; supabase/tests/identity-access.sql checks
-- the matrix.
-- -----------------------------------------------------------------------------
revoke all on function
  public.identity_register_user(text, text, text, text, text, text),
  public.identity_record_login(text, text, text, text, text),
  public.identity_revoke_session(uuid),
  public.identity_revoke_other_sessions(text),
  public.identity_request_deletion(text),
  public.identity_cancel_deletion(text),
  public.identity_request_data_export(),
  public.identity_due_deletions(timestamptz, integer),
  public.identity_finalize_deletion(uuid),
  public.handle_new_user(),
  public.handle_user_updated(),
  app.identity_require_user(),
  app.identity_iso(timestamptz),
  app.identity_protect_profile_columns()
from public, anon, authenticated, service_role;

-- The signed-in user: every function acts on auth.uid() only (the service role has no user).
grant execute on function
  public.identity_register_user(text, text, text, text, text, text),
  public.identity_record_login(text, text, text, text, text),
  public.identity_revoke_session(uuid),
  public.identity_revoke_other_sessions(text),
  public.identity_request_deletion(text),
  public.identity_cancel_deletion(text),
  public.identity_request_data_export()
to authenticated;

-- The deletion sweeper (scheduled job, service role) only.
grant execute on function
  public.identity_due_deletions(timestamptz, integer),
  public.identity_finalize_deletion(uuid)
to service_role;

-- handle_new_user / handle_user_updated and the column guard run as triggers, which need no EXECUTE
-- grant; app.identity_require_user / app.identity_iso run only inside the definer functions above.

-- -----------------------------------------------------------------------------
-- Row Level Security: users see and edit only their own rows; platform admins read everything;
-- the service role (workers, auth hooks) bypasses RLS.
-- -----------------------------------------------------------------------------
alter table public.user_profiles enable row level security;
alter table public.user_sessions enable row level security;
alter table public.data_export_jobs enable row level security;

create policy user_profiles_select_own on public.user_profiles for select to authenticated
  using (id = auth.uid() or app.is_platform_admin());
create policy user_profiles_update_own on public.user_profiles for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());
-- No insert/delete policies: rows are created by the auth trigger or identity_register_user and
-- disappear with the auth user.

create policy user_sessions_select_own on public.user_sessions for select to authenticated
  using (user_id = auth.uid() or app.is_platform_admin());
create policy user_sessions_insert_own on public.user_sessions for insert to authenticated
  with check (user_id = auth.uid());
create policy user_sessions_update_own on public.user_sessions for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy data_export_jobs_select_own on public.data_export_jobs for select to authenticated
  using (user_id = auth.uid() or app.is_platform_admin());
create policy data_export_jobs_insert_own on public.data_export_jobs for insert to authenticated
  with check (user_id = auth.uid() and status = 'queued');
-- Updates (status transitions) belong to the worker: service role only, no policy.

-- Table privileges: nothing here is public, so anon holds none (Supabase's default privileges would
-- otherwise hand it every privilege, leaving RLS as the only barrier). Users keep exactly the
-- operations their policies allow.
revoke all on public.user_profiles, public.user_sessions, public.data_export_jobs from anon, authenticated;
grant select, update on public.user_profiles to authenticated;
grant select, insert, update on public.user_sessions to authenticated;
grant select, insert on public.data_export_jobs to authenticated;
