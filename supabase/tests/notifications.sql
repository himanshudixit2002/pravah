-- pgTAP: notifications. A user never reads or writes another user's inbox, tokens or preferences;
-- deliveries are worker-only; enqueue dedupes and appends the event; tokens move with the login.
begin;
select plan(92);

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------
select has_table('public', 'push_tokens', 'push_tokens table exists');
select has_table('public', 'notifications', 'notifications table exists');
select has_table('public', 'notification_preferences', 'notification_preferences table exists');
select has_table('public', 'notification_deliveries', 'notification_deliveries table exists');
select has_function('public', 'notifications_enqueue', 'enqueue function exists');
select has_function('public', 'notifications_mark_read', 'mark_read function exists');
select has_function('public', 'notifications_mark_all_read', 'mark_all_read function exists');
select has_function('public', 'notifications_unread_count', 'unread_count function exists');
select has_function('public', 'notifications_register_push_token', 'register_push_token function exists');
select has_function('public', 'notifications_unregister_push_token', 'unregister_push_token function exists');
select has_function('public', 'notifications_due', 'due function exists');
select has_function('public', 'notifications_member_user_ids', 'member lookup function exists');
select has_function('public', 'notifications_user_contacts', 'user contacts function exists');
select has_function('public', 'notifications_customer_users', 'customer users function exists');
select has_function('public', 'notifications_user_by_contact', 'user by contact function exists');
select ok((select exists (select 1 from public.permissions where key = 'notification.dispatch')), 'dispatch permission registered');

-- -----------------------------------------------------------------------------
-- Fixtures (ids captured into psql variables so they survive role switches)
-- -----------------------------------------------------------------------------
select tests.two_tenants('notif') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.create_user('notif-cashier@example.com') as cashier \gset
select tests.add_member(:'org_a'::uuid, :'cashier'::uuid, 'cashier');

-- Enqueue as the worker (superuser here; service_role in production)
select public.notifications_enqueue(
  '10000000-0000-4000-8000-000000000001', :'owner_a'::uuid, :'org_a'::uuid, 'order.status_changed', 1, 'orders',
  'Order update', 'Shipped', '/orders/1', '{"orderId":"1"}'::jsonb, now() - interval '2 minutes', null,
  'order:1:shipped', now() - interval '1 day',
  '[{"id":"20000000-0000-4000-8000-000000000001","channel":"in_app","provider":"inbox","recipient":null,"status":"delivered"},
    {"id":"20000000-0000-4000-8000-000000000002","channel":"push","provider":"expo","recipient":"ExponentPushToken[a1]","status":"queued"}]'::jsonb,
  'corr-1', 'evt-1') as enq_a1 \gset
select is((:'enq_a1'::jsonb ->> 'deduplicated')::boolean, false, 'first enqueue creates a notification');
select is((:'enq_a1'::jsonb -> 'notification' ->> 'id')::uuid, '10000000-0000-4000-8000-000000000001'::uuid, 'enqueue returns the notification row');
select is((:'enq_a1'::jsonb -> 'notification' ->> 'visible_at')::timestamptz, (:'enq_a1'::jsonb -> 'notification' ->> 'created_at')::timestamptz, 'immediate rows are visible from creation');
select is(jsonb_array_length(:'enq_a1'::jsonb -> 'deliveries'), 2, 'enqueue returns both delivery rows');
select is((select status from public.notification_deliveries where id = '20000000-0000-4000-8000-000000000001'), 'delivered', 'inbox delivery is complete on insert');
select is((select status from public.notification_deliveries where id = '20000000-0000-4000-8000-000000000002'), 'queued', 'push delivery starts queued');
select is((select count(*) from public.outbox_events where name = 'NotificationDispatched'), 1::bigint, 'NotificationDispatched appended in the same transaction');
select is((select payload -> 'channels' from public.outbox_events where name = 'NotificationDispatched'), '["in_app","push"]'::jsonb, 'event lists the distinct channels');
select is((select correlation_id from public.outbox_events where name = 'NotificationDispatched'), 'corr-1', 'event carries the correlation id');

-- Dedupe: same key inside the window returns the existing row, outside it creates a new one
select public.notifications_enqueue(
  '10000000-0000-4000-8000-000000000002', :'owner_a'::uuid, :'org_a'::uuid, 'order.status_changed', 1, 'orders',
  'Order update', 'Shipped again', null, '{}'::jsonb, now(), null, 'order:1:shipped', now() - interval '1 day',
  '[]'::jsonb, null, null) as enq_dup \gset
select is((:'enq_dup'::jsonb ->> 'deduplicated')::boolean, true, 'same dedupe key inside the window is collapsed');
select is((:'enq_dup'::jsonb -> 'notification' ->> 'id')::uuid, '10000000-0000-4000-8000-000000000001'::uuid, 'dedupe returns the earlier notification');
select is((select count(*) from public.notifications where user_id = :'owner_a'::uuid), 1::bigint, 'dedupe inserted nothing');
select public.notifications_enqueue(
  '10000000-0000-4000-8000-000000000003', :'owner_a'::uuid, :'org_a'::uuid, 'order.status_changed', 1, 'orders',
  'Order update', 'Delivered', null, '{}'::jsonb, now() - interval '1 minute', null, 'order:1:shipped', now(),
  '[{"channel":"in_app","provider":"inbox","status":"delivered"}]'::jsonb, null, null) as enq_a2 \gset
select is((:'enq_a2'::jsonb ->> 'deduplicated')::boolean, false, 'same key outside the window creates a new row');
select is((select count(*) from public.notifications where user_id = :'owner_a'::uuid), 2::bigint, 'owner A now has two notifications');

-- A deferred row for A (quiet hours) and a past-due row plus an immediate row for B
select public.notifications_enqueue(
  '10000000-0000-4000-8000-000000000004', :'owner_a'::uuid, null, 'draw.reminder', 1, 'draws',
  'Draw soon', 'Tonight', '/draws/1', '{}'::jsonb, now(), now() + interval '1 hour', 'draw.reminder:1', null,
  '[{"channel":"in_app","provider":"inbox","status":"delivered"},{"channel":"push","provider":"expo","recipient":"ExponentPushToken[a1]","status":"queued"}]'::jsonb, null, null);
select public.notifications_enqueue(
  '10000000-0000-4000-8000-000000000005', :'owner_b'::uuid, :'org_b'::uuid, 'order.status_changed', 1, 'orders',
  'B order', 'Packed', null, '{}'::jsonb, now() - interval '10 minutes', now() - interval '5 minutes', null, null,
  '[{"channel":"in_app","provider":"inbox","status":"delivered"},{"id":"20000000-0000-4000-8000-000000000005","channel":"push","provider":"expo","recipient":"ExponentPushToken[b1]","status":"queued"}]'::jsonb, null, null);
select public.notifications_enqueue(
  '10000000-0000-4000-8000-000000000006', :'owner_b'::uuid, :'org_b'::uuid, 'claim.approved', 1, 'claims',
  'B claim', 'Approved', null, '{}'::jsonb, now(), null, null, null,
  '[{"channel":"in_app","provider":"inbox","status":"delivered"}]'::jsonb, null, null);
select is((select visible_at from public.notifications where id = '10000000-0000-4000-8000-000000000004'), (select scheduled_for from public.notifications where id = '10000000-0000-4000-8000-000000000004'), 'deferred rows become visible when scheduled');
select throws_ok(
  $$ select public.notifications_enqueue('10000000-0000-4000-8000-000000000099', null, null, 'x', 1, 'orders', 't', 'b', null, '{}', now(), null, null, null, '[]', null, null) $$,
  'P0001', 'VALIDATION_FAILED: user_id is required', 'enqueue requires a user');

-- -----------------------------------------------------------------------------
-- Inbox isolation and read state (owner A)
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.notifications), 3::bigint, 'owner A sees only own notifications (including the deferred one)');
select is((select count(*) from public.notifications where user_id = :'owner_b'::uuid), 0::bigint, 'owner A cannot see B notifications');
select is(public.notifications_unread_count(), 2, 'unread count excludes the deferred row');
select is(public.notifications_mark_read(array['10000000-0000-4000-8000-000000000001'::uuid, '10000000-0000-4000-8000-000000000005'::uuid]), 1, 'mark_read touches own rows only');
select is(public.notifications_mark_read(array['10000000-0000-4000-8000-000000000001'::uuid]), 0, 'mark_read is idempotent');
select is(public.notifications_unread_count(), 1, 'unread count drops after mark_read');
update public.notifications set read_at = now() where user_id = :'owner_b'::uuid;
select is(public.notifications_mark_all_read(), 1, 'mark_all_read marks the visible unread rows');
select is(public.notifications_unread_count(), 0, 'nothing unread afterwards');
select throws_ok(
  $$ insert into public.notifications (user_id, template_key, template_version, category, title, body)
     values (current_setting('request.jwt.claim.sub')::uuid, 'x', 1, 'orders', 't', 'b') $$,
  '42501', null, 'users cannot insert notifications');
select throws_ok($$ select count(*) from public.notification_deliveries $$, '42501', null, 'users cannot read deliveries at all');
select throws_ok($$ update public.notifications set title = 'hacked' where id = '10000000-0000-4000-8000-000000000001' $$, '42501', null, 'users cannot edit notification content');
select tests.clear_auth();
select is((select read_at from public.notifications where id = '10000000-0000-4000-8000-000000000005'), null, 'cross-user mark-read update was a no-op');
select is((select read_at from public.notifications where id = '10000000-0000-4000-8000-000000000004'), null, 'deferred row stays unread after mark_all_read');

-- Owner B
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*) from public.notifications), 2::bigint, 'owner B sees only own notifications');
select is(public.notifications_unread_count(), 2, 'owner B unread count is independent');
select tests.clear_auth();
select tests.authenticate_as_anon();
select throws_ok($$ select public.notifications_mark_read(array['10000000-0000-4000-8000-000000000001'::uuid]) $$, '42501', null, 'anonymous callers cannot mark read');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Due scan (worker)
-- -----------------------------------------------------------------------------
select is((select count(*) from public.notifications_due(now(), 10)), 1::bigint, 'only the past-due scheduled row with a queued delivery is due');
select is((select id from public.notifications_due(now(), 10)), '10000000-0000-4000-8000-000000000005'::uuid, 'and it is B''s past-due row');
update public.notification_deliveries set attempts = 1 where id = '20000000-0000-4000-8000-000000000002';
select is((select count(*) from public.notifications_due(now(), 10)), 2::bigint, 'an immediate row with a failed attempt becomes due');
update public.notifications set batch_id = gen_random_uuid() where id = '10000000-0000-4000-8000-000000000005';
select is((select count(*) from public.notifications_due(now(), 10)), 1::bigint, 'batched rows are no longer due');
select is((select count(*) from public.notifications_due(now() + interval '2 hours', 10)), 2::bigint, 'the deferred row is due once its time arrives');
select is((select count(*) from public.notifications_due(now() + interval '2 hours', 1)), 1::bigint, 'limit is honoured');

-- -----------------------------------------------------------------------------
-- Push tokens: ownership follows the login
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select public.notifications_register_push_token('30000000-0000-4000-8000-000000000001', 'ExponentPushToken[shared]', 'android', 'pixel', '1.0.0') as tok_a \gset
select is((:'tok_a'::jsonb ->> 'user_id')::uuid, :'owner_a'::uuid, 'token registered to owner A');
select is((:'tok_a'::jsonb ->> 'platform'), 'android', 'platform stored');
select throws_ok($$ select public.notifications_register_push_token(null, 'ExponentPushToken[x]', 'windows') $$, 'P0001', 'VALIDATION_FAILED: platform', 'platform is validated');
select throws_ok($$ select public.notifications_register_push_token(null, '   ', 'android') $$, 'P0001', 'NOTIFICATION_PUSH_TOKEN_INVALID: token length', 'blank tokens are rejected');
select throws_ok(
  $$ insert into public.push_tokens (user_id, token, platform) values ('$$ || :'owner_b' || $$', 'ExponentPushToken[forged]', 'ios') $$,
  '42501', null, 'users cannot register tokens for someone else');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select public.notifications_register_push_token('30000000-0000-4000-8000-000000000002', 'ExponentPushToken[shared]', 'ios', 'iphone', '1.1.0') as tok_b \gset
select is((:'tok_b'::jsonb ->> 'user_id')::uuid, :'owner_b'::uuid, 're-registration moves the token to owner B');
select is((:'tok_b'::jsonb ->> 'id')::uuid, '30000000-0000-4000-8000-000000000001'::uuid, 'the same row is reused');
select is((select count(*) from public.push_tokens), 1::bigint, 'owner B sees exactly one token');
select is(public.notifications_unregister_push_token('ExponentPushToken[shared]'), true, 'owner B can unregister');
select is(public.notifications_unregister_push_token('ExponentPushToken[shared]'), false, 'second unregister changes nothing');
select tests.clear_auth();
select is((select count(*) from public.push_tokens where invalidated_at is not null), 1::bigint, 'unregister sets invalidated_at');
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.push_tokens), 0::bigint, 'owner A no longer sees the moved token');
select is(public.notifications_unregister_push_token('ExponentPushToken[shared]'), false, 'owner A cannot unregister a token they no longer own');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select public.notifications_register_push_token(null, 'ExponentPushToken[shared]', 'ios') as tok_b2 \gset
select is((:'tok_b2'::jsonb ->> 'invalidated_at'), null, 're-registering an unregistered token revives it');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Preferences: owner only, constraints enforced
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
insert into public.notification_preferences (user_id, category, push, in_app, email, quiet_hours_start, quiet_hours_end, timezone)
values (:'owner_a'::uuid, 'orders', false, true, true, '22:00', '07:00', 'Asia/Kolkata');
select is((select count(*) from public.notification_preferences), 1::bigint, 'owner A sees own preference');
select throws_ok(
  $$ insert into public.notification_preferences (user_id, category) values ('$$ || :'owner_b' || $$', 'orders') $$,
  '42501', null, 'owner A cannot write preferences for B');
select throws_ok(
  $$ insert into public.notification_preferences (user_id, category, quiet_hours_start) values (current_setting('request.jwt.claim.sub')::uuid, 'draws', '22:00') $$,
  '23514', null, 'quiet hours need both a start and an end');
select throws_ok(
  $$ insert into public.notification_preferences (user_id, category, push, in_app) values (current_setting('request.jwt.claim.sub')::uuid, 'claims', true, false) $$,
  '23514', null, 'push cannot be on while the inbox is off');
select throws_ok(
  $$ insert into public.notification_preferences (user_id, category) values (current_setting('request.jwt.claim.sub')::uuid, 'gossip') $$,
  '23514', null, 'unknown categories are rejected');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*) from public.notification_preferences), 0::bigint, 'owner B cannot see A preferences');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Lookups for the worker
-- -----------------------------------------------------------------------------
select ok(:'owner_a'::uuid in (select user_id from public.notifications_member_user_ids(:'org_a'::uuid, 'claim.review')), 'owner holds every permission');
select ok(:'cashier'::uuid not in (select user_id from public.notifications_member_user_ids(:'org_a'::uuid, 'claim.review')), 'cashier cannot review claims');
select ok(:'cashier'::uuid in (select user_id from public.notifications_member_user_ids(:'org_a'::uuid, 'inventory.view')), 'cashier can view inventory');
select is((select count(*) from public.notifications_member_user_ids(:'org_b'::uuid, 'inventory.view')), 1::bigint, 'organization B has its own members');
select is((select email from public.notifications_user_contacts(array[:'owner_a'::uuid])), 'notif-owner-a@example.com', 'user contacts read auth.users');
select is((select count(*) from public.notifications_customer_users(array[gen_random_uuid()])), 0::bigint, 'customer lookup is empty without a match or without the table');
select is(public.notifications_user_by_contact(' NOTIF-Owner-A@example.com ', null), :'owner_a'::uuid, 'user by contact matches email case-insensitively');
select is(public.notifications_user_by_contact('nobody@example.com', null), null, 'user by contact returns null for strangers');

-- -----------------------------------------------------------------------------
-- Delivery constraints
-- -----------------------------------------------------------------------------
select throws_ok(
  $$ insert into public.notification_deliveries (notification_id, channel, provider, status) values ('10000000-0000-4000-8000-000000000001', 'push', 'expo', 'lost') $$,
  '23514', null, 'delivery status is constrained');
select throws_ok(
  $$ insert into public.notification_deliveries (notification_id, channel, provider) values ('10000000-0000-4000-8000-000000000001', 'fax', 'expo') $$,
  '23514', null, 'delivery channel is constrained');

-- -----------------------------------------------------------------------------
-- Grants. Supabase's default privileges hand anon, authenticated and service_role EXECUTE on every
-- new function and every privilege on every new table, so the migration revokes each by name and
-- grants back exactly its callers. The matrix lists every notifications function; an unlisted one fails.
-- -----------------------------------------------------------------------------
with matrix(fn, anon_may, authenticated_may, service_may) as (values
  ('public.notifications_mark_read(uuid[])', false, true, false),
  ('public.notifications_mark_all_read()', false, true, false),
  ('public.notifications_unread_count()', false, true, false),
  ('public.notifications_register_push_token(uuid, text, text, text, text)', false, true, false),
  ('public.notifications_unregister_push_token(text)', false, true, false),
  ('public.notifications_enqueue(uuid, uuid, uuid, text, integer, text, text, text, text, jsonb, timestamptz, timestamptz, text, timestamptz, jsonb, text, text)', false, false, true),
  ('public.notifications_due(timestamptz, integer)', false, false, true),
  ('public.notifications_member_user_ids(uuid, text)', false, false, true),
  ('public.notifications_user_contacts(uuid[])', false, false, true),
  ('public.notifications_user_by_contact(text, text)', false, false, true),
  ('public.notifications_customer_users(uuid[])', false, false, true)
), problems as (
  select r.role || ' ' || m.fn as problem
  from matrix m
  cross join lateral (values ('anon', m.anon_may), ('authenticated', m.authenticated_may), ('service_role', m.service_may)) as r(role, expected)
  where has_function_privilege(r.role, m.fn, 'execute') <> r.expected
  union all
  select 'unlisted ' || p.oid::regprocedure::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'app') and p.proname like 'notifications\_%'
    and p.oid not in (select m.fn::regprocedure::oid from matrix m)
)
select is((select array_agg(problem order by problem) from problems), null::text[],
  'execute grants match the matrix for every notifications function');
select is(
  (select array_agg(r.role || ' ' || t.tbl || ' ' || p.priv order by t.tbl, r.role, p.priv)
   from (values ('public.push_tokens', array['select', 'insert', 'update', 'delete']),
                ('public.notifications', array['select']),
                ('public.notification_preferences', array['select', 'insert', 'update', 'delete']),
                ('public.notification_deliveries', array[]::text[])) as t(tbl, member_privs)
   cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger'), ('maintain')) as p(priv)
   cross join (values ('anon'), ('authenticated')) as r(role)
   where has_table_privilege(r.role, t.tbl, p.priv) <> (r.role = 'authenticated' and p.priv = any (t.member_privs))),
  null::text[], 'anon holds no table privilege; users hold exactly the operations their policies allow');
select ok(has_column_privilege('authenticated', 'public.notifications', 'read_at', 'update')
  and not has_column_privilege('authenticated', 'public.notifications', 'title', 'update'),
  'users may update the read marker of a notification and nothing else');
select tests.authenticate_as_anon();
select throws_ok(
  $$ select public.notifications_enqueue(null, '10000000-0000-4000-8000-000000000001', null, 'x', 1, 'orders', 't', 'b', null, '{}', now(), null, null, null, '[]', null, null) $$,
  '42501', null, 'anonymous callers cannot enqueue notifications');
select throws_ok(format($$ select * from public.notifications_user_contacts(array[%L]::uuid[]) $$, :'owner_a'), '42501', null, 'anonymous callers cannot read contacts');
select throws_ok($$ select count(*) from public.push_tokens $$, '42501', null, 'anonymous callers cannot read push tokens');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select throws_ok($$ select public.notifications_user_by_contact('notif-owner-a@example.com', null) $$, '42501', null, 'members cannot look users up by contact');
select throws_ok($$ select count(*) from public.notifications_due(now(), 10) $$, '42501', null, 'members cannot scan due notifications');
select tests.clear_auth();

select * from finish();
rollback;
