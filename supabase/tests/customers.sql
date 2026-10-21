-- pgTAP: customers. A member of A never reads or writes B's customers, addresses, stats, balances or
-- segments; an unverified contact match exposes nothing; a linked user reads only their own row and
-- stats; the segment DSL translates to the same SQL the TypeScript translator emits and agrees on the
-- shared fixtures; sales facts re-sum stats; merge repoints and retires; verifications enforce wrong
-- code, expiry, attempts and rate limits.
begin;
select plan(195);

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
select is((select count(*) from public.customers_search(:'org_a'::uuid, null, array['vip'])), 1::bigint, 'tag filter');
select is((select count(*) from public.customers_search(:'org_a'::uuid, null, null, true)), 1::bigint, 'b2b filter');
select is((select array_agg(display_name order by created_at desc) from public.customers_search(:'org_a'::uuid, null, null, null, null, false, null, null, 2)), array['Deepak Nair', 'Walk-in'], 'first page is newest first');
select is((select array_agg(display_name order by created_at desc) from public.customers_search(:'org_a'::uuid, null, null, null, null, false,
  (select created_at from public.customers where id = :'walkin'::uuid), :'walkin'::uuid, 2)), array['Meera Iyer', 'Ravi Kumar'], 'keyset cursor continues after the last row');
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

-- Column guard: clients may soft-delete, never link or merge by hand.
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok(
  $$ update public.customers set user_id = '$$ || :'shopper' || $$' where id = '$$ || :'ravi' || $$' $$,
  '42501', null, 'members cannot set user_id directly');
select throws_ok(
  $$ update public.customers set status = 'merged', merged_into_id = '$$ || :'meera' || $$' where id = '$$ || :'walkin' || $$' $$,
  '42501', null, 'members cannot mark a row merged by hand');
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

-- -----------------------------------------------------------------------------
-- Addresses: isolation and the single default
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
  $$ insert into public.customer_addresses (customer_id, organization_id, line1, city, latitude) values ('$$ || :'ravi' || $$', '$$ || :'org_a' || $$', 'x', 'y', 18.5) $$,
  '23514', null, 'coordinates come in pairs');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*) from public.customer_addresses), 0::bigint, 'owner B sees no A addresses');
select tests.clear_auth();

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

-- Saved segments: membership, facts and isolation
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
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*) from public.customer_segments), 0::bigint, 'owner B sees no A segments');
select throws_ok($$ select * from public.customers_in_segment('50000000-0000-4000-8000-000000000001') $$, '42501', 'FORBIDDEN: customer.view', 'owner B cannot evaluate A segments');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Sales facts (worker) -> stats and balances
-- -----------------------------------------------------------------------------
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
select is(((public.customers_record_sales_fact(:'org_a'::uuid, :'deepak'::uuid, '10000000-0000-4000-8000-0000000000ff', 'paid', null, null)) ->> 'visit_count')::int, 1, 'a fact about an unknown invoice is ignored');
select throws_ok($$ select public.customers_record_sales_fact('$$ || :'org_a' || $$', '$$ || :'deepak' || $$', '10000000-0000-4000-8000-000000000001', 'bogus') $$, 'P0001', 'VALIDATION_FAILED: kind bogus', 'unknown kinds are rejected');
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok($$ select public.customers_record_sales_fact('$$ || :'org_a' || $$', '$$ || :'deepak' || $$', '10000000-0000-4000-8000-000000000001', 'paid') $$, '42501', null, 'members cannot record sales facts (worker only)');
select is((select count(*) from public.customer_stats), 3::bigint, 'owner A sees A stats');
select is((select count(*) from public.customer_invoice_balances), 2::bigint, 'owner A sees A balances');
select throws_ok($$ update public.customer_stats set visit_count = 99 where customer_id = '$$ || :'deepak' || $$' $$, '42501', null, 'members cannot edit stats');
select throws_ok($$ insert into public.customer_invoice_balances (invoice_id, organization_id, customer_id, grand_total_minor, issued_at) values (gen_random_uuid(), '$$ || :'org_a' || $$', '$$ || :'deepak' || $$', 1, now()) $$, '42501', null, 'members cannot write balances');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*) from public.customer_stats), 0::bigint, 'owner B sees no A stats');
select is((select count(*) from public.customer_invoice_balances), 0::bigint, 'owner B sees no A balances');
select tests.clear_auth();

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
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'CustomerCreated' and payload ->> 'source' = 'import' and correlation_id = 'corr-import'), 1::bigint, 'import appends CustomerCreated for created rows only');

-- merge deepak2 into deepak
select tests.authenticate_as(:'owner_a'::uuid);
select public.customers_merge(:'org_a'::uuid, :'deepak'::uuid, array[:'deepak2'::uuid],
  '{"displayName":"Deepak Nair","phone":"+919876543212","email":"deepak@example.com","gstin":"27AAPFU0939F1ZV","isB2b":true,"birthday":null,"tags":["old"],"notes":"from loser","consent":{"marketing":false,"whatsapp":false}}'::jsonb,
  'corr-merge') as merged \gset
select is((:'merged'::jsonb ->> 'email'), 'deepak@example.com', 'merge applies the survivor patch');
select is((:'merged'::jsonb ->> 'version')::int, 2, 'merge bumps the survivor version');
select tests.clear_auth();
select is((select row(status, merged_into_id)::text from public.customers where id = :'deepak2'::uuid), row('merged', :'deepak'::uuid)::text, 'the loser is retired and points at the survivor');
select isnt((select deleted_at from public.customers where id = :'deepak2'::uuid), null, 'the loser is soft-deleted');
select is((select count(*) from public.customer_addresses where customer_id = :'deepak'::uuid), 1::bigint, 'merge repoints the loser''s addresses');
select is((select is_default from public.customer_addresses where id = 'a0000000-0000-4000-8000-000000000004'), false, 'moved addresses are never the default');
select is((select count(*) from public.customer_invoice_balances where customer_id = :'deepak'::uuid), 3::bigint, 'merge repoints the loser''s balances');
select is((select visit_count from public.customer_stats where customer_id = :'deepak'::uuid), 2, 'merge re-sums the survivor''s stats');
select is((select count(*) from public.customer_stats where customer_id = :'deepak2'::uuid), 0::bigint, 'the loser''s stats row is gone');
select is((select payload from public.outbox_events where name = 'CustomerMerged'), jsonb_build_object('organizationId', :'org_a'::uuid, 'survivorCustomerId', :'deepak'::uuid, 'mergedCustomerIds', jsonb_build_array(:'deepak2'::uuid)), 'CustomerMerged appended with survivor and losers');
select is((select correlation_id from public.outbox_events where name = 'CustomerMerged'), 'corr-merge', 'merge event carries the correlation id');
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok($$ select public.customers_merge('$$ || :'org_a' || $$', '$$ || :'deepak' || $$', array['$$ || :'deepak2' || $$'::uuid], '{}') $$, 'P0001', 'CUSTOMER_MERGE_INVALID: loser ' || :'deepak2' || ' is not active', 'a retired loser cannot be merged again');
select throws_ok($$ select public.customers_merge('$$ || :'org_a' || $$', '$$ || :'deepak' || $$', array['$$ || :'ravi_b' || $$'::uuid], '{}') $$, 'P0001', 'CUSTOMER_NOT_FOUND: loser', 'losers from another organization are not found');
select throws_ok($$ select public.customers_merge('$$ || :'org_a' || $$', '$$ || :'deepak' || $$', array['$$ || :'deepak' || $$'::uuid], '{}') $$, 'P0001', 'CUSTOMER_MERGE_INVALID: survivor cannot be a loser', 'survivor cannot be a loser');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Linking: an unverified match exposes nothing; OTP flow; cross-organization linking
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'shopper'::uuid);
select is((select count(*) from public.customers), 0::bigint, 'a platform user with a matching phone sees no customer rows before verifying');
select is((select count(*) from public.customer_stats), 0::bigint, 'nor any stats');
select is((select count(*) from public.customers_my_linked_businesses()), 0::bigint, 'nor any linked businesses');
select ok(public.customers_contact_exists('phone', '+919876543210'), 'contact_exists reports a recorded phone');
select ok(not public.customers_contact_exists('email', 'nobody@example.com'), 'contact_exists reports an unknown email');
select public.customers_start_link('e0000000-0000-4000-8000-000000000001', 'phone', '+919876543210', '+91 98XXX XX210',
  encode(digest('e0000000-0000-4000-8000-000000000001:123456', 'sha256'), 'hex'), now() + interval '10 minutes', 5) as v1 \gset
select is((:'v1'::jsonb ->> 'attempts')::int, 0, 'start returns the verification view');
select ok(not (:'v1'::jsonb ? 'otp_hash') and not (:'v1'::jsonb ? 'contact_value'), 'start never returns the hash or the full contact');
select is((select count(*) from public.customer_link_verifications), 1::bigint, 'the owner sees their verification');
select is((select contact_masked from public.customer_link_verifications where id = 'e0000000-0000-4000-8000-000000000001'), '+91 98XXX XX210', 'safe columns are readable');
select throws_ok($$ select otp_hash from public.customer_link_verifications $$, '42501', null, 'the hash column is not readable');
select throws_ok($$ select contact_value from public.customer_link_verifications $$, '42501', null, 'the full contact is not readable');
select throws_ok($$ insert into public.customer_link_verifications (user_id, contact_type, contact_value, contact_masked, otp_hash, expires_at) values (current_setting('request.jwt.claim.sub')::uuid, 'phone', 'x', 'x', 'x', now()) $$, '42501', null, 'verifications are written only by the function');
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
-- expiry and attempt exhaustion
select public.customers_start_link('e0000000-0000-4000-8000-000000000002', 'email', 'ravi@example.com', 'ra***@example.com',
  encode(digest('e0000000-0000-4000-8000-000000000002:654321', 'sha256'), 'hex'), now() - interval '1 second', 5);
select is(public.customers_confirm_link('e0000000-0000-4000-8000-000000000002', '654321') ->> 'code', 'LINK_OTP_EXPIRED', 'an expired code is rejected even when right');
select public.customers_start_link('e0000000-0000-4000-8000-000000000003', 'email', 'ravi@example.com', 'ra***@example.com',
  encode(digest('e0000000-0000-4000-8000-000000000003:111111', 'sha256'), 'hex'), now() + interval '10 minutes', 1);
select is(public.customers_confirm_link('e0000000-0000-4000-8000-000000000003', '000000'), '{"status":"rejected","code":"LINK_OTP_MAX_ATTEMPTS","attemptsRemaining":0}'::jsonb, 'the last wrong attempt exhausts the code');
select is(public.customers_confirm_link('e0000000-0000-4000-8000-000000000003', '111111') ->> 'code', 'LINK_OTP_MAX_ATTEMPTS', 'an exhausted code no longer works');
select throws_ok($$ select public.customers_start_link(null, 'phone', '+919876543210', 'x', 'h') $$, 'P0001', 'LINK_RATE_LIMITED: 3 per hour', 'a fourth start inside the hour is refused');
select throws_ok($$ select public.customers_confirm_link('e0000000-0000-4000-8000-0000000000ff', '123456') $$, 'P0001', 'LINK_VERIFICATION_NOT_FOUND: e0000000-0000-4000-8000-0000000000ff', 'unknown verifications are not found');
select tests.clear_auth();
select isnt((select notes from public.customers where id = :'ravi'::uuid), 'customer edit', 'a linked user cannot edit the business''s record');
select is((select count(*) from public.outbox_events where name = 'CustomerLinked'), 2::bigint, 'CustomerLinked appended per linked row');
select is((select count(*) from public.outbox_events where name = 'CustomerLinked' and correlation_id = 'corr-link' and payload ->> 'via' = 'phone_otp' and payload ->> 'userId' = :'shopper'), 2::bigint, 'events carry user, via and correlation');
select is((select row(user_id, linked_at is not null)::text from public.customers where id = :'ravi_b'::uuid), row(:'shopper'::uuid, true)::text, 'the row in B is linked too');
select is((select array_agg(user_id) from public.customers_user_ids(array[:'ravi'::uuid, :'meera'::uuid])), array[:'shopper'::uuid], 'customers_user_ids maps linked rows only');

-- Another user cannot see or confirm the shopper's verification
select tests.authenticate_as(:'shopper2'::uuid);
select is((select count(*) from public.customer_link_verifications), 0::bigint, 'verifications are owner-only');
select is((select count(*) from public.customer_contacts_verified), 0::bigint, 'verified contacts are owner-only');
select throws_ok($$ select public.customers_confirm_link('e0000000-0000-4000-8000-000000000001', '123456') $$, 'P0001', 'LINK_VERIFICATION_NOT_FOUND: e0000000-0000-4000-8000-000000000001', 'another user cannot confirm it');
select is((select count(*) from public.customers), 0::bigint, 'and sees no customers');
-- QR: unverified contact -> verification required; linked rows refuse others
select is(public.customers_link_by_qr(:'meera'::uuid), jsonb_build_object('outcome', 'verification_required', 'organizationId', :'org_a'::uuid, 'customerId', :'meera'::uuid, 'contact', jsonb_build_object('type', 'phone', 'value', '+919876543211')), 'a QR for an unverified contact asks for verification of the recorded phone');
select throws_ok($$ select public.customers_link_by_qr('$$ || :'ravi' || $$') $$, 'P0001', 'CUSTOMER_ALREADY_LINKED: ' || :'ravi', 'a row linked to someone else refuses the scanner');
select throws_ok($$ select public.customers_link_by_qr('$$ || :'walkin' || $$') $$, 'P0001', 'LINK_CONTACT_MISSING: ' || :'walkin', 'a row without contacts cannot be linked');
select tests.clear_auth();
-- QR: the shopper's verified phone links a new business instantly
select tests.authenticate_as(:'owner_b'::uuid);
select (public.customers_create('c0000000-0000-4000-8000-00000000000c', :'org_b'::uuid,
  '{"displayName":"Ravi again","phone":null,"email":null,"gstin":null,"isB2b":false,"birthday":null,"tags":[],"notes":null,"consent":{}}'::jsonb) ->> 'id') as plain_b \gset
select tests.clear_auth();
select tests.authenticate_as(:'shopper'::uuid);
select is(public.customers_link_by_qr(:'ravi'::uuid) ->> 'outcome', 'already_linked', 'scanning your own linked row is idempotent');
select throws_ok($$ select public.customers_link_by_qr('$$ || :'plain_b' || $$') $$, 'P0001', 'LINK_CONTACT_MISSING: ' || :'plain_b', 'no contact, nothing to verify');
select tests.clear_auth();
-- a third business recording the already-verified phone links from its QR at once
select tests.create_user('cust-owner-c@example.com') as owner_c \gset
select tests.create_org(:'owner_c'::uuid, 'cust-c') as org_c \gset
select tests.authenticate_as(:'owner_c'::uuid);
select (public.customers_create('c0000000-0000-4000-8000-00000000000d', :'org_c'::uuid,
  '{"displayName":"Ravi at C","phone":"+919876543210","email":null,"gstin":null,"isB2b":false,"birthday":null,"tags":[],"notes":null,"consent":{}}'::jsonb) ->> 'id') as ravi_c \gset
select tests.clear_auth();
select tests.authenticate_as(:'shopper'::uuid);
select is(public.customers_link_by_qr(:'ravi_c'::uuid, 'corr-qr') ->> 'outcome', 'linked', 'a verified contact links a new business from the invoice QR');
select is((select count(*) from public.customers_my_linked_businesses()), 3::bigint, 'the new business appears in my linked businesses');
select tests.clear_auth();
select is((select payload ->> 'via' from public.outbox_events where name = 'CustomerLinked' and correlation_id = 'corr-qr'), 'invoice_qr', 'QR links are reported as invoice_qr');
select tests.authenticate_as_anon();
select throws_ok($$ select public.customers_start_link(null, 'phone', '+919876543210', 'x', 'h') $$, '42501', null, 'anonymous callers cannot start a verification');
select throws_ok($$ select public.customers_contact_exists('phone', '+919876543210') $$, '42501', null, 'anonymous callers cannot probe contacts');
select tests.clear_auth();

select * from finish();
rollback;
