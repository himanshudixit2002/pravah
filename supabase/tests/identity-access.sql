-- pgTAP: identity-access. A user never reads or writes another user's profile, sessions or export
-- jobs; the auth triggers keep profiles in step; the identity_* functions enforce their invariants.
begin;
select plan(92);

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------
select has_table('public', 'user_profiles', 'user_profiles table exists');
select has_table('public', 'user_sessions', 'user_sessions table exists');
select has_table('public', 'data_export_jobs', 'data_export_jobs table exists');
select has_function('public', 'identity_register_user', 'identity_register_user exists');
select has_function('public', 'identity_record_login', 'identity_record_login exists');
select has_function('public', 'identity_request_deletion', 'identity_request_deletion exists');
select has_function('public', 'identity_cancel_deletion', 'identity_cancel_deletion exists');
select has_function('public', 'identity_request_data_export', 'identity_request_data_export exists');
select has_function('public', 'identity_finalize_deletion', 'identity_finalize_deletion exists');

-- -----------------------------------------------------------------------------
-- Fixtures (superuser). two_tenants gives two auth users whose profiles the trigger created.
-- -----------------------------------------------------------------------------
select tests.two_tenants('ident') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as user_a, (:'fixture'::jsonb ->> 'ownerB') as user_b \gset
select tests.create_user('ident-admin@example.com') as admin_user \gset
insert into public.platform_admins (user_id) values (:'admin_user'::uuid);

-- -----------------------------------------------------------------------------
-- auth.users triggers
-- -----------------------------------------------------------------------------
select is(
  (select display_name from public.user_profiles where id = :'user_a'::uuid),
  'ident-owner-a',
  'handle_new_user derives the display name from the email local part'
);
select is(
  (select email::text from public.user_profiles where id = :'user_a'::uuid),
  'ident-owner-a@example.com',
  'handle_new_user copies the email'
);
select ok(
  (select registered_at is null from public.user_profiles where id = :'user_a'::uuid),
  'a trigger-created profile is not registered yet'
);
select tests.create_user('phone-only', '+919876500001') as phone_user \gset
update auth.users set email = null where id = :'phone_user'::uuid;
select tests.create_user(null, '+919876500002') as phone_user2 \gset
select is(
  (select display_name from public.user_profiles where id = :'phone_user2'::uuid),
  'User 0002',
  'handle_new_user falls back to a phone-based name'
);
update auth.users set email = 'ident-owner-a-new@example.com' where id = :'user_a'::uuid;
select is(
  (select email::text from public.user_profiles where id = :'user_a'::uuid),
  'ident-owner-a-new@example.com',
  'handle_user_updated syncs a changed email'
);

-- -----------------------------------------------------------------------------
-- Isolation: user_profiles
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'user_a'::uuid);
select is((select count(*) from public.user_profiles), 1::bigint, 'user A sees exactly one profile');
select is((select id from public.user_profiles), :'user_a'::uuid, 'and it is their own');
update public.user_profiles set display_name = 'hacked' where id = :'user_b'::uuid;
select is(
  (select count(*) from public.user_profiles where display_name = 'hacked'),
  0::bigint,
  'user A cannot update user B''s profile (and cannot see the result either way)'
);
select version as version_before from public.user_profiles where id = :'user_a'::uuid \gset
update public.user_profiles set display_name = 'Ravi Kumar' where id = :'user_a'::uuid;
select is(
  (select display_name from public.user_profiles where id = :'user_a'::uuid),
  'Ravi Kumar',
  'user A can edit their own display name'
);
select is(
  (select version from public.user_profiles where id = :'user_a'::uuid),
  :version_before + 1,
  'an edit bumps the version'
);
select throws_ok(
  $$ update public.user_profiles set deleted_at = now() where id = '$$ || :'user_a' || $$'::uuid $$,
  '42501',
  null,
  'user A cannot set lifecycle columns directly'
);
select throws_ok(
  $$ update public.user_profiles set email = 'spoof@example.com' where id = '$$ || :'user_a' || $$'::uuid $$,
  '42501',
  null,
  'user A cannot change the contact columns directly'
);
select tests.clear_auth();
select isnt(
  (select display_name from public.user_profiles where id = :'user_b'::uuid),
  'hacked',
  'user B''s profile is untouched'
);
select tests.authenticate_as(:'admin_user'::uuid);
select ok(
  (select count(*) from public.user_profiles) >= 3,
  'a platform admin reads every profile'
);
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- identity_register_user
-- -----------------------------------------------------------------------------
select throws_ok(
  $$ select public.identity_register_user('Ravi', 'password') $$,
  '28000',
  null,
  'identity_register_user requires a signed-in user'
);
select tests.authenticate_as(:'user_a'::uuid);
select throws_like(
  $$ select public.identity_register_user('Ravi', 'carrier-pigeon') $$,
  'VALIDATION_FAILED%',
  'identity_register_user rejects an unknown method'
);
select throws_like(
  $$ select public.identity_register_user('Ravi', 'password', 'en-IN', 'Mars/Olympus') $$,
  'VALIDATION_FAILED%',
  'identity_register_user rejects an unknown timezone'
);
select public.identity_register_user('  Ravi   Kumar ', 'password', 'hi-IN', 'Asia/Kolkata') as reg \gset
select ok((:'reg'::jsonb ->> 'created')::boolean, 'first registration reports created = true');
select is(:'reg'::jsonb -> 'profile' ->> 'display_name', 'Ravi Kumar', 'registration cleans the display name');
select is(:'reg'::jsonb -> 'profile' ->> 'locale', 'hi-IN', 'registration stores the locale');
select is(:'reg'::jsonb -> 'profile' ->> 'registration_method', 'password', 'registration stores the method');
select ok((:'reg'::jsonb -> 'profile' ->> 'registered_at') is not null, 'registration stamps registered_at');
select public.identity_register_user('Someone Else', 'google') as reg2 \gset
select ok(not (:'reg2'::jsonb ->> 'created')::boolean, 'second registration reports created = false');
select is(:'reg2'::jsonb -> 'profile' ->> 'display_name', 'Ravi Kumar', 'second registration keeps the existing name');
select tests.clear_auth();
select is(
  (select count(*) from public.outbox_events where name = 'UserRegistered' and actor_id = :'user_a'::uuid),
  1::bigint,
  'exactly one UserRegistered event for user A'
);
select is(
  (select payload ->> 'email' from public.outbox_events where name = 'UserRegistered' and actor_id = :'user_a'::uuid),
  'ident-owner-a-new@example.com',
  'UserRegistered carries the auth email'
);

-- -----------------------------------------------------------------------------
-- identity_record_login: new-device detection
-- -----------------------------------------------------------------------------
select throws_ok(
  $$ select public.identity_record_login('sess-anon', 'Chrome', 'web') $$,
  '28000',
  null,
  'identity_record_login requires a signed-in user'
);
select tests.authenticate_as(:'user_a'::uuid);
select throws_like(
  $$ select public.identity_record_login('sess-1', 'Chrome', 'windows') $$,
  'VALIDATION_FAILED%',
  'identity_record_login rejects an unknown platform'
);
select public.identity_record_login('sess-1', '  Chrome on   Mac ', 'web', 'Mozilla/5.0', '203.0.113.9') as login1 \gset
select ok((:'login1'::jsonb ->> 'isNewDevice')::boolean, 'first login is a new device');
select is(:'login1'::jsonb -> 'session' ->> 'device_label', 'Chrome on Mac', 'device label is cleaned');
select is(:'login1'::jsonb -> 'session' ->> 'ip_address', '203.0.113.9', 'ip address is stored as inet');
select (:'login1'::jsonb ->> 'sessionId') as session1 \gset
select public.identity_record_login('sess-1', 'Chrome on Mac', 'web', 'Mozilla/5.0 (new)', '198.51.100.7') as login1b \gset
select ok(not (:'login1b'::jsonb ->> 'isNewDevice')::boolean, 'the same session seen again is a touch, not a new device');
select is(:'login1b'::jsonb ->> 'sessionId', :'session1', 'the touch keeps the same row');
select is(:'login1b'::jsonb -> 'session' ->> 'ip_address', '198.51.100.7', 'the touch refreshes the ip');
select public.identity_record_login('sess-2', 'chrome ON mac', 'web') as login2 \gset
select ok(not (:'login2'::jsonb ->> 'isNewDevice')::boolean, 'a label seen in the last 30 days is familiar (case-insensitive)');
select public.identity_record_login('sess-3', 'Safari on iPhone', 'ios', null, 'not-an-ip') as login3 \gset
select ok((:'login3'::jsonb ->> 'isNewDevice')::boolean, 'an unseen label is a new device');
select ok((:'login3'::jsonb -> 'session' ->> 'ip_address') is null, 'a malformed ip is dropped, not fatal');
select is((select count(*) from public.user_sessions), 3::bigint, 'user A sees their three sessions');
select tests.clear_auth();
update public.user_sessions set last_seen_at = now() - interval '31 days' where supabase_session_id in ('sess-1', 'sess-2') and user_id = :'user_a'::uuid;
select tests.authenticate_as(:'user_a'::uuid);
select public.identity_record_login('sess-4', 'Chrome on Mac', 'web') as login4 \gset
select ok((:'login4'::jsonb ->> 'isNewDevice')::boolean, 'a label not seen for 30 days is new again');
select tests.clear_auth();
select is(
  (select count(*) from public.outbox_events where name = 'NewLoginDetected' and actor_id = :'user_a'::uuid),
  3::bigint,
  'three NewLoginDetected events: first login, new label, stale label'
);
select is(
  (select count(*) from public.outbox_events where name = 'NewLoginDetected' and payload ->> 'sessionId' = :'session1'),
  1::bigint,
  'NewLoginDetected references the session row'
);

-- -----------------------------------------------------------------------------
-- Isolation: user_sessions
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'user_b'::uuid);
select is((select count(*) from public.user_sessions), 0::bigint, 'user B sees none of user A''s sessions');
select throws_ok(
  $$ insert into public.user_sessions (user_id, supabase_session_id, platform) values ('$$ || :'user_a' || $$'::uuid, 'forged', 'web') $$,
  '42501',
  null,
  'user B cannot insert a session for user A'
);
insert into public.user_sessions (user_id, supabase_session_id, platform, device_label) values (:'user_b'::uuid, 'b-own', 'android', 'Pixel');
select is((select count(*) from public.user_sessions), 1::bigint, 'user B can insert their own session row');
update public.user_sessions set revoked_at = now() where id = :'session1'::uuid;
select throws_like(
  $$ select public.identity_revoke_session('$$ || :'session1' || $$'::uuid) $$,
  'IDENTITY_SESSION_NOT_FOUND%',
  'user B cannot revoke user A''s session'
);
select tests.clear_auth();
select ok(
  (select revoked_at is null from public.user_sessions where id = :'session1'::uuid),
  'user A''s session is still active after B''s attempts'
);

-- -----------------------------------------------------------------------------
-- identity_revoke_session / identity_revoke_other_sessions
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'user_a'::uuid);
select public.identity_revoke_session(:'session1'::uuid) as revoked \gset
select ok((:'revoked'::jsonb ->> 'revoked_at') is not null, 'the owner revokes their session');
select throws_like(
  $$ select public.identity_revoke_session('$$ || :'session1' || $$'::uuid) $$,
  'INVALID_STATE_TRANSITION%',
  'revoking twice is an invalid transition'
);
select is(public.identity_revoke_other_sessions('sess-2'), 2, 'revoke-others revokes every other active session (sess-3, sess-4)');
select is(
  (select count(*) from public.user_sessions where revoked_at is null),
  1::bigint,
  'only the kept session stays active'
);
select is(
  (select supabase_session_id from public.user_sessions where revoked_at is null),
  'sess-2',
  'and it is the one the caller asked to keep'
);
select public.identity_record_login('sess-3', 'Safari on iPhone', 'ios') as login3b \gset
select ok((:'login3b'::jsonb -> 'session' ->> 'revoked_at') is not null, 'recording a revoked session returns it untouched so the app signs out');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Account deletion lifecycle
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'user_a'::uuid);
select throws_like(
  $$ select public.identity_cancel_deletion() $$,
  'INVALID_STATE_TRANSITION%',
  'cancelling with nothing scheduled is an invalid transition'
);
select public.identity_request_deletion('account_settings') as del \gset
select ok((:'del'::jsonb ->> 'deletion_requested_at') is not null, 'deletion is scheduled');
select is(
  (:'del'::jsonb -> 'consent_log' -> -1) ->> 'key',
  'account_deletion',
  'the consent log records the request'
);
select throws_like(
  $$ select public.identity_request_deletion() $$,
  'INVALID_STATE_TRANSITION%',
  'requesting deletion twice is an invalid transition'
);
select public.identity_cancel_deletion('support') as undel \gset
select ok((:'undel'::jsonb ->> 'deletion_requested_at') is null, 'cancelling clears the schedule');
select is(
  (:'undel'::jsonb -> 'consent_log' -> -1) ->> 'source',
  'support',
  'the consent log records the cancellation source'
);
select throws_ok(
  $$ select * from public.identity_due_deletions(now(), 10) $$,
  '42501',
  null,
  'identity_due_deletions is service-role only'
);
select throws_ok(
  $$ select public.identity_finalize_deletion('$$ || :'user_a' || $$'::uuid) $$,
  '42501',
  null,
  'identity_finalize_deletion is service-role only'
);
select public.identity_request_deletion() as del2 \gset
select tests.clear_auth();
select throws_like(
  $$ select public.identity_finalize_deletion('$$ || :'user_a' || $$'::uuid) $$,
  'INVALID_STATE_TRANSITION: grace period not over%',
  'finalising inside the grace period is refused'
);
select is((select count(*) from public.identity_due_deletions(now(), 10)), 0::bigint, 'nothing is due inside the grace period');
update public.user_profiles set deletion_requested_at = now() - interval '31 days' where id = :'user_a'::uuid;
select is((select count(*) from public.identity_due_deletions(now(), 10)), 1::bigint, 'the profile is due once the grace period passed');
select public.identity_finalize_deletion(:'user_a'::uuid) as fin \gset
select is(:'fin'::jsonb ->> 'display_name', 'Deleted user', 'finalising anonymises the display name');
select ok((:'fin'::jsonb ->> 'email') is null and (:'fin'::jsonb ->> 'phone') is null, 'finalising clears the contact columns');
select ok((:'fin'::jsonb ->> 'deleted_at') is not null, 'finalising stamps deleted_at');
select is(
  (select count(*) from public.user_sessions where user_id = :'user_a'::uuid and revoked_at is null),
  0::bigint,
  'finalising revokes every remaining session'
);
select throws_like(
  $$ select public.identity_finalize_deletion('$$ || :'user_a' || $$'::uuid) $$,
  'INVALID_STATE_TRANSITION%',
  'finalising twice is an invalid transition'
);
select tests.authenticate_as(:'user_a'::uuid);
select throws_like(
  $$ select public.identity_record_login('sess-after', 'Chrome', 'web') $$,
  'IDENTITY_ACCOUNT_DELETED%',
  'a deleted account cannot record logins'
);
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Data export jobs
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'user_b'::uuid);
select public.identity_request_data_export() as job \gset
select is(:'job'::jsonb ->> 'status', 'queued', 'a data export request is queued');
select public.identity_request_data_export() as job2 \gset
select is(:'job2'::jsonb ->> 'id', :'job'::jsonb ->> 'id', 'a second request returns the pending job');
select is((select count(*) from public.data_export_jobs), 1::bigint, 'user B sees exactly one job');
select throws_ok(
  format($$ update public.data_export_jobs set status = 'done' where id = %L::uuid $$, :'job'::jsonb ->> 'id'),
  '42501',
  null,
  'a user holds no update privilege on export jobs'
);
select is(
  (select status from public.data_export_jobs where id = (:'job'::jsonb ->> 'id')::uuid),
  'queued',
  'a user cannot move their job along (worker only)'
);
select throws_ok(
  $$ insert into public.data_export_jobs (user_id) values ('$$ || :'admin_user' || $$'::uuid) $$,
  '42501',
  null,
  'user B cannot queue an export for someone else'
);
select tests.clear_auth();
select tests.authenticate_as(:'phone_user'::uuid);
select is((select count(*) from public.data_export_jobs), 0::bigint, 'another user sees none of user B''s export jobs');
select tests.clear_auth();
select tests.authenticate_as(:'admin_user'::uuid);
select is((select count(*) from public.data_export_jobs), 1::bigint, 'a platform admin reads every export job');
select tests.clear_auth();
select throws_ok(
  $$ insert into public.data_export_jobs (user_id) values ('$$ || :'user_b' || $$'::uuid) $$,
  '23505',
  null,
  'one pending export per user is enforced by a unique index, even for the service role'
);

-- -----------------------------------------------------------------------------
-- Grants. Supabase's default privileges hand anon, authenticated and service_role EXECUTE on every
-- new function and every privilege on every new table, so the migration revokes each by name and
-- grants back exactly its callers. The matrix lists every identity function; an unlisted one fails.
-- -----------------------------------------------------------------------------
with matrix(fn, anon_may, authenticated_may, service_may) as (values
  ('public.identity_register_user(text, text, text, text, text, text)', false, true, false),
  ('public.identity_record_login(text, text, text, text, text)', false, true, false),
  ('public.identity_revoke_session(uuid)', false, true, false),
  ('public.identity_revoke_other_sessions(text)', false, true, false),
  ('public.identity_request_deletion(text)', false, true, false),
  ('public.identity_cancel_deletion(text)', false, true, false),
  ('public.identity_request_data_export()', false, true, false),
  ('public.identity_due_deletions(timestamptz, integer)', false, false, true),
  ('public.identity_finalize_deletion(uuid)', false, false, true),
  ('public.handle_new_user()', false, false, false),
  ('public.handle_user_updated()', false, false, false),
  ('app.identity_require_user()', false, false, false),
  ('app.identity_iso(timestamptz)', false, false, false),
  ('app.identity_protect_profile_columns()', false, false, false)
), problems as (
  select r.role || ' ' || m.fn as problem
  from matrix m
  cross join lateral (values ('anon', m.anon_may), ('authenticated', m.authenticated_may), ('service_role', m.service_may)) as r(role, expected)
  where has_function_privilege(r.role, m.fn, 'execute') <> r.expected
  union all
  select 'unlisted ' || p.oid::regprocedure::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'app') and (p.proname like 'identity\_%' or p.proname in ('handle_new_user', 'handle_user_updated'))
    and p.oid not in (select m.fn::regprocedure::oid from matrix m)
)
select is((select array_agg(problem order by problem) from problems), null::text[],
  'execute grants match the matrix for every identity-access function');
select is(
  (select array_agg(r.role || ' ' || t.tbl || ' ' || p.priv order by t.tbl, r.role, p.priv)
   from (values ('public.user_profiles', array['select', 'update']),
                ('public.user_sessions', array['select', 'insert', 'update']),
                ('public.data_export_jobs', array['select', 'insert'])) as t(tbl, member_privs)
   cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger'), ('maintain')) as p(priv)
   cross join (values ('anon'), ('authenticated')) as r(role)
   where has_table_privilege(r.role, t.tbl, p.priv) <> (r.role = 'authenticated' and p.priv = any (t.member_privs))),
  null::text[], 'anon holds no table privilege; users hold exactly the operations their policies allow');
select tests.authenticate_as_anon();
select throws_ok(
  format($$ select public.identity_finalize_deletion(%L::uuid) $$, :'user_b'),
  '42501', null, 'anonymous callers cannot finalise a deletion'
);
select throws_ok($$ select * from public.identity_due_deletions(now(), 10) $$, '42501', null, 'anonymous callers cannot list due deletions');
select throws_ok($$ select count(*) from public.user_profiles $$, '42501', null, 'anonymous callers cannot read profiles');
select tests.clear_auth();

select * from finish();
rollback;
