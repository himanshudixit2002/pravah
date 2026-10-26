-- pgTAP: customers. A member of A never reads or writes B's customers, addresses, stats, balances or
-- segments, and no row can hang off another tenant's customer; an unverified contact match exposes
-- nothing; only the server stores link codes and links by QR (ADR-0074); a linked user reads only their
-- own row and stats; the segment DSL translates to the same SQL the TypeScript translator emits and agrees
-- on the shared fixtures; sales facts re-sum stats in any delivery order; merge repoints, retires and
-- refuses stale plans; verifications enforce wrong code, expiry, attempts, caps and rate limits; execute
-- grants match the matrix.
begin;
select plan(240);

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------
select has_table('public', 'customers', 'customers table exists');
select has_table('public', 'customer_addresses', 'customer_addresses table exists');
select has_table('public', 'customer_stats', 'customer_stats table exists');
select has_table('public', 'customer_invoice_balances', 'customer_invoice_balances table exists');
select has_table('public', 'customer_segments', 'customer_segments table exists');
select has_table('public', 'customer_link_verifications', 'customer_link_verifications table exists');
select has_table('public', 'customer_contacts_verified', 'customer_contacts_verified table exists');
select has_view('app', 'customer_segment_facts', 'segment facts view exists');
select has_function('public', 'customers_create', 'create function exists');
select has_function('public', 'customers_search', 'search function exists');
select has_function('public', 'customers_find_duplicates', 'duplicates function exists');
select has_function('public', 'customers_upsert_import', 'import function exists');
select has_function('public', 'customers_merge', 'merge function exists');
select has_function('public', 'customers_in_segment', 'in_segment function exists');
select has_function('public', 'customers_segment_preview', 'segment preview function exists');
select has_function('public', 'customers_facts', 'facts function exists');
select has_function('public', 'customers_record_sales_fact', 'sales fact function exists');
select has_function('public', 'customers_start_link', 'start link function exists');
select has_function('public', 'customers_confirm_link', 'confirm link function exists');
select has_function('public', 'customers_link_by_qr', 'link by qr function exists');
select has_function('public', 'customers_my_linked_businesses', 'my linked businesses function exists');
select has_function('app', 'segment_to_sql', 'segment translator exists');
select hasnt_function('public', 'customers_contact_exists', 'no unthrottled contact probe: the rate-limited start answers instead');

-- -----------------------------------------------------------------------------
-- Fixtures (ids captured into psql variables so they survive role switches)
-- -----------------------------------------------------------------------------
select tests.two_tenants('cust') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.create_user('cust-viewer@example.com') as viewer \gset
select tests.add_member(:'org_a'::uuid, :'viewer'::uuid, 'viewer');
select tests.create_user('cust-shopper@example.com', '+919876543210') as shopper \gset
select tests.create_user('cust-shopper2@example.com') as shopper2 \gset
-- The application server and the event worker call with the service role and no session of their own.
create or replace function pg_temp.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'service_role', true);
  execute 'set local role service_role';
end $$;

-- Owner A records three customers through the function (events, dedupe).
select tests.authenticate_as(:'owner_a'::uuid);
select (public.customers_create('c0000000-0000-4000-8000-000000000001', :'org_a'::uuid,
  '{"displayName":"Ravi Kumar","phone":"+919876543210","email":"ravi@example.com","gstin":null,"isB2b":true,"birthday":"1990-05-14","tags":["vip","wholesale"],"notes":null,"consent":{"marketing":true,"whatsapp":false}}'::jsonb,
  'manual', 'corr-create') ->> 'id') as ravi \gset
select is(:'ravi'::uuid, 'c0000000-0000-4000-8000-000000000001'::uuid, 'create returns the row with the given id');
select (public.customers_create('c0000000-0000-4000-8000-000000000002', :'org_a'::uuid,
  '{"displayName":"Meera Iyer","phone":"+919876543211","email":"meera@example.com","gstin":null,"isB2b":false,"birthday":null,"tags":["new"],"notes":null,"consent":{"marketing":false,"whatsapp":false}}'::jsonb) ->> 'id') as meera \gset
select (public.customers_create('c0000000-0000-4000-8000-000000000003', :'org_a'::uuid,
  '{"displayName":"Walk-in","phone":null,"email":null,"gstin":null,"isB2b":false,"birthday":null,"tags":[],"notes":null,"consent":{"marketing":false,"whatsapp":false}}'::jsonb) ->> 'id') as walkin \gset
select (public.customers_create('c0000000-0000-4000-8000-000000000004', :'org_a'::uuid,
  '{"displayName":"Deepak Nair","phone":"+919876543212","email":null,"gstin":null,"isB2b":false,"birthday":null,"tags":[],"notes":null,"consent":{"marketing":false,"whatsapp":false}}'::jsonb) ->> 'id') as deepak \gset
select throws_ok(
  $$ select public.customers_create(null, '$$ || :'org_a' || $$', '{"displayName":"Dup","phone":"+919876543210","email":null,"gstin":null,"isB2b":false,"birthday":null,"tags":[],"notes":null,"consent":{}}') $$,
  'P0001', 'CUSTOMER_DUPLICATE: ' || :'ravi', 'a second row with the same phone in the organization is refused with the existing id');
select throws_ok(
  $$ select public.customers_create(null, '$$ || :'org_a' || $$', '{"displayName":"Dup","phone":null,"email":"RAVI@example.com","gstin":null,"isB2b":false,"birthday":null,"tags":[],"notes":null,"consent":{}}') $$,
  'P0001', 'CUSTOMER_DUPLICATE: ' || :'ravi', 'email matching is case-insensitive');
select throws_ok(
  $$ select public.customers_create(null, '$$ || :'org_b' || $$', '{"displayName":"Sneak","phone":null,"email":null,"gstin":null,"isB2b":false,"birthday":null,"tags":[],"notes":null,"consent":{}}') $$,
  '42501', 'FORBIDDEN: customer.manage', 'owner A cannot create customers in B');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'CustomerCreated'), 4::bigint, 'CustomerCreated appended per creation');
select is((select correlation_id from public.outbox_events where name = 'CustomerCreated' and payload ->> 'customerId' = :'ravi'), 'corr-create', 'event carries the correlation id');
select is((select created_by from public.customers where id = :'ravi'::uuid), :'owner_a'::uuid, 'created_by is the acting member');
select ok((select bool_and(created_at = date_trunc('milliseconds', created_at)) from public.customers), 'created_at is stored at millisecond precision');

-- Owner B records the same person (same phone) in B: allowed across tenants.
select tests.authenticate_as(:'owner_b'::uuid);
select (public.customers_create('c0000000-0000-4000-8000-00000000000b', :'org_b'::uuid,
  '{"displayName":"R. Kumar","phone":"+919876543210","email":null,"gstin":null,"isB2b":false,"birthday":null,"tags":[],"notes":null,"consent":{}}'::jsonb) ->> 'id') as ravi_b \gset
select tests.clear_auth();
select is((select count(*) from public.customers where phone = '+919876543210'), 2::bigint, 'the same phone exists once per tenant');

-- -----------------------------------------------------------------------------
-- Tenant isolation: customers
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.customers), 4::bigint, 'owner A sees only A customers');
select is((select count(*) from public.customers where organization_id = :'org_b'::uuid), 0::bigint, 'owner A cannot see B customers');
select throws_ok(
  $$ insert into public.customers (organization_id, display_name) values ('$$ || :'org_b' || $$', 'hacked') $$,
  '42501', null, 'owner A cannot insert customers into B');
update public.customers set display_name = 'hacked' where id = :'ravi_b'::uuid;
update public.customers set notes = 'edited by A' where id = :'ravi'::uuid;
select is((select count(*) from public.customers_search(:'org_a'::uuid, 'ravi')), 1::bigint, 'search by name finds Ravi in A');
select is((select id from public.customers_search(:'org_a'::uuid, 'Deepak Nayar')), :'deepak'::uuid, 'search is typo-tolerant (trigram)');
select is((select id from public.customers_search(:'org_a'::uuid, '32 11')), :'meera'::uuid, 'search matches phone digits');
select is((select id from public.customers_search(:'org_a'::uuid, 'meera@')), :'meera'::uuid, 'search matches email');
select is((select count(*) from public.customers_search(:'org_a'::uuid, '%')), 0::bigint, 'a % in the search box is a character, never a wildcard over phones');
select is((select count(*) from public.customers_search(:'org_a'::uuid, '_')), 0::bigint, 'nor is an underscore');
select is((select count(*) from public.customers_search(:'org_a'::uuid, null, array['vip'])), 1::bigint, 'tag filter');
select is((select count(*) from public.customers_search(:'org_a'::uuid, null, null, true)), 1::bigint, 'b2b filter');
select is((select array_agg(display_name order by created_at desc) from public.customers_search(:'org_a'::uuid, null, null, null, null, false, null, null, 2)), array['Deepak Nair', 'Walk-in'], 'first page is newest first');
select is((select array_agg(display_name order by created_at desc) from public.customers_search(:'org_a'::uuid, null, null, null, null, false,
  (select created_at from public.customers where id = :'walkin'::uuid), :'walkin'::uuid, 2)), array['Meera Iyer', 'Ravi Kumar'], 'keyset cursor continues after the last row');
select is((select array_agg(display_name order by created_at desc, id desc) from public.customers_search(:'org_a'::uuid, null, null, null, null, false,
  (select to_char(created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') from public.customers where id = :'walkin'::uuid)::timestamptz, :'walkin'::uuid, 2)),
  array['Meera Iyer', 'Ravi Kumar'], 'a cursor carried as a JavaScript (millisecond) timestamp continues exactly');
select throws_ok($$ select count(*) from public.customers_search('$$ || :'org_b' || $$') $$, '42501', 'FORBIDDEN: customer.view', 'owner A cannot search B');
select tests.clear_auth();
select isnt((select display_name from public.customers where id = :'ravi_b'::uuid), 'hacked', 'cross-tenant update is a no-op');
select is((select notes from public.customers where id = :'ravi'::uuid), 'edited by A', 'own-tenant update applies');
select is((select version from public.customers where id = :'ravi'::uuid), 2, 'version bumps on update');

-- Viewer: reads, never writes, no functions that write.
select tests.authenticate_as(:'viewer'::uuid);
select is((select count(*) from public.customers), 4::bigint, 'viewer sees the tenant''s customers');
select throws_ok(
  $$ insert into public.customers (organization_id, display_name) values ('$$ || :'org_a' || $$', 'viewer insert') $$,
  '42501', null, 'viewer cannot insert customers');
select throws_ok(
  $$ select public.customers_create(null, '$$ || :'org_a' || $$', '{"displayName":"x","phone":null,"email":null,"gstin":null,"isB2b":false,"birthday":null,"tags":[],"notes":null,"consent":{}}') $$,
  '42501', 'FORBIDDEN: customer.manage', 'viewer cannot call customers_create');
select throws_ok(
  $$ select public.customers_merge('$$ || :'org_a' || $$', '$$ || :'ravi' || $$', array['$$ || :'meera' || $$'::uuid], '{}') $$,
  '42501', 'FORBIDDEN: customer.manage', 'viewer cannot merge');
select tests.clear_auth();

-- Column guards: clients create plain active rows and may soft-delete; never link, merge or rewrite history.
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok(
  $$ update public.customers set user_id = '$$ || :'shopper' || $$' where id = '$$ || :'ravi' || $$' $$,
  '42501', null, 'members cannot set user_id directly');
select throws_ok(
  $$ update public.customers set status = 'merged', merged_into_id = '$$ || :'meera' || $$' where id = '$$ || :'walkin' || $$' $$,
  '42501', null, 'members cannot mark a row merged by hand');
select throws_ok(
  $$ insert into public.customers (organization_id, display_name, user_id, linked_at) values ('$$ || :'org_a' || $$', 'Forged link', '$$ || :'shopper' || $$', now()) $$,
  '42501', 'FORBIDDEN: linking, merging and retiring are managed by the platform', 'members cannot insert a row already linked to a user');
select throws_ok(
  $$ insert into public.customers (organization_id, display_name, status, merged_into_id, deleted_at) values ('$$ || :'org_a' || $$', 'Forged merge', 'merged', '$$ || :'meera' || $$', now()) $$,
  '42501', 'FORBIDDEN: linking, merging and retiring are managed by the platform', 'nor a row already merged into another customer');
select (public.customers_create('c0000000-0000-4000-8000-000000000005', :'org_a'::uuid,
  '{"displayName":"Temp","phone":"+919876543299","email":null,"gstin":null,"isB2b":false,"birthday":null,"tags":[],"notes":null,"consent":{}}'::jsonb) ->> 'id') as temp \gset
select throws_ok(
  $$ update public.customers set status = 'deleted' where id = '$$ || :'temp' || $$' $$,
  'P0001', 'INVALID_STATE_TRANSITION: active -> deleted', 'a soft delete must set deleted_at');
update public.customers set status = 'deleted', deleted_at = now() where id = :'temp'::uuid;
select is((select status from public.customers where id = :'temp'::uuid), 'deleted', 'members can soft-delete');
select throws_ok(
  $$ update public.customers set status = 'active', deleted_at = null where id = '$$ || :'temp' || $$' $$,
  'P0001', 'INVALID_STATE_TRANSITION: deleted -> active', 'a deleted row cannot be revived by hand');
select lives_ok(
  $$ select public.customers_create(null, '$$ || :'org_a' || $$', '{"displayName":"Temp again","phone":"+919876543299","email":null,"gstin":null,"isB2b":false,"birthday":null,"tags":[],"notes":null,"consent":{}}') $$,
  'a deleted row frees its phone');
select is((select count(*) from public.customers_search(:'org_a'::uuid, 'temp')), 1::bigint, 'deleted rows are hidden from lists');
select is((select count(*) from public.customers_search(:'org_a'::uuid, 'temp', null, null, null, true)), 2::bigint, 'unless inactive rows are requested');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
insert into public.customers (id, organization_id, display_name, created_at, created_by, version)
values ('c0000000-0000-4000-8000-00000000000e', :'org_b'::uuid, 'Backdated', '2020-01-01T00:00:00Z', :'owner_a'::uuid, 9);
select tests.clear_auth();
select is((select row(created_at = date_trunc('milliseconds', now()), created_by, version)::text from public.customers where id = 'c0000000-0000-4000-8000-00000000000e'),
  row(true, :'owner_b'::uuid, 1)::text, 'a direct insert cannot backdate itself or forge its author or version');

-- -----------------------------------------------------------------------------
-- Addresses: isolation, the single default and the tenant-bound foreign key
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
insert into public.customer_addresses (id, customer_id, organization_id, line1, city, state_code, pincode, is_default)
values ('a0000000-0000-4000-8000-000000000001', :'ravi'::uuid, :'org_a'::uuid, '1 MG Road', 'Pune', '27', '411001', true);
insert into public.customer_addresses (id, customer_id, organization_id, line1, city, is_default)
values ('a0000000-0000-4000-8000-000000000002', :'ravi'::uuid, :'org_a'::uuid, 'Office', 'Pune', true);
insert into public.customer_addresses (id, customer_id, organization_id, line1, city, is_default)
values ('a0000000-0000-4000-8000-000000000003', :'meera'::uuid, :'org_a'::uuid, 'Flat 4', 'Mumbai', true);
select is((select count(*) from public.customer_addresses where customer_id = :'ravi'::uuid and is_default), 1::bigint, 'a new default demotes the previous one');
select is((select line1 from public.customer_addresses where customer_id = :'ravi'::uuid and is_default), 'Office', 'the latest default wins');
select throws_ok(
  $$ insert into public.customer_addresses (customer_id, organization_id, line1, city) values ('$$ || :'ravi_b' || $$', '$$ || :'org_b' || $$', 'x', 'y') $$,
  '42501', null, 'owner A cannot add addresses in B');
select throws_ok(
  $$ insert into public.customer_addresses (customer_id, organization_id, line1, city, is_default) values ('$$ || :'ravi_b' || $$', '$$ || :'org_a' || $$', 'x', 'y', true) $$,
  '23503', null, 'nor hang an address filed under A off B''s customer (composite foreign key)');
select throws_ok(
  $$ insert into public.customer_addresses (customer_id, organization_id, line1, city, latitude) values ('$$ || :'ravi' || $$', '$$ || :'org_a' || $$', 'x', 'y', 18.5) $$,
  '23514', null, 'coordinates come in pairs');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*) from public.customer_addresses), 0::bigint, 'owner B sees no A addresses');
update public.customer_addresses set city = 'hacked' where id = 'a0000000-0000-4000-8000-000000000001';
select tests.clear_auth();
select is((select city from public.customer_addresses where id = 'a0000000-0000-4000-8000-000000000001'), 'Pune', 'owner B cannot update A addresses');

-- -----------------------------------------------------------------------------
-- Segment DSL: SQL translation agrees with the TypeScript fixtures (segment-fixtures.ts)
-- -----------------------------------------------------------------------------
select is(app.segment_to_sql('{"all":[{"fact":"lifetime_spend","op":">=","value":1000000}]}'), '((f.lifetime_spend_minor >= 1000000))', 'fixture: big spenders');
select is(app.segment_to_sql('{"all":[{"fact":"last_purchase_days_ago","op":">","value":90}]}'), '((f.last_purchase_days_ago > 90))', 'fixture: inactive 90 days');
select is(app.segment_to_sql('{"all":[{"fact":"visit_count","op":"!=","value":7},{"fact":"last_purchase_days_ago","op":"!=","value":1}]}'), '((f.visit_count <> 7) and (f.last_purchase_days_ago <> 1))', 'fixture: never purchased is excluded by !=');
select is(app.segment_to_sql('{"any":[{"fact":"tags","op":"contains","value":"VIP"},{"all":[{"fact":"is_b2b","op":"=","value":true},{"fact":"city","op":"=","value":"Pune"}]}]}'),
  '((f.tags @> array[''vip'']::text[]) or ((f.is_b2b = true) and (lower(f.city) = ''pune'')))', 'fixture: vip or b2b in pune');
select is(app.segment_to_sql('{"all":[{"fact":"city","op":"in","value":["Mumbai","O''Neil"]}]}'), '((lower(f.city) in (''mumbai'',''o''''neil'')))', 'fixture: city list with quote');
select is(app.segment_to_sql('{"all":[{"fact":"city","op":"not_in","value":["pune"]}]}'), '((lower(f.city) not in (''pune'')))', 'fixture: not in list ignores null city');
select is(app.segment_to_sql('{"all":[{"fact":"tags","op":"not_contains","value":"vip"},{"fact":"tags","op":"contains_any","value":["new","x"]}]}'),
  '((not (f.tags @> array[''vip'']::text[])) and (f.tags && array[''new'',''x'']::text[]))', 'fixture: no tags');
select is(app.segment_to_sql('{"all":[{"fact":"first_purchase_days_ago","op":"<=","value":365},{"fact":"visit_count","op":">=","value":1}]}'), '((f.first_purchase_days_ago <= 365) and (f.visit_count >= 1))', 'fixture: first purchase within a year');
select is(app.segment_to_sql('{"all":[]}'), 'true', 'fixture: everyone');
select is(app.segment_to_sql('{"any":[]}'), 'false', 'fixture: nobody');
select is(app.segment_to_sql('{"all":[{"fact":"city","op":"=","value":"x'') or true --"},{"fact":"city","op":"in","value":[]},{"fact":"city","op":"not_in","value":[]}]}'),
  '((lower(f.city) = ''x'''') or true --'') and false and (f.city is not null))', 'literals are quoted, empty lists collapse');
select throws_ok($$ select app.segment_to_sql('{"all":[{"fact":"nope","op":"=","value":1}]}') $$, 'P0001', 'SEGMENT_INVALID_CONDITIONS: unknown fact nope', 'unknown facts are rejected');
select throws_ok($$ select app.segment_to_sql('{"all":[{"fact":"visit_count","op":"contains","value":1}]}') $$, 'P0001', 'SEGMENT_INVALID_CONDITIONS: bad op contains', 'bad operators are rejected');
select throws_ok($$ select app.segment_to_sql('{"all":[{"fact":"visit_count","op":">","value":-1}]}') $$, 'P0001', 'SEGMENT_INVALID_CONDITIONS: expected a non-negative integer', 'negative numbers are rejected');
select throws_ok($$ select app.segment_to_sql('{"all":[{"fact":"is_b2b","op":"=","value":"yes"}]}') $$, 'P0001', 'SEGMENT_INVALID_CONDITIONS: expected a boolean', 'booleans are typed');
select throws_ok($$ select app.segment_to_sql('{"fact":"visit_count","op":">","value":1}') $$, 'P0001', 'SEGMENT_INVALID_CONDITIONS: root must be an all/any group', 'the root is a group');
select throws_ok($$ select app.segment_to_sql('{"all":[{"all":[{"all":[{"all":[{"all":[]}]}]}]}]}') $$, 'P0001', 'SEGMENT_INVALID_CONDITIONS: nested too deeply', 'depth is capped');
select throws_ok(
  format($$ select app.segment_to_sql(%L) $$, jsonb_build_object('all', (select jsonb_agg(jsonb_build_object('fact', 'visit_count', 'op', '>=', 'value', i)) from generate_series(1, 51) i))),
  'P0001', 'SEGMENT_INVALID_CONDITIONS: too many conditions', 'at most 50 conditions, the limit the TypeScript validator applies');
select lives_ok(
  format($$ select app.segment_to_sql(%L) $$, jsonb_build_object('any', (select jsonb_agg(jsonb_build_object('fact', 'visit_count', 'op', '>=', 'value', i)) from generate_series(1, 50) i))),
  'fifty conditions translate');
select throws_ok(
  $$ insert into public.customer_segments (organization_id, key, name, conditions) values ('$$ || :'org_a' || $$', 'bad', 'Bad', '{"all":[{"fact":"nope","op":"=","value":1}]}') $$,
  'P0001', 'SEGMENT_INVALID_CONDITIONS: unknown fact nope', 'segments with invalid conditions cannot be stored');

-- Facts matching the TypeScript fixture set: ravi, meera, walkin (direct stats rows as the worker would leave them).
insert into public.customer_stats (customer_id, organization_id, visit_count, lifetime_spend_minor, outstanding_minor, first_purchase_at, last_purchase_at)
values (:'ravi'::uuid, :'org_a'::uuid, 7, 1250000, 0, now() - interval '400 days 1 hour', now() - interval '12 days 1 hour'),
       (:'meera'::uuid, :'org_a'::uuid, 1, 45000, 0, now() - interval '95 days 1 hour', now() - interval '95 days 1 hour');
-- Other live rows (deepak, Temp again) do not disturb the fixture expectations: the helper names only the three.
create or replace function pg_temp.who(p_org uuid, p_conditions jsonb) returns text[] language sql as $$
  select coalesce(array_agg(n order by n), '{}') from (
    select case (e.value ->> 'id')
             when 'c0000000-0000-4000-8000-000000000001' then 'ravi'
             when 'c0000000-0000-4000-8000-000000000002' then 'meera'
             when 'c0000000-0000-4000-8000-000000000003' then 'walkin' end as n
      from jsonb_array_elements(public.customers_segment_preview(p_org, p_conditions, 50) -> 'sample') e) x
   where n is not null $$;
select is(pg_temp.who(:'org_a'::uuid, '{"all":[{"fact":"lifetime_spend","op":">=","value":1000000}]}'), array['ravi'], 'members: big spenders');
select is(pg_temp.who(:'org_a'::uuid, '{"all":[{"fact":"last_purchase_days_ago","op":">","value":90}]}'), array['meera'], 'members: inactive 90 days');
select is(pg_temp.who(:'org_a'::uuid, '{"all":[{"fact":"visit_count","op":"!=","value":7},{"fact":"last_purchase_days_ago","op":"!=","value":1}]}'), array['meera'], 'members: null days make != false, like TS');
select is(pg_temp.who(:'org_a'::uuid, '{"any":[{"fact":"tags","op":"contains","value":"VIP"},{"all":[{"fact":"is_b2b","op":"=","value":true},{"fact":"city","op":"=","value":"Pune"}]}]}'), array['ravi'], 'members: vip or b2b in pune');
select is(pg_temp.who(:'org_a'::uuid, '{"all":[{"fact":"city","op":"in","value":["Mumbai","O''Neil"]}]}'), array['meera'], 'members: city list with quote');
select is(pg_temp.who(:'org_a'::uuid, '{"all":[{"fact":"city","op":"not_in","value":["pune"]}]}'), array['meera'], 'members: not in list ignores null city');
select is(pg_temp.who(:'org_a'::uuid, '{"all":[{"fact":"tags","op":"not_contains","value":"vip"},{"fact":"tags","op":"contains_any","value":["new","x"]}]}'), array['meera'], 'members: no tags');
select is(pg_temp.who(:'org_a'::uuid, '{"all":[{"fact":"first_purchase_days_ago","op":"<=","value":365},{"fact":"visit_count","op":">=","value":1}]}'), array['meera'], 'members: first purchase within a year');
select is(pg_temp.who(:'org_a'::uuid, '{"all":[]}'), array['meera', 'ravi', 'walkin'], 'members: everyone');
select is(pg_temp.who(:'org_a'::uuid, '{"any":[]}'), '{}'::text[], 'members: nobody');
select is((public.customers_segment_preview(:'org_a'::uuid, '{"all":[]}', 2) ->> 'count')::int, 5, 'preview counts every live customer');
select is(jsonb_array_length(public.customers_segment_preview(:'org_a'::uuid, '{"all":[]}', 2) -> 'sample'), 2, 'preview sample is capped');

-- Saved segments: membership, facts, isolation, immutable keys and read-only system segments
insert into public.customer_segments (id, organization_id, key, name, conditions)
values ('50000000-0000-4000-8000-000000000001', :'org_a'::uuid, 'big-spenders', 'Big spenders', '{"all":[{"fact":"lifetime_spend","op":">=","value":1000000}]}'),
       ('50000000-0000-4000-8000-000000000002', :'org_a'::uuid, 'nobody', 'Nobody', '{"any":[]}');
select is((select array_agg(customer_id) from public.customers_in_segment('50000000-0000-4000-8000-000000000001')), array[:'ravi'::uuid], 'customers_in_segment evaluates the stored conditions');
select throws_ok($$ select * from public.customers_in_segment('50000000-0000-4000-8000-000000000002', '$$ || :'org_b' || $$') $$, 'P0001', 'SEGMENT_NOT_FOUND: 50000000-0000-4000-8000-000000000002', 'a segment is not found through another organization');
select is(public.customers_facts(:'org_a'::uuid, :'ravi'::uuid) - 'firstPurchaseAt' - 'lastPurchaseAt',
  jsonb_build_object('organizationId', :'org_a'::uuid, 'customerId', :'ravi'::uuid, 'visitCount', 7,
    'lifetimeSpend', jsonb_build_object('amount', '1250000', 'currency', 'INR'), 'outstanding', jsonb_build_object('amount', '0', 'currency', 'INR'),
    'segmentIds', jsonb_build_array('50000000-0000-4000-8000-000000000001'), 'segmentKeys', jsonb_build_array('big-spenders'),
    'tags', jsonb_build_array('vip', 'wholesale'), 'isB2b', true, 'birthday', '1990-05-14', 'linkedUserId', null),
  'customers_facts returns the rewards facts with segment membership');
select is(public.customers_facts(:'org_a'::uuid, :'walkin'::uuid) -> 'segmentIds', '[]'::jsonb, 'a customer without purchases is in no segment');
select is(public.customers_facts(:'org_b'::uuid, :'ravi'::uuid), null, 'facts are per organization');
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.customer_segments), 2::bigint, 'owner A sees own segments');
select throws_ok(
  $$ insert into public.customer_segments (organization_id, key, name, conditions) values ('$$ || :'org_b' || $$', 'x', 'X', '{"all":[]}') $$,
  '42501', null, 'owner A cannot create segments in B');
select throws_ok(
  $$ insert into public.customer_segments (organization_id, key, name, conditions) values ('$$ || :'org_a' || $$', 'other', 'big SPENDERS', '{"all":[]}') $$,
  '23505', null, 'segment names are unique per organization, case-insensitively');
select throws_ok(
  $$ insert into public.customer_segments (organization_id, key, name, conditions, is_system) values ('$$ || :'org_a' || $$', 'vip-system', 'VIP system', '{"all":[]}', true) $$,
  '42501', 'SEGMENT_SYSTEM_READONLY: system segments are managed by the platform', 'members cannot create system segments');
select throws_ok(
  $$ update public.customer_segments set key = 'renamed' where id = '50000000-0000-4000-8000-000000000001' $$,
  '42501', 'FORBIDDEN: a segment''s identity and key never change', 'a segment''s key never changes (rewards and notifications reference it)');
update public.customer_segments set name = 'Top spenders' where id = '50000000-0000-4000-8000-000000000001';
select throws_ok(
  $$ delete from public.customer_segments where id = '50000000-0000-4000-8000-000000000002' $$,
  '42501', null, 'segments are never hard-deleted');
select tests.clear_auth();
select is((select row(name, key, version)::text from public.customer_segments where id = '50000000-0000-4000-8000-000000000001'),
  row('Top spenders', 'big-spenders', 2)::text, 'a rename keeps the key and bumps the version');
insert into public.customer_segments (id, organization_id, key, name, conditions, is_system)
values ('50000000-0000-4000-8000-000000000003', :'org_a'::uuid, 'system-all', 'Everyone', '{"all":[]}', true);
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok(
  $$ update public.customer_segments set name = 'Mine now' where id = '50000000-0000-4000-8000-000000000003' $$,
  '42501', 'SEGMENT_SYSTEM_READONLY: 50000000-0000-4000-8000-000000000003', 'members cannot edit system segments');
select throws_ok(
  $$ update public.customer_segments set deleted_at = now() where id = '50000000-0000-4000-8000-000000000003' $$,
  '42501', 'SEGMENT_SYSTEM_READONLY: 50000000-0000-4000-8000-000000000003', 'nor retire them');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*) from public.customer_segments), 0::bigint, 'owner B sees no A segments');
update public.customer_segments set name = 'hacked' where id = '50000000-0000-4000-8000-000000000002';
select throws_ok($$ select * from public.customers_in_segment('50000000-0000-4000-8000-000000000001') $$, '42501', 'FORBIDDEN: customer.view', 'owner B cannot evaluate A segments');
select tests.clear_auth();
select is((select name from public.customer_segments where id = '50000000-0000-4000-8000-000000000002'), 'Nobody', 'owner B cannot update A segments');

-- -----------------------------------------------------------------------------
-- Sales facts (the event worker, as the service role) -> balances and stats, in any order
-- -----------------------------------------------------------------------------
select pg_temp.as_service();
select (public.customers_record_sales_fact(:'org_a'::uuid, :'deepak'::uuid, '10000000-0000-4000-8000-000000000001', 'issued', 50000, 'INR', '2026-03-01T00:00:00Z')) as s1 \gset
select is((:'s1'::jsonb ->> 'visit_count')::int, 1, 'issue counts a visit');
select is((:'s1'::jsonb ->> 'lifetime_spend_minor')::bigint, 50000::bigint, 'issue adds to lifetime spend');
select is((:'s1'::jsonb ->> 'outstanding_minor')::bigint, 50000::bigint, 'issue adds to outstanding');
select is(((public.customers_record_sales_fact(:'org_a'::uuid, :'deepak'::uuid, '10000000-0000-4000-8000-000000000001', 'issued', 1, 'INR', '2026-01-01T00:00:00Z')) ->> 'lifetime_spend_minor')::bigint, 50000::bigint, 'a redelivered issue changes nothing');
select is(((public.customers_record_sales_fact(:'org_a'::uuid, :'deepak'::uuid, '10000000-0000-4000-8000-000000000001', 'payment', 20000, 'INR')) ->> 'outstanding_minor')::bigint, 20000::bigint, 'payment lowers outstanding by what remains');
select is(((public.customers_record_sales_fact(:'org_a'::uuid, :'deepak'::uuid, '10000000-0000-4000-8000-000000000001', 'payment', 40000, 'INR')) ->> 'outstanding_minor')::bigint, 20000::bigint, 'a late, older payment event never raises outstanding');
select is(((public.customers_record_sales_fact(:'org_a'::uuid, :'deepak'::uuid, '10000000-0000-4000-8000-000000000001', 'credit_note', 5000, 'INR', null, 'cn-1')) ->> 'lifetime_spend_minor')::bigint, 45000::bigint, 'a credit note reduces lifetime spend');
select is(((public.customers_record_sales_fact(:'org_a'::uuid, :'deepak'::uuid, '10000000-0000-4000-8000-000000000001', 'credit_note', 5000, 'INR', null, 'cn-1')) ->> 'lifetime_spend_minor')::bigint, 45000::bigint, 'the same credit note twice counts once');
select is(((public.customers_record_sales_fact(:'org_a'::uuid, :'deepak'::uuid, '10000000-0000-4000-8000-000000000002', 'issued', 30000, 'INR', '2026-03-05T00:00:00Z')) ->> 'visit_count')::int, 2, 'second invoice');
select is(((public.customers_record_sales_fact(:'org_a'::uuid, :'deepak'::uuid, '10000000-0000-4000-8000-000000000002', 'paid', null, null)) ->> 'outstanding_minor')::bigint, 15000::bigint, 'paid clears that invoice''s outstanding');
select (public.customers_record_sales_fact(:'org_a'::uuid, :'deepak'::uuid, '10000000-0000-4000-8000-000000000002', 'voided', null, null)) as s2 \gset
select is((:'s2'::jsonb ->> 'visit_count')::int, 1, 'void removes the visit');
select is((:'s2'::jsonb ->> 'last_purchase_at')::timestamptz, '2026-03-01T00:00:00Z'::timestamptz, 'void moves the last purchase back');
select is(((public.customers_record_sales_fact(:'org_a'::uuid, :'deepak'::uuid, '10000000-0000-4000-8000-0000000000ff', 'paid', null, null)) ->> 'visit_count')::int, 1, 'a fact about an invoice whose issue has not arrived counts for nothing');
-- Facts arrive in any order (ADR-0004): whichever comes first creates the balance; only issued, open rows count.
select (public.customers_create('c0000000-0000-4000-8000-000000000007', :'org_a'::uuid,
  '{"displayName":"Order Test","phone":null,"email":null,"gstin":null,"isB2b":false,"birthday":null,"tags":[],"notes":null,"consent":{}}'::jsonb) ->> 'id') as ordered \gset
select is(((public.customers_record_sales_fact(:'org_a'::uuid, :'ordered'::uuid, '10000000-0000-4000-8000-000000000021', 'payment', 20000, 'INR')) ->> 'visit_count')::int, 0, 'a payment retried ahead of its invoice''s issue counts for nothing yet');
select public.customers_record_sales_fact(:'org_a'::uuid, :'ordered'::uuid, '10000000-0000-4000-8000-000000000021', 'credit_note', 5000, 'INR', null, 'cn-early');
select (public.customers_record_sales_fact(:'org_a'::uuid, :'ordered'::uuid, '10000000-0000-4000-8000-000000000021', 'issued', 50000, 'INR', '2026-03-01T00:00:00Z')) as s3 \gset
select is(row((:'s3'::jsonb ->> 'visit_count')::int, (:'s3'::jsonb ->> 'lifetime_spend_minor')::bigint, (:'s3'::jsonb ->> 'outstanding_minor')::bigint)::text,
  row(1, 45000::bigint, 15000::bigint)::text, 'when the issue lands, the earlier payment and credit note apply');
select public.customers_record_sales_fact(:'org_a'::uuid, :'ordered'::uuid, '10000000-0000-4000-8000-000000000022', 'voided');
select is(((public.customers_record_sales_fact(:'org_a'::uuid, :'ordered'::uuid, '10000000-0000-4000-8000-000000000022', 'issued', 9000, 'INR', '2026-03-09T00:00:00Z')) ->> 'visit_count')::int, 1, 'a void that arrived before its issue keeps the invoice out');
select throws_ok(format($$ select public.customers_record_sales_fact(%L, %L, '10000000-0000-4000-8000-000000000023', 'paid') $$, :'org_a', :'ravi_b'),
  'P0001', 'CUSTOMER_NOT_FOUND: ' || :'ravi_b', 'a fact naming another organization''s customer is refused');
select throws_ok(format($$ select public.customers_record_sales_fact(%L, %L, '10000000-0000-4000-8000-000000000021', 'voided') $$, :'org_b', :'ravi_b'),
  'P0001', 'CONFLICT: invoice 10000000-0000-4000-8000-000000000021 belongs to another organization', 'an invoice recorded for A cannot be touched through B');
select throws_ok(format($$ select public.customers_record_sales_fact(%L, %L, '10000000-0000-4000-8000-000000000024', 'issued') $$, :'org_a', :'ordered'),
  'P0001', 'VALIDATION_FAILED: amount', 'an issue needs its amount');
select throws_ok($$ select public.customers_record_sales_fact('$$ || :'org_a' || $$', '$$ || :'deepak' || $$', '10000000-0000-4000-8000-000000000001', 'bogus') $$, 'P0001', 'VALIDATION_FAILED: kind bogus', 'unknown kinds are rejected');
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok($$ select public.customers_record_sales_fact('$$ || :'org_a' || $$', '$$ || :'deepak' || $$', '10000000-0000-4000-8000-000000000001', 'paid') $$, '42501', null, 'members cannot record sales facts (worker only)');
select is((select count(*) from public.customer_stats), 4::bigint, 'owner A sees A stats');
select is((select count(*) from public.customer_invoice_balances), 5::bigint, 'owner A sees A balances');
select throws_ok($$ update public.customer_stats set visit_count = 99 where customer_id = '$$ || :'deepak' || $$' $$, '42501', null, 'members cannot edit stats');
select throws_ok($$ insert into public.customer_invoice_balances (invoice_id, organization_id, customer_id, grand_total_minor, issued_at) values (gen_random_uuid(), '$$ || :'org_a' || $$', '$$ || :'deepak' || $$', 1, now()) $$, '42501', null, 'members cannot write balances');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*) from public.customer_stats), 0::bigint, 'owner B sees no A stats');
select is((select count(*) from public.customer_invoice_balances), 0::bigint, 'owner B sees no A balances');
select tests.clear_auth();
-- Rows that hang off a customer reference (id, organization_id): not even a privileged writer crosses tenants.
select throws_ok(format($$ insert into public.customer_invoice_balances (invoice_id, organization_id, customer_id) values (gen_random_uuid(), %L, %L) $$, :'org_a', :'ravi_b'),
  '23503', null, 'no balance filed under A can hang off B''s customer');
select throws_ok(format($$ update public.customers set status = 'merged', merged_into_id = %L, deleted_at = now() where id = %L $$, :'ravi_b', :'walkin'),
  '23503', null, 'nor can a merge pointer cross organizations');

-- -----------------------------------------------------------------------------
-- Duplicates, import and merge
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select (public.customers_create('c0000000-0000-4000-8000-000000000006', :'org_a'::uuid,
  '{"displayName":"Deepak Nairr","phone":null,"email":"deepak@example.com","gstin":"27AAPFU0939F1ZV","isB2b":true,"birthday":null,"tags":["old"],"notes":"from loser","consent":{}}'::jsonb) ->> 'id') as deepak2 \gset
select is((select count(*) from public.customers_find_duplicates(:'org_a'::uuid, 10) where customer_id_a = :'deepak'::uuid and customer_id_b = :'deepak2'::uuid), 1::bigint, 'near-identical names are reported as a pair');
select is((select count(*) from public.customers_find_duplicates(:'org_a'::uuid, 10) where :'walkin'::uuid in (customer_id_a, customer_id_b)), 0::bigint, 'distinct names are not');
insert into public.customer_addresses (id, customer_id, organization_id, line1, city, is_default)
values ('a0000000-0000-4000-8000-000000000004', :'deepak2'::uuid, :'org_a'::uuid, 'Loser home', 'Nashik', true);
select tests.clear_auth();
select public.customers_record_sales_fact(:'org_a'::uuid, :'deepak2'::uuid, '10000000-0000-4000-8000-000000000003', 'issued', 10000, 'INR', '2026-03-10T00:00:00Z');

-- import: update by phone, create, ambiguous, invalid
select tests.authenticate_as(:'owner_a'::uuid);
select public.customers_upsert_import(:'org_a'::uuid, '[
  {"rowNumber":2,"profile":{"displayName":"Meera I.","phone":"+919876543211","email":null,"gstin":null,"isB2b":false,"birthday":null,"tags":["loyal"],"notes":null,"consent":{"marketing":false,"whatsapp":false}},"explicitConsent":{"whatsapp":true}},
  {"rowNumber":3,"profile":{"displayName":"Fresh","phone":"+919876543213","email":null,"gstin":null,"isB2b":false,"birthday":null,"tags":[],"notes":null,"consent":{"marketing":false,"whatsapp":false}},"explicitConsent":{}},
  {"rowNumber":4,"profile":{"displayName":"Ambiguous","phone":"+919876543210","email":"meera@example.com","gstin":null,"isB2b":false,"birthday":null,"tags":[],"notes":null,"consent":{"marketing":false,"whatsapp":false}},"explicitConsent":{}},
  {"rowNumber":5,"profile":{"displayName":"Bad phone","phone":"12","email":null,"gstin":null,"isB2b":false,"birthday":null,"tags":[],"notes":null,"consent":{"marketing":false,"whatsapp":false}},"explicitConsent":{}}
]'::jsonb, 'corr-import') as import_result \gset
select is((select array_agg(value ->> 'action' order by (value ->> 'rowNumber')::int) from jsonb_array_elements(:'import_result'::jsonb)), array['updated', 'created', 'failed', 'failed'], 'import reports an action per row');
select is((select value ->> 'customerId' from jsonb_array_elements(:'import_result'::jsonb) where (value ->> 'rowNumber')::int = 2), :'meera', 'the matched row is updated in place');
select alike((select value ->> 'error' from jsonb_array_elements(:'import_result'::jsonb) where (value ->> 'rowNumber')::int = 4), 'CUSTOMER_DUPLICATE:%', 'a row matching two customers fails');
select isnt((select value ->> 'error' from jsonb_array_elements(:'import_result'::jsonb) where (value ->> 'rowNumber')::int = 5), null, 'a row violating a constraint fails without aborting the batch');
select is((select row(display_name, tags, consent)::text from public.customers where id = :'meera'::uuid), row('Meera I.', array['loyal', 'new'], '{"marketing": false, "whatsapp": true}'::jsonb)::text, 'import update: name replaced, tags unioned, only the stated consent flag changed');
select is((select count(*) from public.customers where organization_id = :'org_a'::uuid and display_name = 'Fresh' and source = 'import'), 1::bigint, 'import creates the new row with source import');
select throws_ok(format($$ select public.customers_upsert_import(%L, %L) $$, :'org_a', (select jsonb_agg(jsonb_build_object('rowNumber', i)) from generate_series(1, 5001) i)),
  'P0001', 'CUSTOMER_IMPORT_TOO_LARGE: at most 5000 rows', 'an import carries at most 5000 rows, as the application allows');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'CustomerCreated' and payload ->> 'source' = 'import' and correlation_id = 'corr-import'), 1::bigint, 'import appends CustomerCreated for created rows only');

-- merge deepak2 into deepak: a plan computed from an older version is refused, then the current plan applies
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok(
  format($$ select public.customers_merge(%L, %L, array[%L]::uuid[], '{}', null, %L) $$, :'org_a', :'deepak', :'deepak2', jsonb_build_object(:'deepak', 1, :'deepak2', 7)),
  'P0001', 'CONFLICT: customer ' || :'deepak2' || ' changed since the merge was planned', 'a merge planned from an older version of a row is refused, not applied over the edit');
select public.customers_merge(:'org_a'::uuid, :'deepak'::uuid, array[:'deepak2'::uuid, :'deepak2'::uuid],
  '{"displayName":"Deepak Nair","phone":"+919876543212","email":"deepak@example.com","gstin":"27AAPFU0939F1ZV","isB2b":true,"birthday":null,"tags":["old"],"notes":"from loser","consent":{"marketing":false,"whatsapp":false}}'::jsonb,
  'corr-merge', jsonb_build_object(:'deepak', 1, :'deepak2', 1)) as merged \gset
select is((:'merged'::jsonb ->> 'email'), 'deepak@example.com', 'merge applies the survivor patch');
select is((:'merged'::jsonb ->> 'version')::int, 2, 'merge bumps the survivor version');
select tests.clear_auth();
select is((select row(status, merged_into_id)::text from public.customers where id = :'deepak2'::uuid), row('merged', :'deepak'::uuid)::text, 'the loser is retired and points at the survivor');
select isnt((select deleted_at from public.customers where id = :'deepak2'::uuid), null, 'the loser is soft-deleted');
select is((select count(*) from public.customer_addresses where customer_id = :'deepak'::uuid), 1::bigint, 'merge repoints the loser''s addresses');
select is((select is_default from public.customer_addresses where id = 'a0000000-0000-4000-8000-000000000004'), false, 'moved addresses are never the default');
select is((select count(*) from public.customer_invoice_balances where customer_id = :'deepak'::uuid), 4::bigint, 'merge repoints the loser''s balances');
select is((select visit_count from public.customer_stats where customer_id = :'deepak'::uuid), 2, 'merge re-sums the survivor''s stats');
select is((select count(*) from public.customer_stats where customer_id = :'deepak2'::uuid), 0::bigint, 'the loser''s stats row is gone');
select is((select payload from public.outbox_events where name = 'CustomerMerged'), jsonb_build_object('organizationId', :'org_a'::uuid, 'survivorCustomerId', :'deepak'::uuid, 'mergedCustomerIds', jsonb_build_array(:'deepak2'::uuid)), 'CustomerMerged names the survivor and each loser once');
select is((select correlation_id from public.outbox_events where name = 'CustomerMerged'), 'corr-merge', 'merge event carries the correlation id');
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok($$ select public.customers_merge('$$ || :'org_a' || $$', '$$ || :'deepak' || $$', array['$$ || :'deepak2' || $$'::uuid], '{}') $$, 'P0001', 'CUSTOMER_MERGE_INVALID: loser ' || :'deepak2' || ' is not active', 'a retired loser cannot be merged again');
select throws_ok($$ select public.customers_merge('$$ || :'org_a' || $$', '$$ || :'deepak' || $$', array['$$ || :'ravi_b' || $$'::uuid], '{}') $$, 'P0001', 'CUSTOMER_NOT_FOUND: loser', 'losers from another organization are not found');
select throws_ok($$ select public.customers_merge('$$ || :'org_a' || $$', '$$ || :'deepak' || $$', array['$$ || :'deepak' || $$'::uuid], '{}') $$, 'P0001', 'CUSTOMER_MERGE_INVALID: survivor cannot be a loser', 'survivor cannot be a loser');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Linking: an unverified match exposes nothing; only the server stores codes (ADR-0074)
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'shopper'::uuid);
select is((select count(*) from public.customers), 0::bigint, 'a platform user with a matching phone sees no customer rows before verifying');
select is((select count(*) from public.customer_stats), 0::bigint, 'nor any stats');
select is((select count(*) from public.customers_my_linked_businesses()), 0::bigint, 'nor any linked businesses');
select throws_ok(format($$ select public.customers_start_link(%L, null, 'phone', '+919876543210', 'x', %L) $$, :'shopper', repeat('a', 64)),
  '42501', null, 'a user cannot store a code hash for a contact (whoever chooses the hash knows the code)');
select throws_ok(format($$ select public.customers_link_by_qr(%L, %L) $$, :'shopper', :'meera'),
  '42501', null, 'nor call the QR link, which names the recorded contact');
select tests.clear_auth();
-- The application server stores the code's hash for the user it authenticated.
select pg_temp.as_service();
select public.customers_start_link(:'shopper'::uuid, 'e0000000-0000-4000-8000-000000000001', 'phone', '+919876543210', '+91 98XXX XX210',
  encode(digest('e0000000-0000-4000-8000-000000000001:123456', 'sha256'), 'hex'), now() + interval '10 minutes', 5) as v1 \gset
select is((:'v1'::jsonb ->> 'attempts')::int, 0, 'start returns the verification view');
select is((:'v1'::jsonb ->> 'matched')::boolean, true, 'and says some business recorded the contact');
select ok(not (:'v1'::jsonb ? 'otp_hash') and not (:'v1'::jsonb ? 'contact_value'), 'start never returns the hash or the full contact');
select throws_ok(format($$ select public.customers_start_link(%L, null, 'phone', '+919876543210', 'x', 'h') $$, :'shopper'),
  'P0001', 'VALIDATION_FAILED: contact and hash', 'the stored hash must be a SHA-256 hex digest');
select tests.clear_auth();
select tests.authenticate_as(:'shopper'::uuid);
select is((select count(*) from public.customer_link_verifications), 1::bigint, 'the owner sees their verification');
select is((select contact_masked from public.customer_link_verifications where id = 'e0000000-0000-4000-8000-000000000001'), '+91 98XXX XX210', 'safe columns are readable');
select throws_ok($$ select otp_hash from public.customer_link_verifications $$, '42501', null, 'the hash column is not readable');
select throws_ok($$ select contact_value from public.customer_link_verifications $$, '42501', null, 'the full contact is not readable');
select throws_ok($$ insert into public.customer_link_verifications (user_id, contact_type, contact_value, contact_masked, otp_hash, expires_at) values (current_setting('request.jwt.claim.sub')::uuid, 'phone', 'x', 'x', 'x', now()) $$, '42501', null, 'verifications are written only by the functions');
select is(public.customers_confirm_link('e0000000-0000-4000-8000-000000000001', '000000'), '{"status":"rejected","code":"LINK_OTP_INVALID","attemptsRemaining":4}'::jsonb, 'a wrong code is rejected and counted');
select is((select attempts from public.customer_link_verifications where id = 'e0000000-0000-4000-8000-000000000001'), 1, 'the attempt counter committed');
select is((select count(*) from public.customers), 0::bigint, 'still nothing visible after a wrong code');
select public.customers_confirm_link('e0000000-0000-4000-8000-000000000001', '123456', 'corr-link') as confirmed \gset
select is(:'confirmed'::jsonb ->> 'status', 'linked', 'the right code links');
select is(jsonb_array_length(:'confirmed'::jsonb -> 'linked'), 2, 'both businesses that recorded the phone are linked at once');
select is((select count(*) from public.customers), 2::bigint, 'the linked user now sees exactly their own rows');
select is((select count(*) from public.customers where id = :'meera'::uuid), 0::bigint, 'and nobody else''s');
select is((select count(*) from public.customer_stats), 1::bigint, 'and the stats of their own row');
select is((select count(*) from public.customer_addresses), 0::bigint, 'addresses stay with the business');
update public.customers set notes = 'customer edit' where id = :'ravi'::uuid;
select is((select array_agg(organization_slug order by organization_slug) from public.customers_my_linked_businesses()), array['cust-a', 'cust-b'], 'my linked businesses lists both');
select is((select count(*) from public.customer_contacts_verified), 1::bigint, 'the verified contact is recorded for the owner');
select throws_ok($$ insert into public.customer_contacts_verified (user_id, contact_type, contact_value) values (current_setting('request.jwt.claim.sub')::uuid, 'email', 'forged@example.com') $$, '42501', null, 'verified contacts cannot be forged');
select is(public.customers_confirm_link('e0000000-0000-4000-8000-000000000001', '123456') ->> 'code', 'LINK_ALREADY_VERIFIED', 'a verification confirms once');
select tests.clear_auth();
-- expiry, attempt exhaustion, the caps the store applies and the hourly limit
select pg_temp.as_service();
select public.customers_start_link(:'shopper'::uuid, 'e0000000-0000-4000-8000-000000000002', 'email', 'ravi@example.com', 'ra***@example.com',
  encode(digest('e0000000-0000-4000-8000-000000000002:654321', 'sha256'), 'hex'), now() - interval '1 second', 5);
select public.customers_start_link(:'shopper'::uuid, 'e0000000-0000-4000-8000-000000000003', 'email', 'ravi@example.com', 'ra***@example.com',
  encode(digest('e0000000-0000-4000-8000-000000000003:111111', 'sha256'), 'hex'), now() + interval '1 day', 1) as v3 \gset
select is((:'v3'::jsonb ->> 'expires_at')::timestamptz, now() + interval '10 minutes', 'expiry is capped at ten minutes whatever the caller asked');
select throws_ok(format($$ select public.customers_start_link(%L, null, 'phone', '+919876543210', 'x', %L) $$, :'shopper', repeat('a', 64)),
  'P0001', 'LINK_RATE_LIMITED: 3 per hour', 'a fourth start inside the hour is refused');
select tests.clear_auth();
select tests.authenticate_as(:'shopper'::uuid);
select is(public.customers_confirm_link('e0000000-0000-4000-8000-000000000002', '654321') ->> 'code', 'LINK_OTP_EXPIRED', 'an expired code is rejected even when right');
select is(public.customers_confirm_link('e0000000-0000-4000-8000-000000000003', '000000'), '{"status":"rejected","code":"LINK_OTP_MAX_ATTEMPTS","attemptsRemaining":0}'::jsonb, 'the last wrong attempt exhausts the code');
select is(public.customers_confirm_link('e0000000-0000-4000-8000-000000000003', '111111') ->> 'code', 'LINK_OTP_MAX_ATTEMPTS', 'an exhausted code no longer works');
select throws_ok($$ select public.customers_confirm_link('e0000000-0000-4000-8000-0000000000ff', '123456') $$, 'P0001', 'LINK_VERIFICATION_NOT_FOUND: e0000000-0000-4000-8000-0000000000ff', 'unknown verifications are not found');
select tests.clear_auth();
select isnt((select notes from public.customers where id = :'ravi'::uuid), 'customer edit', 'a linked user cannot edit the business''s record');
select is((select count(*) from public.outbox_events where name = 'CustomerLinked'), 2::bigint, 'CustomerLinked appended per linked row');
select is((select count(*) from public.outbox_events where name = 'CustomerLinked' and correlation_id = 'corr-link' and payload ->> 'via' = 'phone_otp' and payload ->> 'userId' = :'shopper'), 2::bigint, 'events carry user, via and correlation');
select is((select row(user_id, linked_at is not null)::text from public.customers where id = :'ravi_b'::uuid), row(:'shopper'::uuid, true)::text, 'the row in B is linked too');
select is((select array_agg(user_id) from public.customers_user_ids(array[:'ravi'::uuid, :'meera'::uuid])), array[:'shopper'::uuid], 'customers_user_ids maps linked rows only');

-- Attempts are capped too, and probes for contacts nobody recorded spend the hourly limit (no free oracle).
select pg_temp.as_service();
select public.customers_start_link(:'shopper2'::uuid, 'e0000000-0000-4000-8000-000000000004', 'phone', '+919876543211', '+91 98XXX XX211',
  encode(digest('e0000000-0000-4000-8000-000000000004:222222', 'sha256'), 'hex'), now() + interval '5 minutes', 99) as v4 \gset
select is((:'v4'::jsonb ->> 'max_attempts')::int, 5, 'attempts are capped at five whatever the caller asked');
select public.customers_start_link(:'shopper2'::uuid, 'e0000000-0000-4000-8000-000000000005', 'email', 'nobody@example.com', 'no***@example.com',
  encode(digest('e0000000-0000-4000-8000-000000000005:333333', 'sha256'), 'hex')) as probe \gset
select is((:'probe'::jsonb ->> 'matched')::boolean, false, 'a contact no business recorded is reported as no match');
select is((:'probe'::jsonb ->> 'attempts')::int, 5, 'and stored exhausted');
select public.customers_start_link(:'shopper2'::uuid, 'e0000000-0000-4000-8000-000000000006', 'phone', '+919999999999', '+91 99XXX XX999', repeat('b', 64));
select throws_ok(format($$ select public.customers_start_link(%L, null, 'phone', '+919876543211', 'x', %L) $$, :'shopper2', repeat('c', 64)),
  'P0001', 'LINK_RATE_LIMITED: 3 per hour', 'no-match probes count toward the hourly limit');
select tests.clear_auth();
select tests.authenticate_as(:'shopper2'::uuid);
select is(public.customers_confirm_link('e0000000-0000-4000-8000-000000000005', '333333') ->> 'code', 'LINK_OTP_MAX_ATTEMPTS', 'the right code for a no-match probe links nothing');
select is((select count(*) from public.customer_link_verifications where user_id = :'shopper'::uuid), 0::bigint, 'another user''s verifications stay invisible');
select is((select count(*) from public.customer_contacts_verified), 0::bigint, 'verified contacts are owner-only');
select throws_ok($$ select public.customers_confirm_link('e0000000-0000-4000-8000-000000000001', '123456') $$, 'P0001', 'LINK_VERIFICATION_NOT_FOUND: e0000000-0000-4000-8000-000000000001', 'another user cannot confirm it');
select is((select count(*) from public.customers), 0::bigint, 'and sees no customers');
select tests.clear_auth();

-- QR (the server verified the QR signature and names the user it authenticated)
select pg_temp.as_service();
select is(public.customers_link_by_qr(:'shopper2'::uuid, :'meera'::uuid), jsonb_build_object('outcome', 'verification_required', 'organizationId', :'org_a'::uuid, 'customerId', :'meera'::uuid, 'contact', jsonb_build_object('type', 'phone', 'value', '+919876543211')), 'a QR for an unverified contact names the recorded phone, to the server only');
select throws_ok(format($$ select public.customers_link_by_qr(%L, %L) $$, :'shopper2', :'ravi'), 'P0001', 'CUSTOMER_ALREADY_LINKED: ' || :'ravi', 'a row linked to someone else refuses the scanner');
select throws_ok(format($$ select public.customers_link_by_qr(%L, %L) $$, :'shopper2', :'walkin'), 'P0001', 'LINK_CONTACT_MISSING: ' || :'walkin', 'a row without contacts cannot be linked');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select (public.customers_create('c0000000-0000-4000-8000-00000000000c', :'org_b'::uuid,
  '{"displayName":"Ravi again","phone":null,"email":null,"gstin":null,"isB2b":false,"birthday":null,"tags":[],"notes":null,"consent":{}}'::jsonb) ->> 'id') as plain_b \gset
select tests.clear_auth();
select pg_temp.as_service();
select is(public.customers_link_by_qr(:'shopper'::uuid, :'ravi'::uuid) ->> 'outcome', 'already_linked', 'scanning your own linked row is idempotent');
select throws_ok(format($$ select public.customers_link_by_qr(%L, %L) $$, :'shopper', :'plain_b'), 'P0001', 'LINK_CONTACT_MISSING: ' || :'plain_b', 'no contact, nothing to verify');
select tests.clear_auth();
-- a third business recording the already-verified phone links from its QR at once
select tests.create_user('cust-owner-c@example.com') as owner_c \gset
select tests.create_org(:'owner_c'::uuid, 'cust-c') as org_c \gset
select tests.authenticate_as(:'owner_c'::uuid);
select (public.customers_create('c0000000-0000-4000-8000-00000000000d', :'org_c'::uuid,
  '{"displayName":"Ravi at C","phone":"+919876543210","email":null,"gstin":null,"isB2b":false,"birthday":null,"tags":[],"notes":null,"consent":{}}'::jsonb) ->> 'id') as ravi_c \gset
select tests.clear_auth();
select pg_temp.as_service();
select is(public.customers_link_by_qr(:'shopper'::uuid, :'ravi_c'::uuid, 'corr-qr') ->> 'outcome', 'linked', 'a verified contact links a new business from the invoice QR');
select tests.clear_auth();
select tests.authenticate_as(:'shopper'::uuid);
select is((select count(*) from public.customers_my_linked_businesses()), 3::bigint, 'the new business appears in my linked businesses');
select tests.clear_auth();
select is((select row(payload ->> 'via', payload ->> 'userId')::text from public.outbox_events where name = 'CustomerLinked' and correlation_id = 'corr-qr'),
  row('invoice_qr', :'shopper')::text, 'QR links are reported as invoice_qr for the user the server named');

-- -----------------------------------------------------------------------------
-- Anonymous callers, the second line of defence, and the execute grants
-- -----------------------------------------------------------------------------
select tests.authenticate_as_anon();
select throws_ok(format($$ select public.customers_start_link(%L, null, 'phone', '+919876543210', 'x', %L) $$, :'shopper', repeat('a', 64)), '42501', null, 'anonymous callers cannot start a verification');
select throws_ok($$ select count(*) from public.customers $$, '42501', null, 'anonymous callers have no privileges on customer tables');
select throws_ok(format($$ select * from public.customers_user_ids(array[%L]::uuid[]) $$, :'ravi'), '42501', null, 'nor map customers to users');
select tests.clear_auth();
-- Inside the functions, for the day a default privilege leaks EXECUTE to a client role.
select set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', 'anon', true);
select throws_ok(format($$ select * from public.customers_user_ids(array[%L]::uuid[]) $$, :'ravi'), '28000', 'UNAUTHENTICATED: sign in', 'customers_user_ids refuses a caller without a session');
select set_config('request.jwt.claim.sub', :'shopper', true), set_config('request.jwt.claim.role', 'authenticated', true);
select throws_ok(format($$ select public.customers_start_link(%L, null, 'phone', '+919876543210', 'x', %L) $$, :'shopper', repeat('a', 64)), '42501', 'FORBIDDEN: server only', 'customers_start_link refuses a signed-in session');
select throws_ok(format($$ select public.customers_link_by_qr(%L, %L) $$, :'shopper', :'meera'), '42501', 'FORBIDDEN: server only', 'customers_link_by_qr refuses a signed-in session');
select throws_ok(format($$ select public.customers_record_sales_fact(%L, %L, '10000000-0000-4000-8000-000000000001', 'paid') $$, :'org_a', :'deepak'), '42501', 'FORBIDDEN: server only', 'customers_record_sales_fact refuses a signed-in session');
select tests.clear_auth();
-- Supabase gives anon, authenticated and service_role EXECUTE on every new public function, so each one
-- is revoked by name and granted back to exactly its callers. Lists the (role, function) pairs that
-- deviate, and any public customers function the matrix does not list.
with matrix(fn, anon_may, authenticated_may, service_may) as (values
     ('public.customers_create(uuid, uuid, jsonb, text, text)', false, true, true),
     ('public.customers_search(uuid, text, text[], boolean, boolean, boolean, timestamptz, uuid, integer)', false, true, true),
     ('public.customers_find_duplicates(uuid, integer)', false, true, true),
     ('public.customers_upsert_import(uuid, jsonb, text)', false, true, true),
     ('public.customers_merge(uuid, uuid, uuid[], jsonb, text, jsonb)', false, true, true),
     ('public.customers_user_ids(uuid[])', false, true, true),
     ('public.customers_segment_preview(uuid, jsonb, integer)', false, true, true),
     ('public.customers_in_segment(uuid, uuid)', false, true, true),
     ('public.customers_facts(uuid, uuid)', false, true, true),
     ('public.customers_record_sales_fact(uuid, uuid, uuid, text, bigint, char, timestamptz, text)', false, false, true),
     ('public.customers_start_link(uuid, uuid, text, text, text, text, timestamptz, integer)', false, false, true),
     ('public.customers_link_by_qr(uuid, uuid, text)', false, false, true),
     ('public.customers_confirm_link(uuid, text, text)', false, true, false),
     ('public.customers_my_linked_businesses()', false, true, false),
     ('app.customers_require_permission(uuid, text)', false, false, false),
     ('app.customers_require_user()', false, false, false),
     ('app.customers_require_worker()', false, false, false),
     ('app.customers_resolve_merged(uuid, uuid)', false, false, false),
     ('app.customers_resum_stats(uuid, uuid)', false, false, false),
     ('app.customers_current_stats(uuid, uuid)', false, false, false)
), problems as (
  select r.role || ' ' || m.fn as problem
  from matrix m
  cross join lateral (values ('anon', m.anon_may), ('authenticated', m.authenticated_may), ('service_role', m.service_may)) as r(role, expected)
  where has_function_privilege(r.role, m.fn, 'execute') <> r.expected
  union all
  select 'unlisted ' || p.oid::regprocedure::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'customers\_%'
    and p.oid not in (select m.fn::regprocedure::oid from matrix m)
)
select is((select array_agg(problem order by problem) from problems), null::text[],
  'execute grants match the matrix for every customers function');
select ok(not has_table_privilege('authenticated', 'app.customer_segment_facts', 'select'), 'the cross-tenant segment facts view is not readable by members');
-- Table privileges: anon none; members exactly the operations their policies allow (verifications:
-- the safe columns only, checked above through the column grant).
select is(
  (select array_agg(r.role || ' ' || t.tbl || ' ' || p.priv order by t.tbl, r.role, p.priv)
   from (values ('public.customers', array['select', 'insert', 'update']),
                ('public.customer_addresses', array['select', 'insert', 'update', 'delete']),
                ('public.customer_stats', array['select']),
                ('public.customer_invoice_balances', array['select']),
                ('public.customer_segments', array['select', 'insert', 'update']),
                ('public.customer_link_verifications', array[]::text[]),
                ('public.customer_contacts_verified', array['select'])) as t(tbl, member_privs)
   cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger'), ('maintain')) as p(priv)
   cross join (values ('anon'), ('authenticated')) as r(role)
   where has_table_privilege(r.role, t.tbl, p.priv) <> (r.role = 'authenticated' and p.priv = any (t.member_privs))),
  null::text[], 'anon holds no table privilege; members hold exactly the operations their policies allow');

select * from finish();
rollback;
