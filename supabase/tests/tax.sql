-- pgTAP: tax. Reference data is public and admin-written; the ledger is tenant-isolated, worker-written
-- and unique per document; the effective-dated rate lookup picks the right row for a date.
begin;
select plan(86);

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------
select has_table('public', 'hsn_master', 'hsn_master table exists');
select has_table('public', 'gst_rate_schedule', 'gst_rate_schedule table exists');
select has_table('public', 'gst_ledger', 'gst_ledger table exists');
select has_function('public', 'tax_rate_for', 'rate lookup function exists');
select has_function('public', 'tax_suggest_hsn', 'suggest function exists');
select has_function('public', 'tax_admin_upsert_rate', 'admin upsert function exists');
select has_function('public', 'tax_ledger_upsert', 'ledger upsert function exists');
select has_function('public', 'tax_ledger_reverse', 'ledger reverse function exists');
select has_function('public', 'tax_counterparty_gstin', 'counterparty gstin function exists');

-- -----------------------------------------------------------------------------
-- Seeded reference data
-- -----------------------------------------------------------------------------
select cmp_ok((select count(*) from public.hsn_master), '>=', 150::bigint, 'master holds a representative set of codes');
select is((select default_rate_bp from public.hsn_master where code = '0902'), 500, 'tea defaults to 5%');
select is((select is_service from public.hsn_master where code = '998314'), true, 'SAC codes are flagged as services');
select is((select chapter from public.hsn_master where code = '998314'), '99', 'chapter is derived from the code');
select is((select count(*) from public.gst_rate_schedule where hsn_sac = '0405'), 2::bigint, 'butter carries its 2017 and 2025 rates');
select is((select rate_bp from public.gst_rate_schedule where hsn_sac = '220210' and effective_to is null), 4000, 'aerated drinks sit in the 40% slab');

-- -----------------------------------------------------------------------------
-- Rate lookup by date and prefix
-- -----------------------------------------------------------------------------
select is((public.tax_rate_for('0405', '2025-09-21') ->> 'rate_bp')::int, 1200, 'rate on the last day of the old slab');
select is((public.tax_rate_for('0405', '2025-09-22') ->> 'rate_bp')::int, 500, 'rate on the first day of the new slab');
select is(public.tax_rate_for('0405', '2017-06-30'), null, 'nothing before GST started');
select is(public.tax_rate_for('0405', '2025-09-21') ->> 'hsn_sac', '0405', 'exact code match');
select is(public.tax_rate_for('04051000', '2026-04-01') ->> 'hsn_sac', '0405', 'an 8-digit code falls back to its heading');
select is(public.tax_rate_for('04061000', '2026-04-01') ->> 'hsn_sac', '040610', 'the longest matching prefix wins');
select is(public.tax_rate_for('12345678', '2026-04-01'), null, 'unknown codes have no rate');
select is(public.tax_rate_for('04 05', '2026-04-01') ->> 'hsn_sac', '0405', 'spaces in codes are ignored');

-- -----------------------------------------------------------------------------
-- Suggestions
-- -----------------------------------------------------------------------------
select is((select code from public.tax_suggest_hsn('tea', 5) limit 1), '0902', 'description words rank the shortest match first');
select is((select code from public.tax_suggest_hsn('0902', 3) limit 1), '0902', 'exact code first');
select ok((select bool_and(code like '09%') from public.tax_suggest_hsn('09', 5)), 'prefix queries stay in the chapter');
select is((select count(*) from public.tax_suggest_hsn('09', 3)), 3::bigint, 'limit is honoured');
select is((select count(*) from public.tax_suggest_hsn('', 5)), 0::bigint, 'blank queries return nothing');
select is((select count(*) from public.tax_suggest_hsn('zzzzqq', 5)), 0::bigint, 'unmatched queries return nothing');
select is((select is_service from public.tax_suggest_hsn('software development', 1)), true, 'service descriptions match too');
select is((select count(*) from public.tax_suggest_hsn('a', 500)), 50::bigint, 'limit is capped at fifty');

-- -----------------------------------------------------------------------------
-- Fixtures (ids captured into psql variables so they survive role switches)
-- -----------------------------------------------------------------------------
select tests.two_tenants('tax') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.create_user('tax-admin@example.com') as admin \gset
insert into public.platform_admins (user_id) values (:'admin'::uuid);
select tests.create_user('tax-cashier@example.com') as cashier \gset
select tests.add_member(:'org_a'::uuid, :'cashier'::uuid, 'cashier');
select tests.create_user('tax-accountant@example.com') as accountant \gset
select tests.add_member(:'org_a'::uuid, :'accountant'::uuid, 'accountant');

-- -----------------------------------------------------------------------------
-- Reference data: public reads, admin-only writes
-- -----------------------------------------------------------------------------
select tests.authenticate_as_anon();
select cmp_ok((select count(*) from public.hsn_master), '>=', 150::bigint, 'anonymous users read the master');
select cmp_ok((select count(*) from public.gst_rate_schedule), '>=', 150::bigint, 'anonymous users read the schedule');
select throws_ok(
  $$ insert into public.hsn_master (code, description, default_rate_bp) values ('1111', 'forged', 0) $$,
  '42501', null, 'anonymous users cannot write the master');
select tests.clear_auth();

select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok(
  $$ insert into public.gst_rate_schedule (hsn_sac, rate_bp, effective_from) values ('1111', 500, '2026-01-01') $$,
  '42501', null, 'organization owners cannot write the schedule');
update public.hsn_master set description = 'hacked' where code = '0902';
select throws_ok(
  $$ select public.tax_admin_upsert_rate(null, '0902', 1200, 0, '2027-01-01', null, 'x', true) $$,
  '42501', 'FORBIDDEN: platform admin only', 'non-admins cannot publish rates');
select tests.clear_auth();
select isnt((select description from public.hsn_master where code = '0902'), 'hacked', 'owner update of the master was a no-op');

select tests.authenticate_as(:'admin'::uuid);
insert into public.hsn_master (code, description, default_rate_bp) values ('1111', 'Admin-added code', 500);
select is((select count(*) from public.hsn_master where code = '1111'), 1::bigint, 'platform admins write the master directly');
select public.tax_admin_upsert_rate('40000000-0000-4000-8000-000000000001', '0902', 1200, 0, '2027-01-01', null, 'Tea revised', true) as upsert_1 \gset
select is((:'upsert_1'::jsonb ->> 'rate_bp')::int, 1200, 'admin upsert returns the row');
select is((:'upsert_1'::jsonb ->> 'is_service')::boolean, false, 'service flag is derived');
select is((select effective_to from public.gst_rate_schedule where hsn_sac = '0902' and rate_bp = 500), '2026-12-31'::date, 'the open entry closes the day before');
select is((public.tax_rate_for('0902', '2027-02-01') ->> 'rate_bp')::int, 1200, 'the new rate applies from its start');
select is((public.tax_rate_for('0902', '2026-12-31') ->> 'rate_bp')::int, 500, 'the old rate applies until the day before');
select throws_ok(
  $$ select public.tax_admin_upsert_rate(null, '0902', 500, 0, '2027-06-01', null, null, false) $$,
  'P0001', 'TAX_RATE_OVERLAP: 0902 already has a rate for part of 2027-06-01 to open', 'overlaps are refused when not closing');
select public.tax_admin_upsert_rate('40000000-0000-4000-8000-000000000001', '0902', 1800, 100, '2027-01-01', null, 'Tea again', false) as upsert_2 \gset
select is((:'upsert_2'::jsonb ->> 'rate_bp')::int, 1800, 'upsert by id replaces the entry');
select is((select count(*) from public.gst_rate_schedule where hsn_sac = '0902'), 2::bigint, 'replacing by id adds no row');
select is((select version from public.gst_rate_schedule where id = '40000000-0000-4000-8000-000000000001'), 2, 'version bumps on update');
select throws_ok(
  $$ select public.tax_admin_upsert_rate(null, 'x', 500, 0, '2027-01-01', null, null, true) $$,
  'P0001', 'TAX_INVALID_HSN: x', 'codes are validated');
select throws_ok(
  $$ select public.tax_admin_upsert_rate(null, '0902', 20000, 0, '2027-01-01', null, null, true) $$,
  'P0001', 'TAX_INVALID_RATE: basis points must be between 0 and 10000', 'rates are validated');
select throws_ok(
  $$ select public.tax_admin_upsert_rate(null, '0902', 500, 0, '2028-01-01', '2027-01-01', null, true) $$,
  'P0001', 'TAX_INVALID_PERIOD: effective end must not precede the start', 'date order is validated');
select throws_ok(
  $$ insert into public.gst_rate_schedule (hsn_sac, rate_bp, effective_from) values ('0902', 500, '2027-03-01') $$,
  '23P01', null, 'the exclusion constraint also guards direct inserts');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Ledger: worker writes, idempotent per document
-- -----------------------------------------------------------------------------
select public.tax_ledger_upsert(jsonb_build_object(
  'id', '50000000-0000-4000-8000-000000000001',
  'organization_id', :'org_a', 'period', '2026-04', 'document_type', 'invoice',
  'document_id', '60000000-0000-4000-8000-000000000001', 'document_number', 'INV/2026-27/0001',
  'counterparty_id', '70000000-0000-4000-8000-000000000001', 'counterparty_gstin', '29AAPFU0939F1ZV',
  'place_of_supply', '29', 'supply_category', 'b2b', 'reverse_charge', false, 'is_inter_state', true,
  'taxable_minor', '100000', 'igst_minor', '18000', 'total_minor', '118000', 'currency', 'INR',
  'occurred_at', '2026-04-15T10:30:00.000Z',
  'rate_buckets', '[{"kind":"taxable","rate_bp":"1800","taxable_minor":"100000","cgst_minor":"0","sgst_minor":"0","igst_minor":"18000","cess_minor":"0"}]'::jsonb,
  'hsn_lines', '[{"hsn_sac":"0902","description":"Tea","quantity_scaled":"2000","unit":"pcs","taxable_minor":"100000","tax_minor":"18000"}]'::jsonb,
  'reversed_by', null)) as ledger_1 \gset
select is((:'ledger_1'::jsonb ->> 'id')::uuid, '50000000-0000-4000-8000-000000000001'::uuid, 'upsert returns the row');
select is((:'ledger_1'::jsonb ->> 'igst_minor')::bigint, 18000::bigint, 'amounts are stored in minor units');
select is((:'ledger_1'::jsonb ->> 'period'), '2026-04', 'period is stored as YYYY-MM');
select is(jsonb_array_length(:'ledger_1'::jsonb -> 'rate_buckets'), 1, 'rate buckets are kept as jsonb');

-- Same document again (replay with a new event id): the row is updated, the id stays
select public.tax_ledger_upsert(jsonb_build_object(
  'id', '50000000-0000-4000-8000-000000000002',
  'organization_id', :'org_a', 'period', '2026-04', 'document_type', 'invoice',
  'document_id', '60000000-0000-4000-8000-000000000001', 'document_number', 'INV/2026-27/0001-A',
  'supply_category', 'b2b', 'is_inter_state', true,
  'taxable_minor', '100000', 'igst_minor', '18000', 'total_minor', '118000',
  'occurred_at', '2026-04-15T10:30:00.000Z')) as ledger_replay \gset
select is((:'ledger_replay'::jsonb ->> 'id')::uuid, '50000000-0000-4000-8000-000000000001'::uuid, 'replay keeps the first id');
select is((:'ledger_replay'::jsonb ->> 'document_number'), 'INV/2026-27/0001-A', 'replay updates the amounts and number');
select is((select count(*) from public.gst_ledger where document_id = '60000000-0000-4000-8000-000000000001'), 1::bigint, 'one row per document');
select throws_ok(
  $$ insert into public.gst_ledger (id, organization_id, period, document_type, document_id, document_number, supply_category, taxable_minor, total_minor, occurred_at)
     values (gen_random_uuid(), '$$ || :'org_a' || $$', '2026-04', 'invoice', '60000000-0000-4000-8000-000000000001', 'DUP', 'b2b', 1, 1, now()) $$,
  '23505', null, 'the unique document constraint blocks a second row');

-- Organization B gets a row too, plus a vendor bill for A
select public.tax_ledger_upsert(jsonb_build_object(
  'id', '50000000-0000-4000-8000-000000000003',
  'organization_id', :'org_b', 'period', '2026-04', 'document_type', 'invoice',
  'document_id', '60000000-0000-4000-8000-000000000003', 'document_number', 'B-1',
  'supply_category', 'b2cs', 'taxable_minor', '5000', 'cgst_minor', '450', 'sgst_minor', '450', 'total_minor', '5900',
  'occurred_at', '2026-04-02T10:30:00.000Z'));
select public.tax_ledger_upsert(jsonb_build_object(
  'id', '50000000-0000-4000-8000-000000000004',
  'organization_id', :'org_a', 'period', '2026-04', 'document_type', 'vendor_bill',
  'document_id', '60000000-0000-4000-8000-000000000004', 'document_number', 'VB-7',
  'supply_category', 'b2b', 'reverse_charge', true, 'taxable_minor', '20000', 'igst_minor', '3600', 'total_minor', '23600',
  'occurred_at', '2026-04-20T10:30:00.000Z'));

-- Validation and constraints
select throws_ok(
  $$ select public.tax_ledger_upsert('{"document_type":"invoice"}'::jsonb) $$,
  'P0001', 'VALIDATION_FAILED: organization_id and document_id are required', 'upsert needs an organization and a document');
select throws_ok(
  $$ select public.tax_ledger_upsert(jsonb_build_object('organization_id', '$$ || :'org_a' || $$', 'period', '2026-13', 'document_type', 'invoice',
       'document_id', gen_random_uuid(), 'document_number', 'X', 'supply_category', 'b2b', 'taxable_minor', '1', 'total_minor', '1', 'occurred_at', now())) $$,
  '23514', null, 'period format is constrained');
select throws_ok(
  $$ select public.tax_ledger_upsert(jsonb_build_object('organization_id', '$$ || :'org_a' || $$', 'period', '2026-04', 'document_type', 'receipt',
       'document_id', gen_random_uuid(), 'document_number', 'X', 'supply_category', 'b2b', 'taxable_minor', '1', 'total_minor', '1', 'occurred_at', now())) $$,
  '23514', null, 'document type is constrained');
select throws_ok(
  $$ select public.tax_ledger_upsert(jsonb_build_object('organization_id', '$$ || :'org_a' || $$', 'period', '2026-04', 'document_type', 'invoice',
       'document_id', gen_random_uuid(), 'document_number', 'X', 'supply_category', 'b2x', 'taxable_minor', '1', 'total_minor', '1', 'occurred_at', now())) $$,
  '23514', null, 'supply category is constrained');
select throws_ok(
  $$ select public.tax_ledger_upsert(jsonb_build_object('organization_id', '$$ || :'org_a' || $$', 'period', '2026-04', 'document_type', 'invoice',
       'document_id', gen_random_uuid(), 'document_number', 'X', 'supply_category', 'b2b', 'counterparty_gstin', 'nope',
       'taxable_minor', '1', 'total_minor', '1', 'occurred_at', now())) $$,
  '23514', null, 'counterparty GSTIN format is constrained');

-- -----------------------------------------------------------------------------
-- Ledger: tenant isolation
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.gst_ledger), 2::bigint, 'owner A sees only A rows');
select is((select count(*) from public.gst_ledger where organization_id = :'org_b'::uuid), 0::bigint, 'owner A cannot see B rows');
select throws_ok(
  $$ insert into public.gst_ledger (id, organization_id, period, document_type, document_id, document_number, supply_category, taxable_minor, total_minor, occurred_at)
     values (gen_random_uuid(), '$$ || :'org_a' || $$', '2026-04', 'invoice', gen_random_uuid(), 'FORGED', 'b2b', 1, 1, now()) $$,
  '42501', null, 'members cannot insert ledger rows, even for their own organization');
select throws_ok(
  $$ update public.gst_ledger set taxable_minor = 1 where organization_id = '$$ || :'org_a' || $$' $$,
  '42501', null, 'members cannot update ledger rows');
select throws_ok(
  $$ delete from public.gst_ledger where organization_id = '$$ || :'org_a' || $$' $$,
  '42501', null, 'members cannot delete ledger rows');
select throws_ok(
  $$ select public.tax_ledger_upsert('{}'::jsonb) $$,
  '42501', null, 'members cannot call the worker upsert');
select throws_ok(
  $$ select public.tax_ledger_reverse('$$ || :'org_a' || $$', 'invoice', '60000000-0000-4000-8000-000000000001', gen_random_uuid()) $$,
  '42501', null, 'members cannot call the worker reverse');
select tests.clear_auth();

select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*) from public.gst_ledger), 1::bigint, 'owner B sees only B rows');
select is((select document_number from public.gst_ledger), 'B-1', 'and it is the B invoice');
select tests.clear_auth();

select tests.authenticate_as(:'accountant'::uuid);
select is((select count(*) from public.gst_ledger), 2::bigint, 'accountants (ledger.view) read the ledger');
select tests.clear_auth();

select tests.authenticate_as(:'cashier'::uuid);
select is((select count(*) from public.gst_ledger), 0::bigint, 'cashiers without report permissions see nothing');
select tests.clear_auth();

select tests.authenticate_as_anon();
select throws_ok($$ select count(*) from public.gst_ledger $$, '42501', null, 'anonymous users cannot read the ledger');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Ledger: reversal
-- -----------------------------------------------------------------------------
select is(public.tax_ledger_reverse(:'org_a'::uuid, 'invoice', '60000000-0000-4000-8000-000000000009', '80000000-0000-4000-8000-000000000001'), false, 'reversing an unknown document changes nothing');
select is(public.tax_ledger_reverse(:'org_b'::uuid, 'invoice', '60000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000001'), false, 'another organization cannot reverse A documents');
select is(public.tax_ledger_reverse(:'org_a'::uuid, 'invoice', '60000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000001'), true, 'the void marks the row');
select is(public.tax_ledger_reverse(:'org_a'::uuid, 'invoice', '60000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000002'), false, 'a second void is a no-op');
select is((select reversed_by from public.gst_ledger where document_id = '60000000-0000-4000-8000-000000000001'), '80000000-0000-4000-8000-000000000001'::uuid, 'the first void wins');
select isnt((select reversed_at from public.gst_ledger where document_id = '60000000-0000-4000-8000-000000000001'), null, 'reversed_at is stamped');
select public.tax_ledger_upsert(jsonb_build_object(
  'id', '50000000-0000-4000-8000-000000000005',
  'organization_id', :'org_a', 'period', '2026-04', 'document_type', 'invoice',
  'document_id', '60000000-0000-4000-8000-000000000001', 'document_number', 'INV/2026-27/0001',
  'supply_category', 'b2b', 'taxable_minor', '100000', 'igst_minor', '18000', 'total_minor', '118000',
  'occurred_at', '2026-04-15T10:30:00.000Z')) as ledger_after_void \gset
select is((:'ledger_after_void'::jsonb ->> 'reversed_by')::uuid, '80000000-0000-4000-8000-000000000001'::uuid, 'a replayed issue never resurrects a voided invoice');

-- -----------------------------------------------------------------------------
-- Counterparty lookup
-- -----------------------------------------------------------------------------
select is(public.tax_counterparty_gstin(:'org_a'::uuid, 'customer', gen_random_uuid()), null, 'customer lookup is null without a match or without the table');
select is(public.tax_counterparty_gstin(:'org_a'::uuid, 'vendor', gen_random_uuid()), null, 'vendor lookup is null without a match or without the table');
select throws_ok(
  $$ select public.tax_counterparty_gstin('$$ || :'org_a' || $$', 'alien', gen_random_uuid()) $$,
  'P0001', 'VALIDATION_FAILED: kind must be customer or vendor', 'the kind is validated');

select * from finish();
rollback;
