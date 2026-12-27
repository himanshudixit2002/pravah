-- pgTAP: reviews. Anonymous callers read only published reviews of public subjects, masked, through the
-- security definer functions (never a review table) plus the public rating aggregates; a member of A never
-- reads or writes B's reviews, replies or votes; one live review per reviewer and subject; members cannot
-- review their own business; the verified badge needs the reviewer's own recent invoice; edits keep history
-- inside the 30-day window; replies are versioned and need review.reply; votes keep helpful_count exact
-- without touching the content version; moderation and merges are worker-only and idempotent; the
-- aggregate trigger keeps count, average (half-up, two decimals) and histogram equal to the visible
-- reviews; execute grants match the matrix.
begin;
select plan(182);

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------
select has_table('public', 'reviews', 'reviews table exists');
select has_table('public', 'review_replies', 'review_replies table exists');
select has_table('public', 'review_votes', 'review_votes table exists');
select has_table('public', 'rating_aggregates', 'rating_aggregates table exists');
select has_function('public', 'reviews_post', 'reviews_post exists');
select has_function('public', 'reviews_edit', 'reviews_edit exists');
select has_function('public', 'reviews_delete_own', 'reviews_delete_own exists');
select has_function('public', 'reviews_reply', 'reviews_reply exists');
select has_function('public', 'reviews_vote', 'reviews_vote exists');
select has_function('public', 'reviews_apply_moderation', 'reviews_apply_moderation exists');
select has_function('public', 'reviews_fold_merged_customers', 'reviews_fold_merged_customers exists');
select has_function('public', 'reviews_list_public', 'reviews_list_public exists');
select has_function('public', 'reviews_get_public', 'reviews_get_public exists');
select has_function('public', 'reviews_list_mine', 'reviews_list_mine exists');
select has_function('public', 'reviews_list_for_organization', 'reviews_list_for_organization exists');
select has_function('app', 'reviews_refresh_aggregate', 'aggregate trigger function exists');
select has_trigger('public', 'reviews', 'reviews_refresh_aggregate_on_insert', 'aggregate trigger fires on insert');
select hasnt_trigger('public', 'reviews', 'reviews_bump_version', 'the version is the content version, not bumped by votes');

-- -----------------------------------------------------------------------------
-- Masking parity with maskAuthorName (author-name.test.ts uses the same cases)
-- -----------------------------------------------------------------------------
select is(app.reviews_mask_name('Priya Mehta'), 'Priya M.', 'mask: first name and last initial');
select is(app.reviews_mask_name('Priya'), 'Priya', 'mask: a single name stays');
select is(app.reviews_mask_name('priya mehta'), 'Priya M.', 'mask: ASCII letters are capitalised');
select is(app.reviews_mask_name('Priya Ravi Sharma'), 'Priya S.', 'mask: middle names are dropped');
select is(app.reviews_mask_name('  Priya   Mehta  '), 'Priya M.', 'mask: extra spaces are ignored');
select is(app.reviews_mask_name(E'Ravi\tKumar'), 'Ravi K.', 'mask: tabs separate words');
select is(app.reviews_mask_name('प्रिया मेहता'), 'प्रिया म.', 'mask: Devanagari keeps its first character');
select is(app.reviews_mask_name('Élodie dubois'), 'Élodie D.', 'mask: only ASCII initials are capitalised');
select is(app.reviews_mask_name('élodie émile'), 'élodie é.', 'mask: non-ASCII letters keep their case');
select is(app.reviews_mask_name('   '), null, 'mask: blank is unknown');
select is(app.reviews_mask_name(null), null, 'mask: null is unknown');

-- -----------------------------------------------------------------------------
-- Fixtures (ids captured into psql variables so they survive role switches)
-- -----------------------------------------------------------------------------
select tests.two_tenants('rev') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.create_user('rev-priya@example.com') as priya \gset
select tests.create_user('rev-rahul@example.com') as rahul \gset
select tests.create_user('rev-anil@example.com') as anil \gset
select tests.create_user('rev-sana@example.com') as sana \gset
select tests.create_user('rev-viewer@example.com') as viewer \gset
select tests.create_user('rev-marketer@example.com') as marketer \gset
update public.user_profiles set display_name = 'Priya Mehta' where id = :'priya'::uuid;
update public.user_profiles set display_name = 'Rahul Sharma' where id = :'rahul'::uuid;
update public.user_profiles set display_name = 'Anil' where id = :'anil'::uuid;
update public.user_profiles set display_name = 'Sana Shaikh' where id = :'sana'::uuid;
select tests.add_member(:'org_a'::uuid, :'viewer'::uuid, 'viewer');
select tests.add_member(:'org_a'::uuid, :'marketer'::uuid, 'marketing');
\set prod_a 'a1000000-0000-4000-8000-000000000001'
\set prod_draft 'a1000000-0000-4000-8000-000000000002'
\set prod_b 'b1000000-0000-4000-8000-000000000001'
insert into public.products (id, organization_id, name, slug, status) values
  (:'prod_a', :'org_a', 'Masala Chai', 'masala-chai', 'active'),
  (:'prod_draft', :'org_a', 'Secret Blend', 'secret-blend', 'draft'),
  (:'prod_b', :'org_b', 'Filter Coffee', 'filter-coffee', 'active');
\set cust_priya 'c1000000-0000-4000-8000-000000000001'
\set cust_loser 'c1000000-0000-4000-8000-000000000002'
\set cust_b 'c1000000-0000-4000-8000-000000000003'
insert into public.customers (id, organization_id, display_name, user_id, linked_at, source) values
  (:'cust_priya', :'org_a', 'Priya M', :'priya', now(), 'link'),
  (:'cust_loser', :'org_a', 'P. Mehta', null, null, 'manual'),
  (:'cust_b', :'org_b', 'Priya at B', :'priya', now(), 'link');
insert into public.files (owner_user_id, bucket, path, content_type, size_bytes, visibility, purpose, status, owner_type, owner_id)
values (:'priya', 'public-media', 'users/' || :'priya' || '/avatar/rev1.jpg', 'image/jpeg', 300, 'public', 'avatar', 'ready', 'user', :'priya')
returning id as photo_priya \gset
insert into public.files (owner_user_id, bucket, path, content_type, size_bytes, visibility, purpose, status, owner_type, owner_id)
values (:'rahul', 'public-media', 'users/' || :'rahul' || '/avatar/rev2.jpg', 'image/jpeg', 300, 'public', 'avatar', 'ready', 'user', :'rahul')
returning id as photo_rahul \gset
insert into public.files (owner_user_id, bucket, path, content_type, size_bytes, visibility, purpose, status, owner_type, owner_id)
values (:'priya', 'public-media', 'users/' || :'priya' || '/avatar/rev3.jpg', 'image/jpeg', 300, 'public', 'avatar', 'pending', 'user', :'priya')
returning id as photo_pending \gset
-- The event worker calls with the service role and no session of its own.
create or replace function pg_temp.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'service_role', true);
  execute 'set local role service_role';
end $$;

-- -----------------------------------------------------------------------------
-- Posting
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'priya'::uuid);
select (public.reviews_post('d1000000-0000-4000-8000-000000000001', 'business', :'org_a'::uuid, 4, '  Great chai  ', null,
  array[:'photo_priya'::uuid], null, 'corr-post') ->> 'id') as rev_priya \gset
select is(:'rev_priya'::uuid, 'd1000000-0000-4000-8000-000000000001'::uuid, 'post returns the review with the given id');
select throws_like(
  $$ select public.reviews_post(null, 'business', '$$ || :'org_a' || $$', 5, null, null, '{}', null) $$,
  'REVIEW_ALREADY_EXISTS%', 'a second live review of the same subject is refused');
select throws_like(
  $$ select public.reviews_post(null, 'product', '$$ || :'prod_draft' || $$', 5, null, null, '{}', null) $$,
  'REVIEW_SUBJECT_NOT_FOUND%', 'draft products take no reviews');
select throws_like(
  $$ select public.reviews_post(null, 'product', gen_random_uuid(), 5, null, null, '{}', null) $$,
  'REVIEW_SUBJECT_NOT_FOUND%', 'unknown subjects take no reviews');
select throws_like(
  $$ select public.reviews_post(null, 'product', '$$ || :'prod_a' || $$', 6, null, null, '{}', null) $$,
  'VALIDATION_FAILED%', 'ratings outside 1-5 are refused');
select throws_like(
  $$ select public.reviews_post(null, 'product', '$$ || :'prod_a' || $$', 3, repeat('x', 121), null, '{}', null) $$,
  'VALIDATION_FAILED: title%', 'titles are at most 120 characters');
select throws_like(
  $$ select public.reviews_post(null, 'product', '$$ || :'prod_a' || $$', 3, null, E'ring \x07 ring', '{}', null) $$,
  'VALIDATION_FAILED: body%', 'control characters are refused');
select throws_like(
  $$ select public.reviews_post(null, 'product', '$$ || :'prod_a' || $$', 3, null, null, array['$$ || :'photo_rahul' || $$'::uuid], null) $$,
  'REVIEW_PHOTOS_NOT_USABLE%', 'someone else''s photo is refused');
select throws_like(
  $$ select public.reviews_post(null, 'product', '$$ || :'prod_a' || $$', 3, null, null, array['$$ || :'photo_pending' || $$'::uuid], null) $$,
  'REVIEW_PHOTOS_NOT_USABLE%', 'an unfinished upload is refused');
select throws_like(
  $$ select public.reviews_post(null, 'product', '$$ || :'prod_a' || $$', 3, null, null, array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()], null) $$,
  'VALIDATION_FAILED: at most 5 photos', 'at most five photos');
select tests.clear_auth();
select is((select title from public.reviews where id = :'rev_priya'::uuid), 'Great chai', 'text is trimmed');
select is((select customer_id from public.reviews where id = :'rev_priya'::uuid), :'cust_priya'::uuid, 'the reviewer''s linked customer record is attached');
select is((select verified_purchase from public.reviews where id = :'rev_priya'::uuid), false, 'no invoice, no badge');
select is((select created_at = date_trunc('milliseconds', created_at) from public.reviews where id = :'rev_priya'::uuid), true, 'created_at is stored at millisecond precision');
select is((select count(*) from public.outbox_events where name = 'ReviewPosted' and payload ->> 'reviewId' = :'rev_priya'), 1::bigint, 'ReviewPosted is appended');
select is((select correlation_id from public.outbox_events where name = 'ReviewPosted' and payload ->> 'reviewId' = :'rev_priya'), 'corr-post', 'the event carries the correlation id');
select is((select payload ->> 'customerId' from public.outbox_events where name = 'ReviewPosted' and payload ->> 'reviewId' = :'rev_priya'), :'cust_priya', 'the event names the customer');

-- Members of a business cannot review it or its products.
select tests.authenticate_as(:'owner_a'::uuid);
select throws_like(
  $$ select public.reviews_post(null, 'business', '$$ || :'org_a' || $$', 5, null, null, '{}', null) $$,
  'REVIEW_SELF_REVIEW%', 'an owner cannot review their own business');
select tests.clear_auth();
select tests.authenticate_as(:'viewer'::uuid);
select throws_like(
  $$ select public.reviews_post(null, 'product', '$$ || :'prod_a' || $$', 5, null, null, '{}', null) $$,
  'REVIEW_SELF_REVIEW%', 'any member cannot review the business''s products');
-- ...but may review other businesses.
select lives_ok(
  $$ select public.reviews_post(null, 'business', '$$ || :'org_b' || $$', 3, null, null, '{}', null) $$,
  'a member of A may review business B');
select tests.clear_auth();

-- More reviews of A (distinct times so every sort is observable)
select tests.authenticate_as(:'rahul'::uuid);
select (public.reviews_post('d1000000-0000-4000-8000-000000000002', 'business', :'org_a'::uuid, 1, 'Slow', null, '{}', null) ->> 'id') as rev_rahul \gset
select (public.reviews_post('d1000000-0000-4000-8000-000000000005', 'product', :'prod_a'::uuid, 5, 'Best chai', null, '{}', null) ->> 'id') as rev_rahul_product \gset
select tests.clear_auth();
select tests.authenticate_as(:'anil'::uuid);
select (public.reviews_post('d1000000-0000-4000-8000-000000000003', 'business', :'org_a'::uuid, 1, null, null, '{}', null) ->> 'id') as rev_anil \gset
select tests.clear_auth();
select tests.authenticate_as(:'sana'::uuid);
select (public.reviews_post('d1000000-0000-4000-8000-000000000004', 'business', :'org_a'::uuid, 2, null, null, '{}', null) ->> 'id') as rev_sana \gset
select tests.clear_auth();
update public.reviews set created_at = date_trunc('milliseconds', now()) - interval '4 minutes' where id = :'rev_priya'::uuid;
update public.reviews set created_at = date_trunc('milliseconds', now()) - interval '3 minutes' where id = :'rev_rahul'::uuid;
update public.reviews set created_at = date_trunc('milliseconds', now()) - interval '2 minutes' where id = :'rev_anil'::uuid;
update public.reviews set created_at = date_trunc('milliseconds', now()) - interval '1 minute' where id = :'rev_sana'::uuid;

-- -----------------------------------------------------------------------------
-- Aggregate trigger math
-- -----------------------------------------------------------------------------
select is((select review_count from public.rating_aggregates where subject_type = 'business' and subject_id = :'org_a'::uuid), 4, 'aggregate counts the visible reviews');
select is((select average from public.rating_aggregates where subject_type = 'business' and subject_id = :'org_a'::uuid), 2.00::numeric(3,2), 'average of 4, 1, 1, 2 is 2.00');
select is((select histogram from public.rating_aggregates where subject_type = 'business' and subject_id = :'org_a'::uuid),
  '{"1": 2, "2": 1, "3": 0, "4": 1, "5": 0}'::jsonb, 'histogram per star');
select is((select (histogram ->> '1')::int + (histogram ->> '2')::int + (histogram ->> '3')::int + (histogram ->> '4')::int + (histogram ->> '5')::int
  from public.rating_aggregates where subject_type = 'business' and subject_id = :'org_a'::uuid), 4, 'the histogram sums to the count');
select is((select organization_id from public.rating_aggregates where subject_type = 'product' and subject_id = :'prod_a'::uuid), :'org_a'::uuid, 'product aggregates belong to the product''s business');
select is((select count(*) from public.outbox_events where name = 'RatingAggregateChanged' and payload ->> 'subjectId' = :'org_a'), 4::bigint, 'each visible review appended RatingAggregateChanged');
select is((select payload -> 'average' from public.outbox_events where name = 'RatingAggregateChanged' and payload ->> 'subjectId' = :'org_a' and payload ->> 'count' = '4'),
  '2.00'::jsonb, 'the event carries the new average');
-- half-up rounding: seven ones and a two average 1.125, stored as 1.13
insert into public.reviews (organization_id, subject_type, subject_id, user_id, rating)
select :'org_b'::uuid, 'product', :'prod_b'::uuid, tests.create_user('rev-round-' || g || '@example.com'), case when g = 8 then 2 else 1 end
  from generate_series(1, 8) g;
select is((select average from public.rating_aggregates where subject_type = 'product' and subject_id = :'prod_b'::uuid), 1.13::numeric(3,2), 'averages round half up to two decimals');

-- -----------------------------------------------------------------------------
-- Public read path (anon)
-- -----------------------------------------------------------------------------
select tests.authenticate_as_anon();
select throws_ok($$ select count(*) from public.reviews $$, '42501', null, 'anon cannot select reviews');
select throws_ok($$ select count(*) from public.review_replies $$, '42501', null, 'anon cannot select replies');
select throws_ok($$ select count(*) from public.review_votes $$, '42501', null, 'anon cannot select votes');
select is((select review_count from public.rating_aggregates where subject_type = 'business' and subject_id = :'org_a'::uuid), 4, 'anon reads the public aggregates');
select is((select count(*) from public.reviews_list_public('business', :'org_a'::uuid)), 4::bigint, 'anon lists the published reviews');
select is((select array_agg(x ->> 'author_name' order by ord) from public.reviews_list_public('business', :'org_a'::uuid) with ordinality t(x, ord)),
  array['Sana S.', 'Anil', 'Rahul S.', 'Priya M.'], 'newest first, author names masked');
select is((select bool_and(not (x ? 'user_id') and not (x ? 'customer_id') and not (x ? 'invoice_id')) from public.reviews_list_public('business', :'org_a'::uuid) x),
  true, 'no account, customer or invoice ids leave the public path');
select is((select bool_and(not (x ->> 'viewer_is_author')::boolean) from public.reviews_list_public('business', :'org_a'::uuid) x), true, 'anon is nobody''s author');
select is((public.reviews_get_public(:'rev_priya'::uuid) ->> 'author_name'), 'Priya M.', 'anon reads one published review');
select throws_ok($$ select public.reviews_post(null, 'business', '$$ || :'org_a' || $$', 5, null, null, '{}', null) $$, '42501', null, 'anon cannot post');
select throws_ok($$ select public.reviews_list_mine() $$, '42501', null, 'anon has no "my reviews"');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Sorts and keyset pages
-- -----------------------------------------------------------------------------
select is((select array_agg((x ->> 'id')::uuid order by ord) from public.reviews_list_public('business', :'org_a'::uuid, 'highest') with ordinality t(x, ord)),
  array[:'rev_priya', :'rev_sana', :'rev_anil', :'rev_rahul']::uuid[], 'highest: rating desc, then newest');
select is((select array_agg((x ->> 'id')::uuid order by ord) from public.reviews_list_public('business', :'org_a'::uuid, 'lowest') with ordinality t(x, ord)),
  array[:'rev_anil', :'rev_rahul', :'rev_sana', :'rev_priya']::uuid[], 'lowest: rating asc, then newest');
select is((select array_agg((x ->> 'id')::uuid order by ord) from public.reviews_list_public('business', :'org_a'::uuid, 'recent', null, null, null, null, 2) with ordinality t(x, ord)),
  array[:'rev_sana', :'rev_anil']::uuid[], 'a first page of two');
select is((select array_agg((x ->> 'id')::uuid order by ord) from public.reviews_list_public('business', :'org_a'::uuid, 'recent',
    (select created_at from public.reviews where id = :'rev_anil'::uuid), :'rev_anil'::uuid, null, null, 2) with ordinality t(x, ord)),
  array[:'rev_rahul', :'rev_priya']::uuid[], 'the keyset cursor continues after the last row');
select is((select array_agg((x ->> 'id')::uuid order by ord) from public.reviews_list_public('business', :'org_a'::uuid, 'lowest',
    (select created_at from public.reviews where id = :'rev_rahul'::uuid), :'rev_rahul'::uuid, 1, null, 10) with ordinality t(x, ord)),
  array[:'rev_sana', :'rev_priya']::uuid[], 'a rating cursor continues inside and after the tied rating');
select throws_like($$ select * from public.reviews_list_public('business', '$$ || :'org_a' || $$', 'highest', now(), gen_random_uuid()) $$,
  'REVIEW_CURSOR_INVALID%', 'a cursor without the key its sort needs is refused');
select throws_like($$ select * from public.reviews_list_public('business', '$$ || :'org_a' || $$', 'loudest') $$,
  'VALIDATION_FAILED%', 'unknown sorts are refused');

-- -----------------------------------------------------------------------------
-- Votes
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'priya'::uuid);
select is((public.reviews_vote(:'rev_sana'::uuid) ->> 'helpful_count')::int, 1, 'a vote counts');
select is((public.reviews_vote(:'rev_sana'::uuid, true) ->> 'helpful_count')::int, 1, 'voting again is idempotent');
select throws_like($$ select public.reviews_vote('$$ || :'rev_priya' || $$') $$, 'REVIEW_OWN_VOTE%', 'nobody votes on their own review');
select is((select count(*) from public.review_votes), 1::bigint, 'a voter sees their own vote');
select is((public.reviews_get_public(:'rev_sana'::uuid) ->> 'viewer_has_voted')::boolean, true, 'the public projection knows the viewer voted');
select tests.clear_auth();
select tests.authenticate_as(:'anil'::uuid);
select is((public.reviews_vote(:'rev_sana'::uuid) ->> 'helpful_count')::int, 2, 'a second voter counts');
select is((select count(*) from public.review_votes), 1::bigint, 'and sees only their own vote');
select is((public.reviews_vote(:'rev_sana'::uuid, false) ->> 'helpful_count')::int, 1, 'withdrawing a vote counts down');
select tests.clear_auth();
select is((select version from public.reviews where id = :'rev_sana'::uuid), 1, 'votes never bump the content version');
select is((select array_agg((x ->> 'id')::uuid order by ord) from public.reviews_list_public('business', :'org_a'::uuid, 'most_helpful', null, null, null, null, 2) with ordinality t(x, ord)),
  array[:'rev_sana', :'rev_anil']::uuid[], 'most helpful first, then newest');

-- -----------------------------------------------------------------------------
-- Editing
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'priya'::uuid);
select is((public.reviews_edit(:'rev_priya'::uuid, 1, 5, 'Great chai', 'Even better now.', array[:'photo_priya'::uuid]) ->> 'version')::int, 2, 'an edit bumps the content version');
select is((select jsonb_array_length(edit_history) from public.reviews where id = :'rev_priya'::uuid), 1, 'the previous version is kept');
select is((select edit_history -> 0 ->> 'rating' from public.reviews where id = :'rev_priya'::uuid), '4', 'history holds the old rating');
select throws_like($$ select public.reviews_edit('$$ || :'rev_priya' || $$', 1, 3, null, null, '{}') $$, 'CONFLICT%', 'a stale version is refused');
select is((public.reviews_edit(:'rev_priya'::uuid, 2, 5, 'Great chai', 'Even better now.', array[:'photo_priya'::uuid]) ->> 'version')::int, 2, 'an unchanged edit is a no-op');
select throws_like($$ select public.reviews_edit('$$ || :'rev_priya' || $$', 2, 5, null, null, array['$$ || :'photo_rahul' || $$'::uuid]) $$,
  'REVIEW_PHOTOS_NOT_USABLE%', 'an edit cannot add someone else''s photo');
select throws_like($$ select public.reviews_edit('$$ || :'rev_rahul' || $$', 1, 5, null, null, '{}') $$, 'FORBIDDEN%', 'only the author edits');
select tests.clear_auth();
select is((select average from public.rating_aggregates where subject_type = 'business' and subject_id = :'org_a'::uuid), 2.25::numeric(3,2), 'the edit moved the average (5, 1, 1, 2)');
update public.reviews set created_at = date_trunc('milliseconds', now()) - interval '31 days' where id = :'rev_rahul'::uuid;
select tests.authenticate_as(:'rahul'::uuid);
select throws_like($$ select public.reviews_edit('$$ || :'rev_rahul' || $$', 1, 2, null, null, '{}') $$, 'REVIEW_EDIT_WINDOW_CLOSED%', 'edits close 30 days after posting');
select tests.clear_auth();
update public.reviews set edit_history = (select jsonb_agg(jsonb_build_object('rating', 3)) from generate_series(1, 10)) where id = :'rev_anil'::uuid;
select tests.authenticate_as(:'anil'::uuid);
select throws_like($$ select public.reviews_edit('$$ || :'rev_anil' || $$', 1, 2, null, null, '{}') $$, 'REVIEW_EDIT_LIMIT_REACHED%', 'at most ten edits');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Replies (review.reply)
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'marketer'::uuid);
select is((public.reviews_reply(:'rev_rahul'::uuid, 'Sorry, we were short-staffed.') ->> 'version')::int, 1, 'a member with review.reply replies');
select throws_like($$ select public.reviews_reply('$$ || :'rev_rahul' || $$', 'again') $$, 'CONFLICT%', 'one reply per review');
select is((public.reviews_reply(:'rev_rahul'::uuid, 'We have hired more staff.', 1) ->> 'version')::int, 2, 'the reply is edited at its version');
select throws_like($$ select public.reviews_reply('$$ || :'rev_rahul' || $$', 'stale', 1) $$, 'CONFLICT%', 'a stale reply version is refused');
select is((select count(*) from public.review_replies), 1::bigint, 'the business reads its replies');
select tests.clear_auth();
select tests.authenticate_as(:'viewer'::uuid);
select throws_like($$ select public.reviews_reply('$$ || :'rev_anil' || $$', 'hello') $$, 'FORBIDDEN%', 'a member without review.reply cannot reply');
select is((select count(*) from public.review_replies), 0::bigint, 'and cannot read replies');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select throws_like($$ select public.reviews_reply('$$ || :'rev_anil' || $$', 'not ours') $$, 'REVIEW_NOT_FOUND%', 'another business''s review reads as missing');
select is((select count(*) from public.review_replies where review_id = :'rev_rahul'::uuid), 0::bigint, 'owner B cannot see A''s replies');
select tests.clear_auth();
select tests.authenticate_as(:'rahul'::uuid);
select is((select body from public.review_replies where review_id = :'rev_rahul'::uuid), 'We have hired more staff.', 'the review''s author reads the reply');
select tests.clear_auth();
select tests.authenticate_as_anon();
select is((public.reviews_get_public(:'rev_rahul'::uuid) -> 'reply' ->> 'body'), 'We have hired more staff.', 'the public projection carries the reply');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Tenant isolation and RLS
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*) from public.reviews where organization_id = :'org_a'::uuid), 0::bigint, 'owner B cannot read A''s reviews');
select is((select count(*) from public.reviews where organization_id = :'org_b'::uuid), 9::bigint, 'owner B reads B''s reviews');
select throws_ok($$ insert into public.reviews (organization_id, subject_type, subject_id, user_id, rating) values ('$$ || :'org_a' || $$', 'business', '$$ || :'org_a' || $$', '$$ || :'owner_b' || $$', 1) $$,
  '42501', null, 'no client inserts reviews directly');
select throws_ok($$ update public.reviews set rating = 1 where organization_id = '$$ || :'org_b' || $$' $$, '42501', null, 'no client updates reviews directly');
select throws_ok($$ delete from public.review_votes $$, '42501', null, 'no client deletes votes directly');
select throws_like($$ select * from public.reviews_list_for_organization('$$ || :'org_a' || $$') $$, 'FORBIDDEN%', 'owner B cannot list A''s reviews');
select throws_ok($$ insert into public.rating_aggregates (subject_type, subject_id, organization_id) values ('business', '$$ || :'org_b' || $$', '$$ || :'org_b' || $$') $$,
  '42501', null, 'aggregates are written only by the trigger');
select tests.clear_auth();
select tests.authenticate_as(:'marketer'::uuid);
select is((select count(*) from public.reviews), 5::bigint, 'a review.reply member reads every review of the business');
select is((select count(*) from public.reviews_list_for_organization(:'org_a'::uuid)), 5::bigint, 'the business listing returns them all');
select is((select count(*) from public.reviews_list_for_organization(:'org_a'::uuid, null, 'product')), 1::bigint, 'filtered by subject type');
select is((select x -> 'review' ->> 'user_id' from public.reviews_list_for_organization(:'org_a'::uuid) x limit 1) is not null, true, 'members see the full record');
select tests.clear_auth();
select tests.authenticate_as(:'viewer'::uuid);
select is((select count(*) from public.reviews where organization_id = :'org_a'::uuid), 0::bigint, 'members without review.reply read no review rows');
select throws_like($$ select * from public.reviews_list_for_organization('$$ || :'org_a' || $$') $$, 'FORBIDDEN%', 'nor list them');
select tests.clear_auth();
select tests.authenticate_as(:'priya'::uuid);
select is((select count(*) from public.reviews), 1::bigint, 'a customer reads only their own review rows');
select is((select count(*) from public.reviews_list_mine()), 1::bigint, '"my reviews" lists them');
select is((public.reviews_find_mine('business', :'org_a'::uuid) -> 'review' ->> 'id')::uuid, :'rev_priya'::uuid, 'find_mine returns the live review of a subject');
select is(public.reviews_find_mine('product', :'prod_a'::uuid), null, 'and null where there is none');
select is((public.reviews_subject_context('product', :'prod_a'::uuid) ->> 'organization_id')::uuid, :'org_a'::uuid, 'subject context names the business');
select is((public.reviews_subject_context('business', :'org_a'::uuid) ->> 'reviewer_is_member')::boolean, false, 'and that the customer is not a member');
select is(public.reviews_unusable_photos(array[:'photo_priya'::uuid, :'photo_rahul'::uuid]), array[:'photo_rahul'::uuid], 'photo check reports the unusable ones');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Moderation (worker)
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok($$ select public.reviews_apply_moderation('$$ || :'rev_anil' || $$', '$$ || :'org_a' || $$', 'removed', 'x', 'x') $$,
  '42501', null, 'members cannot apply moderation');
select tests.clear_auth();
select pg_temp.as_service();
select is((public.reviews_apply_moderation(:'rev_anil'::uuid, :'org_a'::uuid, 'hidden', 'abusive', 'admin-1') ->> 'status'), 'hidden', 'moderation hides a review');
select is((public.reviews_apply_moderation(:'rev_anil'::uuid, :'org_a'::uuid, 'hidden', 'abusive', 'admin-1') ->> 'version')::int, 2, 'hiding again is a no-op');
select is(public.reviews_apply_moderation(:'rev_anil'::uuid, :'org_b'::uuid, 'removed', 'x', 'admin-1'), null, 'a decision naming another organization finds nothing');
select tests.clear_auth();
select is((select review_count from public.rating_aggregates where subject_type = 'business' and subject_id = :'org_a'::uuid), 3, 'a hidden review leaves the aggregate');
select tests.authenticate_as_anon();
select is(public.reviews_get_public(:'rev_anil'::uuid), null, 'anon cannot read a hidden review');
select is((select count(*) from public.reviews_list_public('business', :'org_a'::uuid)), 3::bigint, 'nor list it');
select tests.clear_auth();
select tests.authenticate_as(:'anil'::uuid);
select is((public.reviews_get_public(:'rev_anil'::uuid) ->> 'status'), 'hidden', 'its author still sees it');
select throws_like($$ select public.reviews_vote('$$ || :'rev_anil' || $$') $$, 'REVIEW_NOT_VISIBLE%', 'visibility is checked before authorship, as checkVote does');
select tests.clear_auth();
select tests.authenticate_as(:'priya'::uuid);
select throws_like($$ select public.reviews_vote('$$ || :'rev_anil' || $$') $$, 'REVIEW_NOT_VISIBLE%', 'hidden reviews take no votes');
select tests.clear_auth();
select pg_temp.as_service();
select is((public.reviews_apply_moderation(:'rev_anil'::uuid, :'org_a'::uuid, 'approved', null, 'admin-2') ->> 'status'), 'visible', 'approval restores a hidden review');
select is((public.reviews_apply_moderation(:'rev_anil'::uuid, :'org_a'::uuid, 'removed', 'spam', 'admin-3') ->> 'removed_reason'), 'moderation', 'moderation removes a review');
select is((public.reviews_apply_moderation(:'rev_anil'::uuid, :'org_a'::uuid, 'approved', null, 'admin-4') ->> 'status'), 'removed', 'a removed review is never resurrected');
select throws_like($$ select public.reviews_apply_moderation('$$ || :'rev_anil' || $$', '$$ || :'org_a' || $$', 'deleted', null, 'x') $$,
  'VALIDATION_FAILED%', 'unknown actions are refused');
select tests.clear_auth();
select tests.authenticate_as(:'anil'::uuid);
select is((select count(*) from public.reviews_list_mine()), 1::bigint, 'a moderation removal stays in "my reviews"');
select lives_ok($$ select public.reviews_post(null, 'business', '$$ || :'org_a' || $$', 3, 'Second try', null, '{}', null) $$, 'a removal frees the slot for a new review');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Deleting one's own review
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'rahul'::uuid);
select throws_like($$ select public.reviews_delete_own('$$ || :'rev_sana' || $$') $$, 'FORBIDDEN%', 'only the author deletes');
select is((public.reviews_delete_own(:'rev_rahul'::uuid) ->> 'removed_reason'), 'author', 'the author deletes their review');
select is((public.reviews_delete_own(:'rev_rahul'::uuid) ->> 'version')::int, 2, 'deleting again is a no-op');
select is((select count(*) from public.reviews_list_mine()), 1::bigint, 'an author''s deletion leaves "my reviews" (the product review stays)');
select tests.clear_auth();
select is((select review_count from public.rating_aggregates where subject_type = 'business' and subject_id = :'org_a'::uuid), 3, 'the deletion left the aggregate (Priya, Sana, Anil''s second)');
select tests.authenticate_as(:'marketer'::uuid);
select throws_like($$ select public.reviews_reply('$$ || :'rev_rahul' || $$', 'late', 2) $$, 'REVIEW_REMOVED%', 'removed reviews take no replies');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Customer merges (worker)
-- -----------------------------------------------------------------------------
update public.reviews set customer_id = :'cust_loser'::uuid where id = :'rev_priya'::uuid;
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok($$ select public.reviews_fold_merged_customers('$$ || :'org_a' || $$', '$$ || :'cust_priya' || $$', array['$$ || :'cust_loser' || $$'::uuid]) $$,
  '42501', null, 'members cannot fold merged customers');
select tests.clear_auth();
select pg_temp.as_service();
select is(public.reviews_fold_merged_customers(:'org_a'::uuid, :'cust_priya'::uuid, array[:'cust_loser'::uuid]), 1, 'the loser''s review moves to the survivor');
select is(public.reviews_fold_merged_customers(:'org_a'::uuid, :'cust_priya'::uuid, array[:'cust_loser'::uuid]), 0, 'folding again moves nothing');
select tests.clear_auth();
select is((select customer_id from public.reviews where id = :'rev_priya'::uuid), :'cust_priya'::uuid, 'the review now points at the survivor');
select throws_ok($$ update public.reviews set customer_id = '$$ || :'cust_b' || $$' where id = '$$ || :'rev_priya' || $$' $$,
  '23503', null, 'a review can never point at another tenant''s customer');

-- -----------------------------------------------------------------------------
-- Cascades: deleting a product or a whole business takes its reviews, votes, replies and aggregates
-- (the vote-recount and aggregate triggers stay quiet while their rows go)
-- -----------------------------------------------------------------------------
select id as rev_prod_b from public.reviews where subject_id = :'prod_b'::uuid order by id limit 1 \gset
select tests.authenticate_as(:'priya'::uuid);
select is((public.reviews_vote(:'rev_prod_b'::uuid) ->> 'helpful_count')::int, 1, 'a vote on one of B''s product reviews');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select lives_ok($$ select public.reviews_reply('$$ || :'rev_prod_b' || $$', 'Thanks') $$, 'and a reply from B');
select tests.clear_auth();
select lives_ok($$ delete from public.products where id = '$$ || :'prod_b' || $$' $$, 'deleting a product with reviewed, voted and answered reviews works');
select is((select count(*) from public.reviews where subject_id = :'prod_b'::uuid), 0::bigint, 'the product''s reviews went with it');
select is((select count(*) from public.review_votes where organization_id = :'org_b'::uuid), 0::bigint, 'and their votes');
select lives_ok($$ delete from public.organizations where id = '$$ || :'org_b' || $$' $$, 'deleting a business with reviews works');
select is((select count(*) from public.reviews where organization_id = :'org_b'::uuid)
        + (select count(*) from public.rating_aggregates where organization_id = :'org_b'::uuid)
        + (select count(*) from public.review_replies where organization_id = :'org_b'::uuid), 0::bigint,
  'its reviews, replies and aggregates went with it');

-- -----------------------------------------------------------------------------
-- Execute grants
-- -----------------------------------------------------------------------------
select ok(has_function_privilege('anon', 'public.reviews_list_public(text, uuid, text, timestamptz, uuid, integer, integer, integer)', 'execute'), 'anon may list public reviews');
select ok(has_function_privilege('anon', 'public.reviews_get_public(uuid)', 'execute'), 'anon may read one public review');
select ok(not has_function_privilege('anon', 'public.reviews_post(uuid, text, uuid, integer, text, text, uuid[], uuid, text)', 'execute'), 'anon may not post');
select ok(not has_function_privilege('anon', 'public.reviews_vote(uuid, boolean)', 'execute'), 'anon may not vote');
select ok(has_function_privilege('authenticated', 'public.reviews_post(uuid, text, uuid, integer, text, text, uuid[], uuid, text)', 'execute'), 'signed-in users may post');
select ok(has_function_privilege('authenticated', 'public.reviews_reply(uuid, text, integer)', 'execute'), 'signed-in users may call reply (permission checked inside)');
select ok(not has_function_privilege('authenticated', 'public.reviews_apply_moderation(uuid, uuid, text, text, text)', 'execute'), 'users may not apply moderation');
select ok(not has_function_privilege('authenticated', 'public.reviews_fold_merged_customers(uuid, uuid, uuid[])', 'execute'), 'users may not fold merges');
select ok(has_function_privilege('service_role', 'public.reviews_apply_moderation(uuid, uuid, text, text, text)', 'execute'), 'the worker applies moderation');
select ok(not has_function_privilege('authenticated', 'app.reviews_check_invoice(uuid, uuid, uuid, uuid)', 'execute'), 'helpers are not callable by users');
select ok(not has_function_privilege('anon', 'app.reviews_author_name(uuid)', 'execute'), 'nor by anon');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'reviews\_%' and has_function_privilege('anon', p.oid, 'execute')),
  array['reviews_get_public', 'reviews_list_public'], 'anon executes only the two masked public reads');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'reviews\_%' and not has_function_privilege('authenticated', p.oid, 'execute')),
  array['reviews_apply_moderation', 'reviews_fold_merged_customers'], 'signed-in users execute everything but the worker functions');
select is(
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and (p.proname like 'reviews\_%' or p.proname like 'review\_%')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
  0::bigint, 'no reviews helper or trigger function is executable by anon or authenticated');
select ok(not has_table_privilege('anon', 'public.reviews', 'select, insert, update, delete'), 'anon holds no privilege on reviews');
select ok(not has_table_privilege('anon', 'public.review_replies', 'select, insert, update, delete'), 'anon holds no privilege on replies');
select ok(not has_table_privilege('anon', 'public.review_votes', 'select, insert, update, delete'), 'anon holds no privilege on votes');
select ok(has_table_privilege('anon', 'public.rating_aggregates', 'select'), 'anon selects the public aggregates');
select ok(not has_table_privilege('anon', 'public.rating_aggregates', 'insert, update, delete, truncate'), 'but never writes them');
select ok(not has_table_privilege('authenticated', 'public.reviews', 'insert, update, delete, truncate'), 'signed-in users only select reviews');
select ok(not has_table_privilege('authenticated', 'public.review_replies', 'insert, update, delete, truncate'), 'and replies');
select ok(not has_table_privilege('authenticated', 'public.review_votes', 'insert, update, delete, truncate'), 'and votes');

select * from finish();
rollback;
