-- pgTAP: marketplace. Anonymous visitors read only listed, public data (column grants, definer
-- functions); tenant isolation for every table; directory rebuild; storefront save; typo-tolerant
-- search; follows (uniqueness, events); announcements (guard, publish, feeds); targeted messages
-- (consent, linked account, weekly cap of two, segment cooldown, audience lookup, merge fold); live
-- offers and trending; rating aggregates; worker-only grants.
begin;
select plan(193);

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------
select has_table('public', 'storefronts', 'storefronts exists');
select has_table('public', 'business_directory', 'business_directory exists');
select has_table('public', 'public_products', 'public_products exists');
select has_table('public', 'search_documents', 'search_documents exists');
select has_table('public', 'live_offers', 'live_offers exists');
select has_table('public', 'offer_grant_events', 'offer_grant_events exists');
select has_table('public', 'winner_ticker', 'winner_ticker exists');
select has_table('public', 'business_ratings', 'business_ratings exists');
select has_table('public', 'product_ratings', 'product_ratings exists');
select has_table('public', 'follows', 'follows exists');
select has_table('public', 'announcements', 'announcements exists');
select has_table('public', 'targeted_message_log', 'targeted_message_log exists');
select has_table('public', 'recent_searches', 'recent_searches exists');
select has_function('public', 'marketplace_search', 'marketplace_search exists');
select has_function('public', 'marketplace_suggest', 'marketplace_suggest exists');
select has_function('public', 'marketplace_refresh_business', 'marketplace_refresh_business exists');
select has_function('public', 'marketplace_follow', 'marketplace_follow exists');
select has_function('public', 'marketplace_unfollow', 'marketplace_unfollow exists');
select has_function('public', 'marketplace_publish_announcement', 'marketplace_publish_announcement exists');
select has_trigger('public', 'announcements', 'announcements_guard', 'announcements has the publish guard');

-- -----------------------------------------------------------------------------
-- Pure helpers: open-now across midnight and holidays (IST), haversine, normalisation
-- -----------------------------------------------------------------------------
select ok(app.marketplace_is_open('{"mon": [{"open": "09:00", "close": "13:00"}, {"open": "16:00", "close": "21:00"}]}', '[]', 'Asia/Kolkata', '2026-10-26 04:30:00+00'),
  'open at 10:00 IST on a Monday');
select ok(not app.marketplace_is_open('{"mon": [{"open": "09:00", "close": "13:00"}, {"open": "16:00", "close": "21:00"}]}', '[]', 'Asia/Kolkata', '2026-10-26 08:30:00+00'),
  'closed at 14:00 IST between ranges');
select ok(app.marketplace_is_open('{"sat": [{"open": "18:00", "close": "02:00"}]}', '[]', 'Asia/Kolkata', '2026-10-24 20:00:00+00'),
  'an overnight range is open at 01:30 the next morning');
select ok(not app.marketplace_is_open('{"sat": [{"open": "18:00", "close": "02:00"}]}', '[]', 'Asia/Kolkata', '2026-10-24 20:30:00+00'),
  'and closes at its closing time');
select ok(not app.marketplace_is_open('{"sat": [{"open": "18:00", "close": "02:00"}]}', '["2026-10-24"]', 'Asia/Kolkata', '2026-10-24 20:00:00+00'),
  'a holiday cancels the overnight tail of its own range');
select ok(app.marketplace_is_open('{"sat": [{"open": "18:00", "close": "02:00"}]}', '["2026-10-25"]', 'Asia/Kolkata', '2026-10-24 20:00:00+00'),
  'the previous evening still runs into a holiday morning');
select ok(app.marketplace_is_open('{"tue": [{"open": "20:00", "close": "24:00"}]}', '[]', 'Asia/Kolkata', '2026-10-27 18:29:00+00'),
  '24:00 keeps the range open until midnight');
select ok(app.marketplace_distance_km(18.9398, 72.8355, 18.5204, 73.8567) between 117.1 and 117.3,
  'haversine matches the TypeScript distance (Mumbai CST to Pune)');
select is(app.marketplace_normalize('  Chai,  Point! '), 'chai point', 'normalisation drops punctuation and spaces');

-- -----------------------------------------------------------------------------
-- Fixtures (superuser = the worker): two listed tenants, one onboarding tenant
-- -----------------------------------------------------------------------------
select tests.two_tenants('mkt') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.create_user('mkt-owner-c@example.com') as owner_c \gset
select tests.create_org(:'owner_c'::uuid, 'mkt-hidden') as org_c \gset
select tests.create_user('mkt-shopper@example.com') as shopper \gset
select tests.create_user('mkt-viewer@example.com') as viewer_a \gset
select tests.add_member(:'org_a'::uuid, :'viewer_a'::uuid, 'viewer');

update public.organizations set display_name = 'Chai Point', category_keys = array['cafe', 'food_beverage'],
  story = 'Masala chai since 1998',
  contact = '{"phone": "+919876543210", "socialLinks": {"instagram": "https://instagram.com/chaipoint", "tiktok": "https://t.example"}}'
where id = :'org_a'::uuid;
update public.organizations set display_name = 'Mumbai Meds', category_keys = array['pharmacy'], story = 'Medicines and wellness'
where id = :'org_b'::uuid;
update public.organizations set display_name = 'Hidden Chai', status = 'onboarding' where id = :'org_c'::uuid;
update public.branches set latitude = 18.5196, longitude = 73.8553,
  address = '{"line1": "MG Road", "city": "Pune", "stateCode": "27"}',
  opening_hours = '{"weekly": {"mon": [{"open": "09:00", "close": "21:00"}]}, "holidays": []}'
where organization_id = :'org_a'::uuid;
update public.branches set latitude = 19.076, longitude = 72.8777, address = '{"city": "Mumbai"}'
where organization_id = :'org_b'::uuid;

select public.marketplace_refresh_business(:'org_a'::uuid, '{"priority": true, "customTheme": true}') as dir_a \gset
select public.marketplace_refresh_business(:'org_b'::uuid) as dir_b \gset
select public.marketplace_refresh_business(:'org_c'::uuid) as dir_c \gset

select is((:'dir_a'::jsonb ->> 'is_listed')::boolean, true, 'an active business is listed');
select is(:'dir_a'::jsonb ->> 'city', 'Pune', 'city comes from the primary branch');
select is((:'dir_a'::jsonb ->> 'priority_rank')::int, 1, 'priority placement follows the plan flags');
select is(:'dir_a'::jsonb -> 'social', '{"instagram": "https://instagram.com/chaipoint"}'::jsonb, 'only known platforms with https links are public');
select ok(not (:'dir_a'::jsonb ? 'created_by') and not (:'dir_a'::jsonb ? 'updated_by'), 'directory JSON never carries the audit user columns');
select is((:'dir_c'::jsonb ->> 'is_listed')::boolean, false, 'an onboarding business is not listed');
select is((select latitude from public.search_documents where kind = 'business' and ref_id = :'org_a'::uuid), 18.5196::double precision,
  'the business search document carries the location');

-- public read models of the businesses
insert into public.products (id, organization_id, name, slug)
values ('30000000-0000-4000-8000-000000000001', :'org_a'::uuid, 'Masala Chai', 'masala-chai'),
       ('30000000-0000-4000-8000-000000000002', :'org_c'::uuid, 'Secret Tea', 'secret-tea');
-- reviews may announce a product's rating before the product has a public copy
select public.marketplace_apply_rating(:'org_a'::uuid, 'product', '30000000-0000-4000-8000-000000000001', 1, 3.00,
  '{"1": 0, "2": 0, "3": 1, "4": 0, "5": 0}'::jsonb, now()) as product_rated \gset
insert into public.public_products (product_id, organization_id, slug, name, description, price_minor, mrp_minor, category_key, published_at)
values ('30000000-0000-4000-8000-000000000001', :'org_a'::uuid, 'masala-chai', 'Masala Chai', 'Strong, sweet and spiced', 2000, 2500, 'cafe', now()),
       ('30000000-0000-4000-8000-000000000002', :'org_c'::uuid, 'secret-tea', 'Secret Tea', null, 1000, null, null, now());
insert into public.search_documents (kind, ref_id, organization_id, title, body, tags, slug, category_key)
values ('product', '30000000-0000-4000-8000-000000000001', :'org_a'::uuid, 'Masala Chai', 'Strong, sweet and spiced', array['tea'], 'masala-chai', 'cafe'),
       ('product', '30000000-0000-4000-8000-000000000002', :'org_c'::uuid, 'Secret Tea', '', '{}', 'secret-tea', null);
select throws_ok(
  format($$insert into public.public_products (product_id, organization_id, slug, name, price_minor, published_at) values ('30000000-0000-4000-8000-000000000001', %L, 'stolen', 'Stolen', 1, now())$$, :'org_b'),
  '23505', null, 'a public copy cannot be hung off another tenant''s product (one copy per product)');
select throws_ok(
  format($$insert into public.public_products (product_id, organization_id, slug, name, price_minor, published_at) values (gen_random_uuid(), %L, 'ghost', 'Ghost', 1, now())$$, :'org_b'),
  '23503', null, 'a public copy needs a product of the same organization');

select public.marketplace_activate_offer(jsonb_build_object('campaign_id', '90000000-0000-4000-8000-000000000001',
  'organization_id', :'org_a', 'title', 'Spend 500, win a hamper', 'summary', 'Tiered spend', 'type', 'tiered_spend',
  'starts_at', now() - interval '1 day', 'ends_at', now() + interval '30 days'));
select public.marketplace_activate_offer(jsonb_build_object('campaign_id', '90000000-0000-4000-8000-000000000002',
  'organization_id', :'org_c', 'title', 'Hidden deal', 'summary', null, 'type', 'campaign',
  'starts_at', now() - interval '1 day', 'ends_at', null));
select is((select has_live_offers from public.business_directory where organization_id = :'org_a'::uuid), true,
  'activating an offer flags the business');
insert into public.winner_ticker (organization_id, draw_id, winner_id, masked_name, prize_name, announced_at)
values (:'org_a'::uuid, gen_random_uuid(), '20000000-0000-4000-8000-000000000001', 'Rahul S.', 'Gold coin', now()),
       (:'org_c'::uuid, gen_random_uuid(), '20000000-0000-4000-8000-000000000002', 'Priya M.', 'Hamper', now());

-- storefront rows: A through the save function below, B directly
insert into public.storefronts (organization_id, story, is_published) values (:'org_b'::uuid, 'B private draft', true);

-- -----------------------------------------------------------------------------
-- Rating aggregates (reviews' RatingAggregateChanged; the newest announcement per subject wins)
-- -----------------------------------------------------------------------------
select is(:'product_rated'::boolean, true, 'a product rating is kept before the product is public');
select is((select (rating_avg, rating_count)::text from public.public_products where product_id = '30000000-0000-4000-8000-000000000001'),
  '(3.00,1)', 'the public copy starts with the rating announced before it existed');
select is(public.marketplace_apply_rating(:'org_a'::uuid, 'business', :'org_a'::uuid, 2, 4.50,
  '{"1": 0, "2": 0, "3": 0, "4": 1, "5": 1}'::jsonb, now()), true, 'a business aggregate is applied');
select is((select (rating_avg, rating_count)::text from public.business_directory where organization_id = :'org_a'::uuid), '(4.50,2)',
  'the directory card shows the aggregate');
select is(public.marketplace_apply_rating(:'org_a'::uuid, 'business', :'org_a'::uuid, 1, 1.00,
  '{"1": 1, "2": 0, "3": 0, "4": 0, "5": 0}'::jsonb, now() - interval '1 minute'), false,
  'an older announcement (a late retry) is ignored');
select is((select histogram from public.business_ratings where organization_id = :'org_a'::uuid),
  '{"1": 0, "2": 0, "3": 0, "4": 1, "5": 1}'::jsonb, 'the newer histogram stays');
select is(public.marketplace_apply_rating(:'org_a'::uuid, 'product', '30000000-0000-4000-8000-000000000001', 2, 3.50,
  '{"1": 0, "2": 0, "3": 1, "4": 1, "5": 0}'::jsonb, now() + interval '1 second'), true, 'a newer product aggregate is applied');
select is((select (rating_avg, rating_count)::text from public.public_products where product_id = '30000000-0000-4000-8000-000000000001'),
  '(3.50,2)', 'product ratings update the public copy');
select is(public.marketplace_apply_rating(:'org_b'::uuid, 'product', '30000000-0000-4000-8000-000000000001', 1, 1.00,
  '{"1": 1, "2": 0, "3": 0, "4": 0, "5": 0}'::jsonb, now() + interval '1 hour'), false,
  'a product of another organization is never rated through it');
select public.marketplace_apply_rating(:'org_b'::uuid, 'business', :'org_b'::uuid, 1, 4.00,
  '{"1": 0, "2": 0, "3": 0, "4": 1, "5": 0}'::jsonb, now()) as org_b_rated \gset
select is(public.marketplace_apply_rating(:'org_b'::uuid, 'business', :'org_b'::uuid, 0, null,
  '{"1": 0, "2": 0, "3": 0, "4": 0, "5": 0}'::jsonb, now() + interval '1 second'), true,
  'an empty aggregate (every review deleted or hidden) is applied');
select is((select (rating_avg, rating_count)::text from public.business_directory where organization_id = :'org_b'::uuid), '(0.00,0)',
  'and the card shows no rating again');
select throws_like($$select public.marketplace_apply_rating(gen_random_uuid(), 'shop', gen_random_uuid(), 1, 5, '{}'::jsonb, now())$$,
  'VALIDATION_FAILED%', 'an unknown rating subject is refused');

-- -----------------------------------------------------------------------------
-- Anonymous visitors: listed public data only
-- -----------------------------------------------------------------------------
select tests.authenticate_as_anon();
select is((select count(*) from public.business_directory), 2::bigint, 'anon sees the two listed businesses');
select is((select count(*) from public.business_directory where organization_id = :'org_c'::uuid), 0::bigint, 'anon never sees unlisted businesses');
select throws_ok('select created_by from public.business_directory', '42501', null, 'anon cannot read audit user columns of the directory');
select throws_ok('select * from public.business_directory', '42501', null, 'select * fails because audit columns are not granted');
select is((select count(*) from public.public_products), 1::bigint, 'anon sees products of listed businesses only');
select is((select name from public.public_products), 'Masala Chai', 'the unlisted business''s product stays hidden');
select is((select count(*) from public.live_offers), 1::bigint, 'anon sees offers of listed businesses only');
select is((select count(*) from public.winner_ticker), 1::bigint, 'anon sees winners of listed businesses only');
select is((select masked_name from public.winner_ticker), 'Rahul S.', 'winners are masked');
select is((select rating_count from public.business_ratings where organization_id = :'org_a'::uuid), 2, 'anon reads rating aggregates');
select throws_ok('select count(*) from public.storefronts', '42501', null, 'anon cannot read storefront rows');
select throws_ok('select count(*) from public.announcements', '42501', null, 'anon cannot read announcements');
select throws_ok('select count(*) from public.follows', '42501', null, 'anon cannot read follows');
select throws_ok('select count(*) from public.recent_searches', '42501', null, 'anon cannot read recent searches');
select throws_ok('select count(*) from public.targeted_message_log', '42501', null, 'anon cannot read the message log');
select throws_ok('select count(*) from public.search_documents', '42501', null, 'anon cannot read the search index directly');
select throws_ok('select count(*) from public.product_ratings', '42501', null, 'anon cannot read product rating snapshots');
select throws_ok('select count(*) from public.offer_grant_events', '42501', null, 'anon cannot read grant events');
select throws_ok(
  format($$insert into public.business_directory (organization_id, slug, display_name, joined_at) values (%L, 'x', 'X', now())$$, :'org_c'),
  '42501', null, 'anon cannot write the directory');

select public.marketplace_storefront_public('mkt-b') as page_b \gset
select is(:'page_b'::jsonb -> 'business' ->> 'display_name', 'Mumbai Meds', 'the storefront page serves listed businesses');
select ok(not (:'page_b'::jsonb -> 'settings' ? 'is_published') and not (:'page_b'::jsonb -> 'settings' ? 'version')
          and not (:'page_b'::jsonb -> 'business' ? 'created_by'), 'the storefront page carries public fields only');
select is(public.marketplace_storefront_public('mkt-hidden'), null, 'unlisted storefronts are not served');
select isnt(public.marketplace_product_public('mkt-a', 'masala-chai'), null, 'a listed product page is served');
select is(public.marketplace_product_public('mkt-hidden', 'secret-tea'), null, 'an unlisted business''s product page is not');
select is((select count(*) from public.marketplace_business_products(:'org_c'::uuid)), 0::bigint, 'an unlisted business lists no products');

select is((select title from public.marketplace_search('chai poin') limit 1), 'Chai Point', 'search is typo tolerant: "chai poin" finds Chai Point');
select ok(exists (select 1 from public.marketplace_search('chia point') where title = 'Chai Point'), 'a transposed typo still finds Chai Point');
select is((select count(*) from public.marketplace_search('secret')), 0::bigint, 'search never returns unlisted businesses or their products');
select is((select title from public.marketplace_search('masala', array['product'])), 'Masala Chai', 'search filters by kind');
select is((select business_slug from public.marketplace_search('masala', array['product'])), 'mkt-a', 'hits carry the business slug');
select is((select title from public.marketplace_suggest('cha') limit 1), 'Chai Point', 'suggestions start with the typed prefix');
select is((select count(*) from public.marketplace_list_directory(18.5196, 73.8553, 5)), 1::bigint, 'the radius filter keeps nearby businesses');
select is((select entry ->> 'display_name' from public.marketplace_list_directory(p_categories => array['pharmacy'])), 'Mumbai Meds',
  'the category filter matches');
select is((select count(*) from public.marketplace_list_directory(p_sort => 'name')), 2::bigint, 'the directory lists listed businesses only');
select throws_like('select * from public.marketplace_list_directory(p_sort => ''distance'')', 'MARKETPLACE_LOCATION_REQUIRED%',
  'distance sorting needs a location');
select is(public.marketplace_category_counts('{"food_beverage": ["food_beverage", "cafe"], "pharmacy": ["pharmacy"], "services": ["services"]}'),
  '{"food_beverage": 1, "pharmacy": 1, "services": 0}'::jsonb, 'category counts are distinct listed businesses');
select is((select count(*) from public.marketplace_sitemap('businesses')), 2::bigint, 'the sitemap lists listed storefronts');
select is((select count(*) from public.marketplace_sitemap('products')), 1::bigint, 'and products of listed businesses');
select is((select count(*) from public.marketplace_sitemap('offers')), 1::bigint, 'and their live offers');
select throws_ok(format($$select public.marketplace_follow(%L)$$, :'org_a'), '42501', null, 'anon cannot follow');
select throws_ok(format($$select public.marketplace_refresh_business(%L)$$, :'org_a'), '42501', null, 'anon cannot refresh listings');
select throws_ok($$select public.marketplace_activate_offer('{}')$$, '42501', null, 'anon cannot run worker functions');
select tests.clear_auth();

-- keyset paging through the directory: two pages by name
select (select row_to_json(x)::jsonb from (select sort_text as t, entry ->> 'organization_id' as id
  from public.marketplace_list_directory(p_sort => 'name', p_limit => 1)) x) as name_cursor \gset
select is((select entry ->> 'display_name' from public.marketplace_list_directory(p_sort => 'name', p_limit => 1, p_cursor => :'name_cursor'::jsonb)),
  'Mumbai Meds', 'the second page starts strictly after the cursor');

-- -----------------------------------------------------------------------------
-- Storefront save (storefront.manage, optimistic version, rebuild)
-- -----------------------------------------------------------------------------
select $j${"theme_preset": "festive", "hero": {"title": "Chai Point", "subtitle": "Best chai in Pune", "imageFileId": null, "ctaLabel": null},
  "story": "Since 1998", "gallery_file_ids": [], "social": {"youtube": "https://youtube.com/@chaipoint"},
  "contact": {"phone": null, "whatsapp": "+919800000000", "email": null, "website": null, "showCall": false, "showWhatsapp": true, "showDirections": true},
  "hours": {"sat": [{"open": "18:00", "close": "02:00"}]}, "holidays": [{"date": "2026-11-08", "label": "Diwali"}],
  "service_areas": [{"kind": "pincode", "value": "411001"}],
  "delivery": {"pickup": true, "homeDelivery": true, "currency": "INR", "deliveryFeeMinor": "4000", "minimumOrderMinor": "20000", "freeDeliveryAboveMinor": null, "estimatedMinutes": 40},
  "ordering_mode": "pay_online", "is_published": true,
  "seo": {"title": null, "description": "The chai place", "keywords": ["chai"], "ogImageFileId": null}}$j$::text as settings \gset

select tests.authenticate_as(:'owner_a'::uuid);
select is((public.marketplace_save_storefront(:'org_a'::uuid, :'settings'::jsonb, 0, '{"priority": true, "customTheme": true}') ->> 'version')::int, 1,
  'the first save creates version 1');
select throws_like(format($$select public.marketplace_save_storefront(%L, %L::jsonb, 0, null)$$, :'org_a', :'settings'), 'CONFLICT%',
  'a stale version is a CONFLICT');
select is((select count(*) from public.storefronts), 1::bigint, 'owner A reads only its own storefront');
select is((select count(*) from public.storefronts where organization_id = :'org_b'::uuid), 0::bigint, 'owner A cannot read B''s storefront');
select throws_like(format($$select public.marketplace_save_storefront(%L, %L::jsonb, 1, null)$$, :'org_b', :'settings'), 'FORBIDDEN%',
  'owner A cannot save B''s storefront through the function');
select throws_ok(format($$insert into public.storefronts (organization_id) values (%L)$$, :'org_c'), '42501', null,
  'owner A cannot insert a storefront for another tenant');
update public.storefronts set story = 'hacked' where organization_id = :'org_b'::uuid;
select tests.clear_auth();
select is((select story from public.storefronts where organization_id = :'org_b'::uuid), 'B private draft', 'a cross-tenant storefront update is a no-op');
select is((select (theme_preset, ordering_mode, tagline)::text from public.business_directory where organization_id = :'org_a'::uuid),
  '(festive,pay_online,"Best chai in Pune")', 'the save rebuilt the directory row');
select is((select hours from public.business_directory where organization_id = :'org_a'::uuid), '{"sat": [{"open": "18:00", "close": "02:00"}]}'::jsonb,
  'storefront hours replace the branch hours');
select is((select contact ->> 'phone' from public.business_directory where organization_id = :'org_a'::uuid), '+919876543210',
  'a blank storefront phone falls back to the company profile');
select is((select social from public.business_directory where organization_id = :'org_a'::uuid),
  '{"instagram": "https://instagram.com/chaipoint", "youtube": "https://youtube.com/@chaipoint"}'::jsonb, 'storefront links join the profile links');

select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like(format($$select public.marketplace_save_storefront(%L, %L::jsonb, 1, null)$$, :'org_a', :'settings'), 'FORBIDDEN%',
  'a viewer cannot save the storefront');
select is((select count(*) from public.storefronts where organization_id = :'org_a'::uuid), 1::bigint, 'members read their storefront');
select tests.clear_auth();

-- plan downgrade: the chosen preset stays stored but the public page renders calm
select public.marketplace_refresh_business(:'org_a'::uuid, '{"priority": false, "customTheme": false}');
select is((select (theme_preset, priority_rank)::text from public.business_directory where organization_id = :'org_a'::uuid), '(calm,0)',
  'without the custom-theme plan the directory renders the default preset');
select is((select theme_preset from public.storefronts where organization_id = :'org_a'::uuid), 'festive', 'the chosen preset is kept for an upgrade');

-- unpublishing delists, republishing lists again
update public.storefronts set is_published = false where organization_id = :'org_b'::uuid;
select public.marketplace_refresh_business(:'org_b'::uuid);
select is((select is_listed from public.business_directory where organization_id = :'org_b'::uuid), false, 'an unpublished storefront delists the business');
update public.storefronts set is_published = true where organization_id = :'org_b'::uuid;
select public.marketplace_refresh_business(:'org_b'::uuid);

-- -----------------------------------------------------------------------------
-- Refresh permissions, stale job, featured curation
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_b'::uuid);
select throws_like(format($$select public.marketplace_refresh_business(%L)$$, :'org_a'), 'FORBIDDEN%', 'owner B cannot refresh A''s listing');
select isnt(public.marketplace_refresh_business(:'org_b'::uuid), null, 'owner B refreshes its own listing');
select throws_like(format($$select public.marketplace_set_featured(%L, true)$$, :'org_b'), 'FORBIDDEN%', 'owners cannot feature themselves');
select throws_ok('select public.marketplace_refresh_stale(10)', '42501', null, 'members cannot run the stale-listing job');
select tests.clear_auth();
update public.business_directory set refreshed_at = now() - interval '1 hour' where organization_id = :'org_b'::uuid;
select is(public.marketplace_refresh_stale(10), 1, 'the job refreshes rows whose sources changed after their refresh');
select is((public.marketplace_set_featured(:'org_b'::uuid, true) ->> 'is_featured')::boolean, true, 'the worker curates featured businesses');
insert into public.platform_admins (user_id) values (:'shopper'::uuid);
select tests.authenticate_as(:'shopper'::uuid);
select is((public.marketplace_set_featured(:'org_b'::uuid, false) ->> 'is_featured')::boolean, false, 'platform admins curate featured businesses');
select tests.clear_auth();
delete from public.platform_admins where user_id = :'shopper'::uuid;

-- -----------------------------------------------------------------------------
-- Tenant isolation of the public tables for members (write paths)
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_c'::uuid);
select is((select count(*) from public.business_directory where organization_id = :'org_c'::uuid), 1::bigint, 'members see their own unlisted row');
select is((select count(*) from public.public_products where organization_id = :'org_c'::uuid), 1::bigint, 'and their own unlisted products');
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.business_directory where organization_id = :'org_c'::uuid), 0::bigint, 'other members never see an unlisted row');
select throws_ok(format($$update public.business_directory set display_name = 'x' where organization_id = %L$$, :'org_a'), '42501', null,
  'members cannot write the directory directly');
select throws_ok(format($$update public.public_products set price_minor = 1 where organization_id = %L$$, :'org_a'), '42501', null,
  'members cannot write public products directly');
select throws_ok(format($$delete from public.live_offers where organization_id = %L$$, :'org_a'), '42501', null,
  'members cannot delete live offers');
select throws_ok(format($$insert into public.winner_ticker (organization_id, draw_id, winner_id, masked_name, prize_name, announced_at) values (%L, gen_random_uuid(), gen_random_uuid(), 'X', 'Y', now())$$, :'org_a'),
  '42501', null, 'members cannot insert winners');
select throws_ok(format($$update public.business_ratings set rating_avg = 5 where organization_id = %L$$, :'org_a'), '42501', null,
  'members cannot edit rating aggregates');
select throws_ok('select count(*) from public.search_documents', '42501', null, 'members cannot read the search index directly');
select throws_ok('select count(*) from public.product_ratings', '42501', null, 'members cannot read product rating snapshots');
select throws_ok('select count(*) from public.offer_grant_events', '42501', null, 'members cannot read grant events');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Follows (uniqueness, counts, events) and recent searches
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'shopper'::uuid);
select is(public.marketplace_follow(:'org_a'::uuid), true, 'a first follow is new');
select is(public.marketplace_follow(:'org_a'::uuid), false, 'following twice is a no-op');
select is((select count(*) from public.follows), 1::bigint, 'one follow row per user and business');
select throws_like(format($$select public.marketplace_follow(%L)$$, :'org_c'), 'MARKETPLACE_BUSINESS_NOT_FOUND%', 'unlisted businesses cannot be followed');
select throws_ok(format($$select public.marketplace_follower_user_ids(%L)$$, :'org_a'), '42501', null, 'follower lists are worker only');
select throws_ok(format($$insert into public.follows (user_id, organization_id) values (%L, %L)$$, :'shopper', :'org_b'), '42501', null,
  'follows are written through the function only');
select tests.clear_auth();
select is((select follower_count from public.business_directory where organization_id = :'org_a'::uuid), 1, 'the follow counts on the directory card');
select is((select count(*) from public.outbox_events where name = 'BusinessFollowed'), 1::bigint, 'one BusinessFollowed event');
select is(array(select public.marketplace_follower_user_ids(:'org_a'::uuid)), array[:'shopper'::uuid], 'the worker reads followers');
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.follows), 0::bigint, 'businesses cannot see who follows them');
select tests.clear_auth();
select tests.authenticate_as(:'shopper'::uuid);
select is(public.marketplace_unfollow(:'org_a'::uuid), true, 'unfollow removes the follow');
select is(public.marketplace_unfollow(:'org_a'::uuid), false, 'unfollowing twice is a no-op');
select is(public.marketplace_follow(:'org_a'::uuid), true, 'following again is new');
select public.marketplace_record_search(format('query %s', n)) from generate_series(1, 12) n;
select public.marketplace_record_search('  QUERY   3!! ');
select is((select count(*) from public.recent_searches), 10::bigint, 'recent searches keep the newest ten');
select is((select count(*) from public.recent_searches where normalized_query = 'query 3'), 1::bigint, 'a repeated query is stored once');
delete from public.recent_searches;
select is((select count(*) from public.recent_searches), 0::bigint, 'owners clear their recent searches');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'BusinessUnfollowed'), 1::bigint, 'one BusinessUnfollowed event');

-- -----------------------------------------------------------------------------
-- Announcements: guard, publish, public feed and followers feed
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
insert into public.announcements (id, organization_id, title, body, audience)
values ('b0000000-0000-4000-8000-000000000001', :'org_a'::uuid, 'Diwali sale', 'Flat 20% off', 'followers'),
       ('b0000000-0000-4000-8000-000000000002', :'org_a'::uuid, 'Draft only', 'Not yet', 'followers');
select throws_like(format($$insert into public.announcements (organization_id, title, body, audience, status, published_at) values (%L, 'x', 'y', 'followers', 'published', now())$$, :'org_a'),
  'FORBIDDEN%', 'members cannot insert a published announcement');
select throws_ok(format($$insert into public.announcements (organization_id, title, body, audience) values (%L, 'x', 'y', 'followers')$$, :'org_b'),
  '42501', null, 'owner A cannot draft announcements for B');
select is((public.marketplace_publish_announcement('b0000000-0000-4000-8000-000000000001', 1) -> 'delivery_summary' ->> 'recipients')::int, 1,
  'publishing to followers reaches every follower');
select throws_like($$select public.marketplace_publish_announcement('b0000000-0000-4000-8000-000000000001', 2)$$, 'INVALID_STATE_TRANSITION%',
  'a published announcement cannot be published again');
select throws_like($$select public.marketplace_publish_announcement('b0000000-0000-4000-8000-000000000002', 7)$$, 'CONFLICT%', 'a stale version is a CONFLICT');
select throws_like($$update public.announcements set title = 'Edited' where id = 'b0000000-0000-4000-8000-000000000001'$$, 'INVALID_STATE_TRANSITION%',
  'published announcements are final');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'AnnouncementPublished'), 1::bigint, 'publishing appended AnnouncementPublished');
select tests.authenticate_as(:'owner_b'::uuid);
select throws_like($$select public.marketplace_publish_announcement('b0000000-0000-4000-8000-000000000002', 1)$$, 'MARKETPLACE_ANNOUNCEMENT_NOT_FOUND%',
  'another tenant''s announcement is not found');
select is((select count(*) from public.announcements where organization_id = :'org_a'::uuid), 0::bigint, 'owner B cannot read A''s announcements');
update public.announcements set title = 'hacked' where id = 'b0000000-0000-4000-8000-000000000002';
select tests.clear_auth();
select is((select title from public.announcements where id = 'b0000000-0000-4000-8000-000000000002'), 'Draft only', 'a cross-tenant announcement update is a no-op');
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like($$select public.marketplace_publish_announcement('b0000000-0000-4000-8000-000000000002', 1)$$, 'FORBIDDEN%',
  'a member without announcement.publish cannot publish');
select is((select count(*) from public.announcements where organization_id = :'org_a'::uuid), 2::bigint, 'members read their announcements');
select tests.clear_auth();
select tests.authenticate_as_anon();
select is((select count(*) from public.marketplace_public_announcements(:'org_a'::uuid)), 1::bigint, 'the storefront feed shows published follower announcements only');
select throws_ok('select count(*) from public.marketplace_followers_feed()', '42501', null, 'anon has no followers feed');
select tests.clear_auth();
select tests.authenticate_as(:'shopper'::uuid);
select is((select title from public.marketplace_followers_feed()), 'Diwali sale', 'followers see the announcement in their feed');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Targeted messages: consent, linked account, weekly cap of two, cooldown, audience, fold
-- -----------------------------------------------------------------------------
select tests.create_user('mkt-u1@example.com') as u1 \gset
select tests.create_user('mkt-u2@example.com') as u2 \gset
select tests.create_user('mkt-u4@example.com') as u4 \gset
insert into public.customers (id, organization_id, display_name, consent, user_id, linked_at, tags) values
  ('c0000000-0000-4000-8000-000000000001', :'org_a'::uuid, 'Ravi', '{"marketing": true, "whatsapp": false}', :'u1'::uuid, now(), array['fan', 'regular', 'vip']),
  ('c0000000-0000-4000-8000-000000000002', :'org_a'::uuid, 'Meera', '{"marketing": false, "whatsapp": false}', :'u2'::uuid, now(), array['fan', 'regular', 'vip']),
  ('c0000000-0000-4000-8000-000000000003', :'org_a'::uuid, 'Walk-in', '{"marketing": true, "whatsapp": false}', null, null, array['fan', 'regular', 'vip']),
  ('c0000000-0000-4000-8000-000000000004', :'org_a'::uuid, 'Asha', '{"marketing": true, "whatsapp": false}', :'u4'::uuid, now(), array['vip']);
insert into public.customer_segments (id, organization_id, key, name, conditions) values
  ('d0000000-0000-4000-8000-000000000001', :'org_a'::uuid, 'vip', 'VIP', '{"all": [{"fact": "tags", "op": "contains", "value": "vip"}]}'),
  ('d0000000-0000-4000-8000-000000000002', :'org_a'::uuid, 'regular', 'Regulars', '{"all": [{"fact": "tags", "op": "contains", "value": "regular"}]}'),
  ('d0000000-0000-4000-8000-000000000003', :'org_a'::uuid, 'fan', 'Fans', '{"all": [{"fact": "tags", "op": "contains", "value": "fan"}]}'),
  ('d0000000-0000-4000-8000-000000000009', :'org_b'::uuid, 'b-vip', 'B VIP', '{"all": []}');

select tests.authenticate_as(:'owner_a'::uuid);
select throws_like($$insert into public.announcements (organization_id, title, body, audience, segment_id) values ((select organization_id from public.storefronts limit 1), 'x', 'y', 'segment', 'd0000000-0000-4000-8000-000000000009')$$,
  'MARKETPLACE_SEGMENT_NOT_FOUND%', 'a targeted message cannot use another tenant''s segment');
insert into public.announcements (id, organization_id, title, body, audience, segment_id) values
  ('b0000000-0000-4000-8000-000000000011', :'org_a'::uuid, 'VIP preview', 'For you', 'segment', 'd0000000-0000-4000-8000-000000000001'),
  ('b0000000-0000-4000-8000-000000000012', :'org_a'::uuid, 'Regulars', 'For you', 'segment', 'd0000000-0000-4000-8000-000000000002'),
  ('b0000000-0000-4000-8000-000000000013', :'org_a'::uuid, 'Fans', 'For you', 'segment', 'd0000000-0000-4000-8000-000000000003'),
  ('b0000000-0000-4000-8000-000000000014', :'org_a'::uuid, 'VIP again', 'Too soon', 'segment', 'd0000000-0000-4000-8000-000000000001');
select is(public.marketplace_publish_announcement('b0000000-0000-4000-8000-000000000011', 1) -> 'delivery_summary',
  '{"candidates": 4, "recipients": 2, "skippedCapped": 0, "skippedNoConsent": 1, "skippedNotLinked": 1}'::jsonb,
  'only consenting customers with a linked account are reached');
select is((public.marketplace_publish_announcement('b0000000-0000-4000-8000-000000000012', 1) -> 'delivery_summary' ->> 'recipients')::int, 1,
  'a second message in the week still reaches the customer');
select is(public.marketplace_publish_announcement('b0000000-0000-4000-8000-000000000013', 1) -> 'delivery_summary' ->> 'skippedCapped', '1',
  'a third targeted message within seven days is capped');
select throws_like($$select public.marketplace_publish_announcement('b0000000-0000-4000-8000-000000000014', 1)$$, 'MARKETPLACE_SEGMENT_COOLDOWN%',
  'a segment gets at most one message an hour');
select is((select count(*) from public.targeted_message_log), 3::bigint, 'the publisher reads the message log');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*) from public.targeted_message_log), 0::bigint, 'owner B cannot read A''s message log');
select tests.clear_auth();
select tests.authenticate_as(:'viewer_a'::uuid);
select is((select count(*) from public.targeted_message_log), 0::bigint, 'members without announcement.publish cannot read the log');
select tests.clear_auth();
select is(array(select public.marketplace_segment_recipients(:'org_a'::uuid, 'd0000000-0000-4000-8000-000000000001') order by 1),
  array(select unnest(array[:'u1'::uuid, :'u4'::uuid]) order by 1), 'notifications reach exactly the recorded recipients of the latest message');
select is((select count(*) from public.targeted_message_log where customer_id = 'c0000000-0000-4000-8000-000000000001'), 2::bigint,
  'the capped customer has exactly two messages this week');
select is(public.marketplace_fold_customers(:'org_a'::uuid, 'c0000000-0000-4000-8000-000000000001', array['c0000000-0000-4000-8000-000000000004'::uuid]), 1,
  'a merge folds the loser''s rows');
select is((select count(*) from public.targeted_message_log where customer_id = 'c0000000-0000-4000-8000-000000000004'), 0::bigint,
  'no row is left on the merged customer');
select is((select count(*) from public.targeted_message_log where customer_id = 'c0000000-0000-4000-8000-000000000001'), 2::bigint,
  'a duplicate row of the same message collapses onto the survivor');
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok($$select public.marketplace_fold_customers(gen_random_uuid(), gen_random_uuid(), '{}')$$, '42501', null, 'folding is worker only');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Live offers and trending (worker functions)
-- -----------------------------------------------------------------------------
select is(public.marketplace_end_offer(:'org_a'::uuid, '90000000-0000-4000-8000-000000000001', 'paused', now()) ->> 'end_reason', 'paused',
  'ending an offer records the reason');
select is((select has_live_offers from public.business_directory where organization_id = :'org_a'::uuid), false, 'the flag follows the last active offer');
select is(public.marketplace_end_offer(:'org_b'::uuid, '90000000-0000-4000-8000-000000000001', 'manual', now()), null,
  'an offer cannot be ended through another tenant');
select public.marketplace_activate_offer(jsonb_build_object('campaign_id', '90000000-0000-4000-8000-000000000001',
  'organization_id', :'org_a', 'title', 'Back again', 'summary', null, 'type', 'campaign', 'starts_at', now() - interval '1 day', 'ends_at', null));
select public.marketplace_record_grant(:'org_a'::uuid, '90000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', now());
select public.marketplace_record_grant(:'org_a'::uuid, '90000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', now());
select public.marketplace_record_grant(:'org_a'::uuid, '90000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002', now());
select is((select recent_grants from public.live_offers where campaign_id = '90000000-0000-4000-8000-000000000001'), 2,
  'each reward grant counts once for trending');
select is((select (title, is_active)::text from public.live_offers where campaign_id = '90000000-0000-4000-8000-000000000001'), '("Back again",t)',
  'a re-activation revives the offer');
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok($$select public.marketplace_record_grant(gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), now())$$, '42501', null,
  'members cannot record grants');
select throws_ok($$select public.marketplace_apply_rating(gen_random_uuid(), 'business', gen_random_uuid(), 1, 5, '{}'::jsonb, now())$$, '42501', null,
  'members cannot write rating aggregates');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Grant matrix (the harness reproduces Supabase's default privileges)
-- -----------------------------------------------------------------------------
select ok((select bool_and(has_function_privilege('anon', p.oid, 'execute')) from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname = any (array['marketplace_storefront_public',
             'marketplace_list_directory', 'marketplace_search', 'marketplace_suggest', 'marketplace_category_counts',
             'marketplace_product_public', 'marketplace_business_products', 'marketplace_sitemap', 'marketplace_public_announcements'])),
  'anon executes the public read functions');
select ok((select not bool_or(has_function_privilege('anon', p.oid, 'execute')) from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname = any (array['marketplace_refresh_business',
             'marketplace_set_featured', 'marketplace_save_storefront', 'marketplace_follow', 'marketplace_unfollow',
             'marketplace_record_search', 'marketplace_publish_announcement', 'marketplace_followers_feed',
             'marketplace_refresh_stale', 'marketplace_follower_user_ids', 'marketplace_segment_recipients',
             'marketplace_fold_customers', 'marketplace_activate_offer', 'marketplace_end_offer', 'marketplace_record_grant',
             'marketplace_apply_rating'])),
  'anon executes no member or worker function');
select ok((select bool_and(has_function_privilege('authenticated', p.oid, 'execute')) from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname = any (array['marketplace_refresh_business',
             'marketplace_set_featured', 'marketplace_save_storefront', 'marketplace_follow', 'marketplace_unfollow',
             'marketplace_record_search', 'marketplace_publish_announcement', 'marketplace_followers_feed'])),
  'signed-in users execute the member and customer functions (checks inside)');
select ok((select not bool_or(has_function_privilege('authenticated', p.oid, 'execute')) from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname = any (array['marketplace_refresh_stale',
             'marketplace_follower_user_ids', 'marketplace_segment_recipients', 'marketplace_fold_customers',
             'marketplace_activate_offer', 'marketplace_end_offer', 'marketplace_record_grant', 'marketplace_apply_rating'])),
  'signed-in users execute no worker function');
select ok((select bool_and(has_function_privilege('service_role', p.oid, 'execute')) from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname like 'marketplace\_%'),
  'the service role executes every marketplace function');
select is(array(select p.proname::text from pg_proc p
                 where p.pronamespace = 'public'::regnamespace and p.proname like 'marketplace\_%'
                   and has_function_privilege('anon', p.oid, 'execute')
                   and p.proname <> all (array['marketplace_storefront_public', 'marketplace_list_directory', 'marketplace_search',
                     'marketplace_suggest', 'marketplace_category_counts', 'marketplace_product_public',
                     'marketplace_business_products', 'marketplace_sitemap', 'marketplace_public_announcements'])),
  '{}'::text[], 'no other marketplace function is open to anon');
select ok((select not bool_or(has_function_privilege(r.role, p.oid, 'execute'))
             from pg_proc p cross join (values ('anon'), ('authenticated')) r(role)
            where p.pronamespace = 'app'::regnamespace and p.proname like 'marketplace\_%'
              and p.proname not in ('marketplace_visible', 'marketplace_segment_in_org')),
  'internal helpers are not executable by API roles');
select is(array(select t.relname::text from pg_class t
                 where t.relnamespace = 'public'::regnamespace and t.relkind = 'r'
                   and t.relname in ('storefronts', 'business_directory', 'public_products', 'search_documents', 'live_offers',
                     'offer_grant_events', 'winner_ticker', 'business_ratings', 'product_ratings', 'follows', 'announcements',
                     'targeted_message_log', 'recent_searches')
                   and has_table_privilege('anon', t.oid, 'select, insert, update, delete, truncate, references, trigger')
                 order by 1),
  '{}'::text[], 'anon holds no table-level privilege on any marketplace table');
select ok(has_column_privilege('anon', 'public.business_directory', 'display_name', 'select')
          and has_column_privilege('anon', 'public.public_products', 'price_minor', 'select')
          and has_column_privilege('anon', 'public.live_offers', 'title', 'select')
          and has_column_privilege('anon', 'public.winner_ticker', 'masked_name', 'select')
          and has_column_privilege('anon', 'public.business_ratings', 'histogram', 'select'),
  'anon reads the public columns of the five public read models');
select ok(not (has_column_privilege('anon', 'public.business_directory', 'created_by', 'select')
               or has_column_privilege('anon', 'public.public_products', 'updated_by', 'select')
               or has_column_privilege('anon', 'public.live_offers', 'created_by', 'select')
               or has_column_privilege('anon', 'public.winner_ticker', 'updated_by', 'select')
               or has_column_privilege('anon', 'public.business_ratings', 'created_by', 'select')),
  'anon never reads the audit user columns');
select ok(not (has_table_privilege('authenticated', 'public.business_directory', 'insert, update, delete')
               or has_table_privilege('authenticated', 'public.public_products', 'insert, update, delete')
               or has_table_privilege('authenticated', 'public.search_documents', 'select, insert, update, delete')
               or has_table_privilege('authenticated', 'public.product_ratings', 'select, insert, update, delete')
               or has_table_privilege('authenticated', 'public.offer_grant_events', 'select, insert, update, delete')
               or has_table_privilege('authenticated', 'public.follows', 'insert, update, delete')
               or has_table_privilege('authenticated', 'public.targeted_message_log', 'insert, update, delete')),
  'signed-in users write no read model, index, ledger, follow or log row directly');
select ok(has_table_privilege('authenticated', 'public.storefronts', 'select, insert, update')
          and has_table_privilege('authenticated', 'public.announcements', 'select, insert, update')
          and has_table_privilege('authenticated', 'public.recent_searches', 'select, delete')
          and not has_table_privilege('authenticated', 'public.storefronts', 'delete')
          and not has_table_privilege('authenticated', 'public.announcements', 'delete'),
  'members keep exactly the table privileges their RLS policies cover');

select * from finish();
rollback;
