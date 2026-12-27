-- pgTAP: engagement. Hash, HMAC and mask parity with the TypeScript domain; the draw lifecycle (the seed is
-- never readable by members, before or after completion; the proof is public); results re-validated before
-- they are stored; winners' state machine; instant win decided server-side with double play refused; the
-- immutable points ledger with running balances, FIFO expiry, insufficient points and idempotent
-- redemption; referrals; the CustomerMerged fold; tenant isolation for every table; the grant matrix.
begin;
select plan(208);

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------
select has_table('public', 'prizes', 'prizes table exists');
select has_table('public', 'draws', 'draws table exists');
select has_table('public', 'draw_tiers', 'draw_tiers table exists');
select has_table('public', 'draw_entries', 'draw_entries table exists');
select has_table('public', 'draw_secrets', 'draw_secrets table exists');
select has_table('public', 'draw_results', 'draw_results table exists');
select has_table('public', 'draw_proofs', 'draw_proofs table exists');
select has_table('public', 'winners', 'winners table exists');
select has_table('public', 'free_entries', 'free_entries table exists');
select has_table('public', 'instant_win_configs', 'instant_win_configs table exists');
select has_table('public', 'instant_win_plays', 'instant_win_plays table exists');
select has_table('public', 'loyalty_programs', 'loyalty_programs table exists');
select has_table('public', 'loyalty_accounts', 'loyalty_accounts table exists');
select has_table('public', 'points_ledger', 'points_ledger table exists');
select has_table('public', 'points_lots', 'points_lots table exists');
select has_table('public', 'loyalty_multipliers', 'loyalty_multipliers table exists');
select has_table('public', 'referral_codes', 'referral_codes table exists');
select has_table('public', 'referrals', 'referrals table exists');
select has_view('public', 'public_winners', 'public winners view exists');
select hasnt_column('public', 'public_winners', 'phone', 'the wall exposes no raw phone');
select hasnt_column('public', 'public_winners', 'customer_id', 'the wall exposes no customer id');

-- -----------------------------------------------------------------------------
-- Parity with the TypeScript domain (values pinned in run-draw.test.ts and masked-identity tests)
-- -----------------------------------------------------------------------------
select is(encode(sha256(decode(repeat('0f', 32), 'hex')), 'hex'), '9b68d49bb092f71292ad76ab8fb8750d710aae5af70e43b8ec0a901d048c0030',
  'seed commitment = sha256(seed bytes), as seedCommitment() computes');
select is(encode(sha256(convert_to(
  '00000000-0000-4000-8000-000000000001:cd4ef8f558fd2dd3:1' || E'\n' || '00000000-0000-4000-8000-000000000002:18e50cbd94df0cb8:2' || E'\n' ||
  '00000000-0000-4000-8000-000000000003:a6c9f801d977afba:1' || E'\n' || '00000000-0000-4000-8000-000000000004:d8081439d371b03f:3' || E'\n' ||
  '00000000-0000-4000-8000-000000000005:09df4a8eab2fc45a:1', 'UTF8')), 'hex'),
  '29fedf828ac7c650f276cf051a98ef91ba157fd50841d9c02743f49bdb364d9a', 'canonical entry list hash matches entryListHash()');
select is(encode(app.engagement_hmac_sha256(decode(repeat('0f', 32), 'hex'),
  convert_to('2026-11-15' || '29fedf828ac7c650f276cf051a98ef91ba157fd50841d9c02743f49bdb364d9a', 'UTF8')), 'hex'),
  'b8807eeb8f2e80a47b4e10cbcf39022dca5e78c0d68195a90d89ff153ca9095c', 'HMAC digest matches drawDigest()');
select is(encode(app.engagement_hmac_sha256(convert_to('Jefe', 'UTF8'), convert_to('what do ya want for nothing?', 'UTF8')), 'hex'),
  '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843', 'HMAC-SHA256 passes RFC 4231 test case 2');
select is(encode(app.engagement_hmac_sha256(decode(repeat('aa', 131), 'hex'),
  convert_to('Test Using Larger Than Block-Size Key - Hash Key First', 'UTF8')), 'hex'),
  '60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54', 'HMAC hashes keys longer than a block (RFC 4231 case 6)');
select is(app.engagement_participant_key('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001'), '98c7400a8e21e593',
  'participant key matches participantKey()');
select is(app.engagement_mask_name('Rahul Kumar Sharma'), 'Rahul S.', 'name mask keeps the first name and the last initial');
select is(app.engagement_mask_name('  rahul   sharma '), 'rahul S.', 'name mask trims and upper-cases a Latin initial');
select is(app.engagement_mask_name('Asha'), 'Asha', 'a single name stays');
select is(app.engagement_mask_name('   '), 'Customer', 'a blank name becomes Customer');
select is(app.engagement_mask_phone('+919876543210'), '+91 98XXX XX210', 'Indian mobile masks like Phone.masked()');
select is(app.engagement_mask_phone('+14155550123'), '+14XXXXXX123', 'other numbers mask generically');
select is(app.engagement_mask_phone('+911234567890'), '+91XXXXXXX890', 'an invalid Indian number falls back like maskPhone');
select is(app.engagement_tier_for('[{"key":"silver","threshold":0},{"key":"gold","threshold":100}]', 150, null), 'gold', 'tier by lifetime points');
select is(app.engagement_tier_for('[{"key":"silver","threshold":0},{"key":"gold","threshold":100}]', 50, 'gold'), 'gold', 'a reward floor wins over points');
select is(app.engagement_tier_for('[{"key":"silver","threshold":0},{"key":"gold","threshold":100}]', 50, 'retired'), 'silver', 'an unknown floor is ignored');
select is(array(select app.engagement_segment_for_roll('[{"oddsBp":2000},{"oddsBp":500,"prizeId":"x"},{"oddsBp":5000},{"oddsBp":2500}]', r) from unnest(array[0, 1999, 2000, 2499, 2500, 9999]) r),
  array[0, 0, 1, 1, 2, 3], 'rolls map to segments by cumulative odds (segmentForRoll)');
select is(array(select app.engagement_fallback_segment('[{"oddsBp":2000,"voucherValue":{"amount":"5000"}},{"oddsBp":500,"prizeId":"x"},{"oddsBp":5000},{"oddsBp":2500}]', r) from unnest(array[0, 6666, 6667, 9999]) r),
  array[2, 2, 3, 3], 'fallback rolls pick losing segments by their odds (fallbackSegment)');

-- -----------------------------------------------------------------------------
-- Fixtures (ids in psql variables survive role switches)
-- -----------------------------------------------------------------------------
select tests.two_tenants('eng') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.create_user('eng-viewer@example.com') as viewer \gset
select tests.add_member(:'org_a'::uuid, :'viewer'::uuid, 'viewer');
select tests.create_user('eng-cashier@example.com') as cashier \gset
select tests.add_member(:'org_a'::uuid, :'cashier'::uuid, 'cashier');
select tests.create_user('eng-shopper@example.com', '+919876543210') as shopper \gset
select tests.create_user('eng-other@example.com') as other_user \gset
insert into public.customers (id, organization_id, display_name, phone, user_id, linked_at) values
  ('c0000000-0000-4000-8000-000000000001', :'org_a', 'Ravi Kumar', '+919876543210', :'shopper', now()),
  ('c0000000-0000-4000-8000-000000000002', :'org_a', 'Meera Iyer', '+919876543211', null, null),
  ('c0000000-0000-4000-8000-000000000003', :'org_a', 'Asha Kulkarni', null, null, null),
  ('c0000000-0000-4000-8000-000000000004', :'org_a', 'Deepak Nair', null, null, null),
  ('c0000000-0000-4000-8000-0000000000b1', :'org_b', 'Bina Shah', null, null, null);
create or replace function pg_temp.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'service_role', true);
  execute 'set local role service_role';
end $$;

-- -----------------------------------------------------------------------------
-- Prizes: catalog fields through RLS, stock only through the function
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
insert into public.prizes (id, organization_id, name, value_minor, cost_source, fulfilment_methods, claim_window_days, stock)
values ('a0000000-0000-4000-8000-000000000001', :'org_a', 'Smart watch', 250000, 'cash', array['pickup', 'delivery'], 7, 3),
       ('a0000000-0000-4000-8000-000000000002', :'org_a', 'Speaker', 150000, 'cash', array['pickup'], 7, 2);
select throws_ok($$ insert into public.prizes (organization_id, name, value_minor, cost_source, fulfilment_methods)
  values ('$$ || :'org_b' || $$', 'Sneaky', 1, 'cash', array['pickup']) $$, '42501', null, 'owner A cannot add prizes to B');
select throws_ok($$ update public.prizes set stock = 99 where id = 'a0000000-0000-4000-8000-000000000001' $$,
  '42501', null, 'stock cannot be written directly');
update public.prizes set name = 'Smart watch Pro' where id = 'a0000000-0000-4000-8000-000000000001';
select is((public.engagement_adjust_prize_stock(:'org_a', 'a0000000-0000-4000-8000-000000000001', 2, 'restocked') ->> 'stock')::int, 5,
  'stock adjusts under a row lock');
select throws_ok($$ select public.engagement_adjust_prize_stock('$$ || :'org_a' || $$', 'a0000000-0000-4000-8000-000000000001', -50, 'counted') $$,
  'P0001', 'PRIZE_STOCK_INSUFFICIENT: stock 5', 'stock never goes below zero');
select tests.clear_auth();
select is((select name from public.prizes where id = 'a0000000-0000-4000-8000-000000000001'), 'Smart watch Pro', 'catalog fields update through RLS');
insert into public.prizes (id, organization_id, name, value_minor, cost_source, fulfilment_methods, stock)
values ('b0000000-0000-4000-8000-000000000001', :'org_b', 'B prize', 1000, 'cash', array['pickup'], 1);
select tests.authenticate_as(:'viewer'::uuid);
select throws_ok($$ select public.engagement_adjust_prize_stock('$$ || :'org_a' || $$', 'a0000000-0000-4000-8000-000000000001', 1, 'more') $$,
  '42501', 'FORBIDDEN: gift.manage', 'a viewer cannot adjust stock');
select is((select count(*) from public.prizes), 2::bigint, 'members read their own prizes only');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Draws: create, schedule (seed hidden), entries, commit, start, run, proof
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select is((public.engagement_save_draw(:'org_a', jsonb_build_object(
  'id', 'd0000000-0000-4000-8000-0000000000a1', 'campaignId', '30000000-0000-4000-8000-000000000001', 'name', 'Diwali draw',
  'description', null, 'mode', 'manual', 'scheduledAt', now() + interval '7 days', 'entriesCloseAt', now() + interval '6 days',
  'timezone', 'Asia/Kolkata', 'entropySource', 'announced', 'entropyValue', 'Sensex close', 'onePrizePerCustomer', true,
  'compliance', jsonb_build_object('terms', 'One entry per 500 rupees', 'jurisdiction', 'IN', 'eligibleRegions', '[]'::jsonb, 'minimumAge', 18, 'freeEntryEnabled', true),
  'tiers', jsonb_build_array(
    jsonb_build_object('id', 'e0000000-0000-4000-8000-0000000000a1', 'tierNo', 1, 'name', 'Watch', 'prizeId', 'a0000000-0000-4000-8000-000000000001', 'winnerCount', 2, 'alternateCount', 1))), 0) ->> 'status'),
  'draft', 'a draft draw is saved with its tiers');
select throws_ok($$ select public.engagement_save_draw('$$ || :'org_a' || $$', jsonb_build_object('id', gen_random_uuid(), 'campaignId', gen_random_uuid(),
  'name', 'Bad', 'mode', 'manual', 'scheduledAt', now() + interval '2 days', 'entriesCloseAt', now() + interval '1 day', 'timezone', 'Asia/Kolkata',
  'entropySource', 'draw_date', 'entropyValue', '2026-12-01', 'onePrizePerCustomer', true,
  'compliance', jsonb_build_object('terms', 'x', 'jurisdiction', 'IN', 'eligibleRegions', '[]'::jsonb, 'minimumAge', null, 'freeEntryEnabled', false),
  'tiers', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'tierNo', 1, 'name', 'T', 'prizeId', 'b0000000-0000-4000-8000-000000000001', 'winnerCount', 1, 'alternateCount', 0))), 0) $$,
  '23503', null, 'a tier cannot use another tenant''s prize');
select throws_ok($$ select public.engagement_schedule_draw('d0000000-0000-4000-8000-0000000000a1', repeat('0f', 32), '9b68d49bb092f71292ad76ab8fb8750d710aae5af70e43b8ec0a901d048c0030', 1) $$,
  '42501', null, 'members cannot schedule directly: the seed is created server-side');
select tests.clear_auth();
select tests.authenticate_as(:'viewer'::uuid);
select throws_ok($$ select public.engagement_save_draw('$$ || :'org_a' || $$', '{"id":"d0000000-0000-4000-8000-0000000000ff"}', 0) $$,
  '42501', 'FORBIDDEN: draw.manage', 'a viewer cannot create draws');
select tests.clear_auth();
select pg_temp.as_service();
select throws_ok($$ select public.engagement_schedule_draw('d0000000-0000-4000-8000-0000000000a1', repeat('0f', 32), repeat('a', 64), 1) $$,
  'P0001', 'DRAW_SEED_MISMATCH: the seed does not match its commitment', 'a seed must match its commitment');
select is((public.engagement_schedule_draw('d0000000-0000-4000-8000-0000000000a1', repeat('0f', 32),
  '9b68d49bb092f71292ad76ab8fb8750d710aae5af70e43b8ec0a901d048c0030', 1) ->> 'status'), 'scheduled', 'the server schedules with seed and commitment');
select throws_ok($$ select public.engagement_draw_secret('d0000000-0000-4000-8000-0000000000a1') $$,
  'P0001', 'DRAW_SECRET_UNAVAILABLE: d0000000-0000-4000-8000-0000000000a1', 'not even the server reads the seed before the draw runs');
-- entries: c1 named the draw (weight 2), c2 from invoice 2, c3 pooled, c4 from invoice 4 (voided before commit)
select is((public.engagement_add_grant_entry('10000000-0000-4000-8000-0000000000e1', :'org_a', '30000000-0000-4000-8000-000000000001',
  'd0000000-0000-4000-8000-0000000000a1', 'c0000000-0000-4000-8000-000000000001', 2, 'grant-1', null) ->> 'draw_id'),
  'd0000000-0000-4000-8000-0000000000a1', 'a grant naming an open draw joins it');
select public.engagement_add_grant_entry('10000000-0000-4000-8000-0000000000e2', :'org_a', '30000000-0000-4000-8000-000000000001', null,
  'c0000000-0000-4000-8000-000000000002', 1, 'grant-2', '50000000-0000-4000-8000-000000000002');
select public.engagement_add_grant_entry('10000000-0000-4000-8000-0000000000e3', :'org_a', '30000000-0000-4000-8000-000000000001', null,
  'c0000000-0000-4000-8000-000000000003', 1, 'grant-3', null);
select public.engagement_add_grant_entry('10000000-0000-4000-8000-0000000000e4', :'org_a', '30000000-0000-4000-8000-000000000001', null,
  'c0000000-0000-4000-8000-000000000004', 1, 'grant-4', '50000000-0000-4000-8000-000000000004');
select is((public.engagement_add_grant_entry(gen_random_uuid(), :'org_a', '30000000-0000-4000-8000-000000000001', null,
  'c0000000-0000-4000-8000-000000000001', 9, 'grant-1', null) ->> 'id'), '10000000-0000-4000-8000-0000000000e1', 'a redelivered grant returns the first entry');
select is(public.engagement_mark_invoice_voided(:'org_a', '50000000-0000-4000-8000-000000000004'), 1, 'a voided invoice makes its entry ineligible');
select is((public.engagement_add_free_entry('10000000-0000-4000-8000-0000000000e5', 'd0000000-0000-4000-8000-0000000000a1',
  'c0000000-0000-4000-8000-000000000001', :'shopper', 'mh') ->> 'source'), 'free_entry', 'the no-purchase route creates a free entry');
select throws_ok($$ select public.engagement_add_free_entry(gen_random_uuid(), 'd0000000-0000-4000-8000-0000000000a1', 'c0000000-0000-4000-8000-000000000001', '$$ || :'shopper' || $$') $$,
  'P0001', 'FREE_ENTRY_DUPLICATE: d0000000-0000-4000-8000-0000000000a1', 'one free entry per customer per draw');
select throws_ok($$ select public.engagement_add_free_entry(gen_random_uuid(), 'd0000000-0000-4000-8000-0000000000a1', 'c0000000-0000-4000-8000-000000000002', '$$ || :'other_user' || $$') $$,
  'P0001', 'ENGAGEMENT_NOT_A_CUSTOMER: ' || :'org_a', 'a free entry needs the customer linked to the user');
select tests.clear_auth();
-- the hash the application would compute over the candidates
select encode(sha256(convert_to(string_agg(id::text || ':' || app.engagement_participant_key('d0000000-0000-4000-8000-0000000000a1', customer_id) || ':' || weight::text, E'\n' order by id), 'UTF8')), 'hex') as list_hash
  from public.draw_entries where id in ('10000000-0000-4000-8000-0000000000e1', '10000000-0000-4000-8000-0000000000e2', '10000000-0000-4000-8000-0000000000e3', '10000000-0000-4000-8000-0000000000e5') \gset
select tests.authenticate_as(:'owner_a'::uuid);
select is(jsonb_array_length(public.engagement_commit_candidates('d0000000-0000-4000-8000-0000000000a1', now())), 4,
  'commit takes the named, free and pooled eligible entries');
select throws_ok($$ select public.engagement_commit_draw('d0000000-0000-4000-8000-0000000000a1', array['10000000-0000-4000-8000-0000000000e1','10000000-0000-4000-8000-0000000000e2','10000000-0000-4000-8000-0000000000e3','10000000-0000-4000-8000-0000000000e5']::uuid[], repeat('b', 64)) $$,
  'P0001', null, 'a hash the database does not reproduce is refused');
select throws_ok($$ select public.engagement_commit_draw('d0000000-0000-4000-8000-0000000000a1', array['10000000-0000-4000-8000-0000000000e1','10000000-0000-4000-8000-0000000000e4']::uuid[], repeat('b', 64)) $$,
  'P0001', 'DRAW_ENTRY_LIST_MISMATCH: an entry changed since it was listed', 'an ineligible entry cannot be committed');
select is((public.engagement_commit_draw('d0000000-0000-4000-8000-0000000000a1',
  array['10000000-0000-4000-8000-0000000000e1','10000000-0000-4000-8000-0000000000e2','10000000-0000-4000-8000-0000000000e3','10000000-0000-4000-8000-0000000000e5']::uuid[],
  :'list_hash', null, 'corr-commit') ->> 'committed_entry_list_hash'), :'list_hash', 'commit stores the entry list hash it recomputed');
select throws_ok($$ select count(*) from public.draw_secrets $$, '42501', null, 'members cannot read draw_secrets before completion');
select tests.clear_auth();
select is((select payload ->> 'entryListHash' from public.outbox_events where name = 'DrawScheduled' and payload ->> 'drawId' = 'd0000000-0000-4000-8000-0000000000a1'),
  :'list_hash', 'DrawScheduled publishes the entry list hash');
select tests.authenticate_as(:'owner_b'::uuid);
select throws_ok($$ select public.engagement_start_draw('d0000000-0000-4000-8000-0000000000a1') $$, '42501', 'FORBIDDEN: draw.run', 'owner B cannot run A''s draw');
select tests.clear_auth();
-- invoice 2 is voided after commit: excluded when the draw starts
select pg_temp.as_service();
select is(public.engagement_mark_invoice_voided(:'org_a', '50000000-0000-4000-8000-000000000002'), 1, 'a void after commit still marks the entry');
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select public.engagement_start_draw('d0000000-0000-4000-8000-0000000000a1') as run_state \gset
select is(jsonb_array_length(:'run_state'::jsonb -> 'participants'), 3, 'three entries take part');
select is((:'run_state'::jsonb -> 'excluded' -> 0 ->> 'entryId'), '10000000-0000-4000-8000-0000000000e2', 'the voided entry is excluded at draw time');
select tests.clear_auth();
select pg_temp.as_service();
select is(public.engagement_draw_secret('d0000000-0000-4000-8000-0000000000a1'), repeat('0f', 32), 'the server reads the seed once the draw runs');
select tests.clear_auth();
select entry_list_hash as run_hash from public.draws where id = 'd0000000-0000-4000-8000-0000000000a1' \gset
select encode(app.engagement_hmac_sha256(decode(repeat('0f', 32), 'hex'), convert_to('Sensex close' || :'run_hash', 'UTF8')), 'hex') as run_digest \gset
select jsonb_build_array(
  jsonb_build_object('rank', 1, 'entryId', '10000000-0000-4000-8000-0000000000e3', 'customerId', 'c0000000-0000-4000-8000-000000000003', 'tierNo', 1, 'isAlternate', false, 'winnerId', 'f0000000-0000-4000-8000-0000000000f1'),
  jsonb_build_object('rank', 2, 'entryId', '10000000-0000-4000-8000-0000000000e1', 'customerId', 'c0000000-0000-4000-8000-000000000001', 'tierNo', 1, 'isAlternate', false, 'winnerId', 'f0000000-0000-4000-8000-0000000000f2'),
  jsonb_build_object('rank', 3, 'entryId', '10000000-0000-4000-8000-0000000000e5', 'customerId', 'c0000000-0000-4000-8000-000000000001', 'tierNo', 1, 'isAlternate', true, 'winnerId', 'f0000000-0000-4000-8000-0000000000f3')) as results \gset
select jsonb_build_object('algorithmVersion', 'pravah-draw-v1', 'drawId', 'd0000000-0000-4000-8000-0000000000a1',
  'seedCommitmentHash', '9b68d49bb092f71292ad76ab8fb8750d710aae5af70e43b8ec0a901d048c0030', 'serverSeed', repeat('0f', 32),
  'entropy', 'Sensex close', 'committedEntryListHash', :'list_hash', 'entryListHash', :'run_hash', 'digest', :'run_digest',
  'onePrizePerParticipant', false, 'tiers', '[]'::jsonb, 'entries', '[]'::jsonb, 'excluded', '[]'::jsonb, 'results', :'results'::jsonb) as proof \gset
select pg_temp.as_service();
select throws_ok($$ select public.engagement_run_draw('d0000000-0000-4000-8000-0000000000a1', repeat('1f', 32), 'Sensex close', '[]', '{}') $$,
  'P0001', 'DRAW_SEED_MISMATCH: d0000000-0000-4000-8000-0000000000a1', 'a different seed is refused');
select throws_ok($$ select public.engagement_run_draw('d0000000-0000-4000-8000-0000000000a1', repeat('0f', 32), 'Nifty close', '[]', '{}') $$,
  'P0001', 'DRAW_ENTROPY_MISMATCH: d0000000-0000-4000-8000-0000000000a1', 'a different entropy than announced is refused');
select throws_ok(format($$ select public.engagement_run_draw('d0000000-0000-4000-8000-0000000000a1', repeat('0f', 32), 'Sensex close', %L, %L) $$,
  jsonb_set(:'results'::jsonb, '{0,entryId}', '"10000000-0000-4000-8000-0000000000e2"'),
  jsonb_set(:'proof'::jsonb, '{results}', jsonb_set(:'results'::jsonb, '{0,entryId}', '"10000000-0000-4000-8000-0000000000e2"'))),
  'P0001', 'DRAW_RESULTS_INVALID: results must rank participating entries 1..n, winners first', 'an excluded entry can never win');
select is((public.engagement_run_draw('d0000000-0000-4000-8000-0000000000a1', repeat('0f', 32), 'Sensex close', :'results', :'proof', 'corr-run') ->> 'status'),
  'completed', 'the run is stored after every check');
select is((public.engagement_run_draw('d0000000-0000-4000-8000-0000000000a1', repeat('0f', 32), 'Sensex close', :'results', :'proof') ->> 'status'),
  'completed', 'running a completed draw again with the same proof is a no-op');
select tests.clear_auth();
select is((select count(*) from public.winners where draw_id = 'd0000000-0000-4000-8000-0000000000a1'), 2::bigint, 'winners get rows, the alternate does not');
select is((select stock from public.prizes where id = 'a0000000-0000-4000-8000-000000000001'), 3, 'each winner takes one unit of stock');
select is((select count(*) from public.outbox_events where name = 'WinnerAnnounced' and payload ->> 'drawId' = 'd0000000-0000-4000-8000-0000000000a1'), 2::bigint,
  'WinnerAnnounced per winner');
select is((select jsonb_array_length(payload -> 'winners') from public.outbox_events where name = 'DrawCompleted'), 3, 'DrawCompleted lists winners and alternates');
select throws_ok($$ update public.draw_results set rank = 9 where draw_id = 'd0000000-0000-4000-8000-0000000000a1' and rank = 1 $$,
  '42501', null, 'draw results are immutable');
select tests.authenticate_as_anon();
select is((select proof ->> 'serverSeed' from public.draw_proofs where draw_id = 'd0000000-0000-4000-8000-0000000000a1'), repeat('0f', 32),
  'anyone reads the published proof, seed included, after completion');
select is((public.engagement_draw_public('d0000000-0000-4000-8000-0000000000a1') -> 'winners' -> 0 ->> 'maskedName'), 'Asha K.', 'the public page shows masked winners');
select ok(public.engagement_draw_public('d0000000-0000-4000-8000-0000000000a1') ->> 'serverSeed' is null, 'the public page never carries the seed field');
select throws_ok($$ select count(*) from public.draws $$, '42501', null, 'anon cannot read draws');
select throws_ok($$ select count(*) from public.draw_secrets $$, '42501', null, 'anon cannot read draw_secrets');
select is((select masked_name from public.public_winners where winner_id = 'f0000000-0000-4000-8000-0000000000f2'), 'Ravi K.', 'the wall shows masked names');
select is((select masked_phone from public.public_winners where winner_id = 'f0000000-0000-4000-8000-0000000000f2'), '+91 98XXX XX210', 'and masked phones');
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok($$ select count(*) from public.draw_secrets $$, '42501', null, 'members cannot read draw_secrets after completion either');
select throws_ok($$ select public.engagement_cancel_draw('d0000000-0000-4000-8000-0000000000a1', 'too late') $$,
  'P0001', 'INVALID_STATE_TRANSITION: completed -> cancelled', 'a completed draw cannot be cancelled');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Winners
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'shopper'::uuid);
select throws_ok($$ select public.engagement_claim_prize('f0000000-0000-4000-8000-0000000000f2', '{"method":"pickup","pickupAt":"2026-12-01T10:00:00Z","branchId":null}') $$,
  'P0001', 'INVALID_STATE_TRANSITION: notified -> claimed', 'a prize is claimed after verification');
select is((select count(*) from public.winners), 1::bigint, 'a customer sees only their own winner rows');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select throws_ok($$ select public.engagement_verify_winner('f0000000-0000-4000-8000-0000000000f2') $$, '42501', 'FORBIDDEN: draw.run', 'owner B cannot verify A''s winner');
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select is((public.engagement_verify_winner('f0000000-0000-4000-8000-0000000000f2') ->> 'status'), 'verified', 'the business verifies');
select tests.clear_auth();
select tests.authenticate_as(:'other_user'::uuid);
select throws_ok($$ select public.engagement_claim_prize('f0000000-0000-4000-8000-0000000000f2', '{"method":"pickup","pickupAt":"2026-12-01T10:00:00Z","branchId":null}') $$,
  'P0001', 'WINNER_NOT_FOUND: f0000000-0000-4000-8000-0000000000f2', 'nobody else can claim it');
select tests.clear_auth();
select tests.authenticate_as(:'shopper'::uuid);
select throws_ok($$ select public.engagement_claim_prize('f0000000-0000-4000-8000-0000000000f2', '{"method":"delivery","address":{"line1":"12 MG Road","city":"Pune","pincode":"12"}}') $$,
  'P0001', 'CLAIM_DETAILS_INVALID: address', 'a delivery needs a valid address');
select is((public.engagement_claim_prize('f0000000-0000-4000-8000-0000000000f2', '{"method":"delivery","address":{"line1":"12 MG Road","line2":null,"city":"Pune","stateCode":"27","pincode":"411001","phone":null}}', null, 'corr-claim') ->> 'status'),
  'claimed', 'the winner claims with a delivery address');
select tests.clear_auth();
select tests.authenticate_as(:'viewer'::uuid);
select throws_ok($$ select public.engagement_start_fulfilment('f0000000-0000-4000-8000-0000000000f2', '{}') $$, '42501', 'FORBIDDEN: gift.manage', 'a viewer cannot fulfil');
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select is((public.engagement_start_fulfilment('f0000000-0000-4000-8000-0000000000f2', '{"carrier":"Shiprocket"}') ->> 'status'), 'fulfilling', 'fulfilment starts');
select is((public.engagement_mark_delivered('f0000000-0000-4000-8000-0000000000f2') ->> 'status'), 'delivered', 'and ends delivered');
select throws_ok($$ select public.engagement_forfeit_winner('f0000000-0000-4000-8000-0000000000f1', 'disqualified', 'duplicate', null) $$,
  'P0001', 'CONFLICT: the next alternate changed', 'the caller must name the next alternate');
select is((public.engagement_forfeit_winner('f0000000-0000-4000-8000-0000000000f1', 'disqualified', 'duplicate identity', 'f0000000-0000-4000-8000-0000000000f3') -> 'replacement' ->> 'id'),
  'f0000000-0000-4000-8000-0000000000f3', 'disqualification promotes the alternate with its reserved id');
select throws_ok($$ select public.engagement_forfeit_winner('f0000000-0000-4000-8000-0000000000f3', 'deadline', null, null) $$,
  '42501', 'FORBIDDEN: server only', 'deadline forfeits are the scheduler''s');
select tests.clear_auth();
select is((select payload ->> 'value' from public.outbox_events where name = 'PrizeFulfilled'), '{"amount": "250000", "currency": "INR"}',
  'PrizeFulfilled carries the prize value for accounting');
select is((select count(*) from public.outbox_events where name = 'PrizeClaimed' and correlation_id = 'corr-claim'), 1::bigint, 'PrizeClaimed is appended');
select is((select payload ->> 'replacementWinnerId' from public.outbox_events where name = 'PrizeForfeited'), 'f0000000-0000-4000-8000-0000000000f3',
  'PrizeForfeited names the replacement');
select tests.authenticate_as(:'shopper'::uuid);
select is((public.engagement_set_winner_publicity('f0000000-0000-4000-8000-0000000000f3', true, null, 'Thank you!') ->> 'photo_opt_in')::boolean, true,
  'a winner opts in to the wall');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Instant win: outcome decided server-side, enforced here, never played twice
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok($$ select public.engagement_configure_instant_win('$$ || :'org_a' || $$', '{"campaignId":"30000000-0000-4000-8000-000000000009","game":"spin_wheel","segments":[{"label":"A","prizeId":null,"voucherValue":null,"oddsBp":9000},{"label":"B","prizeId":null,"voucherValue":null,"oddsBp":500}],"budgetMinor":1000,"playsCap":null,"isActive":true}', 0) $$,
  'P0001', 'INSTANT_WIN_CONFIG_INVALID: odds must add up to 10000', 'odds must add up to 100%');
select is((public.engagement_configure_instant_win(:'org_a', jsonb_build_object('campaignId', '30000000-0000-4000-8000-000000000009', 'game', 'spin_wheel',
  'segments', jsonb_build_array(
    jsonb_build_object('label', '50 off', 'prizeId', null, 'voucherValue', jsonb_build_object('amount', '5000', 'currency', 'INR'), 'oddsBp', 3000),
    jsonb_build_object('label', 'Speaker', 'prizeId', 'a0000000-0000-4000-8000-000000000002', 'voucherValue', null, 'oddsBp', 3000),
    jsonb_build_object('label', 'Try again', 'prizeId', null, 'voucherValue', null, 'oddsBp', 4000)),
  'budgetMinor', 6000, 'playsCap', null, 'isActive', true), 0) ->> 'config_version')::int, 1, 'a game is configured');
select throws_ok($$ select public.engagement_play_instant_win(gen_random_uuid(), 1, 1, 1, 0, 'win', null) $$, '42501', null,
  'members cannot record plays: outcomes come from the server');
select tests.clear_auth();
select pg_temp.as_service();
select public.engagement_grant_play('70000000-0000-4000-8000-000000000001', :'org_a', '30000000-0000-4000-8000-000000000009', 'c0000000-0000-4000-8000-000000000001', 'grant-play-1');
select public.engagement_grant_play('70000000-0000-4000-8000-000000000002', :'org_a', '30000000-0000-4000-8000-000000000009', 'c0000000-0000-4000-8000-000000000001', 'grant-play-2');
select is((public.engagement_grant_play(gen_random_uuid(), :'org_a', '30000000-0000-4000-8000-000000000009', 'c0000000-0000-4000-8000-000000000001', 'grant-play-1') ->> 'id'),
  '70000000-0000-4000-8000-000000000001', 'a redelivered grant adds no play');
select throws_ok($$ select public.engagement_play_instant_win('70000000-0000-4000-8000-000000000001', 100, 0, 1, 0, 'lose', null) $$,
  'P0001', 'INSTANT_WIN_EXHAUSTED: the outcome no longer holds', 'an outcome the rolls do not give is refused');
select is((public.engagement_play_instant_win('70000000-0000-4000-8000-000000000001', 100, 0, 1, 0, 'win', null, 'corr-play') ->> 'outcome'), 'win',
  'the voucher segment wins within budget');
select throws_ok($$ select public.engagement_play_instant_win('70000000-0000-4000-8000-000000000001', 100, 0, 1, 0, 'win', null) $$,
  'P0001', 'INSTANT_WIN_ALREADY_PLAYED: 70000000-0000-4000-8000-000000000001', 'a play cannot be played twice');
-- 1000 of budget remains: the speaker (1500) is unaffordable, so its roll falls back to the losing segment
select is((public.engagement_play_instant_win('70000000-0000-4000-8000-000000000002', 3500, 0, 1, 2, 'lose', null) ->> 'winning_segment')::int, 2,
  'an unaffordable win falls back to a losing segment');
select tests.clear_auth();
select is((select spent_minor from public.instant_win_configs where campaign_id = '30000000-0000-4000-8000-000000000009'), 5000::bigint, 'spend never exceeds the budget');
select is((select count(*) from public.outbox_events where name = 'InstantWinVoucherWon'), 1::bigint, 'a voucher win is announced for rewards');
select tests.authenticate_as(:'shopper'::uuid);
select is((select count(*) from public.instant_win_plays), 2::bigint, 'a customer sees their own plays');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*) from public.instant_win_plays), 0::bigint, 'owner B sees none of A''s plays');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Loyalty: immutable ledger, lots, idempotent earning and redemption, expiry, reversal
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'viewer'::uuid);
select throws_ok($$ select public.engagement_configure_loyalty('$$ || :'org_a' || $$', '{}', 0) $$, '42501', 'FORBIDDEN: loyalty.manage', 'a viewer cannot configure loyalty');
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select is((public.engagement_configure_loyalty(:'org_a', '{"earnRateBp":100,"visitPoints":0,"minSpendMinor":0,"currency":"INR","redeemValueMinorPerPoint":25,"minRedeemPoints":10,"tiers":[{"key":"silver","name":"Silver","threshold":0,"earnMultiplierBp":10000,"perks":[]},{"key":"gold","name":"Gold","threshold":150,"earnMultiplierBp":10000,"perks":[]}],"expiryMonths":12,"voidPolicy":"reverse_full","referral":{"enabled":true,"minQualifyingInvoice":{"amount":"0","currency":"INR"},"maxReferralsPerReferrer":null,"deviceReuseLimit":2,"velocityWindowDays":30},"isActive":true}', 0) ->> 'version')::int,
  1, 'the program is configured');
select throws_ok($$ select public.engagement_earn_points('$$ || :'org_a' || $$', 'c0000000-0000-4000-8000-000000000001', gen_random_uuid(), 10, 'invoice', 'x', null, null, null, '{}') $$,
  '42501', null, 'members cannot credit points directly');
select tests.clear_auth();
select pg_temp.as_service();
select is((public.engagement_earn_points(:'org_a', 'c0000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000001', 100, 'invoice',
  '50000000-0000-4000-8000-000000000010', '50000000-0000-4000-8000-000000000010', null, now() + interval '1 year', '{"tieredPoints":100}', null, 'corr-earn') -> 'entries' -> 0 ->> 'balance_after')::int,
  100, 'points are earned');
select is((public.engagement_earn_points(:'org_a', 'c0000000-0000-4000-8000-000000000001', gen_random_uuid(), 100, 'invoice',
  '50000000-0000-4000-8000-000000000010', '50000000-0000-4000-8000-000000000010', null, null, '{}') ->> 'replayed')::boolean, true, 'the same source never earns twice');
select is((public.engagement_add_multiplier(:'org_a', 'c0000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000011', 20000, 'mult-1') ->> 'maxBp')::int,
  20000, 'a campaign multiplier is recorded');
select throws_ok($$ select public.engagement_earn_points('$$ || :'org_a' || $$', 'c0000000-0000-4000-8000-000000000001', gen_random_uuid(), 10, 'invoice', '50000000-0000-4000-8000-000000000011', '50000000-0000-4000-8000-000000000011', null, null, '{}', null) $$,
  'P0001', 'CONFLICT: the invoice multiplier changed', 'an earn computed without the new multiplier is refused');
select public.engagement_earn_points(:'org_a', 'c0000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000002', 60, 'reward',
  '80000000-0000-4000-8000-000000000001', null, '30000000-0000-4000-8000-000000000001', now() - interval '1 day', '{}');
select tests.clear_auth();
select is((select tier_key from public.loyalty_accounts where customer_id = 'c0000000-0000-4000-8000-000000000001'), 'gold', 'the tier follows lifetime points');
select is((select count(*) from public.outbox_events where name = 'LoyaltyTierChanged'), 2::bigint, 'each tier move is an event');
select tests.authenticate_as(:'cashier'::uuid);
select is((public.engagement_redeem_points(:'org_a', 'c0000000-0000-4000-8000-000000000001', gen_random_uuid(), 30, null, 'pos', 'redeem-key-0001') -> 'value' ->> 'amount'),
  '750', 'a cashier redeems at the program rate');
select is((public.engagement_redeem_points(:'org_a', 'c0000000-0000-4000-8000-000000000001', gen_random_uuid(), 30, null, 'pos', 'redeem-key-0001') ->> 'replayed')::boolean,
  true, 'the same idempotency key returns the first redemption');
select throws_ok($$ select public.engagement_redeem_points('$$ || :'org_a' || $$', 'c0000000-0000-4000-8000-000000000001', gen_random_uuid(), 1000, null, null, null) $$,
  'P0001', 'POINTS_INSUFFICIENT: balance 130', 'insufficient points are refused under the row lock');
select throws_ok($$ select public.engagement_redeem_points('$$ || :'org_a' || $$', 'c0000000-0000-4000-8000-000000000001', gen_random_uuid(), 5, null, null, null) $$,
  'P0001', 'POINTS_BELOW_MINIMUM: 10', 'redemptions below the minimum are refused');
select tests.clear_auth();
select tests.authenticate_as(:'viewer'::uuid);
select throws_ok($$ select public.engagement_redeem_points('$$ || :'org_a' || $$', 'c0000000-0000-4000-8000-000000000001', gen_random_uuid(), 10, null, null, null) $$,
  '42501', 'FORBIDDEN: voucher.redeem', 'a viewer cannot redeem');
select tests.clear_auth();
select tests.authenticate_as(:'shopper'::uuid);
select is((public.engagement_redeem_points(:'org_a', 'c0000000-0000-4000-8000-000000000001', gen_random_uuid(), 10, null, 'checkout', null) -> 'entries' -> 0 ->> 'balance_after')::int,
  120, 'the customer redeems their own points at checkout');
select is((select count(*) from public.points_ledger), 4::bigint, 'the customer reads their own ledger');
select tests.clear_auth();
select pg_temp.as_service();
select is(jsonb_array_length(public.engagement_expire_points(now())), 1, 'the lot past its expiry expires');
select tests.clear_auth();
select is((select remaining from public.points_lots where id = '90000000-0000-4000-8000-000000000002'), 0::bigint, 'the expired lot is empty');
select is((select balance from public.loyalty_accounts where customer_id = 'c0000000-0000-4000-8000-000000000001'), 100::bigint,
  'redemptions spent the soonest-expiring lot first, so only what remained of it expired');
select ok((select bool_and(balance_after = running) from (
    select balance_after, sum(delta) over (partition by customer_id order by seq) as running from public.points_ledger) s),
  'every ledger row''s balance_after is the running sum');
select throws_ok($$ update public.points_ledger set delta = 1 $$, '42501', null, 'the ledger is immutable (update)');
select throws_ok($$ delete from public.points_ledger $$, '42501', null, 'the ledger is immutable (delete)');
select pg_temp.as_service();
select is(jsonb_array_length(public.engagement_reverse_invoice_points(:'org_a', '50000000-0000-4000-8000-000000000010', 'reverse_full')), 1,
  'voiding the invoice reverses its points');
select is(jsonb_array_length(public.engagement_reverse_invoice_points(:'org_a', '50000000-0000-4000-8000-000000000010', 'reverse_full')), 0,
  'a second reversal finds nothing left');
select tests.clear_auth();
select is((select balance from public.loyalty_accounts where customer_id = 'c0000000-0000-4000-8000-000000000001'), 0::bigint, 'the balance follows the reversal');

-- -----------------------------------------------------------------------------
-- Referrals
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'shopper'::uuid);
select is((public.engagement_create_referral_code(:'org_a', 'c0000000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-000000000001', 'K7QW2MZP') ->> 'code'),
  'K7QW2MZP', 'a customer creates their referral code');
select throws_ok($$ select public.engagement_create_referral_code('$$ || :'org_a' || $$', 'c0000000-0000-4000-8000-000000000002', gen_random_uuid(), 'ABCDEFGH') $$,
  '42501', 'FORBIDDEN: loyalty.manage', 'nobody creates a code for another customer');
select throws_ok($$ select public.engagement_apply_referral('{}') $$, '42501', null, 'referrals are applied server-side after the fraud rules');
select tests.clear_auth();
select pg_temp.as_service();
select is((public.engagement_apply_referral(jsonb_build_object('id', '82000000-0000-4000-8000-000000000001', 'organizationId', :'org_a',
  'codeId', '81000000-0000-4000-8000-000000000001', 'referrerCustomerId', 'c0000000-0000-4000-8000-000000000001',
  'referredCustomerId', 'c0000000-0000-4000-8000-000000000002', 'status', 'pending', 'fraudFlags', '[]'::jsonb)) ->> 'status'), 'pending', 'a referral is recorded');
select throws_ok($$ select public.engagement_apply_referral(jsonb_build_object('id', gen_random_uuid(), 'organizationId', '$$ || :'org_a' || $$',
  'codeId', '81000000-0000-4000-8000-000000000001', 'referrerCustomerId', 'c0000000-0000-4000-8000-000000000001',
  'referredCustomerId', 'c0000000-0000-4000-8000-000000000002', 'status', 'pending', 'fraudFlags', '[]'::jsonb)) $$,
  'P0001', 'REFERRAL_ALREADY_REFERRED', 'a customer is referred once');
select is((public.engagement_qualify_referral('82000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000020') ->> 'status'), 'qualified',
  'the first qualifying invoice qualifies it');
select is((public.engagement_mark_referral_rewarded('82000000-0000-4000-8000-000000000001') ->> 'status'), 'rewarded', 'and rewards mark it rewarded');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'ReferralCompleted'), 1::bigint, 'ReferralCompleted lets rewards grant both people');

-- -----------------------------------------------------------------------------
-- CustomerMerged fold (ADR-0075)
-- -----------------------------------------------------------------------------
select pg_temp.as_service();
select public.engagement_earn_points(:'org_a', 'c0000000-0000-4000-8000-000000000003', gen_random_uuid(), 40, 'reward', '80000000-0000-4000-8000-000000000003', null, null, null, '{}');
select public.engagement_earn_points(:'org_a', 'c0000000-0000-4000-8000-000000000004', gen_random_uuid(), 25, 'reward', '80000000-0000-4000-8000-000000000004', null, null, null, '{}');
select is((public.engagement_fold_customers(:'org_a', 'c0000000-0000-4000-8000-000000000003', array['c0000000-0000-4000-8000-000000000004']::uuid[]) ->> 'accountsFolded')::int,
  1, 'the merged customer''s account folds into the survivor');
select is((public.engagement_fold_customers(:'org_a', 'c0000000-0000-4000-8000-000000000003', array['c0000000-0000-4000-8000-000000000004']::uuid[]) ->> 'accountsFolded')::int,
  0, 'folding again moves nothing');
select tests.clear_auth();
select is((select balance from public.loyalty_accounts where customer_id = 'c0000000-0000-4000-8000-000000000003'), 65::bigint, 'balances add up');
select is((select count(*) from public.points_ledger where kind = 'transfer'), 2::bigint, 'the ledger records the transfer on both sides');
select is((select count(*) from public.draw_entries where customer_id = 'c0000000-0000-4000-8000-000000000004'), 0::bigint, 'entries follow the survivor');

-- -----------------------------------------------------------------------------
-- Tenant isolation: owner B never reads or writes A's rows (every table)
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*) from public.prizes where organization_id = :'org_a'::uuid), 0::bigint, 'B reads no A prizes');
select is((select count(*) from public.draws where organization_id = :'org_a'::uuid), 0::bigint, 'B reads no A draws');
select is((select count(*) from public.draw_tiers where organization_id = :'org_a'::uuid), 0::bigint, 'B reads no A tiers');
select is((select count(*) from public.draw_entries where organization_id = :'org_a'::uuid), 0::bigint, 'B reads no A entries');
select is((select count(*) from public.draw_results where organization_id = :'org_a'::uuid), 0::bigint, 'B reads no A results');
select is((select count(*) from public.winners where organization_id = :'org_a'::uuid), 0::bigint, 'B reads no A winners');
select is((select count(*) from public.free_entries where organization_id = :'org_a'::uuid), 0::bigint, 'B reads no A free entries');
select is((select count(*) from public.instant_win_configs where organization_id = :'org_a'::uuid), 0::bigint, 'B reads no A games');
select is((select count(*) from public.loyalty_programs where organization_id = :'org_a'::uuid), 0::bigint, 'B reads no A program');
select is((select count(*) from public.loyalty_accounts where organization_id = :'org_a'::uuid), 0::bigint, 'B reads no A accounts');
select is((select count(*) from public.points_ledger where organization_id = :'org_a'::uuid), 0::bigint, 'B reads no A ledger');
select is((select count(*) from public.points_lots where organization_id = :'org_a'::uuid), 0::bigint, 'B reads no A lots');
select is((select count(*) from public.loyalty_multipliers where organization_id = :'org_a'::uuid), 0::bigint, 'B reads no A multipliers');
select is((select count(*) from public.referral_codes where organization_id = :'org_a'::uuid), 0::bigint, 'B reads no A codes');
select is((select count(*) from public.referrals where organization_id = :'org_a'::uuid), 0::bigint, 'B reads no A referrals');
update public.prizes set name = 'hacked' where id = 'a0000000-0000-4000-8000-000000000001';
select throws_ok($$ insert into public.draw_entries (organization_id, campaign_id, customer_id, source, source_ref)
  values ('$$ || :'org_a' || $$', gen_random_uuid(), 'c0000000-0000-4000-8000-000000000001', 'reward', 'forged') $$, '42501', null, 'B cannot insert entries');
select throws_ok($$ update public.winners set status = 'delivered' $$, '42501', null, 'B cannot update winners');
select throws_ok($$ insert into public.points_ledger (organization_id, customer_id, delta, balance_after, kind, source_type)
  values ('$$ || :'org_a' || $$', 'c0000000-0000-4000-8000-000000000001', 1000, 1000, 'adjust', 'forged') $$, '42501', null, 'B cannot forge ledger rows');
select throws_ok($$ insert into public.loyalty_accounts (organization_id, customer_id, balance) values ('$$ || :'org_a' || $$', 'c0000000-0000-4000-8000-000000000002', 1000) $$,
  '42501', null, 'B cannot open accounts');
select throws_ok($$ insert into public.referrals (id, organization_id, code_id, referrer_customer_id, referred_customer_id)
  values (gen_random_uuid(), '$$ || :'org_a' || $$', '81000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003') $$,
  '42501', null, 'B cannot insert referrals');
select throws_ok($$ select public.engagement_configure_loyalty('$$ || :'org_a' || $$', '{}', 1) $$, '42501', 'FORBIDDEN: loyalty.manage', 'B cannot change A''s program');
select throws_ok($$ select public.engagement_redeem_points('$$ || :'org_a' || $$', 'c0000000-0000-4000-8000-000000000001', gen_random_uuid(), 10, null, null, null) $$,
  '42501', 'FORBIDDEN: voucher.redeem', 'B cannot redeem A''s customers'' points');
select tests.clear_auth();
select isnt((select name from public.prizes where id = 'a0000000-0000-4000-8000-000000000001'), 'hacked', 'B''s cross-tenant update is a no-op');

-- -----------------------------------------------------------------------------
-- Grant matrix
-- -----------------------------------------------------------------------------
select ok(not has_table_privilege('anon', 'public.draws', 'select'), 'anon has no select on draws');
select ok(not has_table_privilege('anon', 'public.points_ledger', 'select'), 'anon has no select on the ledger');
select ok(not has_table_privilege('authenticated', 'public.draw_secrets', 'select'), 'authenticated has no select on draw_secrets');
select ok(not has_table_privilege('authenticated', 'public.points_ledger', 'insert'), 'authenticated cannot insert ledger rows');
select ok(has_column_privilege('anon', 'public.draw_proofs', 'proof', 'select')
          and not has_column_privilege('anon', 'public.draw_proofs', 'created_by', 'select')
          and not has_column_privilege('authenticated', 'public.draw_proofs', 'updated_by', 'select'),
  'anyone reads draw proofs, never their audit user columns');
select ok(has_table_privilege('anon', 'public.public_winners', 'select'), 'anon reads the winners wall');
select ok(has_function_privilege('anon', 'public.engagement_draw_public(uuid)', 'execute'), 'anon calls the public draw page');
select ok(not has_function_privilege('anon', 'public.engagement_my_entries(integer, timestamptz, uuid)', 'execute'), 'anon has no customer functions');
select ok(not has_function_privilege('anon', 'public.engagement_redeem_points(uuid, uuid, uuid, integer, uuid, text, text, text)', 'execute'), 'anon cannot redeem');
select ok(not has_function_privilege('authenticated', 'public.engagement_run_draw(uuid, text, text, jsonb, jsonb, text)', 'execute'), 'only the server stores runs');
select ok(not has_function_privilege('authenticated', 'public.engagement_draw_secret(uuid)', 'execute'), 'only the server reads seeds');
select ok(not has_function_privilege('authenticated', 'public.engagement_schedule_draw(uuid, text, text, integer)', 'execute'), 'only the server stores seeds');
select ok(not has_function_privilege('authenticated', 'public.engagement_earn_points(uuid, uuid, uuid, integer, text, text, uuid, uuid, timestamptz, jsonb, integer, text)', 'execute'),
  'only the worker credits points');
select ok(not has_function_privilege('authenticated', 'public.engagement_fold_customers(uuid, uuid, uuid[], text)', 'execute'), 'only the worker folds merges');
select ok(not has_function_privilege('authenticated', 'public.engagement_expire_points(timestamptz, integer)', 'execute'), 'only the scheduler expires points');
select ok(has_function_privilege('authenticated', 'public.engagement_commit_draw(uuid, uuid[], text, integer, text)', 'execute'), 'members commit draws');
select ok(has_function_privilege('authenticated', 'public.engagement_claim_prize(uuid, jsonb, integer, text)', 'execute'), 'customers claim prizes');
select ok(has_function_privilege('service_role', 'public.engagement_play_instant_win(uuid, integer, integer, integer, integer, text, uuid, text)', 'execute'),
  'the server records plays');
select ok(not has_function_privilege('authenticated', 'app.engagement_ledger(uuid, uuid, uuid, bigint, text, text, text, uuid, uuid, uuid, timestamptz, jsonb)', 'execute'),
  'internal helpers are not callable');
select ok(has_function_privilege('authenticated', 'app.engagement_is_own_customer(uuid)', 'execute'), 'RLS predicates are callable by the policies'' role');

-- The full matrix, by role: a function or table missing from these lists fails.
select set_eq(
  $$ select p.proname::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname like 'engagement\_%' and has_function_privilege('anon', p.oid, 'execute') $$,
  array['engagement_draw_public'],
  'anon executes exactly the public draw page');
select set_eq(
  $$ select p.proname::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname like 'engagement\_%' and has_function_privilege('authenticated', p.oid, 'execute') $$,
  array['engagement_save_draw', 'engagement_commit_candidates', 'engagement_commit_draw', 'engagement_start_draw',
        'engagement_cancel_draw', 'engagement_adjust_prize_stock', 'engagement_verify_winner', 'engagement_claim_prize',
        'engagement_start_fulfilment', 'engagement_mark_delivered', 'engagement_forfeit_winner',
        'engagement_set_winner_publicity', 'engagement_configure_instant_win', 'engagement_configure_loyalty',
        'engagement_redeem_points', 'engagement_evaluate_tier', 'engagement_create_referral_code',
        'engagement_my_entries', 'engagement_my_plays', 'engagement_my_winnings', 'engagement_my_loyalty'],
  'authenticated executes exactly the member and customer functions');
select is_empty(
  $$ select p.proname::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname like 'engagement\_%' and not has_function_privilege('service_role', p.oid, 'execute') $$,
  'the server executes every engagement function');
select set_eq(
  $$ select p.proname::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'app' and p.proname like 'engagement\_%' and has_function_privilege('authenticated', p.oid, 'execute') $$,
  array['engagement_is_own_customer', 'engagement_is_customer_of', 'engagement_mask_name', 'engagement_mask_phone'],
  'authenticated executes only the RLS predicates and the masks among the helpers');
select set_eq(
  $$ select p.proname::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'app' and p.proname like 'engagement\_%' and has_function_privilege('anon', p.oid, 'execute') $$,
  array['engagement_mask_name', 'engagement_mask_phone'],
  'anon executes only the two pure masks among the helpers (the winners wall view calls them)');
select set_eq(
  $$ select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = any (array['prizes', 'draws', 'draw_tiers', 'draw_entries', 'draw_secrets', 'draw_results',
          'draw_proofs', 'winners', 'free_entries', 'instant_win_configs', 'instant_win_plays', 'loyalty_programs',
          'loyalty_accounts', 'points_ledger', 'points_lots', 'loyalty_multipliers', 'referral_codes', 'referrals',
          'public_winners'])
        and (has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger')
             or has_any_column_privilege('anon', c.oid, 'select,insert,update,references')) $$,
  array['draw_proofs', 'public_winners'],
  'anon reaches only the proofs and the winners wall');
select set_eq(
  $$ select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = any (array['prizes', 'draws', 'draw_tiers', 'draw_entries', 'draw_secrets', 'draw_results',
          'draw_proofs', 'winners', 'free_entries', 'instant_win_configs', 'instant_win_plays', 'loyalty_programs',
          'loyalty_accounts', 'points_ledger', 'points_lots', 'loyalty_multipliers', 'referral_codes', 'referrals',
          'public_winners'])
        and (has_table_privilege('authenticated', c.oid, 'insert,update,delete,truncate,references,trigger')
             or has_any_column_privilege('authenticated', c.oid, 'insert,update,references')) $$,
  array['prizes'],
  'authenticated writes no engagement table but the prize catalog (RLS: gift.manage)');
select set_eq(
  $$ select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = any (array['prizes', 'draws', 'draw_tiers', 'draw_entries', 'draw_secrets', 'draw_results',
          'draw_proofs', 'winners', 'free_entries', 'instant_win_configs', 'instant_win_plays', 'loyalty_programs',
          'loyalty_accounts', 'points_ledger', 'points_lots', 'loyalty_multipliers', 'referral_codes', 'referrals',
          'public_winners'])
        and not has_any_column_privilege('authenticated', c.oid, 'select') $$,
  array['draw_secrets'],
  'members and customers may select every engagement table but draw_secrets (RLS decides the rows)');
select ok(not has_sequence_privilege('anon', pg_get_serial_sequence('public.points_ledger', 'seq'), 'usage,select,update')
          and not has_sequence_privilege('authenticated', pg_get_serial_sequence('public.points_ledger', 'seq'), 'usage,select,update'),
  'the ledger sequence is not reachable by the API roles');

select * from finish();
rollback;
