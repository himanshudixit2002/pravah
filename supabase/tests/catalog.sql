-- pgTAP: catalog module. Tenant isolation for every table, unique SKU/barcode/slug constraints,
-- catalog_save_product (insert, idempotency, version conflicts, unpublish on deactivate),
-- catalog_set_published (permission, media, events), categories (move keeps paths, cycles, depth,
-- delete reassigns products), collections, import (preview vs commit, dedupe by SKU, foreign SKUs),
-- bulk edit (price %, skips with reasons) and the read functions (list, search, barcode, snapshots).
begin;
select plan(286);

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------
select has_table('public', 'product_categories', 'product_categories exists');
select has_table('public', 'products', 'products exists');
select has_table('public', 'product_variants', 'product_variants exists');
select has_table('public', 'product_media', 'product_media exists');
select has_table('public', 'product_collections', 'product_collections exists');
select has_table('public', 'product_collection_items', 'product_collection_items exists');
select has_function('public', 'catalog_save_product', 'catalog_save_product exists');
select has_function('public', 'catalog_set_published', 'catalog_set_published exists');
select has_function('public', 'catalog_import', 'catalog_import exists');
select has_function('public', 'catalog_bulk_edit', 'catalog_bulk_edit exists');
select has_function('public', 'catalog_count_products', 'catalog_count_products exists');
select has_function('public', 'catalog_move_category', 'catalog_move_category exists');
select has_function('public', 'catalog_delete_category', 'catalog_delete_category exists');
select has_function('public', 'catalog_save_collection', 'catalog_save_collection exists');
select has_function('public', 'catalog_list_products', 'catalog_list_products exists');
select has_function('public', 'catalog_search', 'catalog_search exists');
select has_function('public', 'catalog_lookup_barcode', 'catalog_lookup_barcode exists');
select has_function('public', 'catalog_snapshots', 'catalog_snapshots exists');

-- -----------------------------------------------------------------------------
-- Fixtures (superuser): two tenants, members with scoped roles, categories, products, a collection
-- -----------------------------------------------------------------------------
select tests.two_tenants('cat') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.create_user('cat-manager@example.com') as manager_a \gset
select tests.create_user('cat-publisher@example.com') as publisher_a \gset
select tests.create_user('cat-viewer@example.com') as viewer_a \gset
select tests.add_member(:'org_a'::uuid, :'manager_a'::uuid, 'inventory');
select tests.add_member(:'org_a'::uuid, :'publisher_a'::uuid, 'marketing');
select tests.add_member(:'org_a'::uuid, :'viewer_a'::uuid, 'viewer');

select gen_random_uuid() as cat_food, gen_random_uuid() as cat_snacks, gen_random_uuid() as cat_chips, gen_random_uuid() as cat_l4,
       gen_random_uuid() as cat_drinks, gen_random_uuid() as cat_b,
       gen_random_uuid() as pa1, gen_random_uuid() as pa2, gen_random_uuid() as pa4, gen_random_uuid() as pb1,
       gen_random_uuid() as va1, gen_random_uuid() as va2, gen_random_uuid() as va4, gen_random_uuid() as vb1,
       gen_random_uuid() as ma1, gen_random_uuid() as file_a1, gen_random_uuid() as col_b, gen_random_uuid() as p3, gen_random_uuid() as col_a,
       gen_random_uuid() as mb1, gen_random_uuid() as file_b1 \gset

insert into public.product_categories (id, organization_id, parent_id, name, slug, path, depth) values
  (:'cat_food'::uuid, :'org_a'::uuid, null, 'Food', 'food', :'cat_food', 1),
  (:'cat_snacks'::uuid, :'org_a'::uuid, :'cat_food'::uuid, 'Snacks', 'snacks', :'cat_food' || '/' || :'cat_snacks', 2),
  (:'cat_chips'::uuid, :'org_a'::uuid, :'cat_snacks'::uuid, 'Chips', 'chips', :'cat_food' || '/' || :'cat_snacks' || '/' || :'cat_chips', 3),
  (:'cat_l4'::uuid, :'org_a'::uuid, :'cat_chips'::uuid, 'Salted', 'salted', :'cat_food' || '/' || :'cat_snacks' || '/' || :'cat_chips' || '/' || :'cat_l4', 4),
  (:'cat_drinks'::uuid, :'org_a'::uuid, null, 'Drinks', 'drinks', :'cat_drinks', 1),
  (:'cat_b'::uuid, :'org_b'::uuid, null, 'Food', 'food', :'cat_b', 1);

insert into public.products (id, organization_id, type, name, slug, status, category_id, tags, hsn_sac, tax_rate_bp, unit) values
  (:'pa1'::uuid, :'org_a'::uuid, 'product', 'Masala Chai', 'masala-chai', 'active', :'cat_snacks'::uuid, array['tea'], '0902', 500, 'pcs'),
  (:'pa2'::uuid, :'org_a'::uuid, 'product', 'Draft Latte', 'draft-latte', 'draft', null, '{}', null, 0, 'pcs'),
  (:'pa4'::uuid, :'org_a'::uuid, 'service', 'Bare Service', 'bare-service', 'active', null, '{}', '998314', 1800, 'hr'),
  (:'pb1'::uuid, :'org_b'::uuid, 'product', 'Other Chai', 'masala-chai', 'active', :'cat_b'::uuid, '{}', null, 0, 'pcs');
insert into public.product_variants (id, product_id, organization_id, sku, barcode, mrp_minor, selling_minor, cost_minor, is_default) values
  (:'va1'::uuid, :'pa1'::uuid, :'org_a'::uuid, 'CHAI-250', '890', 12000, 10000, 6000, true),
  (:'va2'::uuid, :'pa2'::uuid, :'org_a'::uuid, 'LATTE', null, null, 5000, null, true),
  (:'va4'::uuid, :'pa4'::uuid, :'org_a'::uuid, 'SVC-1', null, null, 50000, null, true),
  (:'vb1'::uuid, :'pb1'::uuid, :'org_b'::uuid, 'CHAI-250', '890', 12000, 10000, null, true);
insert into public.product_media (id, product_id, organization_id, file_id, kind, sort_order, is_primary) values
  (:'ma1'::uuid, :'pa1'::uuid, :'org_a'::uuid, :'file_a1'::uuid, 'image', 0, true),
  (:'mb1'::uuid, :'pb1'::uuid, :'org_b'::uuid, :'file_b1'::uuid, 'image', 0, true);
update public.products set primary_image_file_id = :'file_a1'::uuid where id = :'pa1'::uuid;
insert into public.product_collections (id, organization_id, name, slug) values (:'col_b'::uuid, :'org_b'::uuid, 'B picks', 'b-picks');
insert into public.product_collection_items (collection_id, product_id, organization_id, sort_order) values (:'col_b'::uuid, :'pb1'::uuid, :'org_b'::uuid, 0);

select is((select count(*) from public.products), 4::bigint, 'four fixture products as superuser');
select is((select created_by from public.products where id = :'pa1'::uuid), null, 'superuser inserts carry no actor');

-- -----------------------------------------------------------------------------
-- Tenant isolation: owner A never reads or writes B's rows in any table
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.product_categories where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B categories');
select is((select count(*) from public.product_categories where organization_id = :'org_a'::uuid), 5::bigint, 'A reads own categories');
select is((select count(*) from public.products where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B products');
select is((select count(*) from public.products where organization_id = :'org_a'::uuid), 3::bigint, 'A reads own products');
select is((select count(*) from public.product_variants where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B variants');
select is((select count(*) from public.product_media where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B media');
select is((select count(*) from public.product_collections where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B collections');
select is((select count(*) from public.product_collection_items where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B collection items');
select throws_ok(format($i$ insert into public.product_categories (organization_id, name, slug, path, depth) values (%L, 'Hack', 'hack', 'x', 1) $i$, :'org_b'),
  '42501', null, 'A cannot insert a category into B');
select throws_ok(format($i$ insert into public.products (organization_id, name, slug) values (%L, 'Hack', 'hack') $i$, :'org_b'),
  '42501', null, 'A cannot insert a product into B');
select throws_ok(format($i$ insert into public.product_variants (product_id, organization_id, sku, selling_minor) values (%L, %L, 'HACK', 1) $i$, :'pb1', :'org_b'),
  '42501', null, 'A cannot insert a variant into B');
select throws_ok(format($i$ insert into public.product_media (product_id, organization_id, file_id) values (%L, %L, gen_random_uuid()) $i$, :'pb1', :'org_b'),
  '42501', null, 'A cannot insert media into B');
select throws_ok(format($i$ insert into public.product_collections (organization_id, name, slug) values (%L, 'Hack', 'hack') $i$, :'org_b'),
  '42501', null, 'A cannot insert a collection into B');
select throws_ok(format($i$ insert into public.product_collection_items (collection_id, product_id, organization_id) values (%L, %L, %L) $i$, :'col_b', :'pb1', :'org_b'),
  '42501', null, 'A cannot insert a collection item into B');
update public.product_categories set name = 'hacked' where organization_id = :'org_b'::uuid;
update public.products set name = 'hacked' where organization_id = :'org_b'::uuid;
update public.product_variants set sku = 'HACKED' where organization_id = :'org_b'::uuid;
update public.product_media set alt_text = 'hacked' where organization_id = :'org_b'::uuid;
update public.product_collections set name = 'hacked' where organization_id = :'org_b'::uuid;
update public.product_collection_items set sort_order = 99 where organization_id = :'org_b'::uuid;
delete from public.product_collection_items where organization_id = :'org_b'::uuid;
select tests.clear_auth();
select is((select name from public.product_categories where id = :'cat_b'::uuid), 'Food', 'cross-tenant category update is a no-op');
select is((select name from public.products where id = :'pb1'::uuid), 'Other Chai', 'cross-tenant product update is a no-op');
select is((select sku from public.product_variants where id = :'vb1'::uuid), 'CHAI-250', 'cross-tenant variant update is a no-op');
select is((select alt_text from public.product_media where id = :'mb1'::uuid), null, 'cross-tenant media update is a no-op');
select is((select name from public.product_collections where id = :'col_b'::uuid), 'B picks', 'cross-tenant collection update is a no-op');
select is((select count(*) from public.product_collection_items where collection_id = :'col_b'::uuid), 1::bigint, 'cross-tenant item delete is a no-op');

-- Cross-tenant references: a member who may write in A cannot attach rows to B's products,
-- collections or categories (composite same-organization foreign keys and the tree trigger)
select tests.authenticate_as(:'manager_a'::uuid);
select throws_ok(format($i$ insert into public.product_variants (product_id, organization_id, sku, selling_minor) values (%L, %L, 'INJECT', 1) $i$, :'pb1', :'org_a'),
  '23503', null, 'a variant of A cannot be attached to a product of B');
select throws_ok(format($i$ insert into public.product_media (product_id, organization_id, file_id) values (%L, %L, gen_random_uuid()) $i$, :'pb1', :'org_a'),
  '23503', null, 'media of A cannot be attached to a product of B (it would satisfy B''s publish check)');
select throws_ok(format($i$ insert into public.product_collection_items (collection_id, product_id, organization_id) values (%L, %L, %L) $i$, :'col_b', :'pa1', :'org_a'),
  '23503', null, 'A cannot put its products into a collection of B');
select throws_ok(format($i$ insert into public.products (organization_id, name, slug, category_id) values (%L, 'Foreign cat', 'foreign-cat', %L) $i$, :'org_a', :'cat_b'),
  '23503', null, 'a product of A cannot use a category of B');
select throws_ok(format($i$ update public.products set category_id = %L where id = %L $i$, :'cat_b', :'pa1'),
  '23503', null, 'a product of A cannot be moved into a category of B');
select throws_like(format($i$ insert into public.product_categories (organization_id, parent_id, name, slug, path, depth) values (%L, %L, 'Under B', 'under-b', 'x', 1) $i$, :'org_a', :'cat_b'),
  'CATALOG_CATEGORY_NOT_FOUND:%', 'a category of A cannot hang under a category of B');
select throws_ok(format($i$ insert into public.products (organization_id, name, slug, is_published, published_at) values (%L, 'Sneaky', 'sneaky', true, now()) $i$, :'org_a'),
  'P0001', 'FORBIDDEN: publish flags change only through catalog_set_published', 'a direct insert cannot list a product without product.publish');
select throws_like(format('select public.catalog_save_product(%L::jsonb)', jsonb_build_object('id', gen_random_uuid(), 'organizationId', :'org_a', 'name', 'Probe', 'slug', 'probe',
  'status', 'active', 'categoryId', :'cat_b', 'variants', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'sku', 'PROBE', 'sellingMinor', 1, 'isDefault', true)))::text),
  'CATALOG_CATEGORY_NOT_FOUND:%', 'catalog_save_product refuses a category of another organization with its code');
select tests.clear_auth();
select is((select count(*) from public.product_variants where product_id = :'pb1'::uuid), 1::bigint, 'B''s product still has only its own variant');
select is((select count(*) from public.products where slug = 'probe'), 0::bigint, 'nothing was saved with a foreign category');

-- Viewer: reads but never writes
select tests.authenticate_as(:'viewer_a'::uuid);
select is((select count(*) from public.products where organization_id = :'org_a'::uuid), 3::bigint, 'viewer reads products of own organization');
select throws_ok(format($i$ insert into public.products (organization_id, name, slug) values (%L, 'Hack', 'viewer-hack') $i$, :'org_a'),
  '42501', null, 'viewer (product.view only) cannot insert products');
update public.products set name = 'viewer-hacked' where id = :'pa1'::uuid;
select tests.clear_auth();
select is((select name from public.products where id = :'pa1'::uuid), 'Masala Chai', 'viewer update is a no-op');

-- -----------------------------------------------------------------------------
-- Constraints (superuser)
-- -----------------------------------------------------------------------------
select throws_ok(format($i$ insert into public.product_variants (product_id, organization_id, sku, selling_minor) values (%L, %L, 'CHAI-250', 1) $i$, :'pa2', :'org_a'),
  '23505', null, 'SKU is unique per organization among active variants');
select lives_ok(format($i$ insert into public.product_variants (product_id, organization_id, sku, selling_minor, is_active) values (%L, %L, 'CHAI-250', 1, false) $i$, :'pa2', :'org_a'),
  'a retired variant may keep a SKU another product now uses');
select throws_ok(format($i$ insert into public.product_variants (product_id, organization_id, sku, barcode, selling_minor) values (%L, %L, 'OTHER', '890', 1) $i$, :'pa2', :'org_a'),
  '23505', null, 'barcode is unique per organization');
select throws_ok(format($i$ insert into public.product_variants (product_id, organization_id, sku, mrp_minor, selling_minor) values (%L, %L, 'OVER', 100, 101) $i$, :'pa2', :'org_a'),
  '23514', null, 'selling price cannot exceed MRP');
select throws_ok(format($i$ insert into public.product_variants (product_id, organization_id, sku, selling_minor, is_default) values (%L, %L, 'SECOND-DEFAULT', 1, true) $i$, :'pa1', :'org_a'),
  '23505', null, 'only one active default variant per product');
select throws_ok(format($i$ insert into public.products (organization_id, name, slug, status, is_published, published_at) values (%L, 'X', 'x-draft', 'draft', true, now()) $i$, :'org_a'),
  '23514', null, 'only active products can be published');
select throws_ok(format($i$ insert into public.products (organization_id, name, slug, is_featured) values (%L, 'X', 'x-feat', true) $i$, :'org_a'),
  '23514', null, 'featured requires published');
select throws_ok(format($i$ insert into public.products (organization_id, name, slug, hsn_sac) values (%L, 'X', 'x-hsn', '12') $i$, :'org_a'),
  '23514', null, 'HSN/SAC codes have 4 to 8 digits');
select throws_ok(format($i$ insert into public.products (organization_id, name, slug, status) values (%L, 'X', 'x-arch', 'archived') $i$, :'org_a'),
  '23514', null, 'archived products carry deleted_at');
select throws_ok(format($i$ insert into public.products (organization_id, name, slug) values (%L, 'X', 'masala-chai') $i$, :'org_a'),
  '23505', null, 'product slug is unique per organization');
select throws_ok(format($i$ insert into public.product_categories (organization_id, name, slug, path, depth) values (%L, 'Food 2', 'food', 'x', 1) $i$, :'org_a'),
  '23505', null, 'root category slugs are unique (null parents are not distinct)');
select lives_ok(format($i$ insert into public.product_categories (organization_id, parent_id, name, slug, path, depth) values (%L, %L, 'Food again', 'food', %L, 2) $i$, :'org_a', :'cat_drinks', :'cat_drinks' || '/x'),
  'the same slug is allowed under another parent');
select throws_ok(format($i$ insert into public.product_categories (organization_id, parent_id, name, slug, path, depth) values (%L, %L, 'Deep', 'deep', 'x/y/z/w/v', 5) $i$, :'org_a', :'cat_l4'),
  '23514', null, 'categories are at most four levels deep');
select throws_like(format($i$ insert into public.product_categories (organization_id, parent_id, name, slug, path, depth) values (%L, %L, 'Deep', 'deep', 'x', 1) $i$, :'org_a', :'cat_l4'),
  'CATALOG_CATEGORY_TOO_DEEP:%', 'a forged depth cannot slip a fifth level in: depth comes from the parent');
select is((select path || '|' || depth from public.product_categories where slug = 'food' and parent_id = :'cat_drinks'::uuid),
  :'cat_drinks' || '/' || (select id from public.product_categories where slug = 'food' and parent_id = :'cat_drinks'::uuid) || '|2',
  'path and depth are derived from the parent, whatever the writer sent');
select tests.authenticate_as(:'manager_a'::uuid);
select throws_ok(format('update public.product_categories set parent_id = %L where id = %L', :'cat_drinks', :'cat_food'),
  'P0001', 'FORBIDDEN: categories move only through catalog_move_category', 'a direct re-parent is refused (it would skip re-pathing the subtree)');
select throws_ok(format('update public.product_categories set path = %L where id = %L', :'cat_b', :'cat_food'),
  'P0001', 'FORBIDDEN: categories move only through catalog_move_category', 'a forged path is refused');
select lives_ok(format('update public.product_categories set name = %L where id = %L', 'Food & more', :'cat_food'), 'renaming still works directly');
select tests.clear_auth();
update public.product_categories set name = 'Food' where id = :'cat_food'::uuid;
select throws_ok(format($i$ insert into public.product_collections (organization_id, name, slug, visible_from, visible_until) values (%L, 'W', 'w', now(), now() - interval '1 day') $i$, :'org_a'),
  '23514', null, 'a visibility window must end after it starts');
select throws_ok(format($i$ insert into public.product_media (product_id, organization_id, file_id, kind, is_primary) values (%L, %L, gen_random_uuid(), 'video', true) $i$, :'pa1', :'org_a'),
  '23514', null, 'the primary media item must be an image');

-- -----------------------------------------------------------------------------
-- catalog_save_product (as manager A: product.manage, no product.publish)
-- -----------------------------------------------------------------------------
select format($j${"id":"%s","organizationId":"%s","type":"product","name":"Cotton Tee","slug":"cotton-tee","description":"Soft","status":"active","categoryId":null,"tags":["cotton"],"hsnSac":"6109","taxRateBp":1200,"cessBp":0,"isTaxInclusive":false,"unit":"pcs","hasVariants":true,"optionAxes":[{"name":"Size","values":["S","M"]}],"attributes":{"Material":"Cotton"},"isPublished":true,"isFeatured":true,"publishedAt":null,"primaryImageFileId":"%s","deletedAt":null,
  "variants":[{"id":"%s","name":"S","options":{"Size":"S"},"sku":"TEE-S","barcode":"111","currency":"INR","mrpMinor":59900,"sellingMinor":49900,"costMinor":20000,"wholesaleTiers":[{"minQty":10,"priceMinor":45000}],"isDefault":true,"isActive":true,"trackInventory":true,"reorderLevelScaled":5000},
              {"id":"%s","name":"M","options":{"Size":"M"},"sku":"TEE-M","barcode":null,"currency":"INR","mrpMinor":null,"sellingMinor":49900,"costMinor":null,"wholesaleTiers":[],"isDefault":false,"isActive":true,"trackInventory":false,"reorderLevelScaled":null}],
  "media":[{"id":"%s","fileId":"%s","kind":"image","sortOrder":0,"altText":"Front","isPrimary":true}]}$j$,
  :'p3', :'org_a', :'file_a1', gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), :'file_a1') as p3_json \gset

select tests.authenticate_as(:'viewer_a'::uuid);
select throws_ok(format('select public.catalog_save_product(%L::jsonb)', :'p3_json'), 'P0001', 'FORBIDDEN: product.manage required', 'viewer cannot save products');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select throws_ok(format('select public.catalog_save_product(%L::jsonb)', :'p3_json'), 'P0001', 'FORBIDDEN: product.manage required', 'owner B cannot save into A');
select tests.clear_auth();

select tests.authenticate_as(:'manager_a'::uuid);
select public.catalog_save_product(:'p3_json'::jsonb, null, '{}', 'corr-1', 'form-1') as saved \gset
select is((:'saved'::jsonb ->> 'id')::uuid, :'p3'::uuid, 'save_product inserts and returns the product');
select is((:'saved'::jsonb ->> 'is_published')::boolean, false, 'publish flags in the payload are ignored on insert');
select is(jsonb_array_length(:'saved'::jsonb -> 'product_variants'), 2, 'both variants were written');
select is(jsonb_array_length(:'saved'::jsonb -> 'product_media'), 1, 'media was written');
select is((select count(*) from public.product_variants where product_id = :'p3'::uuid and is_default and is_active), 1::bigint, 'exactly one default variant');
select is((select primary_image_file_id from public.products where id = :'p3'::uuid), :'file_a1'::uuid, 'primary image recorded');
select is((select created_by from public.products where id = :'p3'::uuid), :'manager_a'::uuid, 'created_by is the actor');
select is((select wholesale_tiers from public.product_variants where sku = 'TEE-S'), '[{"minQty": 10, "priceMinor": 45000}]'::jsonb, 'wholesale tiers stored as given');
-- The outbox is the service role's (members hold no privilege on it), so it is read as superuser.
select tests.clear_auth();
select is((select count(*) from public.outbox_events where payload ->> 'productId' = :'p3'), 0::bigint, 'creating a product appends no event');
select tests.authenticate_as(:'manager_a'::uuid);
select is((public.catalog_save_product(jsonb_set(:'p3_json'::jsonb, '{id}', to_jsonb(gen_random_uuid()::text)), null, '{}', 'corr-1', 'form-1') ->> 'id')::uuid, :'p3'::uuid,
  'a repeated idempotency key returns the first product');
select is((select count(*) from public.products where organization_id = :'org_a'::uuid and name = 'Cotton Tee'), 1::bigint, 'the retry created nothing');
select throws_like(format('select public.catalog_save_product(%L::jsonb)', (:'p3_json'::jsonb || '{"id":"00000000-0000-4000-8000-00000000aaaa","slug":"masala-chai"}'::jsonb)::text),
  'CATALOG_SLUG_TAKEN:%', 'a taken slug is refused with its code');
select throws_like(format('select public.catalog_save_product(%L::jsonb)',
  (jsonb_set(jsonb_set(:'p3_json'::jsonb, '{id}', '"00000000-0000-4000-8000-00000000aaab"'), '{slug}', '"other-tee"') || jsonb_build_object('variants', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'sku', 'CHAI-250', 'options', jsonb_build_object('Size', 'S'), 'currency', 'INR', 'sellingMinor', 1, 'isDefault', true, 'isActive', true))))::text),
  'CATALOG_SKU_TAKEN:%', 'a SKU used by another product is refused');
select throws_like(format('select public.catalog_save_product(%L::jsonb)',
  (jsonb_set(jsonb_set(:'p3_json'::jsonb, '{id}', '"00000000-0000-4000-8000-00000000aaac"'), '{slug}', '"no-variants"') || '{"variants":[]}'::jsonb)::text),
  'CATALOG_NO_VARIANTS:%', 'a product needs at least one active variant');

-- update with optimistic concurrency and events
select public.catalog_save_product(jsonb_set(:'saved'::jsonb - 'product_variants' - 'product_media' || jsonb_build_object('name', 'Cotton Tee Classic', 'organizationId', :'org_a', 'taxRateBp', 1200, 'hsnSac', '6109', 'optionAxes', :'saved'::jsonb -> 'option_axes', 'hasVariants', true, 'primaryImageFileId', :'file_a1',
    'variants', (select jsonb_agg(jsonb_build_object('id', v ->> 'id', 'name', v ->> 'name', 'options', v -> 'options', 'sku', v ->> 'sku', 'barcode', v ->> 'barcode', 'currency', v ->> 'currency', 'mrpMinor', v -> 'mrp_minor', 'sellingMinor', v -> 'selling_minor', 'costMinor', v -> 'cost_minor', 'wholesaleTiers', v -> 'wholesale_tiers', 'isDefault', v -> 'is_default', 'isActive', v -> 'is_active', 'trackInventory', v -> 'track_inventory', 'reorderLevelScaled', v -> 'reorder_level_scaled')) from jsonb_array_elements(:'saved'::jsonb -> 'product_variants') v),
    'media', (select jsonb_agg(jsonb_build_object('id', m ->> 'id', 'fileId', m ->> 'file_id', 'kind', m ->> 'kind', 'sortOrder', m -> 'sort_order', 'altText', m ->> 'alt_text', 'isPrimary', m -> 'is_primary')) from jsonb_array_elements(:'saved'::jsonb -> 'product_media') m)),
  '{categoryId}', to_jsonb(:'cat_food'::text)), 1, array['name', 'category'], 'corr-2') as saved2 \gset
select is((:'saved2'::jsonb ->> 'version')::integer, 2, 'update bumps the version once');
select is(:'saved2'::jsonb ->> 'name', 'Cotton Tee Classic', 'details updated');
select is((:'saved2'::jsonb ->> 'category_id')::uuid, :'cat_food'::uuid, 'category updated');
select is(jsonb_array_length(:'saved2'::jsonb -> 'product_variants'), 2, 'variants kept their ids and count');
select tests.clear_auth();
select is((select payload -> 'changedFields' from public.outbox_events where name = 'ProductUpdated' and payload ->> 'productId' = :'p3'), '["name", "category"]'::jsonb, 'ProductUpdated carries the changed fields');
select is((select correlation_id from public.outbox_events where name = 'ProductUpdated' and payload ->> 'productId' = :'p3'), 'corr-2', 'event carries the correlation id');
select tests.authenticate_as(:'manager_a'::uuid);
select throws_like(format('select public.catalog_save_product(%L::jsonb, 1)', :'p3_json'), 'CONFLICT:%', 'a stale version is refused');
select throws_like(format('select public.catalog_save_product(%L::jsonb, 1)', (:'p3_json'::jsonb || '{"id":"00000000-0000-4000-8000-00000000dead"}'::jsonb)::text), 'CATALOG_PRODUCT_NOT_FOUND:%', 'updating an unknown product reports not found');

-- manager cannot flip publish flags directly nor through the save function
select throws_ok(format('update public.products set is_published = true, published_at = now() where id = %L', :'pa1'), 'P0001', 'FORBIDDEN: publish flags change only through catalog_set_published', 'direct publish updates are refused by the trigger');
select throws_ok(format('select public.catalog_set_published(%L, true)', :'pa1'), 'P0001', 'FORBIDDEN: product.publish required', 'manager without product.publish cannot publish');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- catalog_set_published (as publisher A: product.publish, no product.manage)
-- -----------------------------------------------------------------------------
select version as pa1_version from public.products where id = :'pa1'::uuid \gset
select tests.authenticate_as(:'publisher_a'::uuid);
select throws_like(format('select public.catalog_set_published(%L, true)', :'pa2'), 'CATALOG_NOT_PUBLISHABLE:%', 'draft products cannot be published');
select throws_like(format('select public.catalog_set_published(%L, true)', :'pa4'), 'CATALOG_MEDIA_REQUIRED:%', 'publishing needs at least one image');
select throws_like(format('select public.catalog_set_published(%L, false, true)', :'pa1'), 'CATALOG_NOT_PUBLISHED:%', 'featuring needs publishing');
select throws_like(format('select public.catalog_set_published(%L, true)', :'pb1'), 'CATALOG_PRODUCT_NOT_FOUND:%', 'a product of B is invisible to the publisher of A (no lock, no existence oracle)');
select public.catalog_set_published(:'pa1'::uuid, true, false, 'corr-pub') as pub \gset
select is((:'pub'::jsonb ->> 'is_published')::boolean, true, 'product published');
select ok((:'pub'::jsonb ->> 'published_at') is not null, 'published_at set');
select is((select version from public.products where id = :'pa1'::uuid), :'pa1_version'::integer + 1, 'publishing bumps the version once');
select is((public.catalog_set_published(:'pa1'::uuid, true, false) ->> 'version')::integer, :'pa1_version'::integer + 1, 'publishing twice is a no-op');
select is((public.catalog_set_published(:'pa1'::uuid, true, true) ->> 'is_featured')::boolean, true, 'featured flag set');
select is((public.catalog_set_published(:'pa1'::uuid, false) ->> 'is_featured')::boolean, false, 'unpublishing clears featured');
select is((select published_at from public.products where id = :'pa1'::uuid), null, 'unpublishing clears published_at');
select public.catalog_set_published(:'pa1'::uuid, true, true) as pub2 \gset
select throws_like(format('select public.catalog_save_product(%L::jsonb)', :'p3_json'), 'FORBIDDEN:%', 'publisher cannot save products');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'ProductPublished' and payload ->> 'productId' = :'pa1'), 2::bigint, 'ProductPublished appended once per publish');
select is((select payload from public.outbox_events where name = 'ProductPublished' and payload ->> 'productId' = :'pa1' order by created_at limit 1), jsonb_build_object('organizationId', :'org_a', 'productId', :'pa1'), 'ProductPublished payload matches the catalog');
select is((select actor_id from public.outbox_events where name = 'ProductPublished' and payload ->> 'productId' = :'pa1' order by created_at limit 1), :'publisher_a'::uuid, 'event actor is the publisher');
select is((select payload -> 'changedFields' from public.outbox_events where name = 'ProductUpdated' and payload ->> 'productId' = :'pa1'), '["isFeatured"]'::jsonb, 'featuring appends ProductUpdated(isFeatured)');
select is((select count(*) from public.outbox_events where name = 'ProductUnpublished' and payload ->> 'productId' = :'pa1'), 1::bigint, 'ProductUnpublished appended');

-- deactivating a published product through the save function unpublishes it
select tests.authenticate_as(:'manager_a'::uuid);
select public.catalog_save_product(jsonb_build_object('id', :'pa1', 'organizationId', :'org_a', 'type', 'product', 'name', 'Masala Chai', 'slug', 'masala-chai', 'status', 'draft', 'categoryId', :'cat_snacks', 'tags', '["tea"]'::jsonb, 'hsnSac', '0902', 'taxRateBp', 500, 'cessBp', 0, 'isTaxInclusive', false, 'unit', 'pcs', 'hasVariants', false, 'optionAxes', '[]'::jsonb, 'attributes', '{}'::jsonb, 'primaryImageFileId', :'file_a1', 'isPublished', true, 'isFeatured', true,
  'variants', jsonb_build_array(jsonb_build_object('id', :'va1', 'name', null, 'options', '{}'::jsonb, 'sku', 'CHAI-250', 'barcode', '890', 'currency', 'INR', 'mrpMinor', 12000, 'sellingMinor', 10000, 'costMinor', 6000, 'wholesaleTiers', '[]'::jsonb, 'isDefault', true, 'isActive', true, 'trackInventory', true, 'reorderLevelScaled', null)),
  'media', jsonb_build_array(jsonb_build_object('id', :'ma1', 'fileId', :'file_a1', 'kind', 'image', 'sortOrder', 0, 'altText', null, 'isPrimary', true))),
  (select version from public.products where id = :'pa1'::uuid), array['status'], 'corr-3') as deactivated \gset
select is((:'deactivated'::jsonb ->> 'is_published')::boolean, false, 'a product that leaves active is unpublished');
select is((:'deactivated'::jsonb ->> 'status'), 'draft', 'status changed to draft');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'ProductUnpublished' and payload ->> 'productId' = :'pa1'), 2::bigint, 'deactivation appends ProductUnpublished');
select tests.authenticate_as(:'manager_a'::uuid);
select public.catalog_save_product(jsonb_set(:'deactivated'::jsonb - 'product_variants' - 'product_media' || jsonb_build_object('organizationId', :'org_a', 'taxRateBp', 500, 'hsnSac', '0902', 'primaryImageFileId', :'file_a1', 'hasVariants', false, 'optionAxes', '[]'::jsonb, 'categoryId', :'cat_snacks', 'tags', '["tea"]'::jsonb,
  'variants', jsonb_build_array(jsonb_build_object('id', :'va1', 'name', null, 'options', '{}'::jsonb, 'sku', 'CHAI-250', 'barcode', '890', 'currency', 'INR', 'mrpMinor', 12000, 'sellingMinor', 10000, 'costMinor', 6000, 'wholesaleTiers', '[]'::jsonb, 'isDefault', true, 'isActive', true, 'trackInventory', true, 'reorderLevelScaled', null)),
  'media', jsonb_build_array(jsonb_build_object('id', :'ma1', 'fileId', :'file_a1', 'kind', 'image', 'sortOrder', 0, 'altText', null, 'isPrimary', true))), '{status}', '"active"'), (:'deactivated'::jsonb ->> 'version')::integer, array['status']) as reactivated \gset
select is((:'reactivated'::jsonb ->> 'status'), 'active', 'product active again (still unpublished)');
select is((:'reactivated'::jsonb ->> 'is_published')::boolean, false, 'reactivation does not republish');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- catalog_count_products
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'viewer_a'::uuid);
select is(public.catalog_count_products(:'org_a'::uuid), 4, 'count covers live products of A');
select throws_like(format('select public.catalog_count_products(%L)', :'org_b'), 'FORBIDDEN:%', 'members cannot count another organization');
select tests.clear_auth();
update public.products set status = 'archived', deleted_at = now() where id = :'pa4'::uuid;
select is(public.catalog_count_products(:'org_a'::uuid), 3, 'archived products leave the count');
select is(app.billing_count('products', :'org_a'::uuid, now()), 3, 'billing usage counts the same rows');

-- -----------------------------------------------------------------------------
-- Categories: move keeps every descendant path; cycles and depth refused; delete reassigns
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'manager_a'::uuid);
select public.catalog_move_category(:'org_a'::uuid, :'cat_snacks'::uuid, :'cat_drinks'::uuid) as moved \gset
select is(:'moved'::jsonb ->> 'path', :'cat_drinks' || '/' || :'cat_snacks', 'moved category has the new path');
select is((:'moved'::jsonb ->> 'depth')::integer, 2, 'moved category has the new depth');
select is((select path from public.product_categories where id = :'cat_l4'::uuid), :'cat_drinks' || '/' || :'cat_snacks' || '/' || :'cat_chips' || '/' || :'cat_l4', 'descendant paths follow the move');
select is((select depth from public.product_categories where id = :'cat_l4'::uuid), 4, 'descendant depth recomputed');
select is((select version from public.product_categories where id = :'cat_chips'::uuid), 2, 'descendants are versioned by the trigger');
select throws_like(format('select public.catalog_move_category(%L, %L, %L)', :'org_a', :'cat_drinks', :'cat_chips'), 'CATALOG_CATEGORY_CYCLE:%', 'moving under a descendant is a cycle');
select throws_like(format('select public.catalog_move_category(%L, %L, %L)', :'org_a', :'cat_snacks', :'cat_snacks'), 'CATALOG_CATEGORY_CYCLE:%', 'moving under itself is a cycle');
select throws_like(format('select public.catalog_move_category(%L, %L, %L)', :'org_a', :'cat_drinks', :'cat_food'), 'CATALOG_CATEGORY_TOO_DEEP:%', 'a move that pushes a descendant to level five is refused');
select throws_like(format('select public.catalog_move_category(%L, %L, null)', :'org_a', :'cat_b'), 'CATALOG_CATEGORY_NOT_FOUND:%', 'categories of another organization are invisible');
select throws_like(format('select public.catalog_move_category(%L, %L, %L)', :'org_a', :'cat_food', gen_random_uuid()), 'CATALOG_CATEGORY_NOT_FOUND:%', 'an unknown parent is refused');
select is((public.catalog_move_category(:'org_a'::uuid, :'cat_snacks'::uuid, :'cat_drinks'::uuid) ->> 'version')::integer, 2, 'moving to the same parent changes nothing');
select is((public.catalog_move_category(:'org_a'::uuid, :'cat_chips'::uuid, null) ->> 'depth')::integer, 1, 'a subtree moves to the root');
select is((select depth from public.product_categories where id = :'cat_l4'::uuid), 2, 'descendant depth shrinks with the move');
update public.products set category_id = :'cat_l4'::uuid where id = :'p3'::uuid;
select throws_like(format('select public.catalog_delete_category(%L, %L, %L)', :'org_a', :'cat_chips', :'cat_l4'), 'CATALOG_CATEGORY_CYCLE:%', 'products cannot be reassigned into the deleted subtree');
select public.catalog_delete_category(:'org_a'::uuid, :'cat_chips'::uuid, :'cat_food'::uuid) as removal \gset
select is(:'removal'::jsonb, '{"deletedCategories": 2, "reassignedProducts": 1}'::jsonb, 'delete soft-deletes the subtree and reassigns its products');
select is((select category_id from public.products where id = :'p3'::uuid), :'cat_food'::uuid, 'product moved to the target category');
select is((select count(*) from public.product_categories where id in (:'cat_chips'::uuid, :'cat_l4'::uuid) and deleted_at is not null), 2::bigint, 'subtree rows are soft-deleted');
select throws_like(format('select public.catalog_delete_category(%L, %L, null)', :'org_a', :'cat_chips'), 'CATALOG_CATEGORY_NOT_FOUND:%', 'a deleted category cannot be deleted again');
select is((public.catalog_delete_category(:'org_a'::uuid, :'cat_drinks'::uuid, null) ->> 'reassignedProducts')::integer, 1, 'deleting Drinks (with Snacks under it) reassigns Masala Chai to no category');
select is((select category_id from public.products where id = :'pa1'::uuid), null, 'product left uncategorised');
select tests.clear_auth();
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like(format('select public.catalog_delete_category(%L, %L, null)', :'org_a', :'cat_food'), 'FORBIDDEN:%', 'viewer cannot delete categories');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Collections
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'manager_a'::uuid);
select public.catalog_save_collection(jsonb_build_object('id', :'col_a', 'organizationId', :'org_a', 'name', 'New arrivals', 'slug', 'new-arrivals', 'description', null, 'visibleFrom', '2026-10-20T00:00:00Z', 'visibleUntil', null, 'sortOrder', 1, 'isFeatured', false, 'coverFileId', null, 'deletedAt', null, 'productIds', jsonb_build_array(:'p3', :'pa1'))) as col \gset
select is((:'col'::jsonb ->> 'slug'), 'new-arrivals', 'collection saved');
select is(:'col'::jsonb -> 'product_collection_items', jsonb_build_array(jsonb_build_object('product_id', :'p3', 'sort_order', 0), jsonb_build_object('product_id', :'pa1', 'sort_order', 1)), 'items keep the given order');
select public.catalog_save_collection(jsonb_build_object('id', :'col_a', 'organizationId', :'org_a', 'name', 'Festive', 'slug', 'new-arrivals', 'description', 'x', 'visibleFrom', null, 'visibleUntil', null, 'sortOrder', 1, 'isFeatured', true, 'coverFileId', null, 'deletedAt', null, 'productIds', jsonb_build_array(:'pa1')), 1) as col2 \gset
select is((:'col2'::jsonb ->> 'version')::integer, 2, 'collection update bumps the version');
select throws_ok(format($i$ insert into public.product_collection_items (collection_id, product_id, organization_id) values (%L, %L, %L) $i$, :'col_a', :'pb1', :'org_a'),
  '23503', null, 'a collection of A cannot hold a product of B, even inserted directly');
select is(jsonb_array_length(:'col2'::jsonb -> 'product_collection_items'), 1, 'items replaced');
select throws_like(format('select public.catalog_save_collection(%L::jsonb, 1)', (:'col2'::jsonb - 'product_collection_items' || jsonb_build_object('organizationId', :'org_a', 'productIds', '[]'::jsonb))::text), 'CONFLICT:%', 'stale collection version refused');
select throws_like(format('select public.catalog_save_collection(%L::jsonb)', jsonb_build_object('id', gen_random_uuid(), 'organizationId', :'org_a', 'name', 'X', 'slug', 'with-foreign', 'productIds', jsonb_build_array(:'pb1'))::text), 'CATALOG_PRODUCT_NOT_FOUND:%', 'products of another organization cannot be collected');
select throws_like(format('select public.catalog_save_collection(%L::jsonb)', jsonb_build_object('id', gen_random_uuid(), 'organizationId', :'org_a', 'name', 'X', 'slug', 'new-arrivals', 'productIds', '[]'::jsonb)::text), 'CATALOG_SLUG_TAKEN:%', 'collection slugs are unique per organization');
select throws_like(format('select public.catalog_save_collection(%L::jsonb)', jsonb_build_object('id', gen_random_uuid(), 'organizationId', :'org_a', 'name', 'X', 'slug', 'bad-window', 'visibleFrom', '2026-11-01T00:00:00Z', 'visibleUntil', '2026-10-01T00:00:00Z', 'productIds', '[]'::jsonb)::text), 'VALIDATION_FAILED:%', 'an inverted window is refused');
select tests.clear_auth();
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like(format('select public.catalog_save_collection(%L::jsonb)', jsonb_build_object('id', gen_random_uuid(), 'organizationId', :'org_a', 'name', 'X', 'slug', 'v', 'productIds', '[]'::jsonb)::text), 'FORBIDDEN:%', 'viewer cannot save collections');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Import: preview reports, commit writes, SKUs dedupe, foreign SKUs refused
-- -----------------------------------------------------------------------------
select jsonb_build_array(
  jsonb_build_object('ref', 'CHAI', 'name', 'Masala Chai', 'type', 'product', 'unit', 'pcs', 'description', null, 'tags', '["tea","hot"]'::jsonb, 'hsnSac', '0902', 'taxRateBp', 500, 'cessBp', 0, 'isTaxInclusive', false, 'status', 'active', 'categoryId', :'cat_food', 'hasVariants', true, 'optionAxes', '[{"name":"Size","values":["250 g","500 g"]}]'::jsonb,
    'variants', jsonb_build_array(
      jsonb_build_object('rowNumber', 2, 'sku', 'CHAI-250', 'barcode', '890', 'name', null, 'options', '{"Size":"250 g"}'::jsonb, 'currency', 'INR', 'mrpMinor', 13000, 'sellingMinor', 11000, 'costMinor', null, 'wholesaleTiers', '[]'::jsonb, 'trackInventory', true, 'reorderLevelScaled', null),
      jsonb_build_object('rowNumber', 3, 'sku', 'CHAI-500', 'barcode', null, 'name', null, 'options', '{"Size":"500 g"}'::jsonb, 'currency', 'INR', 'mrpMinor', null, 'sellingMinor', 20000, 'costMinor', null, 'wholesaleTiers', '[]'::jsonb, 'trackInventory', true, 'reorderLevelScaled', null))),
  jsonb_build_object('ref', 'MUG', 'name', 'Mug', 'type', 'product', 'unit', 'pcs', 'description', 'Ceramic', 'tags', '[]'::jsonb, 'hsnSac', null, 'taxRateBp', 1800, 'cessBp', 0, 'isTaxInclusive', false, 'status', 'draft', 'categoryId', null, 'hasVariants', false, 'optionAxes', '[]'::jsonb,
    'variants', jsonb_build_array(jsonb_build_object('rowNumber', 4, 'sku', 'MUG', 'barcode', null, 'name', null, 'options', '{}'::jsonb, 'currency', 'INR', 'mrpMinor', null, 'sellingMinor', 19900, 'costMinor', null, 'wholesaleTiers', '[]'::jsonb, 'trackInventory', true, 'reorderLevelScaled', null)))
)::text as import_rows \gset

select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like(format('select public.catalog_import(%L, %L::jsonb, %L)', :'org_a', :'import_rows', 'preview'), 'FORBIDDEN:%', 'viewer cannot import');
select tests.clear_auth();
select tests.authenticate_as(:'manager_a'::uuid);
select throws_like(format('select public.catalog_import(%L, %L::jsonb, %L)', :'org_a', :'import_rows', 'overwrite'), 'VALIDATION_FAILED:%', 'mode must be preview or commit');
select public.catalog_import(:'org_a'::uuid, :'import_rows'::jsonb, 'preview') as preview \gset
select is((select jsonb_agg(r ->> 'action' order by (r ->> 'rowNumber')::int) from jsonb_array_elements(:'preview'::jsonb) r), '["update", "create", "create"]'::jsonb, 'preview reports update/create per row');
select is((select r ->> 'productId' from jsonb_array_elements(:'preview'::jsonb) r where (r ->> 'rowNumber')::int = 3), :'pa1', 'a new SKU on an existing product points at that product');
select is((select r ->> 'productId' from jsonb_array_elements(:'preview'::jsonb) r where (r ->> 'rowNumber')::int = 4), null, 'a new product has no id yet');
select is((select count(*) from public.products where organization_id = :'org_a'::uuid and name = 'Mug'), 0::bigint, 'preview writes nothing');
select is((select selling_minor from public.product_variants where id = :'va1'::uuid), 10000::bigint, 'preview changes no prices');
select public.catalog_import(:'org_a'::uuid, :'import_rows'::jsonb, 'commit', 'corr-import') as committed \gset
select is((select jsonb_agg(r ->> 'action' order by (r ->> 'rowNumber')::int) from jsonb_array_elements(:'committed'::jsonb) r), '["update", "create", "create"]'::jsonb, 'commit reports the same actions');
select is((select selling_minor from public.product_variants where id = :'va1'::uuid), 11000::bigint, 'existing SKU repriced');
select is((select count(*) from public.product_variants where product_id = :'pa1'::uuid and is_active), 2::bigint, 'new SKU added as a variant');
select is((select has_variants from public.products where id = :'pa1'::uuid), true, 'product gained options');
select is((select option_axes from public.products where id = :'pa1'::uuid), '[{"name":"Size","values":["250 g","500 g"]}]'::jsonb, 'option axes merged');
select is((select tags from public.products where id = :'pa1'::uuid), array['tea', 'hot'], 'tags replaced by the file');
select is((select count(*) from public.products where organization_id = :'org_a'::uuid and name = 'Mug' and status = 'draft' and slug = 'mug'), 1::bigint, 'new product created with a derived slug');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'ProductUpdated' and payload ->> 'productId' = :'pa1' and payload -> 'changedFields' = '["import"]'), 1::bigint, 'import appends ProductUpdated for updated products');
select tests.authenticate_as(:'manager_a'::uuid);
select public.catalog_import(:'org_a'::uuid, :'import_rows'::jsonb, 'commit') as again \gset
select is((select jsonb_agg(r ->> 'action' order by (r ->> 'rowNumber')::int) from jsonb_array_elements(:'again'::jsonb) r), '["update", "update", "update"]'::jsonb, 'a second commit updates by SKU instead of duplicating');
select is((select count(*) from public.products where organization_id = :'org_a'::uuid and name = 'Mug'), 1::bigint, 'no duplicate product on re-import');
select public.catalog_import(:'org_a'::uuid, jsonb_build_array(jsonb_build_object('ref', 'MIX', 'name', 'Mix', 'type', 'product', 'unit', 'pcs', 'tags', '[]'::jsonb, 'taxRateBp', 0, 'cessBp', 0, 'isTaxInclusive', false, 'status', 'active', 'hasVariants', true, 'optionAxes', '[{"name":"Size","values":["A","B"]}]'::jsonb,
  'variants', jsonb_build_array(jsonb_build_object('rowNumber', 2, 'sku', 'CHAI-250', 'options', '{"Size":"A"}'::jsonb, 'currency', 'INR', 'sellingMinor', 1), jsonb_build_object('rowNumber', 3, 'sku', 'MUG', 'options', '{"Size":"B"}'::jsonb, 'currency', 'INR', 'sellingMinor', 1)))), 'commit') as mixed \gset
select is((select jsonb_agg(r -> 'issues' -> 0 ->> 'code') from jsonb_array_elements(:'mixed'::jsonb) r), '["SKU_IN_OTHER_PRODUCT", "SKU_IN_OTHER_PRODUCT"]'::jsonb, 'SKUs spanning two products are refused row by row');
select public.catalog_import(:'org_a'::uuid, jsonb_build_array(jsonb_build_object('ref', 'BAD', 'name', 'Bad', 'type', 'product', 'unit', 'pcs', 'tags', '[]'::jsonb, 'taxRateBp', 0, 'cessBp', 0, 'isTaxInclusive', false, 'status', 'active', 'hasVariants', false, 'optionAxes', '[]'::jsonb,
  'variants', jsonb_build_array(jsonb_build_object('rowNumber', 2, 'sku', 'BAD-1', 'options', '{}'::jsonb, 'currency', 'INR', 'mrpMinor', 100, 'sellingMinor', 200)))), 'commit') as bad \gset
select is(:'bad'::jsonb -> 0 -> 'issues' -> 0 ->> 'code', 'CATALOG_SELLING_ABOVE_MRP', 'a constraint failure becomes an error row with the catalog code');
select is((select count(*) from public.products where organization_id = :'org_a'::uuid and name = 'Bad'), 0::bigint, 'the failed group left nothing behind');
select is((select jsonb_array_length(public.catalog_import(:'org_a'::uuid, jsonb_build_array(jsonb_build_object('ref', 'PLAIN', 'name', 'Masala Chai', 'type', 'product', 'unit', 'pcs', 'tags', '[]'::jsonb, 'taxRateBp', 0, 'cessBp', 0, 'isTaxInclusive', false, 'status', 'active', 'hasVariants', false, 'optionAxes', '[]'::jsonb,
  'variants', jsonb_build_array(jsonb_build_object('rowNumber', 2, 'sku', 'CHAI-250', 'options', '{}'::jsonb, 'currency', 'INR', 'sellingMinor', 1)))), 'preview'))), 1, 'preview of a plain row for an option product returns one row');
select is((public.catalog_import(:'org_a'::uuid, jsonb_build_array(jsonb_build_object('ref', 'PLAIN', 'name', 'Masala Chai', 'type', 'product', 'unit', 'pcs', 'tags', '[]'::jsonb, 'taxRateBp', 0, 'cessBp', 0, 'isTaxInclusive', false, 'status', 'active', 'hasVariants', false, 'optionAxes', '[]'::jsonb,
  'variants', jsonb_build_array(jsonb_build_object('rowNumber', 2, 'sku', 'CHAI-250', 'options', '{}'::jsonb, 'currency', 'INR', 'sellingMinor', 1)))), 'preview') -> 0 -> 'issues' -> 0 ->> 'code'), 'OPTIONS_REQUIRED', 'rows without options cannot update an option product');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Bulk edit
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like(format('select public.catalog_bulk_edit(%L, array[%L]::uuid[], %L::jsonb)', :'org_a', :'pa1', '{"status":"draft"}'), 'FORBIDDEN:%', 'viewer cannot bulk edit');
select tests.clear_auth();
select tests.authenticate_as(:'manager_a'::uuid);
select throws_like(format('select public.catalog_bulk_edit(%L, array[%L]::uuid[], %L::jsonb)', :'org_a', :'pa1', '{}'), 'CATALOG_EMPTY_PATCH:%', 'an empty patch is refused');
select throws_like(format('select public.catalog_bulk_edit(%L, array[%L]::uuid[], %L::jsonb)', :'org_a', :'pa1', '{"setCategory":true,"categoryId":"00000000-0000-4000-8000-00000000dead"}'), 'CATALOG_CATEGORY_NOT_FOUND:%', 'an unknown category is refused up front');
update public.product_variants set mrp_minor = 49900 where sku = 'TEE-S';
select public.catalog_bulk_edit(:'org_a'::uuid, array[:'pa1'::uuid, :'p3'::uuid, :'pa1'::uuid, gen_random_uuid()], '{"price":{"field":"selling","percent":"10","rounding":"none"}}'::jsonb, 'corr-bulk') as bulk \gset
select is((select jsonb_agg(jsonb_build_array(o ->> 'status', o ->> 'reason')) from jsonb_array_elements(:'bulk'::jsonb) o), '[["updated", null], ["skipped", "CATALOG_SELLING_ABOVE_MRP"], ["skipped", "CATALOG_PRODUCT_NOT_FOUND"]]'::jsonb, 'bulk edit reports updated, skipped (MRP) and missing products once each');
select is((select selling_minor from public.product_variants where id = :'va1'::uuid), 12100::bigint, 'selling price raised by 10% (11000 -> 12100)');
select is((select selling_minor from public.product_variants where sku = 'TEE-S'), 49900::bigint, 'the skipped product kept its prices');
select tests.clear_auth();
select is((select payload -> 'changedFields' from public.outbox_events where name = 'ProductUpdated' and correlation_id = 'corr-bulk'), '["pricing"]'::jsonb, 'bulk price edit appends ProductUpdated(pricing)');
select is((public.catalog_set_published(:'pa1'::uuid, true) ->> 'is_published')::boolean, true, 'service context republishes Masala Chai before the status edit');
select tests.authenticate_as(:'manager_a'::uuid);
select public.catalog_bulk_edit(:'org_a'::uuid, array[:'pa1'::uuid], '{"tax":{"taxRateBasisPoints":1200,"isTaxInclusive":true},"setCategory":true,"categoryId":null,"addTags":["Sale","tea"],"removeTags":["hot"],"status":"draft"}'::jsonb) as bulk2 \gset
select is(:'bulk2'::jsonb -> 0 ->> 'status', 'updated', 'tax, tags and status applied');
select is((select tax_rate_bp || '/' || is_tax_inclusive::text || '/' || array_to_string(tags, ',') || '/' || status from public.products where id = :'pa1'::uuid), '1200/true/tea,sale/draft', 'tax merged, tags added and removed, status changed');
select is((select is_published from public.products where id = :'pa1'::uuid), false, 'a product moved to draft is unpublished');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'ProductUnpublished' and payload ->> 'productId' = :'pa1'), 3::bigint, 'bulk deactivation appends ProductUnpublished');
select tests.authenticate_as(:'manager_a'::uuid);
select is((public.catalog_bulk_edit(:'org_a'::uuid, array[:'pa1'::uuid], '{"addTags":["sale"],"status":"draft"}'::jsonb) -> 0 ->> 'reason'), 'NO_CHANGE', 'a patch that changes nothing is reported as skipped');
select is((public.catalog_bulk_edit(:'org_a'::uuid, array[:'pa4'::uuid], '{"status":"active"}'::jsonb) -> 0 ->> 'reason'), 'INVALID_STATE_TRANSITION', 'archived products are skipped');
select is((public.catalog_bulk_edit(:'org_a'::uuid, array[:'p3'::uuid], '{"price":{"field":"cost","percent":"-50","rounding":"rupee"}}'::jsonb) -> 0 ->> 'status'), 'updated', 'cost repriced');
select is((select cost_minor from public.product_variants where sku = 'TEE-S'), 10000::bigint, 'cost halved and rounded to the rupee');
select is((select cost_minor from public.product_variants where sku = 'TEE-M'), null::bigint, 'variants without a cost are left alone');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Read functions (as viewer A; RLS applies)
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'viewer_a'::uuid);
select public.catalog_list_products(:'org_a'::uuid, '{"status":"all"}'::jsonb, 'name', 2, null) as page1 \gset
select is((select jsonb_agg(p ->> 'name') from jsonb_array_elements(:'page1'::jsonb) p), '["Bare Service", "Cotton Tee Classic"]'::jsonb, 'list by name returns the first page in order');
select public.catalog_list_products(:'org_a'::uuid, '{"status":"all"}'::jsonb, 'name', 10, jsonb_build_object('key', 'cotton tee classic', 'id', :'p3')) as page2 \gset
select is((select jsonb_agg(p ->> 'name') from jsonb_array_elements(:'page2'::jsonb) p), '["Draft Latte", "Masala Chai", "Mug"]'::jsonb, 'the cursor continues after the last row');
select is(jsonb_array_length(public.catalog_list_products(:'org_a'::uuid, '{}'::jsonb, 'newest', 10, null)), 4, 'default listing hides archived products');
select is(jsonb_array_length(public.catalog_list_products(:'org_a'::uuid, '{"status":"draft"}'::jsonb, 'newest', 10, null)), 3, 'status filter');
select is(jsonb_array_length(public.catalog_list_products(:'org_a'::uuid, '{"text":"chai-500"}'::jsonb, 'newest', 10, null)), 1, 'text filter matches SKUs');
select is(jsonb_array_length(public.catalog_list_products(:'org_a'::uuid, jsonb_build_object('categoryId', :'cat_food'), 'newest', 10, null)), 1, 'category filter');
select is(jsonb_array_length(public.catalog_list_products(:'org_a'::uuid, jsonb_build_object('collectionId', :'col_a'), 'newest', 10, null)), 1, 'collection filter');
select is(jsonb_array_length(public.catalog_list_products(:'org_a'::uuid, '{"tag":"sale"}'::jsonb, 'newest', 10, null)), 1, 'tag filter');
select is(jsonb_array_length(public.catalog_list_products(:'org_b'::uuid, '{}'::jsonb, 'newest', 10, null)), 0, 'RLS hides another organization from the list function');
select is(jsonb_array_length(:'page1'::jsonb -> 0 -> 'product_variants'), 1, 'listed products embed their variants');
select public.catalog_search(:'org_a'::uuid, 'tee', 10, false) as hits \gset
select is((select jsonb_agg(h ->> 'sku' order by h ->> 'sku') from jsonb_array_elements(:'hits'::jsonb) h), '["TEE-M", "TEE-S"]'::jsonb, 'search finds both tee variants by SKU prefix');
select is((select jsonb_agg(round((h ->> 'score')::numeric, 3) order by h ->> 'sku') from jsonb_array_elements(:'hits'::jsonb) h), '[0.900, 0.900]'::jsonb, 'prefix matches score 0.9');
select is(jsonb_array_length(public.catalog_search(:'org_a'::uuid, 'latte', 10, false)), 0, 'drafts are hidden by default');
select is(jsonb_array_length(public.catalog_search(:'org_a'::uuid, 'latte', 10, true)), 1, 'drafts can be included');
select is((public.catalog_search(:'org_a'::uuid, 'coton tee', 10, false) -> 0 ->> 'productId')::uuid, :'p3'::uuid, 'trigram similarity tolerates a typo');
select is((public.catalog_search(:'org_a'::uuid, '111', 10, false) -> 0 ->> 'score')::numeric, 1::numeric, 'an exact barcode match scores 1');
select is(jsonb_array_length(public.catalog_search(:'org_a'::uuid, 'tee', 1, false)), 1, 'search respects the limit');
select is(public.catalog_search(:'org_a'::uuid, '   ', 10, false), '[]'::jsonb, 'blank queries return nothing');
select is(public.catalog_lookup_barcode(:'org_a'::uuid, '111') ->> 'sku', 'TEE-S', 'barcode lookup returns the variant snapshot');
select is(public.catalog_lookup_barcode(:'org_a'::uuid, ' tee-m ') ->> 'variantName', 'M', 'lookup also matches SKUs case-insensitively');
select is(public.catalog_lookup_barcode(:'org_a'::uuid, '111') ->> 'categoryPath', 'Food', 'snapshot carries the category name path');
select is(public.catalog_lookup_barcode(:'org_a'::uuid, 'LATTE'), null, 'draft products are not sellable');
select is(public.catalog_lookup_barcode(:'org_b'::uuid, '890'), null, 'lookup never crosses organizations');
select public.catalog_snapshots(:'org_a'::uuid, array[:'va1'::uuid, (select id from public.product_variants where sku = 'TEE-S'), gen_random_uuid()]) as snaps \gset
select is(jsonb_array_length(:'snaps'::jsonb), 2, 'snapshots for known active variants only');
select is((select s ->> 'sellingMinor' from jsonb_array_elements(:'snaps'::jsonb) s where s ->> 'sku' = 'TEE-S'), '49900', 'snapshot carries minor units');
select is((select s -> 'wholesaleTiers' from jsonb_array_elements(:'snaps'::jsonb) s where s ->> 'sku' = 'TEE-S'), '[{"minQty": 10, "priceMinor": 45000}]'::jsonb, 'snapshot carries wholesale tiers');
select is(public.catalog_snapshots(:'org_b'::uuid, array[:'va1'::uuid]), '[]'::jsonb, 'snapshots of another organization are invisible');
select tests.clear_auth();

-- Service context (no JWT): functions run without an actor
select is((public.catalog_set_published(:'p3'::uuid, true) ->> 'is_published')::boolean, true, 'service context publishes without an actor');
select is((select actor_id from public.outbox_events where name = 'ProductPublished' and payload ->> 'productId' = :'p3'), null::uuid, 'service-side event carries no actor');

-- -----------------------------------------------------------------------------
-- Anonymous callers: no table reads, no function calls (Supabase's default EXECUTE grant to anon is
-- revoked by name), and the functions refuse anon even if a grant slips back in
-- -----------------------------------------------------------------------------
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'catalog\_%' and has_function_privilege('anon', p.oid, 'execute')),
  'anon cannot execute any catalog function');
select is((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'catalog\_%' and has_function_privilege('authenticated', p.oid, 'execute')),
  12::bigint, 'members can execute the twelve catalog functions (each checks permissions inside)');
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app' and p.proname in ('catalog_write_variants', 'catalog_write_media', 'catalog_import_group', 'catalog_lock_category_tree', 'catalog_check_variants')
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
  'internal write helpers are not executable by API roles');
-- The full matrix: every catalog function in public and app with the roles meant to call it (the pure
-- helpers keep PUBLIC execute: constraints, the generated search column and the read functions use
-- them). An unlisted catalog function fails.
with matrix(fn, anon_may, authenticated_may, service_may) as (values
  ('public.catalog_save_product(jsonb, integer, text[], text, text)', false, true, true),
  ('public.catalog_set_published(uuid, boolean, boolean, text)', false, true, true),
  ('public.catalog_count_products(uuid)', false, true, true),
  ('public.catalog_move_category(uuid, uuid, uuid)', false, true, true),
  ('public.catalog_delete_category(uuid, uuid, uuid)', false, true, true),
  ('public.catalog_save_collection(jsonb, integer)', false, true, true),
  ('public.catalog_list_products(uuid, jsonb, text, integer, jsonb)', false, true, true),
  ('public.catalog_search(uuid, text, integer, boolean)', false, true, true),
  ('public.catalog_lookup_barcode(uuid, text)', false, true, true),
  ('public.catalog_snapshots(uuid, uuid[])', false, true, true),
  ('public.catalog_import(uuid, jsonb, text, text)', false, true, true),
  ('public.catalog_bulk_edit(uuid, uuid[], jsonb, text)', false, true, true),
  ('app.catalog_require(uuid, text)', false, true, true),
  ('app.catalog_free_product_slug(uuid, text)', false, true, true),
  ('app.catalog_category_name_path(uuid)', false, true, true),
  ('app.catalog_product_json(uuid)', false, true, true),
  ('app.catalog_collection_json(uuid)', false, true, true),
  ('app.catalog_snapshot_json(uuid)', false, true, true),
  ('app.catalog_is_anonymous()', false, false, false),
  ('app.catalog_check_variants(uuid)', false, false, false),
  ('app.catalog_write_variants(uuid, uuid, jsonb, uuid)', false, false, false),
  ('app.catalog_write_media(uuid, uuid, jsonb, uuid)', false, false, false),
  ('app.catalog_import_group(uuid, jsonb, text, uuid, text)', false, false, false),
  ('app.catalog_lock_category_tree(uuid)', false, false, false),
  ('app.catalog_guard_category_tree()', false, false, false),
  ('app.catalog_protect_publish_columns()', false, false, false),
  ('app.catalog_slugify(text)', true, true, true),
  ('app.catalog_error_code(text, text, text)', true, true, true),
  ('app.catalog_apply_percent(bigint, numeric, text)', true, true, true),
  ('app.catalog_canonical_options(jsonb, jsonb)', true, true, true),
  ('app.catalog_import_errors(jsonb, text, text)', true, true, true),
  ('app.catalog_merge_axes(jsonb, jsonb)', true, true, true),
  ('app.catalog_search_vector(text, text[])', true, true, true),
  ('app.catalog_tiers_valid(jsonb)', true, true, true),
  ('app.catalog_tiers_within(jsonb, bigint)', true, true, true),
  ('app.catalog_variant_name(jsonb, jsonb)', true, true, true)
), problems as (
  select r.role || ' ' || m.fn as problem
  from matrix m
  cross join lateral (values ('anon', m.anon_may), ('authenticated', m.authenticated_may), ('service_role', m.service_may)) as r(role, expected)
  where has_function_privilege(r.role, m.fn, 'execute') <> r.expected
  union all
  select 'unlisted ' || p.oid::regprocedure::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'app') and p.proname like 'catalog\_%'
    and p.oid not in (select m.fn::regprocedure::oid from matrix m)
)
select is((select array_agg(problem order by problem) from problems), null::text[],
  'execute grants match the matrix for every catalog function');
select is(
  (select array_agg(r.role || ' ' || t.tbl || ' ' || p.priv order by t.tbl, r.role, p.priv)
   from (values ('public.product_categories'), ('public.products'), ('public.product_variants'),
                ('public.product_media'), ('public.product_collections'), ('public.product_collection_items')) as t(tbl)
   cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger'), ('maintain')) as p(priv)
   cross join (values ('anon'), ('authenticated')) as r(role)
   where has_table_privilege(r.role, t.tbl, p.priv) <> (r.role = 'authenticated' and p.priv in ('select', 'insert', 'update', 'delete'))),
  null::text[], 'anon holds no table privilege; members hold the four operations their policies govern');
select tests.authenticate_as_anon();
select throws_ok('select count(*) from public.products', '42501', null, 'anon cannot read products');
select throws_ok(format('select public.catalog_count_products(%L)', :'org_a'), '42501', null, 'anon cannot count products of an organization');
select tests.clear_auth();
grant execute on function public.catalog_count_products(uuid), public.catalog_bulk_edit(uuid, uuid[], jsonb, text) to anon;
select tests.authenticate_as_anon();
select throws_like(format('select public.catalog_count_products(%L)', :'org_a'), 'UNAUTHENTICATED:%', 'a stray grant still does not let anon count products');
select tests.clear_auth();
set local role anon;
select throws_like(format('select public.catalog_count_products(%L)', :'org_a'), 'UNAUTHENTICATED:%', 'the anon role without any JWT is refused too');
select throws_like(format('select public.catalog_bulk_edit(%L, array[%L]::uuid[], %L::jsonb)', :'org_a', :'pa1', '{"status":"draft"}'), 'UNAUTHENTICATED:%', 'write functions refuse the anon role without a JWT');
reset role;
revoke execute on function public.catalog_count_products(uuid), public.catalog_bulk_edit(uuid, uuid[], jsonb, text) from anon;

-- -----------------------------------------------------------------------------
-- Third tenant: wholesale tier invariants, import keeps tiers, tax codes by type, list guards and
-- the category tree lock (fresh organization, so the counts above stay untouched)
-- -----------------------------------------------------------------------------
select tests.create_user('cat-owner-c@example.com') as owner_c \gset
select tests.create_org(:'owner_c'::uuid, 'cat-c') as org_c \gset
select gen_random_uuid() as pt1, gen_random_uuid() as vt1, gen_random_uuid() as ps1, gen_random_uuid() as vs1,
       gen_random_uuid() as cc1, gen_random_uuid() as cc2 \gset
insert into public.products (id, organization_id, type, name, slug, status, hsn_sac, tax_rate_bp) values
  (:'pt1'::uuid, :'org_c'::uuid, 'product', 'Tiered Tea', 'tiered-tea', 'active', '0902', 500),
  (:'ps1'::uuid, :'org_c'::uuid, 'service', 'Repair', 'repair', 'active', '998714', 1800);
insert into public.product_variants (id, product_id, organization_id, sku, mrp_minor, selling_minor, wholesale_tiers, is_default) values
  (:'vt1'::uuid, :'pt1'::uuid, :'org_c'::uuid, 'TIER-1', 50000, 30000, '[{"minQty": 10, "priceMinor": 45000}]', true),
  (:'vs1'::uuid, :'ps1'::uuid, :'org_c'::uuid, 'SVC-2', null, 20000, '[]', true);

select throws_ok(format($i$ insert into public.product_variants (product_id, organization_id, sku, mrp_minor, selling_minor, wholesale_tiers) values (%L, %L, 'TIER-X', 100, 50, '[{"minQty": 5, "priceMinor": 150}]') $i$, :'pt1', :'org_c'),
  '23514', null, 'a wholesale price above the MRP is refused by the table');
select throws_ok(format($i$ insert into public.product_variants (product_id, organization_id, sku, selling_minor, wholesale_tiers) values (%L, %L, 'TIER-Y', 50, '[{"minQty": 5, "priceMinor": 40}, {"minQty": 5, "priceMinor": 30}]') $i$, :'pt1', :'org_c'),
  '23514', null, 'tier quantities must strictly increase');
select throws_ok(format($i$ insert into public.product_variants (product_id, organization_id, sku, selling_minor, wholesale_tiers) values (%L, %L, 'TIER-Z', 50, '[{"minQty": 2.5, "priceMinor": 40}]') $i$, :'pt1', :'org_c'),
  '23514', null, 'tier quantities are whole numbers');

select tests.authenticate_as(:'owner_c'::uuid);
select is((public.catalog_bulk_edit(:'org_c'::uuid, array[:'pt1'::uuid], '{"price":{"field":"mrp","percent":"-20"}}'::jsonb) -> 0 ->> 'reason'),
  'CATALOG_SELLING_ABOVE_MRP', 'an MRP cut below a wholesale tier is skipped like the in-memory adapter does');
select is((select mrp_minor from public.product_variants where id = :'vt1'::uuid), 50000::bigint, 'the skipped product kept its MRP');
select is((public.catalog_bulk_edit(:'org_c'::uuid, array[:'ps1'::uuid], '{"tax":{"hsnSac":"0902"}}'::jsonb) -> 0 ->> 'reason'),
  'CATALOG_INVALID_TAX', 'a goods HSN code is refused for a service');
select is((public.catalog_bulk_edit(:'org_c'::uuid, array[:'pt1'::uuid], '{"tax":{"hsnSac":"998714"}}'::jsonb) -> 0 ->> 'reason'),
  'CATALOG_INVALID_TAX', 'a SAC code is refused for goods');
select is((public.catalog_bulk_edit(:'org_c'::uuid, array[:'ps1'::uuid], '{"tax":{"hsnSac":"998713"}}'::jsonb) -> 0 ->> 'status'),
  'updated', 'a SAC code is accepted for a service');

select jsonb_build_array(jsonb_build_object('ref', 'TIER', 'name', 'Tiered Tea', 'type', 'product', 'unit', 'pcs', 'tags', '[]'::jsonb, 'hsnSac', '0902', 'taxRateBp', 500, 'cessBp', 0,
  'isTaxInclusive', false, 'status', 'active', 'hasVariants', false, 'optionAxes', '[]'::jsonb,
  'variants', jsonb_build_array(jsonb_build_object('rowNumber', 2, 'sku', 'TIER-1', 'options', '{}'::jsonb, 'currency', 'INR', 'mrpMinor', 60000, 'sellingMinor', 32000, 'wholesaleTiers', '[]'::jsonb)))) as tier_rows \gset
select is((public.catalog_import(:'org_c'::uuid, :'tier_rows'::jsonb, 'commit') -> 0 ->> 'action'), 'update', 'an import updates the tiered variant by SKU');
select is((select selling_minor || '/' || mrp_minor || '/' || wholesale_tiers::text from public.product_variants where id = :'vt1'::uuid),
  '32000/60000/[{"minQty": 10, "priceMinor": 45000}]', 'the import repriced the variant and kept its wholesale tiers (the CSV has no tier column)');
select is((public.catalog_import(:'org_c'::uuid, jsonb_set(:'tier_rows'::jsonb, '{0,variants,0,mrpMinor}', '40000'), 'commit') -> 0 -> 'issues' -> 0 ->> 'code'),
  'CATALOG_SELLING_ABOVE_MRP', 'an imported MRP below a kept tier is an error row');

select throws_like(format('select public.catalog_list_products(%L, %L::jsonb, %L, 10, null)', :'org_c', '{}', 'price'), 'VALIDATION_FAILED:%', 'an unknown sort is refused');
select is((select jsonb_agg(p ->> 'name') from jsonb_array_elements(public.catalog_list_products(:'org_c'::uuid, '{}'::jsonb, 'name', 10,
  jsonb_build_object('key', 'Repair', 'id', :'ps1'))) p), '["Tiered Tea"]'::jsonb, 'a name cursor works with the raw, mixed-case name');
select tests.clear_auth();

-- Every tree write takes the organization's advisory lock (rows are seeded with the trigger off)
select (hashtextextended('catalog.category_tree:' || :'org_c', 0) >> 32) & 4294967295 as tree_hi,
       hashtextextended('catalog.category_tree:' || :'org_c', 0) & 4294967295 as tree_lo \gset
alter table public.product_categories disable trigger product_categories_guard_tree;
insert into public.product_categories (id, organization_id, parent_id, name, slug, path, depth) values
  (:'cc1'::uuid, :'org_c'::uuid, null, 'Root one', 'root-one', :'cc1', 1),
  (:'cc2'::uuid, :'org_c'::uuid, null, 'Root two', 'root-two', :'cc2', 1);
alter table public.product_categories enable trigger product_categories_guard_tree;
select ok(not exists (select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and classid::bigint = :tree_hi and objid::bigint = :tree_lo),
  'the tree of C is not locked yet');
select is((public.catalog_move_category(:'org_c'::uuid, :'cc2'::uuid, :'cc1'::uuid) ->> 'depth')::integer, 2, 'the move under the other root succeeds');
select ok(exists (select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted and classid::bigint = :tree_hi and objid::bigint = :tree_lo),
  'catalog_move_category holds the tree lock of C until commit, serialising crossing moves and inserts');
select throws_like(format('select public.catalog_move_category(%L, %L, %L)', :'org_c', :'cc1', :'cc2'), 'CATALOG_CATEGORY_CYCLE:%',
  'the crossing move (root one under root two) now sees the first move and is refused as a cycle');
select public.catalog_delete_category(:'org_c'::uuid, :'cc2'::uuid, null) as removed_c \gset
select throws_like(format($i$ insert into public.product_categories (organization_id, parent_id, name, slug, path, depth) values (%L, %L, 'Orphan', 'orphan', 'x', 1) $i$, :'org_c', :'cc2'),
  'CATALOG_CATEGORY_NOT_FOUND:%', 'nothing can be created under a deleted category');

-- -----------------------------------------------------------------------------
-- RLS re-checks product.view: a member whose role lacks it (accountant) sees no catalog rows
-- -----------------------------------------------------------------------------
select tests.create_user('cat-accountant@example.com') as accountant_a \gset
select tests.add_member(:'org_a'::uuid, :'accountant_a'::uuid, 'accountant');
select tests.authenticate_as(:'accountant_a'::uuid);
select is((select count(*) from public.products), 0::bigint, 'a member without product.view reads no products');
select is((select count(*) from public.product_variants), 0::bigint, 'nor variants, so no costs or wholesale prices');
select is((select count(*) from public.product_categories) + (select count(*) from public.product_media)
  + (select count(*) from public.product_collections) + (select count(*) from public.product_collection_items), 0::bigint,
  'nor categories, media, collections or collection items');
select is(public.catalog_list_products(:'org_a'::uuid, '{}'::jsonb, 'newest', 10, null), '[]'::jsonb, 'the security-invoker read functions return nothing either');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Variant structure (app.catalog_check_variants and the identity rules of the write helpers), the
-- create idempotency lock, import parity with the TypeScript importer, barcode-first lookup and tags
-- -----------------------------------------------------------------------------
select gen_random_uuid() as kurta, gen_random_uuid() as kv1, gen_random_uuid() as kv2, gen_random_uuid() as mc1,
       gen_random_uuid() as pm, gen_random_uuid() as vma, gen_random_uuid() as vmb, gen_random_uuid() as px, gen_random_uuid() as py \gset
insert into public.product_media (id, product_id, organization_id, file_id, kind, is_primary) values (:'mc1'::uuid, :'pt1'::uuid, :'org_c'::uuid, gen_random_uuid(), 'image', true);
select jsonb_build_object('id', :'kurta', 'organizationId', :'org_c', 'type', 'product', 'name', 'Kurta', 'slug', 'kurta', 'status', 'active', 'unit', 'pcs',
  'hasVariants', true, 'optionAxes', '[{"name":"Size","values":["S","M"]},{"name":"Colour","values":["Red","Blue"]}]'::jsonb,
  'variants', jsonb_build_array(
    jsonb_build_object('id', :'kv1', 'name', 'S / Red', 'options', '{"Size":"S","Colour":"Red"}'::jsonb, 'sku', 'KURTA-S-R', 'currency', 'INR', 'sellingMinor', 99900, 'isDefault', true, 'isActive', true),
    jsonb_build_object('id', :'kv2', 'name', 'M / Red', 'options', '{"Size":"M","Colour":"Red"}'::jsonb, 'sku', 'KURTA-M-R', 'currency', 'INR', 'sellingMinor', 99900, 'isDefault', false, 'isActive', true)),
  'media', '[]'::jsonb) as kurta_json \gset
select (hashtextextended('catalog.create_product:' || :'org_c' || ':c-form-1', 0) >> 32) & 4294967295 as idem_hi,
       hashtextextended('catalog.create_product:' || :'org_c' || ':c-form-1', 0) & 4294967295 as idem_lo \gset

select tests.authenticate_as(:'owner_c'::uuid);
select throws_like(format('select public.catalog_save_product(%L::jsonb)', jsonb_set(:'kurta_json'::jsonb, '{variants,1,options}', '{"Size":"S","Colour":"Red"}')::text),
  'CATALOG_DUPLICATE_VARIANT:%', 'two active variants with one option combination are refused');
select throws_like(format('select public.catalog_save_product(%L::jsonb)', jsonb_set(:'kurta_json'::jsonb, '{variants,1,options}', '{"Size":"M"}')::text),
  'CATALOG_INVALID_OPTIONS:%', 'a variant must name a value of every axis');
select throws_like(format('select public.catalog_save_product(%L::jsonb)', jsonb_set(:'kurta_json'::jsonb, '{variants,1,options}', '{"Size":"XL","Colour":"Red"}')::text),
  'CATALOG_INVALID_OPTIONS:%', 'a value must be on its axis');
select throws_like(format('select public.catalog_save_product(%L::jsonb)', (:'kurta_json'::jsonb || '{"hasVariants":false,"optionAxes":[]}'::jsonb
  || jsonb_build_object('variants', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'sku', 'PLAIN-1', 'sellingMinor', 1, 'isDefault', true),
                                                       jsonb_build_object('id', gen_random_uuid(), 'sku', 'PLAIN-2', 'sellingMinor', 1))))::text),
  'CATALOG_INVALID_OPTIONS:%', 'a product without options has exactly one active variant');
select throws_like(format('select public.catalog_save_product(%L::jsonb)', jsonb_set(:'kurta_json'::jsonb, '{variants,1,id}', to_jsonb(:'kv1'::text))::text),
  'CATALOG_DUPLICATE_VARIANT:%', 'one id twice in the payload is refused instead of collapsing two variants into one row');
select throws_like(format('select public.catalog_save_product(%L::jsonb)', jsonb_set(:'kurta_json'::jsonb, '{variants,1,id}', to_jsonb(:'vs1'::text))::text),
  'CATALOG_VARIANT_NOT_FOUND:%', 'the id of another product''s variant is refused instead of being dropped silently');
select throws_like(format('select public.catalog_save_product(%L::jsonb)', (:'kurta_json'::jsonb || jsonb_build_object('media',
  jsonb_build_array(jsonb_build_object('id', :'mc1', 'fileId', gen_random_uuid(), 'kind', 'image', 'sortOrder', 0, 'isPrimary', true))))::text),
  'CATALOG_INVALID_MEDIA:%', 'the id of another product''s media item is refused too');
select tests.clear_auth();
select ok(not exists (select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and classid::bigint = :idem_hi and objid::bigint = :idem_lo),
  'no create lock is held before the create');
select tests.authenticate_as(:'owner_c'::uuid);
select is((public.catalog_save_product(:'kurta_json'::jsonb, null, '{}', null, 'c-form-1') ->> 'id')::uuid, :'kurta'::uuid, 'a valid option product is saved');
select tests.clear_auth();
select ok(exists (select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted and classid::bigint = :idem_hi and objid::bigint = :idem_lo),
  'a keyed create holds its advisory lock until commit: a concurrent retry waits, then finds the stored key');
select is((select product_id::text || '/' || sku from public.product_variants where id = :'vs1'::uuid), :'ps1' || '/SVC-2', 'the refused saves left the other product''s variant alone');

-- import: options in the axis spelling, derived names, the default kept although another row comes first
select tests.authenticate_as(:'owner_c'::uuid);
select jsonb_build_array(jsonb_build_object('ref', 'KURTA', 'name', 'Kurta', 'type', 'product', 'unit', 'pcs', 'tags', '[]'::jsonb, 'taxRateBp', 0, 'cessBp', 0,
  'isTaxInclusive', false, 'status', 'active', 'hasVariants', true, 'optionAxes', '[{"name":"size","values":["m","s","l"]},{"name":"colour","values":["red"]}]'::jsonb,
  'variants', jsonb_build_array(
    jsonb_build_object('rowNumber', 2, 'sku', 'KURTA-M-R', 'options', '{"size":"m","colour":"red"}'::jsonb, 'currency', 'INR', 'sellingMinor', 89900),
    jsonb_build_object('rowNumber', 3, 'sku', 'KURTA-S-R', 'options', '{"size":"s","colour":"red"}'::jsonb, 'currency', 'INR', 'sellingMinor', 89900),
    jsonb_build_object('rowNumber', 4, 'sku', 'KURTA-L-R', 'options', '{"size":"l","colour":"red"}'::jsonb, 'currency', 'INR', 'sellingMinor', 89900)))) as kurta_rows \gset
select is((select jsonb_agg(r ->> 'action' order by (r ->> 'rowNumber')::int) from jsonb_array_elements(public.catalog_import(:'org_c'::uuid, :'kurta_rows'::jsonb, 'commit')) r),
  '["update", "update", "create"]'::jsonb, 'a mixed-case file updates two variants and adds a third');
select is((select option_axes from public.products where id = :'kurta'::uuid), '[{"name": "Size", "values": ["S", "M", "l"]}, {"name": "Colour", "values": ["Red", "Blue"]}]'::jsonb,
  'axes keep their spelling and gain the new value');
select is((select jsonb_object_agg(sku, jsonb_build_array(name, options, is_default)) from public.product_variants where product_id = :'kurta'::uuid and is_active),
  jsonb_build_object('KURTA-S-R', jsonb_build_array('S / Red', '{"Size": "S", "Colour": "Red"}'::jsonb, true),
                     'KURTA-M-R', jsonb_build_array('M / Red', '{"Size": "M", "Colour": "Red"}'::jsonb, false),
                     'KURTA-L-R', jsonb_build_array('l / Red', '{"Size": "l", "Colour": "Red"}'::jsonb, false)),
  'options are stored in the axis spelling, unnamed variants are named after them, and the default stays the default');
select is((select jsonb_agg(r -> 'issues' -> 0 ->> 'code') from jsonb_array_elements(public.catalog_import(:'org_c'::uuid, jsonb_build_array(jsonb_build_object('ref', 'KURTA', 'name', 'Kurta',
  'type', 'product', 'unit', 'pcs', 'tags', '[]'::jsonb, 'taxRateBp', 0, 'cessBp', 0, 'isTaxInclusive', false, 'status', 'active', 'hasVariants', true,
  'optionAxes', '[{"name":"Size","values":["S"]},{"name":"Colour","values":["Red"]}]'::jsonb,
  'variants', jsonb_build_array(jsonb_build_object('rowNumber', 2, 'sku', 'KURTA-S-R', 'options', '{"Size":"S","Colour":"Red"}'::jsonb, 'currency', 'INR', 'sellingMinor', 1),
                                jsonb_build_object('rowNumber', 3, 'sku', 'KURTA-S-X', 'options', '{"Size":"S","Colour":"Red"}'::jsonb, 'currency', 'INR', 'sellingMinor', 1)))), 'commit')) r),
  '["CATALOG_DUPLICATE_VARIANT", "CATALOG_DUPLICATE_VARIANT"]'::jsonb, 'an import cannot add a second variant with the same options');
select is((select jsonb_agg(r -> 'issues' -> 0 ->> 'code') from jsonb_array_elements(public.catalog_import(:'org_c'::uuid, jsonb_build_array(jsonb_build_object('ref', 'KURTA', 'name', 'Kurta',
  'type', 'product', 'unit', 'pcs', 'tags', '[]'::jsonb, 'taxRateBp', 0, 'cessBp', 0, 'isTaxInclusive', false, 'status', 'active', 'hasVariants', true,
  'optionAxes', '[{"name":"Size","values":["M"]},{"name":"Colour","values":["Red"]},{"name":"Fit","values":["Slim"]}]'::jsonb,
  'variants', jsonb_build_array(jsonb_build_object('rowNumber', 2, 'sku', 'KURTA-M-R', 'options', '{"Size":"M","Colour":"Red","Fit":"Slim"}'::jsonb, 'currency', 'INR', 'sellingMinor', 1)))), 'commit')) r),
  '["CATALOG_INVALID_OPTIONS"]'::jsonb, 'a new axis is refused while kept variants have no value for it');
select is((select count(*) from public.product_variants where product_id = :'kurta'::uuid and is_active and selling_minor = 89900), 3::bigint, 'the refused imports changed nothing');
select is((public.catalog_import(:'org_c'::uuid, jsonb_set(:'tier_rows'::jsonb, '{0,variants,0,currency}', '"USD"'), 'commit') -> 0 -> 'issues' -> 0 ->> 'code'),
  'CATALOG_INVALID_PRICING', 'a row that switches the currency cannot keep wholesale tiers priced in the old one');
select is((select currency::text from public.product_variants where id = :'vt1'::uuid), 'INR', 'the tiered variant kept its currency');
select tests.clear_auth();

-- the default fallback picks the first row of the file, not the oldest variant (a product left with
-- two variants and no options; its rows are a day old, the imported one is new)
insert into public.products (id, organization_id, name, slug, status) values (:'pm'::uuid, :'org_c'::uuid, 'Mixed Pack', 'mixed-pack', 'active');
insert into public.product_variants (id, product_id, organization_id, sku, selling_minor, is_default, created_at) values
  (:'vma'::uuid, :'pm'::uuid, :'org_c'::uuid, 'MIX-A', 100, true, now() - interval '1 day'),
  (:'vmb'::uuid, :'pm'::uuid, :'org_c'::uuid, 'MIX-B', 100, false, now() - interval '1 day');
select tests.authenticate_as(:'owner_c'::uuid);
select is((select jsonb_agg(r ->> 'action' order by (r ->> 'rowNumber')::int) from jsonb_array_elements(public.catalog_import(:'org_c'::uuid, jsonb_build_array(jsonb_build_object(
  'ref', 'MIX', 'name', 'Mixed Pack', 'type', 'product', 'unit', 'pcs', 'tags', '[]'::jsonb, 'taxRateBp', 0, 'cessBp', 0, 'isTaxInclusive', false, 'status', 'active',
  'hasVariants', true, 'optionAxes', '[{"name":"Size","values":["Small","Big"]}]'::jsonb,
  'variants', jsonb_build_array(jsonb_build_object('rowNumber', 2, 'sku', 'MIX-NEW', 'options', '{"Size":"Small"}'::jsonb, 'currency', 'INR', 'sellingMinor', 100),
                                jsonb_build_object('rowNumber', 3, 'sku', 'MIX-B', 'options', '{"Size":"Big"}'::jsonb, 'currency', 'INR', 'sellingMinor', 100)))), 'commit')) r),
  '["create", "update"]'::jsonb, 'switching to options adds the new row and updates the known one');
select is((select string_agg(sku || ':' || is_active || ':' || is_default, ',' order by sku) from public.product_variants where product_id = :'pm'::uuid),
  'MIX-A:false:false,MIX-B:true:false,MIX-NEW:true:true', 'the retired default hands over to the first row of the file, as in the TypeScript importer');
select tests.clear_auth();

-- GST codes match the type on every write path, not only in TypeScript and bulk edit
select throws_ok(format($i$ insert into public.products (organization_id, type, name, slug, hsn_sac) values (%L, 'service', 'Tea service', 'tea-service', '0902') $i$, :'org_c'),
  '23514', null, 'a service cannot carry a goods HSN code, even inserted directly');
select tests.authenticate_as(:'owner_c'::uuid);
select throws_like(format('select public.catalog_save_product(%L::jsonb)', (:'kurta_json'::jsonb || jsonb_build_object('id', gen_random_uuid(), 'slug', 'sac-kurta', 'hsnSac', '998714',
  'variants', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'name', 'S / Red', 'options', '{"Size":"S","Colour":"Red"}'::jsonb, 'sku', 'SAC-KURTA', 'sellingMinor', 1, 'isDefault', true))))::text),
  'CATALOG_INVALID_TAX:%', 'catalog_save_product refuses a SAC code on goods with the catalog code');
select tests.clear_auth();

-- tiers keep exact quantities; barcodes win over look-alike SKUs; bulk tags are normalised
select throws_ok(format($i$ insert into public.product_variants (product_id, organization_id, sku, selling_minor, wholesale_tiers) values (%L, %L, 'TIER-Q', 50, '[{"minQty": 9007199254740992, "priceMinor": 40}]') $i$, :'pt1', :'org_c'),
  '23514', null, 'tier quantities stay exact as JSON numbers');
insert into public.products (id, organization_id, name, slug, status, created_at) values
  (:'px'::uuid, :'org_c'::uuid, 'Numbered Notebook', 'numbered-notebook', 'active', now() - interval '1 day'),
  (:'py'::uuid, :'org_c'::uuid, 'Ball Pen', 'ball-pen', 'active', now());
insert into public.product_variants (product_id, organization_id, sku, barcode, selling_minor, is_default, created_at) values
  (:'px'::uuid, :'org_c'::uuid, '4006381333931', null, 100, true, now() - interval '1 day'),
  (:'py'::uuid, :'org_c'::uuid, 'PEN-1', '4006381333931', 100, true, now());
select tests.authenticate_as(:'owner_c'::uuid);
select is((public.catalog_lookup_barcode(:'org_c'::uuid, '4006381333931') ->> 'productId')::uuid, :'py'::uuid, 'a scanned code matches a barcode before an older look-alike SKU');
select is((public.catalog_lookup_barcode(:'org_c'::uuid, 'pen-1') ->> 'productId')::uuid, :'py'::uuid, 'a SKU still matches when no barcode does');
select is((public.catalog_bulk_edit(:'org_c'::uuid, array[:'ps1'::uuid], '{"addTags":[" Gift  Pack "]}'::jsonb) -> 0 ->> 'status'), 'updated', 'a tag with odd spacing is added');
select is((select tags from public.products where id = :'ps1'::uuid), array['gift pack'], 'tags are stored normalised, like validateTags');
select is((public.catalog_bulk_edit(:'org_c'::uuid, array[:'ps1'::uuid], '{"removeTags":["GIFT   pack"]}'::jsonb) -> 0 ->> 'status'), 'updated', 'a removal matches the stored form');
select is((select tags from public.products where id = :'ps1'::uuid), '{}'::text[], 'the tag is gone');
select tests.clear_auth();

select * from finish();
rollback;
