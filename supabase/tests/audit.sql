-- pgTAP: audit. Tenant isolation for audit_entries and impersonation_sessions, immutability, the
-- RPC auth paths (service role / member / non-member / platform admin), list filters and keyset
-- pagination, the impersonation lifecycle and the retention purge.
-- Pattern: fixtures as superuser, ids captured with \gset, roles switched with tests.authenticate_as.
-- psql does not interpolate :'vars' inside $$ quotes, so dynamic SQL for throws_* is built with format().
begin;
select plan(141);

-- -----------------------------------------------------------------------------
-- Schema and helpers
-- -----------------------------------------------------------------------------
select has_table('public', 'audit_entries', 'audit_entries table exists');
select has_table('public', 'impersonation_sessions', 'impersonation_sessions table exists');
select has_function('public', 'audit_record', 'audit_record exists');
select has_function('public', 'audit_list_entries', 'audit_list_entries exists');
select has_function('public', 'audit_purge_expired', 'audit_purge_expired exists');
select has_function('public', 'audit_start_impersonation', 'audit_start_impersonation exists');
select has_function('public', 'audit_end_impersonation', 'audit_end_impersonation exists');
select has_function('public', 'audit_list_impersonation_sessions', 'audit_list_impersonation_sessions exists');
select has_function('app', 'audit_append', 'app.audit_append exists');
select has_trigger('public', 'audit_entries', 'audit_entries_immutable', 'immutability trigger exists');

select is(app.audit_shallow_diff(null, null), null::jsonb, 'diff of nothing is null');
select is(
  app.audit_shallow_diff('{"a":1,"b":{"x":1}}', '{"a":1,"b":{"x":2},"c":3}'),
  '{"b":{"before":{"x":1},"after":{"x":2}},"c":{"before":null,"after":3}}'::jsonb,
  'shallow diff reports changed and added fields, nested values whole');
select is(app.audit_shallow_diff(null, '{"a":1}'), '{"a":{"before":null,"after":1}}'::jsonb, 'a create diffs from null');
select is(app.audit_shallow_diff('{"a":1}', null), '{"a":{"before":1,"after":null}}'::jsonb, 'a delete diffs to null');
select is(app.audit_shallow_diff('{"a":{"x":1,"y":2}}', '{"a":{"y":2,"x":1}}'), '{}'::jsonb, 'key order is irrelevant');
select is(app.audit_shallow_diff('"a"', '"b"'), '{"$value":{"before":"a","after":"b"}}'::jsonb, 'scalars compare whole');
select is(app.audit_shallow_diff('[1]', '[1]'), '{}'::jsonb, 'equal arrays give an empty diff');
select ok(app.audit_is_financial_action('invoice.voided'), 'invoice actions are financial');
select ok(not app.audit_is_financial_action('product.updated'), 'product actions are not financial');
select ok(app.audit_is_financial_action('accounting_period.locked'), 'period locks are financial');
select ok(app.audit_is_financial_action('claim.approved'), 'reward claims are financial');
select ok(app.audit_is_financial_action('draw.completed'), 'draws are financial');
-- Same list as FINANCIAL_ACTION_PREFIXES in @pravah/audit (its unit test checks the TS side).
select is(
  (select array_agg(prefix) from unnest(array[
    'invoice.', 'credit_note.', 'debit_note.', 'payment.', 'refund.', 'journal.', 'ledger.',
    'accounting_period.', 'bank.', 'subscription.', 'billing.', 'expense.', 'purchase.',
    'vendor_bill.', 'wallet.', 'payout.', 'tax.', 'voucher.', 'coupon.',
    'claim.', 'draw.', 'prize.', 'reward.']) as prefix
   where not app.audit_is_financial_action(prefix || 'x')),
  null::text[], 'every TypeScript financial prefix is financial in SQL too');

-- -----------------------------------------------------------------------------
-- Fixtures
-- -----------------------------------------------------------------------------
select tests.two_tenants('audit') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.create_user('audit-cashier@example.com') as cashier \gset
select tests.add_member(:'org_a'::uuid, :'cashier'::uuid, 'cashier');
select tests.create_user('audit-accountant@example.com') as accountant \gset
select tests.add_member(:'org_a'::uuid, :'accountant'::uuid, 'accountant');
select tests.create_user('audit-admin@example.com') as admin \gset
insert into public.platform_admins (user_id) values (:'admin'::uuid);

-- No JWT claims at all (plain superuser session): nothing is trusted by accident.
select throws_ok(
  format($$select public.audit_record('product.updated', 'product', 'p1', %L::uuid)$$, :'org_a'),
  '28000', null, 'without claims audit_record is unauthenticated');

-- -----------------------------------------------------------------------------
-- Service role: may name the actor and the time; events deduplicate
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"role":"service_role"}', true),
       set_config('request.jwt.claim.role', 'service_role', true),
       set_config('request.jwt.claim.sub', '', true);
select id as svc_entry from public.audit_record(
  'invoice.voided', 'invoice', 'inv-1', :'org_a'::uuid,
  '{"status":"issued","total":100}', '{"status":"void","total":100}',
  :'owner_a'::uuid, 'user', '203.0.113.9'::inet, 'worker', 'corr-svc', null, '2026-01-01T00:00:00Z') \gset
select is((select actor_id from public.audit_entries where id = :'svc_entry'::uuid), :'owner_a'::uuid, 'service role may name the actor');
select is((select actor_type from public.audit_entries where id = :'svc_entry'::uuid), 'user', 'and the actor type');
select is((select occurred_at from public.audit_entries where id = :'svc_entry'::uuid), '2026-01-01T00:00:00Z'::timestamptz, 'and the time the action happened');
select is((select diff from public.audit_entries where id = :'svc_entry'::uuid), '{"status":{"before":"issued","after":"void"}}'::jsonb, 'the diff is computed in SQL');
select is((select ip from public.audit_entries where id = :'svc_entry'::uuid), '203.0.113.9'::inet, 'ip is stored as inet');
select id as svc_entry2 from public.audit_record('product.updated', 'product', 'p1', :'org_a'::uuid) \gset
select is((select actor_type from public.audit_entries where id = :'svc_entry2'::uuid), 'service', 'service role without an actor records a service actor');
select id as ev1 from public.audit_record('invoice.voided', 'invoice', 'inv-2', :'org_a'::uuid, null, '{"n":1}', null, null, null, null, 'c', 'eeeeeeee-0000-4000-8000-000000000001'::uuid) \gset
select id as ev2 from public.audit_record('invoice.voided', 'invoice', 'inv-2', :'org_a'::uuid, null, '{"n":2}', null, null, null, null, 'c', 'eeeeeeee-0000-4000-8000-000000000001'::uuid) \gset
select is(:'ev1'::uuid, :'ev2'::uuid, 'the same event and action returns the existing entry');
select is((select count(*) from public.audit_entries where event_id = 'eeeeeeee-0000-4000-8000-000000000001'::uuid), 1::bigint, 'one row per event');
select id as svc_platform from public.audit_record('platform.job.ran', 'job', 'nightly') \gset
select is((select organization_id from public.audit_entries where id = :'svc_platform'::uuid), null::uuid, 'service role may write platform-level entries');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Owner A: always the actor, own organization only, list function and filters
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select id as own_entry from public.audit_record(
  'customer.updated', 'customer', 'c1', :'org_a'::uuid,
  '{"phone":"+919876543210"}', '{"phone":"+919876543210","name":"B"}',
  :'owner_b'::uuid, 'system', null, null, 'corr-own', null, '2020-01-01T00:00:00Z') \gset
select is((select actor_id from public.audit_entries where id = :'own_entry'::uuid), :'owner_a'::uuid, 'a signed-in user is always the actor (override ignored)');
select is((select actor_type from public.audit_entries where id = :'own_entry'::uuid), 'user', 'and always a user');
select ok((select occurred_at from public.audit_entries where id = :'own_entry'::uuid) > now() - interval '1 minute', 'the user path ignores occurred_at overrides');
select throws_like(
  format($$select public.audit_record('customer.updated', 'customer', 'c1', %L::uuid)$$, :'org_b'),
  'FORBIDDEN%', 'a member cannot record into another organization');
select throws_like($$select public.audit_record('platform.x.y', 'x', '1')$$, 'FORBIDDEN%', 'a member cannot record platform-level entries');
select is((select count(*) from public.audit_entries), 4::bigint, 'owner A sees exactly the A entries');
select is((select count(*) from public.audit_entries where organization_id is null), 0::bigint, 'owner A cannot see platform entries');
select throws_ok(
  format($$insert into public.audit_entries (organization_id, actor_id, actor_type, action, subject_type, subject_id, correlation_id) values (%L, %L, 'user', 'x.y', 'x', '1', 'c')$$, :'org_a', :'owner_a'),
  '42501', null, 'direct inserts are denied even for members');
select is((select count(*) from public.audit_list_entries('organization', :'org_a'::uuid, p_limit => 50)), 4::bigint, 'the list function returns the organization log');
select is((select count(*) from public.audit_list_entries('organization', :'org_a'::uuid, p_action => 'invoice.voided')), 2::bigint, 'filter by action');
select is((select count(*) from public.audit_list_entries('organization', :'org_a'::uuid, p_action_prefix => 'invoice.')), 2::bigint, 'filter by action prefix');
select is((select count(*) from public.audit_list_entries('organization', :'org_a'::uuid, p_actor_id => :'owner_a'::uuid)), 2::bigint, 'filter by actor');
select is((select count(*) from public.audit_list_entries('organization', :'org_a'::uuid, p_subject_type => 'invoice', p_subject_id => 'inv-2')), 1::bigint, 'filter by subject');
select is((select count(*) from public.audit_list_entries('organization', :'org_a'::uuid, p_from => '2026-01-01T00:00:00Z', p_to => '2026-01-01T00:00:01Z')), 1::bigint, 'date range is half-open [from, to)');
select is((select count(*) from public.audit_list_entries('organization', :'org_a'::uuid, p_to => '2026-01-01T00:00:00Z')), 0::bigint, 'to is exclusive');
select is((select count(*) from public.audit_list_entries('organization', :'org_a'::uuid, p_correlation_id => 'corr-own')), 1::bigint, 'filter by correlation id');
select is((select count(*) from public.audit_list_entries('organization', :'org_a'::uuid, p_actor_type => 'service')), 2::bigint, 'filter by actor type (both actor-less service writes)');
select is((select count(*) from public.audit_list_entries('organization', :'org_a'::uuid, p_limit => 2)), 2::bigint, 'limit applies');
select occurred_at as c_at, id as c_id
  from (select * from public.audit_list_entries('organization', :'org_a'::uuid, p_limit => 2) order by occurred_at desc, id desc) page
  offset 1 limit 1 \gset
select is((select count(*) from public.audit_list_entries('organization', :'org_a'::uuid, p_cursor_occurred_at => :'c_at'::timestamptz, p_cursor_id => :'c_id'::uuid, p_limit => 50)), 2::bigint, 'the keyset cursor continues after the second row');
select is((select id from public.audit_list_entries('organization', :'org_a'::uuid, p_id => :'own_entry'::uuid)), :'own_entry'::uuid, 'find by id');
select throws_like($$select * from public.audit_list_entries('platform')$$, 'FORBIDDEN%', 'members cannot read the platform scope');
select throws_like($$select * from public.audit_list_entries('all')$$, 'FORBIDDEN%', 'members cannot read the all scope');
select throws_like(format($$select * from public.audit_list_entries('organization', %L::uuid)$$, :'org_b'), 'FORBIDDEN%', 'members cannot list another organization');
select throws_like($$select * from public.audit_list_entries('organization')$$, 'VALIDATION_FAILED%', 'the organization scope needs an organization');
select throws_like($$select * from public.audit_list_entries('bogus')$$, 'VALIDATION_FAILED%', 'unknown scopes are rejected');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Owner B: tenant isolation
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*) from public.audit_entries), 0::bigint, 'owner B sees none of the A entries');
select is((select count(*) from public.audit_entries where organization_id = :'org_a'::uuid), 0::bigint, 'owner B cannot select A entries by filter');
select throws_like(format($$select * from public.audit_list_entries('organization', %L::uuid)$$, :'org_a'), 'FORBIDDEN%', 'owner B cannot list A through the function');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Cashier (member without audit.view): recording is allowed, viewing is not
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'cashier'::uuid);
select lives_ok(format($$select public.audit_record('invoice.issued', 'invoice', 'inv-9', %L::uuid)$$, :'org_a'), 'a member without audit.view can still record');
select is((select count(*) from public.audit_entries), 0::bigint, 'but cannot read any entry');
select throws_like(format($$select * from public.audit_list_entries('organization', %L::uuid)$$, :'org_a'), 'FORBIDDEN%', 'and the list function says so');
select tests.clear_auth();

-- Accountant (system role with audit.view)
select tests.authenticate_as(:'accountant'::uuid);
select is((select count(*) from public.audit_entries), 5::bigint, 'audit.view grants reading the whole organization log');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Immutability (superuser and service role alike)
-- -----------------------------------------------------------------------------
select throws_like(format($$update public.audit_entries set action = 'x.y' where id = %L$$, :'own_entry'), 'AUDIT_ENTRIES_IMMUTABLE%', 'updates raise');
select throws_like(format($$delete from public.audit_entries where id = %L$$, :'own_entry'), 'AUDIT_ENTRIES_IMMUTABLE%', 'deletes raise');
select throws_like($$truncate public.audit_entries$$, 'AUDIT_ENTRIES_IMMUTABLE%', 'truncate raises');
set local role service_role;
select throws_ok(
  format($$insert into public.audit_entries (organization_id, actor_type, action, subject_type, subject_id, correlation_id) values (%L, 'service', 'x.y', 'x', '1', 'c')$$, :'org_a'),
  '42501', null, 'the service role cannot insert directly either');
reset role;

-- -----------------------------------------------------------------------------
-- Platform admin: reads everything, records platform entries, impersonates
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'admin'::uuid);
select is((select count(*) from public.audit_entries), 6::bigint, 'a platform admin reads every entry');
select id as admin_entry from public.audit_record('platform.organization.suspended', 'organization', :'org_b', null, '{"status":"active"}', '{"status":"suspended"}') \gset
select is((select organization_id from public.audit_entries where id = :'admin_entry'::uuid), null::uuid, 'an admin records platform-level entries');
select id as admin_org_entry from public.audit_record('organization.flagged', 'organization', 'b', :'org_b'::uuid) \gset
select is((select organization_id from public.audit_entries where id = :'admin_org_entry'::uuid), :'org_b'::uuid, 'an admin may record into any organization');
select is((select count(*) from public.audit_list_entries('platform', p_limit => 50)), 2::bigint, 'the platform scope lists null-organization entries');
select is((select count(*) from public.audit_list_entries('all', p_limit => 50)), 8::bigint, 'the all scope lists everything');
select is((select count(*) from public.audit_list_entries('organization', :'org_b'::uuid)), 1::bigint, 'an admin lists any organization');

select id as session_1 from public.audit_start_impersonation(:'org_a'::uuid, :'owner_a'::uuid, ' TICKET-1 ', 'Reproduce a bug', 30, '203.0.113.9'::inet, 'Firefox', 'corr-imp') \gset
select is((select status from public.impersonation_sessions where id = :'session_1'::uuid), 'active', 'a session starts active');
select is((select consent_reference from public.impersonation_sessions where id = :'session_1'::uuid), 'TICKET-1', 'the consent reference is trimmed');
select is((select expires_at - started_at from public.impersonation_sessions where id = :'session_1'::uuid), interval '30 minutes', 'expiry follows max minutes');
select is((select count(*) from public.audit_entries where organization_id = :'org_a'::uuid and action = 'platform.impersonation.started' and actor_id = :'admin'::uuid and subject_id = :'owner_a'), 1::bigint, 'the start is audited in the target organization');
select throws_like(format($$select public.audit_start_impersonation(%L::uuid, %L::uuid, 'T', 'r')$$, :'org_a', :'admin'), 'AUDIT_SELF_IMPERSONATION%', 'self impersonation is rejected');
select throws_like(format($$select public.audit_start_impersonation(%L::uuid, %L::uuid, '  ', 'r')$$, :'org_a', :'owner_a'), 'AUDIT_CONSENT_REQUIRED%', 'consent is required');
select throws_like(format($$select public.audit_start_impersonation(%L::uuid, %L::uuid, 'T', '')$$, :'org_a', :'owner_a'), 'VALIDATION_FAILED%', 'a reason is required');
select throws_like(format($$select public.audit_start_impersonation(%L::uuid, %L::uuid, 'T', 'r', 500)$$, :'org_a', :'owner_a'), 'AUDIT_INVALID_IMPERSONATION_DURATION%', 'duration is capped');
select throws_like(format($$select public.audit_start_impersonation(%L::uuid, %L::uuid, 'T', 'r')$$, :'org_a', :'owner_b'), 'NOT_FOUND%', 'the target must be a member of the organization');
select throws_like(format($$select public.audit_start_impersonation(%L::uuid, %L::uuid, 'T', 'r')$$, gen_random_uuid(), :'owner_a'), 'NOT_FOUND%', 'the organization must exist');
select is((select count(*) from public.audit_list_impersonation_sessions(p_active_only => true)), 1::bigint, 'an admin lists active sessions');
select is((select id from public.audit_list_impersonation_sessions(p_id => :'session_1'::uuid)), :'session_1'::uuid, 'find a session by id');
select status as ended_status, version as ended_version from public.audit_end_impersonation(:'session_1'::uuid, 'corr-end') \gset
select is(:'ended_status'::text, 'ended'::text, 'ending sets the status');
select is(:'ended_version'::int, 2, 'ending bumps the version');
select is((select count(*) from public.audit_entries where organization_id = :'org_a'::uuid and action = 'platform.impersonation.ended'), 1::bigint, 'the end is audited');
select throws_like(format($$select public.audit_end_impersonation(%L::uuid)$$, :'session_1'), 'AUDIT_IMPERSONATION_NOT_ACTIVE%', 'a session cannot be ended twice');
select throws_like(format($$select public.audit_end_impersonation(%L::uuid)$$, gen_random_uuid()), 'AUDIT_IMPERSONATION_NOT_FOUND%', 'unknown sessions are reported');
select is((select count(*) from public.audit_list_impersonation_sessions(p_active_only => true)), 0::bigint, 'ended sessions are not active');
select tests.clear_auth();

-- An expired session (inserted as superuser) is not active and cannot be ended.
select gen_random_uuid() as expired_session \gset
insert into public.impersonation_sessions (id, admin_user_id, organization_id, target_user_id, consent_reference, reason, started_at, expires_at)
values (:'expired_session'::uuid, :'admin'::uuid, :'org_a'::uuid, :'owner_a'::uuid, 'T', 'old', date_trunc('milliseconds', now() - interval '2 hours'), now() - interval '1 hour');
select tests.authenticate_as(:'admin'::uuid);
select throws_like(format($$select public.audit_end_impersonation(%L::uuid)$$, :'expired_session'), 'AUDIT_IMPERSONATION_NOT_ACTIVE%', 'expired sessions cannot be ended');
select is((select count(*) from public.audit_list_impersonation_sessions(p_active_only => true)), 0::bigint, 'expired sessions are not listed as active');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Impersonation sessions: isolation and permissions
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.impersonation_sessions), 2::bigint, 'owner A sees the sessions that targeted A');
select is((select count(*) from public.audit_list_impersonation_sessions(:'org_a'::uuid)), 2::bigint, 'owner A lists A sessions through the function');
select throws_like(format($$select public.audit_start_impersonation(%L::uuid, %L::uuid, 'T', 'r')$$, :'org_a', :'cashier'), 'FORBIDDEN%', 'members cannot impersonate');
select throws_like(format($$select public.audit_end_impersonation(%L::uuid)$$, :'session_1'), 'FORBIDDEN%', 'members cannot end sessions');
select throws_like($$select * from public.audit_list_impersonation_sessions()$$, 'VALIDATION_FAILED%', 'members must name their organization');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*) from public.impersonation_sessions), 0::bigint, 'owner B sees no A sessions');
select is((select count(*) from public.impersonation_sessions where organization_id = :'org_a'::uuid), 0::bigint, 'owner B cannot select A sessions by filter');
select throws_like(format($$select * from public.audit_list_impersonation_sessions(%L::uuid)$$, :'org_a'), 'FORBIDDEN%', 'owner B cannot list A sessions');
select throws_ok(
  format($$insert into public.impersonation_sessions (admin_user_id, organization_id, target_user_id, consent_reference, reason, expires_at) values (%L, %L, %L, 'T', 'r', now() + interval '1 hour')$$, :'owner_b', :'org_b', :'owner_a'),
  '42501', null, 'direct inserts into sessions are denied');
select tests.clear_auth();
select tests.authenticate_as(:'cashier'::uuid);
select throws_like(format($$select * from public.audit_list_impersonation_sessions(%L::uuid)$$, :'org_a'), 'FORBIDDEN%', 'a cashier lacks audit.view for sessions');
select is((select count(*) from public.impersonation_sessions), 0::bigint, 'a cashier sees no sessions');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Execute grants. Postgres gives PUBLIC execute on new functions and Supabase's default privileges
-- add explicit grants to anon/authenticated/service_role, so every function revokes by name.
-- anon runs nothing; worker-only functions are the service role's alone; impersonation is for a
-- signed-in admin, never the service role. Lists the (role, function) pairs that deviate.
-- -----------------------------------------------------------------------------
with matrix(fn, anon_may, authenticated_may, service_may) as (values
  ('public.audit_record(text, text, text, uuid, jsonb, jsonb, uuid, text, inet, text, text, uuid, timestamptz)', false, true, true),
  ('public.audit_list_entries(text, uuid, uuid, uuid, text, text, text, text, text, text, timestamptz, timestamptz, timestamptz, uuid, integer)', false, true, true),
  ('public.audit_list_impersonation_sessions(uuid, uuid, uuid, uuid, boolean, timestamptz, uuid, integer)', false, true, true),
  ('public.audit_start_impersonation(uuid, uuid, text, text, integer, inet, text, text)', false, true, false),
  ('public.audit_end_impersonation(uuid, text)', false, true, false),
  ('public.audit_purge_expired(integer, integer, integer)', false, false, true),
  ('app.audit_append(uuid, uuid, text, text, text, text, jsonb, jsonb, inet, text, text, uuid, timestamptz)', false, false, true)
), problems as (
  select r.role || ' ' || m.fn as problem
  from matrix m
  cross join lateral (values ('anon', m.anon_may), ('authenticated', m.authenticated_may), ('service_role', m.service_may)) as r(role, expected)
  where has_function_privilege(r.role, m.fn, 'execute') <> r.expected
  union all
  -- every public audit function is in the matrix, so a new one cannot skip a deliberate grant
  select 'unlisted ' || p.oid::regprocedure::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'audit\_%'
    and p.oid not in (select m.fn::regprocedure::oid from matrix m)
)
select is((select array_agg(problem order by problem) from problems), null::text[],
  'execute grants match the matrix for every audit function');
-- Table privileges: anon none; members select only (the policies decide the rows); the service role
-- reads the log but never writes it directly.
select is(
  (select array_agg(r.role || ' ' || t.tbl || ' ' || p.priv order by t.tbl, r.role, p.priv)
   from (values ('public.audit_entries', array['select'], array['select']),
                ('public.impersonation_sessions', array['select'], array['select', 'insert', 'update', 'delete'])) as t(tbl, member_privs, service_privs)
   cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger'), ('maintain')) as p(priv)
   cross join (values ('anon'), ('authenticated'), ('service_role')) as r(role)
   where case r.role
           when 'anon' then has_table_privilege(r.role, t.tbl, p.priv)
           when 'authenticated' then has_table_privilege(r.role, t.tbl, p.priv) <> (p.priv = any (t.member_privs))
           -- the service role may hold more on sessions (default privileges); the listed ones must be there
           else (t.tbl = 'public.audit_entries' and has_table_privilege(r.role, t.tbl, p.priv) <> (p.priv = any (t.service_privs)))
             or (p.priv = any (t.service_privs) and not has_table_privilege(r.role, t.tbl, p.priv))
         end),
  null::text[], 'anon holds no table privilege; members select only; the service role reads but never writes audit entries');
select tests.authenticate_as_anon();
select throws_ok($$select count(*) from public.audit_entries$$, '42501', null, 'anonymous callers cannot read audit entries');
select throws_ok($$select count(*) from public.impersonation_sessions$$, '42501', null, 'anonymous callers cannot read impersonation sessions');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Retention purge: service role only, by grant and by the check inside the function
-- -----------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.audit_purge_expired(integer, integer, integer)', 'execute'), 'anon has no execute on the purge');
select ok(not has_function_privilege('authenticated', 'public.audit_purge_expired(integer, integer, integer)', 'execute'), 'authenticated has no execute on the purge');
select ok(has_function_privilege('service_role', 'public.audit_purge_expired(integer, integer, integer)', 'execute'), 'service_role may execute the purge');
select ok(not has_function_privilege('anon', 'app.audit_append(uuid, uuid, text, text, text, text, jsonb, jsonb, inet, text, text, uuid, timestamptz)', 'execute'), 'anon has no execute on app.audit_append');
select ok(not has_function_privilege('authenticated', 'app.audit_append(uuid, uuid, text, text, text, text, jsonb, jsonb, inet, text, text, uuid, timestamptz)', 'execute'), 'authenticated has no execute on app.audit_append');

select id as old_fin from app.audit_append(:'org_a'::uuid, null, 'system', 'invoice.voided', 'invoice', 'old', null, null, null, null, 'c-old', null, now() - interval '2600 days') \gset
select id as mid_fin from app.audit_append(:'org_a'::uuid, null, 'system', 'invoice.voided', 'invoice', 'mid', null, null, null, null, 'c-mid', null, now() - interval '1200 days') \gset
select id as old_plain from app.audit_append(:'org_a'::uuid, null, 'system', 'product.updated', 'product', 'old', null, null, null, null, 'c-old2', null, now() - interval '1200 days') \gset
-- A plain superuser session carries no service-role claim, so even it is refused.
select throws_like($$select public.audit_purge_expired()$$, 'FORBIDDEN%', 'without a service-role claim nobody purges, superuser included');
select set_config('request.jwt.claims', '{"role":"service_role"}', true),
       set_config('request.jwt.claim.role', 'service_role', true),
       set_config('request.jwt.claim.sub', '', true);
select throws_like($$select public.audit_purge_expired(10, 10)$$, 'AUDIT_RETENTION_BELOW_MINIMUM%', 'retention floors are enforced');
select throws_like($$select public.audit_purge_expired(1095, 2555, 0)$$, 'VALIDATION_FAILED%', 'the purge limit is validated');
select is(public.audit_purge_expired(), 2, 'the purge deletes the two expired entries');
select is((select count(*) from public.audit_entries where id in (:'old_fin'::uuid, :'old_plain'::uuid)), 0::bigint, 'expired rows are gone');
select is((select count(*) from public.audit_entries where id = :'mid_fin'::uuid), 1::bigint, 'financial entries within seven years stay');
select is((select count(*) from public.audit_entries where action = 'platform.audit.purged' and organization_id is null), 1::bigint, 'the purge is audited as a platform entry');
select is(public.audit_purge_expired(), 0, 'a second purge finds nothing');
select tests.clear_auth();
select throws_like(format($$delete from public.audit_entries where id = %L$$, :'mid_fin'), 'AUDIT_ENTRIES_IMMUTABLE%', 'the purge flag does not leak past the function');
select tests.authenticate_as(:'admin'::uuid);
select throws_ok($$select public.audit_purge_expired()$$, '42501', null, 'authenticated users cannot run the purge');
select tests.clear_auth();
-- On Supabase, default privileges grant EXECUTE on every new public function to anon and
-- authenticated. Emulate such a leaked grant: the role check inside the function still refuses.
grant execute on function public.audit_purge_expired(integer, integer, integer) to anon, authenticated;
select tests.authenticate_as(:'admin'::uuid);
select throws_like($$select public.audit_purge_expired()$$, 'FORBIDDEN%', 'even with execute granted, a platform admin cannot purge');
select tests.clear_auth();
select tests.authenticate_as_anon();
select throws_like($$select public.audit_purge_expired()$$, 'FORBIDDEN%', 'nor can anon');
select tests.clear_auth();
revoke execute on function public.audit_purge_expired(integer, integer, integer) from anon, authenticated;

-- -----------------------------------------------------------------------------
-- Keyset pagination with millisecond cursors (what a JavaScript client sends back)
-- -----------------------------------------------------------------------------
-- Entries written in one transaction share now(); a cursor on one of them must still reach the
-- others. The microseconds are passed explicitly to prove they are dropped at write time.
select id as tie_1 from app.audit_append(:'org_a'::uuid, null, 'system', 'keyset.tie', 'thing', 't1', null, null, null, null, 'c-tie', null, '2026-01-01T00:00:00.123456Z') \gset
select id as tie_2 from app.audit_append(:'org_a'::uuid, null, 'system', 'keyset.tie', 'thing', 't2', null, null, null, null, 'c-tie', null, '2026-01-01T00:00:00.123456Z') \gset
select id as tie_3 from app.audit_append(:'org_a'::uuid, null, 'system', 'keyset.tie', 'thing', 't3', null, null, null, null, 'c-tie', null, '2026-01-01T00:00:00.123456Z') \gset
select is((select occurred_at from public.audit_entries where id = :'tie_1'::uuid), '2026-01-01T00:00:00.123Z'::timestamptz, 'occurred_at is stored at millisecond precision');
select is((select count(*) from public.audit_entries where occurred_at <> date_trunc('milliseconds', occurred_at)), 0::bigint, 'no entry carries sub-millisecond precision');
select throws_ok(
  format($$insert into public.audit_entries (organization_id, actor_type, action, subject_type, subject_id, correlation_id, occurred_at) values (%L, 'system', 'x.y', 'x', '1', 'c', '2026-01-01T00:00:00.123456Z')$$, :'org_a'),
  '23514', null, 'a direct write with microseconds is rejected by the check constraint');
select tests.authenticate_as(:'owner_a'::uuid);
select occurred_at as tie_at, id as tie_id
  from (select * from public.audit_list_entries('organization', :'org_a'::uuid, p_action => 'keyset.tie', p_limit => 2) order by occurred_at desc, id desc) page
  offset 1 limit 1 \gset
select is(
  (select count(*) from public.audit_list_entries('organization', :'org_a'::uuid, p_action => 'keyset.tie',
     p_cursor_occurred_at => date_trunc('milliseconds', :'tie_at'::timestamptz), p_cursor_id => :'tie_id'::uuid, p_limit => 2)),
  1::bigint, 'a millisecond cursor on the second tied row reaches the third');
select is(
  (select id from public.audit_list_entries('organization', :'org_a'::uuid, p_action => 'keyset.tie',
     p_cursor_occurred_at => date_trunc('milliseconds', :'tie_at'::timestamptz), p_cursor_id => :'tie_id'::uuid, p_limit => 2)),
  (select id from public.audit_entries where action = 'keyset.tie' order by id limit 1), 'and it is the tied row with the smallest id');

-- A member cannot claim an event id: audit_record ignores it for authenticated callers, so the
-- real handler's record for that event is never turned into a no-op.
select id as member_ev1 from public.audit_record('thing.poked', 'thing', 'e1', :'org_a'::uuid, null, null, null, null, null, null, 'c-ev', 'eeeeeeee-0000-4000-8000-000000000002'::uuid) \gset
select id as member_ev2 from public.audit_record('thing.poked', 'thing', 'e2', :'org_a'::uuid, null, null, null, null, null, null, 'c-ev', 'eeeeeeee-0000-4000-8000-000000000002'::uuid) \gset
select is((select event_id from public.audit_entries where id = :'member_ev1'::uuid), null::uuid, 'a signed-in user cannot attach an event id');
select isnt(:'member_ev1'::uuid, :'member_ev2'::uuid, 'so two such records never deduplicate into one');
select tests.clear_auth();
select set_config('request.jwt.claims', '{"role":"service_role"}', true),
       set_config('request.jwt.claim.role', 'service_role', true),
       set_config('request.jwt.claim.sub', '', true);
select id as svc_ev from public.audit_record('thing.poked', 'thing', 'e3', :'org_a'::uuid, null, null, null, null, null, null, 'c-ev', 'eeeeeeee-0000-4000-8000-000000000002'::uuid) \gset
select is((select event_id from public.audit_entries where id = :'svc_ev'::uuid), 'eeeeeeee-0000-4000-8000-000000000002'::uuid, 'the service role records the event id');
select is((select subject_id from public.audit_entries where id = :'svc_ev'::uuid), 'e3', 'in a row of its own, not the member''s');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Impersonation sessions started in one transaction share started_at and still page correctly
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'admin'::uuid);
select id as session_2 from public.audit_start_impersonation(:'org_a'::uuid, :'cashier'::uuid, 'TICKET-2', 'Check the till', 30) \gset
select id as session_3 from public.audit_start_impersonation(:'org_a'::uuid, :'accountant'::uuid, 'TICKET-3', 'Check the ledger', 30) \gset
select is((select started_at from public.impersonation_sessions where id = :'session_2'::uuid), (select started_at from public.impersonation_sessions where id = :'session_3'::uuid), 'sessions started in one transaction share started_at');
select is((select count(*) from public.impersonation_sessions where started_at <> date_trunc('milliseconds', started_at)), 0::bigint, 'started_at is stored at millisecond precision');
select started_at as s_at, id as s_id from public.audit_list_impersonation_sessions(p_active_only => true, p_limit => 1) \gset
select is(:'s_id'::uuid, greatest(:'session_2'::uuid, :'session_3'::uuid), 'page 1 is the active session with the larger id');
select id as s_next from public.audit_list_impersonation_sessions(p_active_only => true, p_cursor_started_at => date_trunc('milliseconds', :'s_at'::timestamptz), p_cursor_id => :'s_id'::uuid, p_limit => 1) \gset
select is(:'s_next'::uuid, least(:'session_2'::uuid, :'session_3'::uuid), 'a millisecond cursor reaches the other tied session');
select is((select count(*) from public.audit_list_impersonation_sessions(p_active_only => true, p_cursor_started_at => date_trunc('milliseconds', :'s_at'::timestamptz), p_cursor_id => :'s_next'::uuid, p_limit => 1)), 0::bigint, 'and nothing follows');
select tests.clear_auth();

select * from finish();
rollback;
