-- pgTAP: inventory module. Tenant isolation for every table, branch scope, grants, and for every
-- SQL function its happy path, permission failure and invariants: idempotent issue and receipt,
-- weighted-average and FIFO cost, FEFO batches, serial numbers, the non-negative policy (two
-- issues of the last unit: the second is refused; the row lock serialises real concurrency),
-- reservations, returns at original cost, two-step transfers, low-stock dedupe and settings.
begin;
select plan(211);

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------
select has_table('public', 'inventory_settings', 'inventory_settings exists');
select has_table('public', 'stock_levels', 'stock_levels exists');
select has_table('public', 'batches', 'batches exists');
select has_table('public', 'batch_stock', 'batch_stock exists');
select has_table('public', 'stock_movements', 'stock_movements exists');
select has_table('public', 'cost_layers', 'cost_layers exists');
select has_table('public', 'serial_numbers', 'serial_numbers exists');
select has_table('public', 'stock_transfers', 'stock_transfers exists');
select has_table('public', 'stock_transfer_lines', 'stock_transfer_lines exists');
select has_table('public', 'stock_reservations', 'stock_reservations exists');
select has_table('public', 'low_stock_alerts', 'low_stock_alerts exists');
select is((select count(*)::integer from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'inventory\_%'), 24, 'the 24 inventory SQL functions exist');
select ok((select bool_and(prosecdef) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'inventory\_%'), 'every inventory function is security definer');
select ok((select bool_and(coalesce(array_to_string(proconfig, ',') like '%search_path=public%', false)) from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'inventory\_%'),
  'every inventory function pins search_path to public');

-- -----------------------------------------------------------------------------
-- Fixtures (superuser): two tenants, a second branch each, members, products and variants
-- -----------------------------------------------------------------------------
select tests.two_tenants('inv') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.default_branch(:'org_a'::uuid) as main_a, tests.default_branch(:'org_b'::uuid) as main_b \gset
insert into public.branches (organization_id, name, code) values (:'org_a'::uuid, 'Warehouse', 'WH') returning id as wh_a \gset
insert into public.branches (organization_id, name, code) values (:'org_b'::uuid, 'Store 2', 'S2') returning id as wh_b \gset
select tests.create_user('inv-manager@example.com') as manager_a, tests.create_user('inv-cashier@example.com') as cashier_a,
       tests.create_user('inv-viewer@example.com') as viewer_a, tests.create_user('inv-accountant@example.com') as accountant_a \gset
select tests.add_member(:'org_a'::uuid, :'manager_a'::uuid, 'inventory');
select tests.add_member(:'org_a'::uuid, :'cashier_a'::uuid, 'cashier', array[:'main_a'::uuid]);
select tests.add_member(:'org_a'::uuid, :'viewer_a'::uuid, 'viewer');
select tests.add_member(:'org_a'::uuid, :'accountant_a'::uuid, 'accountant');

select gen_random_uuid() as p_tea, gen_random_uuid() as v_tea, gen_random_uuid() as p_rice, gen_random_uuid() as v_rice,
       gen_random_uuid() as p_svc, gen_random_uuid() as v_svc, gen_random_uuid() as p_phone, gen_random_uuid() as v_phone,
       gen_random_uuid() as p_last, gen_random_uuid() as v_last, gen_random_uuid() as p_b, gen_random_uuid() as v_b \gset
insert into public.products (id, organization_id, type, name, slug, unit, is_published, published_at) values
  (:'p_tea'::uuid, :'org_a'::uuid, 'product', 'Masala Chai', 'masala-chai', 'pcs', true, now()),
  (:'p_rice'::uuid, :'org_a'::uuid, 'product', 'Basmati Rice', 'basmati-rice', 'kg', false, null),
  (:'p_svc'::uuid, :'org_a'::uuid, 'service', 'Delivery', 'delivery', 'pcs', true, now()),
  (:'p_phone'::uuid, :'org_a'::uuid, 'product', 'Phone', 'phone', 'pcs', true, now()),
  (:'p_last'::uuid, :'org_a'::uuid, 'product', 'Last Unit', 'last-unit', 'pcs', false, null),
  (:'p_b'::uuid, :'org_b'::uuid, 'product', 'Other Chai', 'other-chai', 'pcs', false, null);
insert into public.product_variants (id, product_id, organization_id, sku, selling_minor, cost_minor, is_default) values
  (:'v_tea'::uuid, :'p_tea'::uuid, :'org_a'::uuid, 'CHAI', 10000, 6000, true),
  (:'v_rice'::uuid, :'p_rice'::uuid, :'org_a'::uuid, 'RICE', 12000, 9000, true),
  (:'v_svc'::uuid, :'p_svc'::uuid, :'org_a'::uuid, 'SVC', 50000, null, true),
  (:'v_phone'::uuid, :'p_phone'::uuid, :'org_a'::uuid, 'PHONE', 900000, 800000, true),
  (:'v_last'::uuid, :'p_last'::uuid, :'org_a'::uuid, 'LAST', 100, 50, true),
  (:'v_b'::uuid, :'p_b'::uuid, :'org_b'::uuid, 'B-CHAI', 10000, 5000, true);

-- Counts outbox events for any role (the outbox itself is service-only); dropped with the rollback
create function tests.inventory_events(p_name text, p_key text, p_value text) returns bigint
language sql security definer set search_path = public as $$
  select count(*) from public.outbox_events where name = p_name and payload ->> p_key = p_value
$$;
grant execute on function tests.inventory_events(text, text, text) to authenticated;
create function tests.inventory_event(p_name text, p_key text, p_value text) returns jsonb
language sql security definer set search_path = public as $$
  select payload from public.outbox_events where name = p_name and payload ->> p_key = p_value order by created_at limit 1
$$;
grant execute on function tests.inventory_event(text, text, text) to authenticated;

-- Organization B's data in every table (owner B through the functions; B values by FIFO)
select tests.authenticate_as(:'owner_b'::uuid);
select (public.inventory_update_settings(:'org_b'::uuid, 'fifo', true, 30, 0) ->> 'version')::integer as b_version \gset
select public.inventory_receive(:'org_b'::uuid, :'main_b'::uuid, 'opening', gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('variantId', :'v_b', 'quantityScaled', 10000, 'unitCostMinor', 5000,
    'batch', jsonb_build_object('batchNumber', 'B-LOT', 'expiryDate', (current_date + 40)::text)),
  jsonb_build_object('variantId', :'v_b', 'quantityScaled', 1000, 'unitCostMinor', 5000, 'serialNumbers', jsonb_build_array('B-SERIAL-1')))) as rb \gset
select public.inventory_reserve(:'org_b'::uuid, :'main_b'::uuid, 'order', gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('variantId', :'v_b', 'quantityScaled', 1000))) as resb \gset
select public.inventory_set_reorder_level(:'org_b'::uuid, :'v_b'::uuid, :'main_b'::uuid, 50000) as lowb \gset
select (public.inventory_transfer_create(:'org_b'::uuid, gen_random_uuid(), :'main_b'::uuid, :'wh_b'::uuid,
  jsonb_build_array(jsonb_build_object('variantId', :'v_b', 'quantityScaled', 1000))) -> 'transfer' ->> 'id') as trf_b \gset
select tests.clear_auth();
select id as batch_b from public.batches where organization_id = :'org_b'::uuid \gset
select is((select count(*) from public.low_stock_alerts where organization_id = :'org_b'::uuid and cleared_at is null), 1::bigint,
  'B now has rows in every inventory table (an open low-stock alert included)');

-- -----------------------------------------------------------------------------
-- Tenant isolation: owner A never reads or writes B's rows in any table
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.inventory_settings where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B settings');
select is((select count(*) from public.stock_levels where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B stock levels');
select is((select count(*) from public.batches where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B batches');
select is((select count(*) from public.batch_stock where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B batch stock');
select is((select count(*) from public.stock_movements where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B movements');
select is((select count(*) from public.cost_layers where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B cost layers');
select is((select count(*) from public.serial_numbers where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B serial numbers');
select is((select count(*) from public.stock_transfers where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B transfers');
select is((select count(*) from public.stock_transfer_lines where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B transfer lines');
select is((select count(*) from public.stock_reservations where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B reservations');
select is((select count(*) from public.low_stock_alerts where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B low-stock alerts');
select throws_ok(format($i$ insert into public.inventory_settings (organization_id) values (%L) $i$, :'org_b'), '42501', null, 'A cannot insert B settings');
select throws_ok(format($i$ insert into public.stock_levels (organization_id, location_id, variant_id, product_id, unit) values (%L, %L, %L, %L, 'pcs') $i$, :'org_b', :'main_b', :'v_b', :'p_b'),
  '42501', null, 'A cannot insert B stock levels');
select throws_ok(format($i$ insert into public.batches (organization_id, variant_id, batch_number) values (%L, %L, 'HACK') $i$, :'org_b', :'v_b'),
  '42501', null, 'A cannot insert B batches');
select throws_ok(format($i$ insert into public.batch_stock (batch_id, location_id, organization_id, quantity_scaled) values (%L, %L, %L, 1) $i$, :'batch_b', :'wh_b', :'org_b'),
  '42501', null, 'A cannot insert B batch stock');
select throws_ok(format($i$ insert into public.stock_movements (organization_id, location_id, variant_id, product_id, type, quantity_scaled, unit) values (%L, %L, %L, %L, 'purchase', 1, 'pcs') $i$, :'org_b', :'main_b', :'v_b', :'p_b'),
  '42501', null, 'A cannot insert B movements');
select throws_ok(format($i$ insert into public.cost_layers (organization_id, location_id, variant_id, received_at, quantity_received_scaled, quantity_remaining_scaled, unit_cost_minor, value_remaining_minor) values (%L, %L, %L, now(), 1, 1, 1, 1) $i$, :'org_b', :'main_b', :'v_b'),
  '42501', null, 'A cannot insert B cost layers');
select throws_ok(format($i$ insert into public.serial_numbers (organization_id, variant_id, serial, location_id) values (%L, %L, 'HACK', %L) $i$, :'org_b', :'v_b', :'main_b'),
  '42501', null, 'A cannot insert B serial numbers');
select throws_ok(format($i$ insert into public.stock_transfers (organization_id, number, from_location_id, to_location_id) values (%L, 'X', %L, %L) $i$, :'org_b', :'main_b', :'wh_b'),
  '42501', null, 'A cannot insert B transfers');
select throws_ok(format($i$ insert into public.stock_transfer_lines (transfer_id, organization_id, line_no, variant_id, product_id, unit, quantity_scaled) values (%L, %L, 9, %L, %L, 'pcs', 1) $i$, :'trf_b', :'org_b', :'v_b', :'p_b'),
  '42501', null, 'A cannot insert B transfer lines');
select throws_ok(format($i$ insert into public.stock_reservations (organization_id, location_id, variant_id, product_id, unit, reference_type, reference_id, quantity_scaled) values (%L, %L, %L, %L, 'pcs', 'order', gen_random_uuid(), 1) $i$, :'org_b', :'main_b', :'v_b', :'p_b'),
  '42501', null, 'A cannot insert B reservations');
select throws_ok(format($i$ insert into public.low_stock_alerts (organization_id, variant_id, product_id, location_id, unit, on_hand_scaled, reorder_level_scaled) values (%L, %L, %L, %L, 'pcs', 0, 0) $i$, :'org_b', :'v_b', :'p_b', :'main_b'),
  '42501', null, 'A cannot insert B low-stock alerts');
-- Members hold select only (writes go through the functions), so direct writes are refused outright.
select throws_ok(format($i$ update public.inventory_settings set allow_negative_stock = false where organization_id = %L $i$, :'org_b'),
  '42501', null, 'A cannot update B settings (no update privilege)');
select throws_ok(format($i$ update public.stock_levels set on_hand_scaled = 1 where organization_id = %L $i$, :'org_b'),
  '42501', null, 'A cannot update B stock levels (no update privilege)');
select throws_ok(format($i$ update public.batches set batch_number = 'HACKED' where organization_id = %L $i$, :'org_b'),
  '42501', null, 'A cannot update B batches (no update privilege)');
select throws_ok(format($i$ update public.batch_stock set quantity_scaled = 1 where organization_id = %L $i$, :'org_b'),
  '42501', null, 'A cannot update B batch stock (no update privilege)');
select throws_ok(format($i$ update public.cost_layers set quantity_remaining_scaled = 1 where organization_id = %L $i$, :'org_b'),
  '42501', null, 'A cannot update B cost layers (no update privilege)');
select throws_ok(format($i$ update public.serial_numbers set status = 'sold' where organization_id = %L $i$, :'org_b'),
  '42501', null, 'A cannot update B serial numbers (no update privilege)');
select throws_ok(format($i$ update public.stock_transfers set notes = 'hacked' where organization_id = %L $i$, :'org_b'),
  '42501', null, 'A cannot update B transfers (no update privilege)');
select throws_ok(format($i$ update public.stock_transfer_lines set quantity_scaled = 99 where organization_id = %L $i$, :'org_b'),
  '42501', null, 'A cannot update B transfer lines (no update privilege)');
select throws_ok(format($i$ update public.stock_reservations set status = 'released' where organization_id = %L $i$, :'org_b'),
  '42501', null, 'A cannot update B reservations (no update privilege)');
select throws_ok(format($i$ update public.low_stock_alerts set cleared_at = now() where organization_id = %L $i$, :'org_b'),
  '42501', null, 'A cannot update B low-stock alerts (no update privilege)');
select throws_ok(format($i$ delete from public.stock_reservations where organization_id = %L $i$, :'org_b'),
  '42501', null, 'A cannot delete B reservations (no delete privilege)');
select tests.clear_auth();
select is((select allow_negative_stock from public.inventory_settings where organization_id = :'org_b'::uuid), true, 'cross-tenant settings update is a no-op');
select is((select on_hand_scaled from public.stock_levels where organization_id = :'org_b'::uuid and location_id = :'main_b'::uuid), 11000::bigint, 'cross-tenant stock update is a no-op');
select is((select batch_number from public.batches where organization_id = :'org_b'::uuid), 'B-LOT', 'cross-tenant batch update is a no-op');
select is((select quantity_scaled from public.batch_stock where organization_id = :'org_b'::uuid), 10000::bigint, 'cross-tenant batch stock update is a no-op');
select is((select sum(quantity_remaining_scaled) from public.cost_layers where organization_id = :'org_b'::uuid), 11000::numeric, 'cross-tenant layer update is a no-op');
select is((select status from public.serial_numbers where organization_id = :'org_b'::uuid), 'in_stock', 'cross-tenant serial update is a no-op');
select is((select notes from public.stock_transfers where organization_id = :'org_b'::uuid), null, 'cross-tenant transfer update is a no-op');
select is((select quantity_scaled from public.stock_transfer_lines where organization_id = :'org_b'::uuid), 1000::bigint, 'cross-tenant transfer line update is a no-op');
select is((select status from public.stock_reservations where organization_id = :'org_b'::uuid), 'active', 'cross-tenant reservation update and delete are no-ops');
select is((select count(*) from public.low_stock_alerts where organization_id = :'org_b'::uuid and cleared_at is null), 1::bigint, 'cross-tenant alert update is a no-op');

-- A cannot use the functions on B either
select tests.authenticate_as(:'owner_a'::uuid);
select throws_like(format('select public.inventory_receive(%L, %L, %L, gen_random_uuid(), %L::jsonb)', :'org_b', :'main_b', 'opening',
  jsonb_build_array(jsonb_build_object('variantId', :'v_b', 'quantityScaled', 1000))::text), 'FORBIDDEN:%', 'A cannot receive stock into B');
select throws_like(format('select public.inventory_receive(%L, %L, %L, gen_random_uuid(), %L::jsonb)', :'org_a', :'main_b', 'opening',
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 1000))::text), 'INVENTORY_LOCATION_NOT_FOUND:%', 'a branch of B is not a location of A');
select throws_like(format('select public.inventory_receive(%L, %L, %L, gen_random_uuid(), %L::jsonb)', :'org_a', :'main_a', 'opening',
  jsonb_build_array(jsonb_build_object('variantId', :'v_b', 'quantityScaled', 1000))::text), 'INVENTORY_VARIANT_NOT_FOUND:%', 'a variant of B is not found in A');
select is(public.inventory_get_transfer(:'org_a'::uuid, :'trf_b'::uuid), null, 'a transfer of B is invisible through A');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- inventory_receive (manager: purchase.manage, inventory.adjust)
-- -----------------------------------------------------------------------------
select gen_random_uuid() as gr1, gen_random_uuid() as gr2, gen_random_uuid() as inv1, gen_random_uuid() as inv2, gen_random_uuid() as inv3 \gset
select tests.authenticate_as(:'manager_a'::uuid);
select public.inventory_receive(:'org_a'::uuid, :'main_a'::uuid, 'goods_receipt', :'gr1'::uuid,
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 10000, 'unitCostMinor', 5000),
                    jsonb_build_object('variantId', :'v_svc', 'quantityScaled', 1000))) as r1 \gset
select is(:'r1'::jsonb ->> 'totalCostMinor', '50000', 'a receipt is valued at its unit cost');
select is((:'r1'::jsonb -> 'lines' -> 1 ->> 'tracked')::boolean, false, 'untracked services are skipped');
select is((select on_hand_scaled || '/' || value_minor || '/' || avg_cost_minor from public.stock_levels where variant_id = :'v_tea'::uuid and location_id = :'main_a'::uuid),
  '10000/50000/5000', 'on hand, value and average cost follow the receipt');
select is((public.inventory_receive(:'org_a'::uuid, :'main_a'::uuid, 'goods_receipt', :'gr1'::uuid,
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 10000, 'unitCostMinor', 5000))) ->> 'replayed')::boolean, true,
  'a repeated receipt replays');
select is((select count(*) from public.stock_movements where reference_id = :'gr1'::uuid), 1::bigint, 'the replay wrote nothing');
select public.inventory_receive(:'org_a'::uuid, :'main_a'::uuid, 'goods_receipt', :'gr2'::uuid,
  jsonb_build_array(jsonb_build_object('productId', :'p_tea', 'quantityScaled', 10000, 'unitCostMinor', 7000))) as r2 \gset
select is((select avg_cost_minor from public.stock_levels where variant_id = :'v_tea'::uuid and location_id = :'main_a'::uuid), 6000::bigint,
  'weighted average re-averages on receipt (a product resolves to its default variant)');
select throws_like(format('select public.inventory_receive(%L, %L, %L, gen_random_uuid(), %L::jsonb)', :'org_a', :'main_a', 'opening',
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 1000, 'unitCostMinor', 1, 'currency', 'USD'))::text),
  'VALIDATION_FAILED:%', 'unit costs must be in the organization currency');
select throws_like(format('select public.inventory_receive(%L, %L, %L, gen_random_uuid(), %L::jsonb)', :'org_a', :'main_a', 'opening',
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 0))::text),
  'INVENTORY_INVALID_QUANTITY:%', 'quantities must be positive');
select throws_like(format('select public.inventory_receive(%L, %L, %L, gen_random_uuid(), %L::jsonb)', :'org_a', :'main_a', 'invoice',
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 1))::text),
  'INVENTORY_REFERENCE_INVALID:%', 'an invoice is not a receipt');
select public.inventory_receive(:'org_a'::uuid, :'main_a'::uuid, 'opening', gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('variantId', :'v_phone', 'quantityScaled', 2000, 'unitCostMinor', 700000, 'serialNumbers', jsonb_build_array('IMEI-1', 'IMEI-2')),
    jsonb_build_object('variantId', :'v_rice', 'quantityScaled', 3000, 'unitCostMinor', 1000, 'batch', jsonb_build_object('batchNumber', 'LATE', 'expiryDate', (current_date + 90)::text)),
    jsonb_build_object('variantId', :'v_rice', 'quantityScaled', 2000, 'unitCostMinor', 1000, 'batch', jsonb_build_object('batchNumber', 'EARLY', 'expiryDate', (current_date + 10)::text)),
    jsonb_build_object('variantId', :'v_last', 'quantityScaled', 1000, 'unitCostMinor', 50))) as r3 \gset
select is((select count(*) from public.serial_numbers where variant_id = :'v_phone'::uuid and status = 'in_stock'), 2::bigint, 'serial numbers are registered in stock');
select is((select count(*) from public.batch_stock bs join public.batches b on b.id = bs.batch_id where b.variant_id = :'v_rice'::uuid), 2::bigint, 'batches are created with their stock');
select throws_like(format('select public.inventory_receive(%L, %L, %L, gen_random_uuid(), %L::jsonb)', :'org_a', :'main_a', 'opening',
  jsonb_build_array(jsonb_build_object('variantId', :'v_phone', 'quantityScaled', 1000, 'serialNumbers', jsonb_build_array('IMEI-1')))::text),
  'INVENTORY_SERIAL_EXISTS:%', 'a serial number is registered once per organization');
select throws_like(format('select public.inventory_receive(%L, %L, %L, gen_random_uuid(), %L::jsonb)', :'org_a', :'main_a', 'opening',
  jsonb_build_array(jsonb_build_object('variantId', :'v_rice', 'quantityScaled', 1000, 'batch', jsonb_build_object('batchNumber', 'LATE', 'expiryDate', (current_date + 5)::text)))::text),
  'INVENTORY_BATCH_MISMATCH:%', 'a batch number keeps its expiry date');
select tests.clear_auth();
select tests.authenticate_as(:'cashier_a'::uuid);
select throws_like(format('select public.inventory_receive(%L, %L, %L, gen_random_uuid(), %L::jsonb)', :'org_a', :'main_a', 'goods_receipt',
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 1000))::text), 'FORBIDDEN:%', 'a cashier cannot receive goods (purchase.manage)');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- inventory_issue (cashier at the main branch: invoice.issue, pos.use)
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'cashier_a'::uuid);
select public.inventory_issue(:'org_a'::uuid, :'main_a'::uuid, 'invoice', :'inv1'::uuid,
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 4000), jsonb_build_object('variantId', :'v_svc', 'quantityScaled', 1000)),
  null, 'corr-issue') as i1 \gset
select is(:'i1'::jsonb ->> 'totalCostMinor', '24000', 'an issue is costed at the weighted average');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'InventoryIssued' and payload ->> 'sourceId' = :'inv1'), 1::bigint, 'InventoryIssued is appended');
select is((select payload from public.outbox_events where name = 'InventoryIssued' and payload ->> 'sourceId' = :'inv1'),
  jsonb_build_object('organizationId', :'org_a', 'sourceType', 'invoice', 'sourceId', :'inv1', 'totalCost', jsonb_build_object('amount', '24000', 'currency', 'INR'),
    'lines', jsonb_build_array(jsonb_build_object('productId', :'p_tea', 'variantId', :'v_tea', 'quantity', jsonb_build_object('scaled', '4000', 'unit', 'pcs'),
      'unitCost', jsonb_build_object('amount', '6000', 'currency', 'INR'), 'totalCost', jsonb_build_object('amount', '24000', 'currency', 'INR')))),
  'the event carries the cost of the tracked lines only, as the catalog defines it');
select is((select correlation_id from public.outbox_events where name = 'InventoryIssued' and payload ->> 'sourceId' = :'inv1'), 'corr-issue', 'the event carries the correlation id');
select tests.authenticate_as(:'cashier_a'::uuid);
select is((public.inventory_issue(:'org_a'::uuid, :'main_a'::uuid, 'invoice', :'inv1'::uuid,
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 4000))) ->> 'replayed')::boolean, true, 'issuing the same invoice again replays');
select is((select count(*) from public.stock_movements where reference_id = :'inv1'::uuid), 1::bigint, 'the replay moved no stock');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'InventoryIssued' and payload ->> 'sourceId' = :'inv1'), 1::bigint, 'and appended no second event');
select tests.authenticate_as(:'cashier_a'::uuid);
select throws_like(format('select public.inventory_issue(%L, %L, %L, gen_random_uuid(), %L::jsonb)', :'org_a', :'wh_a', 'invoice',
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 1000))::text), 'FORBIDDEN:%', 'a cashier of the main branch cannot issue from the warehouse');
select tests.clear_auth();
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like(format('select public.inventory_issue(%L, %L, %L, gen_random_uuid(), %L::jsonb)', :'org_a', :'main_a', 'invoice',
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 1000))::text), 'FORBIDDEN:%', 'a viewer cannot issue stock');
select tests.clear_auth();

-- Non-negative policy and the last unit
select tests.authenticate_as(:'owner_a'::uuid);
select is((public.inventory_update_settings(:'org_a'::uuid, 'weighted_average', false, 30, 0) ->> 'version')::integer, 1, 'the owner saves strict settings (version 1)');
select is((public.inventory_issue(:'org_a'::uuid, :'main_a'::uuid, 'invoice', :'inv2'::uuid,
  jsonb_build_array(jsonb_build_object('variantId', :'v_last', 'quantityScaled', 1000))) ->> 'totalCostMinor'), '50', 'the first issue takes the last unit');
select throws_like(format('select public.inventory_issue(%L, %L, %L, %L, %L::jsonb)', :'org_a', :'main_a', 'invoice', :'inv3',
  jsonb_build_array(jsonb_build_object('variantId', :'v_last', 'quantityScaled', 1000))::text), 'INSUFFICIENT_STOCK:%',
  'a second issue of the last unit is refused (the stock_levels row lock serialises concurrent sessions)');
select is((select on_hand_scaled from public.stock_levels where variant_id = :'v_last'::uuid), 0::bigint, 'stock never went negative');
select is((select count(*) from public.stock_movements where reference_id = :'inv3'::uuid), 0::bigint, 'the refused issue left no movement');
select throws_like(format('select public.inventory_issue(%L, %L, %L, gen_random_uuid(), %L::jsonb)', :'org_a', :'main_a', 'invoice',
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 1000), jsonb_build_object('variantId', :'v_last', 'quantityScaled', 1000))::text),
  'INSUFFICIENT_STOCK:%', 'one short line refuses the whole issue');
select is((select on_hand_scaled from public.stock_levels where variant_id = :'v_tea'::uuid and location_id = :'main_a'::uuid), 16000::bigint,
  'and the other lines rolled back with it');
select is((public.inventory_update_settings(:'org_a'::uuid, 'weighted_average', true, 30, 1) ->> 'version')::integer, 2, 'negatives allowed again (version 2)');
select throws_like(format('select public.inventory_issue(%L, %L, %L, gen_random_uuid(), %L::jsonb, false)', :'org_a', :'main_a', 'prize',
  jsonb_build_array(jsonb_build_object('variantId', :'v_last', 'quantityScaled', 1000))::text), 'INSUFFICIENT_STOCK:%', 'a caller can tighten the policy (p_allow_negative = false)');
select is((public.inventory_issue(:'org_a'::uuid, :'main_a'::uuid, 'prize', gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('variantId', :'v_last', 'quantityScaled', 1000)), true) ->> 'totalCostMinor'), '50',
  'where negatives are allowed the shortfall is costed at the last receipt cost');
select is((select on_hand_scaled from public.stock_levels where variant_id = :'v_last'::uuid), -1000::bigint, 'and stock goes negative');
select is((public.inventory_receive(:'org_a'::uuid, :'main_a'::uuid, 'opening', gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('variantId', :'v_last', 'quantityScaled', 3000, 'unitCostMinor', 60))) ->> 'totalCostMinor'), '180', 'a receipt after overselling');
select is((select on_hand_scaled || '/' || value_minor from public.stock_levels where variant_id = :'v_last'::uuid), '2000/120',
  'refills the negative part first: only the remaining units carry value');
select tests.clear_auth();

-- The database guards hold even outside the functions
update public.inventory_settings set allow_negative_stock = false where organization_id = :'org_a'::uuid;
select throws_ok(format('update public.stock_levels set on_hand_scaled = -5 where variant_id = %L', :'v_last'), '23514', null,
  'the stock_levels trigger refuses negative stock while the organization disallows it');
update public.inventory_settings set allow_negative_stock = true where organization_id = :'org_a'::uuid;
select throws_like(format('update public.stock_movements set quantity_scaled = 1 where reference_id = %L', :'inv1'), 'INVENTORY_LEDGER_IMMUTABLE:%', 'the ledger cannot be changed');
select throws_like(format('delete from public.stock_movements where reference_id = %L', :'inv1'), 'INVENTORY_LEDGER_IMMUTABLE:%', 'nor deleted');
select throws_ok(format($i$ insert into public.stock_movements (organization_id, location_id, variant_id, product_id, type, quantity_scaled, unit, reference_type, reference_id) values (%L, %L, %L, %L, 'sale', -1, 'pcs', 'invoice', %L) $i$,
  :'org_a', :'main_a', :'v_tea', :'p_tea', :'inv1'), '23505', null, 'the reference index keeps one movement per document, variant, type and batch');

-- Sales calls inventory_issue from inside its own security-definer function
create function public.tests_sales_issue(p_org uuid, p_location uuid, p_invoice uuid, p_variant uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  return public.inventory_issue(p_org, p_location, 'invoice', p_invoice, jsonb_build_array(jsonb_build_object('variantId', p_variant, 'quantityScaled', 1000)));
end $$;
grant execute on function public.tests_sales_issue(uuid, uuid, uuid, uuid) to authenticated;
select tests.authenticate_as(:'cashier_a'::uuid);
select is((public.tests_sales_issue(:'org_a'::uuid, :'main_a'::uuid, gen_random_uuid(), :'v_tea'::uuid) ->> 'totalCostMinor'), '6000',
  'a nested call from another definer function issues with the caller''s permissions');
select tests.clear_auth();
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like(format('select public.tests_sales_issue(%L, %L, gen_random_uuid(), %L)', :'org_a', :'main_a', :'v_tea'), 'FORBIDDEN:%',
  'and still refuses a caller without invoice.issue or pos.use');
select tests.clear_auth();
drop function public.tests_sales_issue(uuid, uuid, uuid, uuid);

-- FEFO batches and serial numbers
select tests.authenticate_as(:'owner_a'::uuid);
select public.inventory_issue(:'org_a'::uuid, :'main_a'::uuid, 'invoice', gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('variantId', :'v_rice', 'quantityScaled', 3000))) as fefo \gset
select is((select string_agg(b.batch_number || ':' || (-m.quantity_scaled)::text, ',' order by m.seq) from public.stock_movements m join public.batches b on b.id = m.batch_id
  where m.reference_id = (:'fefo'::jsonb ->> 'referenceId')::uuid), 'EARLY:2000,LATE:1000', 'issues pick the batch that expires first');
select is((select string_agg(b.batch_number || ':' || bs.quantity_scaled, ',' order by b.batch_number) from public.batch_stock bs join public.batches b on b.id = bs.batch_id
  where b.variant_id = :'v_rice'::uuid), 'EARLY:0,LATE:2000', 'batch stock follows the picks');
select is((public.inventory_issue(:'org_a'::uuid, :'main_a'::uuid, 'invoice', gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('variantId', :'v_phone', 'quantityScaled', 1000, 'serialNumbers', jsonb_build_array('IMEI-2')))) -> 'lines' -> 0 ->> 'tracked')::boolean,
  true, 'a serialised unit is issued');
select is((select status || '/' || coalesce(location_id::text, 'none') from public.serial_numbers where serial = 'IMEI-2'), 'sold/none', 'its serial is sold');
select throws_like(format('select public.inventory_issue(%L, %L, %L, gen_random_uuid(), %L::jsonb)', :'org_a', :'main_a', 'invoice',
  jsonb_build_array(jsonb_build_object('variantId', :'v_phone', 'quantityScaled', 1000, 'serialNumbers', jsonb_build_array('IMEI-2')))::text),
  'INVENTORY_SERIAL_UNAVAILABLE:%', 'a sold serial cannot be sold again');
select throws_like(format('select public.inventory_issue(%L, %L, %L, gen_random_uuid(), %L::jsonb)', :'org_a', :'main_a', 'invoice',
  jsonb_build_array(jsonb_build_object('variantId', :'v_phone', 'quantityScaled', 2000, 'serialNumbers', jsonb_build_array('IMEI-1')))::text),
  'INVENTORY_SERIAL_COUNT_MISMATCH:%', 'one serial number per unit');
select tests.clear_auth();

-- FIFO: switching re-expresses the positions, then issues consume the oldest layer
select tests.authenticate_as(:'owner_a'::uuid);
select (public.inventory_get_settings(:'org_a'::uuid) ->> 'version') as ver \gset
select is((public.inventory_update_settings(:'org_a'::uuid, 'fifo', true, 30, :'ver'::integer) ->> 'valuationMethod'), 'fifo', 'the owner switches to FIFO');
select is((select quantity_remaining_scaled || '/' || value_remaining_minor from public.cost_layers where variant_id = :'v_tea'::uuid and location_id = :'main_a'::uuid),
  '15000/90000', 'one layer now holds each position at its value');
select public.inventory_receive(:'org_a'::uuid, :'main_a'::uuid, 'opening', gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 5000, 'unitCostMinor', 9000))) as fifo_in \gset
select is((public.inventory_issue(:'org_a'::uuid, :'main_a'::uuid, 'invoice', gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 17000))) ->> 'totalCostMinor'), (90000 + 2 * 9000)::text,
  'FIFO consumes the oldest layer before the newer one');
select is((select sum(quantity_remaining_scaled)::bigint || '/' || sum(value_remaining_minor)::bigint from public.cost_layers where variant_id = :'v_tea'::uuid and location_id = :'main_a'::uuid),
  (select on_hand_scaled || '/' || value_minor from public.stock_levels where variant_id = :'v_tea'::uuid and location_id = :'main_a'::uuid),
  'open layers always hold exactly the stock on hand and its value');
select throws_like(format('select public.inventory_update_settings(%L, %L, true, 30, 2)', :'org_a', 'weighted_average'), 'CONFLICT:%', 'a stale settings version is refused');
select tests.clear_auth();
select tests.authenticate_as(:'manager_a'::uuid);
select throws_like(format('select public.inventory_update_settings(%L, %L, true, 30, %s)', :'org_a', 'weighted_average', :'ver'::integer + 1), 'FORBIDDEN:%', 'settings need organization.manage');
select is((public.inventory_get_settings(:'org_a'::uuid) ->> 'version')::integer, :'ver'::integer + 1, 'members read the settings');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Low stock: StockLow once per position until replenished
-- -----------------------------------------------------------------------------
update public.product_variants set reorder_level_scaled = 3000 where id = :'v_tea'::uuid;
select tests.authenticate_as(:'owner_a'::uuid);
select is(jsonb_array_length(public.inventory_issue(:'org_a'::uuid, :'main_a'::uuid, 'invoice', gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 1000))) -> 'alerts'), 1, 'dropping to the reorder level opens an alert');
select is(tests.inventory_events('StockLow', 'variantId', :'v_tea'), 1::bigint, 'StockLow is appended');
select is(tests.inventory_event('StockLow', 'variantId', :'v_tea'), jsonb_build_object('organizationId', :'org_a', 'locationId', :'main_a',
  'productId', :'p_tea', 'variantId', :'v_tea', 'quantityOnHand', jsonb_build_object('scaled', '2000', 'unit', 'pcs'),
  'reorderLevel', jsonb_build_object('scaled', '3000', 'unit', 'pcs')), 'StockLow carries on hand and the reorder level as the catalog defines them');
select is(jsonb_array_length(public.inventory_issue(:'org_a'::uuid, :'main_a'::uuid, 'invoice', gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 1000))) -> 'alerts'), 0, 'a lower position does not alert twice');
select is(tests.inventory_events('StockLow', 'variantId', :'v_tea'), 1::bigint, 'StockLow stays deduplicated');
select public.inventory_receive(:'org_a'::uuid, :'main_a'::uuid, 'opening', gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 10000, 'unitCostMinor', 6000))) as refill \gset
select is((select count(*) from public.low_stock_alerts where variant_id = :'v_tea'::uuid and cleared_at is null), 0::bigint, 'replenishment clears the alert');
select is((public.inventory_set_reorder_level(:'org_a'::uuid, :'v_tea'::uuid, :'main_a'::uuid, 20000) -> 'level' ->> 'isLow')::boolean, true,
  'a location override applies at once');
select is(tests.inventory_events('StockLow', 'variantId', :'v_tea'), 2::bigint, 'and alerts again');
select throws_like(format('select public.inventory_set_reorder_level(%L, %L, %L, 1000)', :'org_a', :'v_svc', :'main_a'), 'INVENTORY_NOT_TRACKED:%', 'services have no reorder level');
select tests.clear_auth();
select tests.authenticate_as(:'cashier_a'::uuid);
select throws_like(format('select public.inventory_set_reorder_level(%L, %L, %L, 1000)', :'org_a', :'v_tea', :'main_a'), 'FORBIDDEN:%', 'reorder levels need inventory.adjust');
select tests.clear_auth();
update public.product_variants set reorder_level_scaled = 99000 where id = :'v_rice'::uuid;
select is((public.inventory_check_low_stock(null, 'job-1') -> 'opened' -> 0 ->> 'variantId'), :'v_rice', 'the job (service, no JWT) opens alerts the catalog levels imply');
select is(jsonb_array_length(public.inventory_check_low_stock(null, 'job-2') -> 'opened'), 0, 'and running it again opens nothing');

-- -----------------------------------------------------------------------------
-- inventory_adjust (manager: inventory.adjust)
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'manager_a'::uuid);
select public.inventory_adjust(:'org_a'::uuid, :'wh_a'::uuid,
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'deltaScaled', 5000, 'unitCostMinor', 4000)), 'Found in store room', 'adjust-0001') as adj1 \gset
select is(:'adj1'::jsonb -> 'movements' -> 0 ->> 'quantityScaled', '5000', 'an adjustment adds stock');
select is(tests.inventory_events('StockAdjusted', 'movementId', :'adj1'::jsonb -> 'movements' -> 0 ->> 'id'), 1::bigint, 'StockAdjusted is appended per movement');
select is(tests.inventory_event('StockAdjusted', 'movementId', :'adj1'::jsonb -> 'movements' -> 0 ->> 'id'), jsonb_build_object('organizationId', :'org_a',
  'locationId', :'wh_a', 'productId', :'p_tea', 'variantId', :'v_tea', 'movementId', :'adj1'::jsonb -> 'movements' -> 0 ->> 'id',
  'delta', jsonb_build_object('scaled', '5000', 'unit', 'pcs'), 'reason', 'Found in store room'), 'StockAdjusted matches the catalog payload');
select is((public.inventory_adjust(:'org_a'::uuid, :'wh_a'::uuid,
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'deltaScaled', 5000)), 'Found in store room', 'adjust-0001') ->> 'replayed')::boolean, true, 'an idempotency key replays the adjustment');
select is((select on_hand_scaled from public.stock_levels where variant_id = :'v_tea'::uuid and location_id = :'wh_a'::uuid), 5000::bigint, 'the replay changed nothing');
select is((public.inventory_adjust(:'org_a'::uuid, :'wh_a'::uuid,
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'countedScaled', 4000, 'kind', 'damage')), 'Damaged in rain') -> 'movements' -> 0 ->> 'type'), 'damage',
  'a stock-take count records the difference');
select is((select on_hand_scaled from public.stock_levels where variant_id = :'v_tea'::uuid and location_id = :'wh_a'::uuid), 4000::bigint, 'on hand equals the count');
select throws_like(format('select public.inventory_adjust(%L, %L, %L::jsonb, %L)', :'org_a', :'wh_a', jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'deltaScaled', 1000))::text, '  '),
  'INVENTORY_REASON_REQUIRED:%', 'an adjustment needs a reason');
select throws_like(format('select public.inventory_adjust(%L, %L, %L::jsonb, %L)', :'org_a', :'wh_a', jsonb_build_array(jsonb_build_object('variantId', :'v_svc', 'deltaScaled', 1000))::text, 'x'),
  'INVENTORY_NOT_TRACKED:%', 'untracked items cannot be adjusted');
select throws_like(format('select public.inventory_adjust(%L, %L, %L::jsonb, %L)', :'org_a', :'wh_a', jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'deltaScaled', 1000, 'kind', 'damage'))::text, 'x'),
  'VALIDATION_FAILED:%', 'damage only removes stock');
select throws_like(format('select public.inventory_adjust(%L, %L, %L::jsonb, %L)', :'org_a', :'wh_a',
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'deltaScaled', 1000), jsonb_build_object('variantId', :'v_tea', 'deltaScaled', 1000))::text, 'x'),
  'VALIDATION_FAILED:%', 'one line per variant');
select tests.clear_auth();
select tests.authenticate_as(:'cashier_a'::uuid);
select throws_like(format('select public.inventory_adjust(%L, %L, %L::jsonb, %L)', :'org_a', :'main_a', jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'deltaScaled', 1000))::text, 'x'),
  'FORBIDDEN:%', 'a cashier cannot adjust stock');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Reservations
-- -----------------------------------------------------------------------------
select gen_random_uuid() as order1, gen_random_uuid() as order2 \gset
select tests.authenticate_as(:'owner_a'::uuid);
select (public.inventory_get_settings(:'org_a'::uuid) ->> 'version') as ver \gset
select public.inventory_update_settings(:'org_a'::uuid, 'fifo', false, 30, :'ver'::integer) as strict4 \gset
select (select available_scaled from public.stock_levels where variant_id = :'v_tea'::uuid and location_id = :'main_a'::uuid) as tea_available \gset
select is((public.inventory_reserve(:'org_a'::uuid, :'main_a'::uuid, 'order', :'order1'::uuid,
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 2000))) -> 'lines' -> 0 ->> 'status'), 'active', 'an order holds stock');
select is((select available_scaled from public.stock_levels where variant_id = :'v_tea'::uuid and location_id = :'main_a'::uuid), :'tea_available'::bigint - 2000,
  'available drops by the reservation');
select is((public.inventory_reserve(:'org_a'::uuid, :'main_a'::uuid, 'order', :'order1'::uuid,
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 2000))) ->> 'replayed')::boolean, true, 'reserving the same order again replays');
select throws_like(format('select public.inventory_reserve(%L, %L, %L, gen_random_uuid(), %L::jsonb)', :'org_a', :'main_a', 'order',
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', :'tea_available'::bigint))::text), 'INSUFFICIENT_STOCK:%',
  'what others reserved is not available (strict settings)');
select is((public.inventory_release(:'org_a'::uuid, 'order', :'order1'::uuid) -> 'lines' -> 0 ->> 'status'), 'released', 'release frees the stock');
select is((select reserved_scaled from public.stock_levels where variant_id = :'v_tea'::uuid and location_id = :'main_a'::uuid), 0::bigint, 'nothing is reserved any more');
select is((public.inventory_release(:'org_a'::uuid, 'order', :'order1'::uuid) ->> 'replayed')::boolean, true, 'releasing twice replays');
select throws_ok(format('select public.inventory_stage_reservation(%L, %L, %L, %L, %L::jsonb)', :'org_a', :'main_a', 'order', :'order2',
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 1000))::text), '42501', null, 'members cannot stage reservations (worker only)');
select tests.clear_auth();
select is((public.inventory_stage_reservation(:'org_a'::uuid, :'main_a'::uuid, 'order', :'order2'::uuid,
  jsonb_build_array(jsonb_build_object('productId', :'p_tea', 'quantityScaled', 1000))) -> 'lines' -> 0 ->> 'status'), 'pending', 'the worker stages an order''s lines');
select is((select reserved_scaled from public.stock_levels where variant_id = :'v_tea'::uuid and location_id = :'main_a'::uuid), 0::bigint, 'staging holds nothing');
select tests.authenticate_as(:'manager_a'::uuid);
select is((public.inventory_reserve(:'org_a'::uuid, null, 'order', :'order2'::uuid, null) -> 'lines' -> 0 ->> 'status'), 'active', 'confirmation activates the staged lines');
select is((public.inventory_issue(:'org_a'::uuid, null, 'order', :'order2'::uuid, null) ->> 'locationId'), :'main_a', 'delivery issues what was reserved');
select is((select reserved_scaled from public.stock_levels where variant_id = :'v_tea'::uuid and location_id = :'main_a'::uuid), 0::bigint, 'the issue consumed the reservation');
select is((select status from public.stock_reservations where reference_id = :'order2'::uuid), 'consumed', 'the reservation is consumed');
select tests.clear_auth();
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like(format('select public.inventory_release(%L, %L, %L)', :'org_a', 'order', :'order1'), 'FORBIDDEN:%', 'releases need order.manage');
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select (public.inventory_get_settings(:'org_a'::uuid) ->> 'version') as ver \gset
select public.inventory_update_settings(:'org_a'::uuid, 'fifo', true, 30, :'ver'::integer) as lenient5 \gset
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- inventory_return (invoice.void / order.manage)
-- -----------------------------------------------------------------------------
select gen_random_uuid() as cn1 \gset
select tests.authenticate_as(:'owner_a'::uuid);
select is((public.inventory_return(:'org_a'::uuid, null, 'credit_note', :'cn1'::uuid, 'invoice', :'inv1'::uuid,
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 1000))) ->> 'totalCostMinor'), '6000', 'a credit note returns goods at their original cost');
select is(tests.inventory_events('InventoryReturned', 'sourceId', :'cn1'), 1::bigint, 'InventoryReturned is appended');
select is(tests.inventory_event('InventoryReturned', 'sourceId', :'cn1'), jsonb_build_object('organizationId', :'org_a', 'sourceType', 'credit_note',
  'sourceId', :'cn1', 'originalSourceType', 'invoice', 'originalSourceId', :'inv1', 'totalCost', jsonb_build_object('amount', '6000', 'currency', 'INR'),
  'lines', jsonb_build_array(jsonb_build_object('productId', :'p_tea', 'variantId', :'v_tea', 'locationId', :'main_a',
    'quantity', jsonb_build_object('scaled', '1000', 'unit', 'pcs'), 'unitCost', jsonb_build_object('amount', '6000', 'currency', 'INR'),
    'totalCost', jsonb_build_object('amount', '6000', 'currency', 'INR')))), 'InventoryReturned matches the catalog payload');
select throws_like(format('select public.inventory_return(%L, null, %L, gen_random_uuid(), %L, %L, %L::jsonb)', :'org_a', 'credit_note', 'invoice', :'inv1',
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 4000))::text), 'INVENTORY_RETURN_EXCEEDS_ISSUE:%', 'never more than the invoice issued');
select is((public.inventory_return(:'org_a'::uuid, null, 'invoice_void', :'inv1'::uuid, 'invoice', :'inv1'::uuid, null) ->> 'totalCostMinor'), '18000',
  'voiding returns the rest at its original cost');
select is((public.inventory_return(:'org_a'::uuid, null, 'invoice_void', :'inv1'::uuid, 'invoice', :'inv1'::uuid, null) ->> 'replayed')::boolean, true, 'voiding twice replays');
select is((select sum(quantity_scaled) from public.stock_movements where type = 'return' and related_id = :'inv1'::uuid), 4000::numeric, 'exactly what was issued came back');
select throws_like(format('select public.inventory_return(%L, null, %L, gen_random_uuid(), %L, %L, null)', :'org_a', 'order_return', 'invoice', :'inv1'),
  'INVENTORY_REFERENCE_INVALID:%', 'a return must match the kind of issue it reverses');
select tests.clear_auth();
select tests.authenticate_as(:'cashier_a'::uuid);
select throws_like(format('select public.inventory_return(%L, %L, %L, gen_random_uuid(), %L, %L, null)', :'org_a', :'main_a', 'invoice_void', 'invoice', :'inv2'),
  'FORBIDDEN:%', 'returns need invoice.void');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Transfers (manager: inventory.transfer): two-step with in-transit quantity
-- -----------------------------------------------------------------------------
select gen_random_uuid() as trf1, gen_random_uuid() as trf2, gen_random_uuid() as rcpt1, gen_random_uuid() as rcpt2 \gset
select tests.authenticate_as(:'manager_a'::uuid);
select public.inventory_transfer_create(:'org_a'::uuid, :'trf1'::uuid, :'main_a'::uuid, :'wh_a'::uuid,
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 3000)), ' Restock ') as t1 \gset
select matches(:'t1'::jsonb -> 'transfer' ->> 'number', '^TRF/[0-9]{4}-[0-9]{2}/0001$', 'drafts are numbered from the TRF series');
select is(:'t1'::jsonb -> 'transfer' ->> 'status', 'draft', 'a new transfer is a draft');
select is((public.inventory_transfer_create(:'org_a'::uuid, :'trf1'::uuid, :'main_a'::uuid, :'wh_a'::uuid,
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 3000))) ->> 'replayed')::boolean, true, 'creating the same id again replays');
select throws_like(format('select public.inventory_transfer_create(%L, gen_random_uuid(), %L, %L, %L::jsonb)', :'org_a', :'main_a', :'main_a',
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 1000))::text), 'INVENTORY_TRANSFER_SAME_LOCATION:%', 'a transfer needs two locations');
select (select on_hand_scaled from public.stock_levels where variant_id = :'v_tea'::uuid and location_id = :'main_a'::uuid) as main_before \gset
select is((public.inventory_transfer_dispatch(:'org_a'::uuid, :'trf1'::uuid, 1) -> 'transfer' ->> 'status'), 'dispatched', 'dispatch sends the goods');
select is((select on_hand_scaled from public.stock_levels where variant_id = :'v_tea'::uuid and location_id = :'main_a'::uuid), :'main_before'::bigint - 3000, 'stock leaves the source');
select is((select incoming_scaled from public.stock_levels where variant_id = :'v_tea'::uuid and location_id = :'wh_a'::uuid), 3000::bigint, 'and is incoming at the destination');
select throws_like(format('select public.inventory_transfer_dispatch(%L, %L)', :'org_a', :'trf1'), 'INVALID_STATE_TRANSITION:%', 'a transfer is dispatched once');
select (select id from public.stock_transfer_lines where transfer_id = :'trf1'::uuid) as trf1_line \gset
select is((public.inventory_transfer_receive(:'org_a'::uuid, :'trf1'::uuid, :'rcpt1'::uuid,
  jsonb_build_array(jsonb_build_object('lineId', :'trf1_line', 'quantityScaled', 1000))) -> 'transfer' ->> 'status'), 'dispatched', 'a partial receipt keeps the transfer dispatched');
select is((select on_hand_scaled || '/' || incoming_scaled from public.stock_levels where variant_id = :'v_tea'::uuid and location_id = :'wh_a'::uuid),
  '5000/2000', 'received units arrive, the rest stays incoming');
select is((public.inventory_transfer_receive(:'org_a'::uuid, :'trf1'::uuid, :'rcpt1'::uuid,
  jsonb_build_array(jsonb_build_object('lineId', :'trf1_line', 'quantityScaled', 1000))) ->> 'replayed')::boolean, true, 'a repeated receipt id replays');
select throws_like(format('select public.inventory_transfer_receive(%L, %L, gen_random_uuid(), %L::jsonb)', :'org_a', :'trf1',
  jsonb_build_array(jsonb_build_object('lineId', :'trf1_line', 'quantityScaled', 3000))::text), 'INVENTORY_TRANSFER_OVER_RECEIPT:%', 'never more than is in transit');
select is((public.inventory_transfer_receive(:'org_a'::uuid, :'trf1'::uuid, :'rcpt2'::uuid, null) -> 'transfer' ->> 'status'), 'received', 'receiving the rest completes the transfer');
select is((select value_minor = value_received_minor from public.stock_transfer_lines where id = :'trf1_line'::uuid), true, 'the whole dispatched value arrived');
select public.inventory_transfer_create(:'org_a'::uuid, :'trf2'::uuid, :'main_a'::uuid, :'wh_a'::uuid,
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 2000))) as t2 \gset
select public.inventory_transfer_dispatch(:'org_a'::uuid, :'trf2'::uuid) as t2d \gset
select throws_like(format('select public.inventory_transfer_cancel(%L, %L, null, 1)', :'org_a', :'trf2'), 'CONFLICT:%', 'a stale version is refused');
select is((public.inventory_transfer_cancel(:'org_a'::uuid, :'trf2'::uuid, 'Truck broke down') -> 'transfer' ->> 'status'), 'cancelled', 'a dispatched transfer can be cancelled');
select is((select on_hand_scaled from public.stock_levels where variant_id = :'v_tea'::uuid and location_id = :'main_a'::uuid), :'main_before'::bigint - 3000,
  'cancelling returns the in-transit units to the source');
select is((select incoming_scaled from public.stock_levels where variant_id = :'v_tea'::uuid and location_id = :'wh_a'::uuid), 0::bigint, 'and nothing is incoming any more');
select tests.clear_auth();
select throws_like(format('update public.stock_transfers set status = %L where id = %L', 'draft', :'trf1'), 'INVALID_STATE_TRANSITION:%',
  'the table refuses a transition the state machine does not allow');
select tests.authenticate_as(:'cashier_a'::uuid);
select throws_like(format('select public.inventory_transfer_create(%L, gen_random_uuid(), %L, %L, %L::jsonb)', :'org_a', :'main_a', :'wh_a',
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', 1000))::text), 'FORBIDDEN:%', 'a cashier cannot transfer stock');
select is((select count(*) from public.stock_levels where organization_id = :'org_a'::uuid and location_id = :'wh_a'::uuid), 0::bigint,
  'a member scoped to the main branch sees no warehouse stock');
select is((select count(*) from public.stock_transfers where organization_id = :'org_a'::uuid), 2::bigint, 'but sees transfers that leave the main branch');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Read models
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'viewer_a'::uuid);
select public.inventory_list_stock(:'org_a'::uuid, null, 'chai', false, null, 1, null) as page1 \gset
select is(jsonb_array_length(:'page1'::jsonb -> 'items'), 1, 'the stock list pages');
select is(:'page1'::jsonb -> 'items' -> 0 ->> 'productName', 'Masala Chai', 'with catalog names (inventory.view is enough)');
select is(jsonb_array_length(public.inventory_list_stock(:'org_a'::uuid, null, 'chai', false, null, 1, :'page1'::jsonb -> 'nextCursor') -> 'items'), 1,
  'the next page continues after the cursor');
select is(jsonb_array_length(public.inventory_list_stock(:'org_a'::uuid, null, null, true, null, 25, null) -> 'items'), 2, 'the low-only filter keeps low positions');
select public.inventory_list_movements(:'org_a'::uuid, jsonb_build_object('variantId', :'v_tea'), 2, null) as mv1 \gset
select is(jsonb_array_length(:'mv1'::jsonb -> 'items'), 2, 'the ledger pages newest first');
select ok((public.inventory_list_movements(:'org_a'::uuid, jsonb_build_object('variantId', :'v_tea'), 2, :'mv1'::jsonb -> 'nextCursor') -> 'items' -> 0 ->> 'id')
  not in (:'mv1'::jsonb -> 'items' -> 0 ->> 'id', :'mv1'::jsonb -> 'items' -> 1 ->> 'id'), 'keyset paging by (occurred_at, id) never repeats a row');
select is((public.inventory_valuation(:'org_a'::uuid, null) ->> 'method'), 'fifo', 'the valuation report names the method');
select is((public.inventory_valuation(:'org_a'::uuid, null) ->> 'totalValueMinor')::bigint,
  (select sum(value_minor)::bigint from public.stock_levels where organization_id = :'org_a'::uuid), 'and totals every position');
select is((public.inventory_expiring_batches(:'org_a'::uuid, 30, null) -> 0 ->> 'batchNumber'), null, 'the early batch is empty, so nothing expires within 30 days');
select is((public.inventory_expiring_batches(:'org_a'::uuid, 120, null) -> 0 ->> 'batchNumber'), 'LATE', 'a longer horizon lists the late batch');
select is((public.inventory_lookup_serial(:'org_a'::uuid, 'IMEI-1', null) ->> 'status'), 'in_stock', 'serial lookup finds the unit');
select ok(jsonb_array_length(public.inventory_list_low_stock(:'org_a'::uuid, null)) >= 1, 'open alerts are listed');
select tests.clear_auth();
select tests.authenticate_as(:'accountant_a'::uuid);
select throws_like(format('select public.inventory_list_stock(%L)', :'org_a'), 'FORBIDDEN:%', 'reads need inventory.view');
select is((select count(*) from public.stock_levels where organization_id = :'org_a'::uuid), 0::bigint, 'and so does the table');
select tests.clear_auth();
select tests.authenticate_as_anon();
select is(public.inventory_public_availability(:'org_a'::uuid, array[:'v_tea'::uuid, :'v_rice'::uuid, :'v_svc'::uuid, :'v_b'::uuid]),
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'inStock', true), jsonb_build_object('variantId', :'v_svc', 'inStock', true)),
  'anyone sees whether listed variants are in stock, never quantities, unlisted or foreign ones');
select throws_ok('select count(*) from public.stock_levels', '42501', null, 'anon cannot read stock levels');
select throws_ok(format('select public.inventory_list_stock(%L)', :'org_a'), '42501', null, 'anon cannot call member functions');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'inventory\_%' and p.proname <> 'inventory_public_availability'
    and has_function_privilege('anon', p.oid, 'execute')), 'anon executes only inventory_public_availability');
select is((select count(*)::integer from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'inventory\_%' and has_function_privilege('authenticated', p.oid, 'execute')), 23,
  'members execute 23 functions (each checks permissions inside); staging is for the worker');
select ok(has_function_privilege('service_role', 'public.inventory_stage_reservation(uuid, uuid, text, uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.inventory_stage_reservation(uuid, uuid, text, uuid, jsonb)', 'execute'),
  'only the service role stages reservations');
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app' and p.proname like 'inventory\_%'
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
  'internal helpers are not executable by API roles');
-- The named matrix of every public inventory function (an unlisted one fails), so a swap of grants
-- cannot hide behind the count above.
with matrix(fn, anon_may, authenticated_may, service_may) as (values
  ('public.inventory_issue(uuid, uuid, text, uuid, jsonb, boolean, text)', false, true, true),
  ('public.inventory_receive(uuid, uuid, text, uuid, jsonb, timestamptz)', false, true, true),
  ('public.inventory_adjust(uuid, uuid, jsonb, text, text, text)', false, true, true),
  ('public.inventory_reserve(uuid, uuid, text, uuid, jsonb, boolean)', false, true, true),
  ('public.inventory_stage_reservation(uuid, uuid, text, uuid, jsonb)', false, false, true),
  ('public.inventory_release(uuid, text, uuid)', false, true, true),
  ('public.inventory_return(uuid, uuid, text, uuid, text, uuid, jsonb, text)', false, true, true),
  ('public.inventory_transfer_create(uuid, uuid, uuid, uuid, jsonb, text)', false, true, true),
  ('public.inventory_transfer_dispatch(uuid, uuid, integer, text)', false, true, true),
  ('public.inventory_transfer_receive(uuid, uuid, uuid, jsonb, integer)', false, true, true),
  ('public.inventory_transfer_cancel(uuid, uuid, text, integer)', false, true, true),
  ('public.inventory_get_transfer(uuid, uuid)', false, true, true),
  ('public.inventory_list_transfers(uuid, text, uuid, integer, jsonb)', false, true, true),
  ('public.inventory_set_reorder_level(uuid, uuid, uuid, bigint, text)', false, true, true),
  ('public.inventory_check_low_stock(uuid, text)', false, true, true),
  ('public.inventory_get_settings(uuid)', false, true, true),
  ('public.inventory_update_settings(uuid, text, boolean, integer, integer)', false, true, true),
  ('public.inventory_list_stock(uuid, uuid, text, boolean, uuid[], integer, jsonb)', false, true, true),
  ('public.inventory_list_movements(uuid, jsonb, integer, jsonb)', false, true, true),
  ('public.inventory_valuation(uuid, uuid)', false, true, true),
  ('public.inventory_expiring_batches(uuid, integer, uuid)', false, true, true),
  ('public.inventory_list_low_stock(uuid, uuid)', false, true, true),
  ('public.inventory_lookup_serial(uuid, text, uuid)', false, true, true),
  ('public.inventory_public_availability(uuid, uuid[])', true, true, true)
), problems as (
  select r.role || ' ' || m.fn as problem
  from matrix m
  cross join lateral (values ('anon', m.anon_may), ('authenticated', m.authenticated_may), ('service_role', m.service_may)) as r(role, expected)
  where has_function_privilege(r.role, m.fn, 'execute') <> r.expected
  union all
  select 'unlisted ' || p.oid::regprocedure::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'inventory\_%'
    and p.oid not in (select m.fn::regprocedure::oid from matrix m)
)
select is((select array_agg(problem order by problem) from problems), null::text[],
  'execute grants match the matrix for every public inventory function');
select is(
  (select array_agg(r.role || ' ' || t.tbl || ' ' || p.priv order by t.tbl, r.role, p.priv)
   from (values ('public.inventory_settings'), ('public.stock_levels'), ('public.batches'), ('public.batch_stock'),
                ('public.stock_movements'), ('public.cost_layers'), ('public.serial_numbers'), ('public.stock_transfers'),
                ('public.stock_transfer_lines'), ('public.stock_reservations'), ('public.low_stock_alerts')) as t(tbl)
   cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger'), ('maintain')) as p(priv)
   cross join (values ('anon'), ('authenticated')) as r(role)
   where has_table_privilege(r.role, t.tbl, p.priv) <> (r.role = 'authenticated' and p.priv = 'select')),
  null::text[], 'anon holds no table privilege; members hold select only, the operation their policies govern');
select is(
  (select array_agg(r.role || ' ' || s.seq || ' ' || p.priv order by s.seq, r.role, p.priv)
   from (values (pg_get_serial_sequence('public.stock_movements', 'seq')), (pg_get_serial_sequence('public.cost_layers', 'seq')),
                (pg_get_serial_sequence('public.stock_reservations', 'seq'))) as s(seq)
   cross join (values ('usage'), ('select'), ('update')) as p(priv)
   cross join (values ('anon'), ('authenticated')) as r(role)
   where has_sequence_privilege(r.role, s.seq, p.priv)),
  null::text[], 'API roles hold no privilege on the identity sequences');

select * from finish();
rollback;
