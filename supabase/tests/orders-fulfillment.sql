-- pgTAP: orders-fulfillment module. Tenant isolation for every table (business by order.view and
-- branch, customers their own orders, internal notes hidden), the grant matrix, the SQL transition
-- table, placement rules (nothing reserved until confirmation), confirm reserves / cancel releases /
-- delivery issues stock, delivery OTP, returns, payments, settings and slot capacity.
-- Needs the marketplace migration (storefronts) and inventory (committed).
begin;
select plan(161);

-- -----------------------------------------------------------------------------
-- Schema, RLS and grants
-- -----------------------------------------------------------------------------
select has_table('public', 'orders', 'orders exists');
select has_table('public', 'order_lines', 'order_lines exists');
select has_table('public', 'order_fulfilments', 'order_fulfilments exists');
select has_table('public', 'order_status_history', 'order_status_history exists');
select has_table('public', 'order_returns', 'order_returns exists');
select has_table('public', 'order_settings', 'order_settings exists');
select has_function('public', 'orders_place', 'orders_place exists');
select has_function('public', 'orders_transition', 'orders_transition exists');
select has_function('public', 'orders_capture_proof', 'orders_capture_proof exists');
select has_function('public', 'orders_request_return', 'orders_request_return exists');
select is((select count(*)::int from pg_class where oid in ('public.orders'::regclass, 'public.order_lines'::regclass,
  'public.order_fulfilments'::regclass, 'public.order_status_history'::regclass, 'public.order_returns'::regclass,
  'public.order_settings'::regclass) and relrowsecurity), 6, 'RLS is enabled on all six tables');

select ok(not has_table_privilege('anon', 'public.orders', 'select'), 'anon cannot read orders');
select ok(not has_table_privilege('anon', 'public.order_lines', 'select'), 'anon cannot read order lines');
select ok(not has_table_privilege('anon', 'public.order_fulfilments', 'select'), 'anon cannot read fulfilments');
select ok(not has_table_privilege('anon', 'public.order_status_history', 'select'), 'anon cannot read the timeline');
select ok(not has_table_privilege('anon', 'public.order_returns', 'select'), 'anon cannot read returns');
select ok(not has_table_privilege('anon', 'public.order_settings', 'select'), 'anon cannot read order settings');
select ok(not has_table_privilege('authenticated', 'public.orders', 'insert'), 'members cannot insert orders directly');
select ok(not has_table_privilege('authenticated', 'public.orders', 'update'), 'members cannot update orders directly');
select ok(not has_table_privilege('authenticated', 'public.order_status_history', 'insert'), 'nobody writes the timeline directly');
select ok(not has_column_privilege('authenticated', 'public.order_fulfilments', 'proof_otp_hash', 'select'), 'the OTP hash is unreadable');
select ok(has_column_privilege('authenticated', 'public.order_fulfilments', 'tracking_number', 'select'), 'tracking is readable');

select ok(not has_function_privilege('anon', 'public.orders_place(jsonb, text)', 'execute'), 'anon cannot place orders');
select ok(not has_function_privilege('anon', 'public.orders_transition(uuid, text, text, jsonb, integer, text)', 'execute'), 'anon cannot transition');
select ok(not has_function_privilege('anon', 'public.orders_get(uuid)', 'execute'), 'anon cannot read orders through functions');
select ok(not has_function_privilege('anon', 'public.orders_storefront_items(uuid, uuid[])', 'execute'), 'anon cannot read checkout items');
select ok(has_function_privilege('authenticated', 'public.orders_place(jsonb, text)', 'execute'), 'customers place orders');
select ok(has_function_privilege('authenticated', 'public.orders_transition(uuid, text, text, jsonb, integer, text)', 'execute'), 'members transition');
select ok(has_function_privilege('authenticated', 'public.orders_list_mine(jsonb, integer, jsonb)', 'execute'), 'customers list their orders');
select ok(not has_function_privilege('authenticated', 'public.orders_issue_delivery_otp(uuid, text, timestamptz, integer, text)', 'execute'), 'members cannot issue OTPs');
select ok(not has_function_privilege('authenticated', 'public.orders_record_payment(uuid, uuid, bigint, text)', 'execute'), 'members cannot record captures');
select ok(not has_function_privilege('authenticated', 'public.orders_record_refund(uuid, uuid, bigint, text)', 'execute'), 'members cannot record refunds');
select ok(not has_function_privilege('authenticated', 'public.orders_merge_customers(uuid, uuid, uuid[])', 'execute'), 'members cannot repoint customers');
select ok(not has_function_privilege('authenticated', 'public.orders_list_stale_unpaid(timestamptz, integer)', 'execute'), 'members cannot run the unpaid job');
select ok(not has_function_privilege('authenticated', 'public.orders_invoice_order(uuid)', 'execute'), 'members cannot query invoice sources');
select ok(has_function_privilege('service_role', 'public.orders_issue_delivery_otp(uuid, text, timestamptz, integer, text)', 'execute'), 'the server issues OTPs');
select ok(has_function_privilege('service_role', 'public.orders_record_payment(uuid, uuid, bigint, text)', 'execute'), 'the worker records captures');
select ok(not has_function_privilege('authenticated', 'app.orders_apply_stock(public.orders, text, text)', 'execute'), 'stock helper is internal');
select ok(not has_function_privilege('authenticated', 'app.orders_customer_for_user(uuid, uuid, text, text)', 'execute'), 'customer helper is internal');

-- The SQL transition table mirrors the domain table.
select is((select count(*)::int from unnest(array['placed','confirmed','packed','shipped','out_for_delivery','delivered','cancelled','returned']) f,
  unnest(array['placed','confirmed','packed','shipped','out_for_delivery','delivered','cancelled','returned']) t
  where app.orders_transition_allowed(f, t)), 12, 'exactly 12 allowed status pairs');
select ok(app.orders_transition_allowed('packed', 'delivered') and not app.orders_transition_allowed('shipped', 'cancelled')
  and not app.orders_transition_allowed('delivered', 'cancelled'), 'pickup handover allowed, late cancels refused');
select ok(app.orders_cancellable('confirmed', 'customer') and not app.orders_cancellable('packed', 'customer')
  and app.orders_cancellable('packed', 'business') and not app.orders_cancellable('confirmed', 'system'), 'cancel rules mirror CANCELLABLE_BY');

-- -----------------------------------------------------------------------------
-- Fixtures (superuser): two tenants, branches, team, a shopper, a published product with stock,
-- an unpublished one, a storefront for A
-- -----------------------------------------------------------------------------
select tests.two_tenants('ord') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.default_branch(:'org_a'::uuid) as branch_a \gset
insert into public.branches (organization_id, name, code) values (:'org_a'::uuid, 'Second', 'SEC') returning id as branch_a2 \gset
select tests.create_user('ord-staff@example.com') as staff_a \gset
select tests.add_member(:'org_a'::uuid, :'staff_a'::uuid, 'manager');
select tests.create_user('ord-scoped@example.com') as scoped_a \gset
select tests.add_member(:'org_a'::uuid, :'scoped_a'::uuid, 'manager', array[:'branch_a2'::uuid]);
select tests.create_user('ord-viewer@example.com') as viewer_a \gset
select tests.add_member(:'org_a'::uuid, :'viewer_a'::uuid, 'viewer');
select tests.create_user('ord-shopper@example.com', '919876543210') as shopper \gset
select tests.create_user('ord-shopper2@example.com') as shopper2 \gset

select gen_random_uuid() as p_tea, gen_random_uuid() as v_tea, gen_random_uuid() as p_draft, gen_random_uuid() as v_draft \gset
insert into public.products (id, organization_id, type, name, slug, status, hsn_sac, tax_rate_bp, unit, is_published, published_at)
values (:'p_tea'::uuid, :'org_a'::uuid, 'product', 'Masala Chai', 'masala-chai', 'active', '0902', 500, 'pcs', true, now()),
       (:'p_draft'::uuid, :'org_a'::uuid, 'product', 'Secret Blend', 'secret-blend', 'draft', '0902', 500, 'pcs', false, null);
insert into public.product_variants (id, product_id, organization_id, sku, selling_minor, mrp_minor, is_default, is_active, track_inventory)
values (:'v_tea'::uuid, :'p_tea'::uuid, :'org_a'::uuid, 'CHAI-250', 10000, 12000, true, true, true),
       (:'v_draft'::uuid, :'p_draft'::uuid, :'org_a'::uuid, 'SECRET-1', 50000, null, true, true, true);
select public.inventory_receive(:'org_a'::uuid, :'branch_a'::uuid, 'opening', gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', '10000')));
insert into public.storefronts (organization_id, ordering_mode, is_published, service_areas, delivery)
values (:'org_a'::uuid, 'pay_at_store_or_delivery', true, '[{"kind":"pincode","value":"400001"}]',
  '{"pickup": true, "homeDelivery": true, "deliveryFee": 4000, "minimumOrder": 0, "freeDeliveryAbove": null}');

-- A checkout payload with defaults; tests override keys.
create function tests.order_payload(p_org uuid, p_variant uuid, p_key text, p_overrides jsonb default '{}')
returns jsonb language sql as $$
  select jsonb_build_object(
    'organizationId', p_org, 'fulfilment', 'delivery', 'paymentMode', 'pay_on_delivery',
    'lines', jsonb_build_array(jsonb_build_object('variantId', p_variant, 'quantityScaled', '2000', 'expectedUnitPriceMinor', 10000)),
    'deliveryAddress', jsonb_build_object('name', 'Asha Rao', 'phone', '+919876543210', 'line1', '12 Marine Drive',
      'city', 'Mumbai', 'stateCode', '27', 'pincode', '400001'),
    'customerName', 'Asha Rao', 'idempotencyKey', p_key) || p_overrides
$$;
create function tests.reserved(p_variant uuid, p_location uuid) returns bigint language sql as $$
  select coalesce((select reserved_scaled from public.stock_levels where variant_id = p_variant and location_id = p_location), 0)
$$;
create function tests.on_hand(p_variant uuid, p_location uuid) returns bigint language sql as $$
  select coalesce((select on_hand_scaled from public.stock_levels where variant_id = p_variant and location_id = p_location), 0)
$$;

-- -----------------------------------------------------------------------------
-- Placement (the shopper)
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'shopper'::uuid);
select (public.orders_place(tests.order_payload(:'org_a'::uuid, :'v_tea'::uuid, 'order-key-0001')) -> 'order') as order1_json \gset
select (:'order1_json'::jsonb ->> 'id') as order1 \gset
select is(:'order1_json'::jsonb ->> 'status', 'placed', 'the order is placed');
select is(:'order1_json'::jsonb ->> 'number', 'ORD/' || app.fiscal_year((now() at time zone 'Asia/Kolkata')::date) || '/0001', 'numbered ORD/<fy>/0001');
select is(:'order1_json'::jsonb ->> 'totalMinor', '25000', 'total = 2 x 100 + 5% GST + 40 delivery');
select is(:'order1_json'::jsonb ->> 'branchId', :'branch_a', 'the default branch fulfils it');
select is((public.orders_place(tests.order_payload(:'org_a'::uuid, :'v_tea'::uuid, 'order-key-0001')) ->> 'replayed')::boolean, true,
  'a retried checkout is replayed');
select is((select count(*)::int from public.orders where user_id = :'shopper'::uuid), 1, 'the retry placed nothing new');
select throws_like(format('select public.orders_place(%L::jsonb)', tests.order_payload(:'org_a'::uuid, :'v_tea'::uuid, 'order-key-0002',
  jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('variantId', :'v_tea', 'quantityScaled', '1000', 'expectedUnitPriceMinor', 9000))))),
  'ORDER_PRICE_CHANGED%', 'a stale price is refused');
select throws_like(format('select public.orders_place(%L::jsonb)', tests.order_payload(:'org_a'::uuid, :'v_tea'::uuid, 'order-key-0003',
  jsonb_build_object('deliveryAddress', jsonb_build_object('name', 'A', 'phone', '+919876543210', 'line1', 'x', 'city', 'Delhi', 'pincode', '110001')))),
  'ORDER_OUTSIDE_SERVICE_AREA%', 'an address outside the service area is refused');
select throws_like(format('select public.orders_place(%L::jsonb)', tests.order_payload(:'org_a'::uuid, :'v_tea'::uuid, 'order-key-0004',
  '{"paymentMode": "pay_online"}'::jsonb)), 'ORDER_PAYMENT_MODE_NOT_ALLOWED%', 'the storefront mode decides how to pay');
select throws_like(format('select public.orders_place(%L::jsonb)', tests.order_payload(:'org_a'::uuid, :'v_draft'::uuid, 'order-key-0005',
  jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('variantId', :'v_draft', 'quantityScaled', '1000'))))),
  'ORDER_PRODUCT_UNAVAILABLE%', 'unpublished products cannot be ordered');
select throws_like(format('select public.orders_place(%L::jsonb)', tests.order_payload(:'org_b'::uuid, :'v_tea'::uuid, 'order-key-0006')),
  'ORDER_STOREFRONT_CLOSED%', 'a business without a storefront takes no orders');
select is((select count(*)::int from public.orders where id = :'order1'::uuid), 1, 'the shopper reads their order');
select is((select count(*)::int from public.order_lines where order_id = :'order1'::uuid), 1, 'and its lines');
select is((select total_minor from public.order_lines where order_id = :'order1'::uuid), 21000::bigint, 'the line carries 5% GST on top');
select is((public.orders_storefront(:'org_a'::uuid) ->> 'orderingMode'), 'pay_at_store_or_delivery', 'customers read the ordering settings');
select is(jsonb_array_length(public.orders_storefront_items(:'org_a'::uuid, array[:'v_tea'::uuid, :'v_draft'::uuid])), 1,
  'checkout items list published variants only');
select ok(not (public.orders_storefront_items(:'org_a'::uuid, array[:'v_tea'::uuid]) -> 0 -> 'snapshot' ? 'costMinor'), 'cost prices never reach customers');
select is(jsonb_array_length(public.orders_list_mine() -> 'items'), 1, 'the purchases hub lists the order');
select is(public.orders_list_mine() #>> '{items,0,businessName}', 'Ord A', 'with the business name');
select tests.clear_auth();

select tests.authenticate_as_anon();
select throws_ok(format('select public.orders_place(%L::jsonb)', tests.order_payload(:'org_a'::uuid, :'v_tea'::uuid, 'order-key-anon')),
  '42501', null, 'anonymous callers cannot order');
select throws_ok('select count(*) from public.orders', '42501', null, 'anonymous callers cannot read orders');
select tests.clear_auth();

select is((select source from public.customers where organization_id = :'org_a'::uuid and user_id = :'shopper'::uuid), 'storefront',
  'a first order creates the shopper''s own customer row');
select is((select phone from public.customers where organization_id = :'org_a'::uuid and user_id = :'shopper'::uuid), '+919876543210',
  'with the verified account phone');
select is(tests.reserved(:'v_tea'::uuid, :'branch_a'::uuid), 0::bigint, 'placing an order reserves nothing');
select is((select count(*)::int from public.outbox_events where name = 'OrderPlaced' and payload ->> 'orderId' = :'order1'), 1, 'OrderPlaced appended once');
select is((select count(*)::int from public.outbox_events where name = 'OrderStatusChanged' and payload ->> 'orderId' = :'order1'
  and payload ->> 'toStatus' = 'placed' and payload ->> 'fromStatus' is null), 1, 'OrderStatusChanged(null -> placed) appended');
select is((select count(*)::int from public.outbox_events where name = 'CustomerCreated' and payload ->> 'source' = 'storefront'), 1,
  'CustomerCreated(storefront) appended');

-- -----------------------------------------------------------------------------
-- Tenant isolation and branch scope
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*)::int from public.orders where organization_id = :'org_a'::uuid), 1, 'A reads own orders');
select is(public.orders_get(:'order1'::uuid) ->> 'id', :'order1', 'A reads the order through orders_get');
select is(jsonb_array_length(public.orders_list(:'org_a'::uuid) -> 'items'), 1, 'A lists own orders');
select tests.clear_auth();

select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*)::int from public.orders where organization_id = :'org_a'::uuid), 0, 'B cannot read A orders');
select is((select count(*)::int from public.order_lines where organization_id = :'org_a'::uuid), 0, 'B cannot read A order lines');
select is((select count(*)::int from public.order_fulfilments where organization_id = :'org_a'::uuid), 0, 'B cannot read A fulfilments');
select is((select count(*)::int from public.order_status_history where organization_id = :'org_a'::uuid), 0, 'B cannot read A timelines');
select is(public.orders_get(:'order1'::uuid), null, 'orders_get hides A orders from B');
select is(jsonb_array_length(public.orders_list(:'org_a'::uuid) -> 'items'), 0, 'orders_list shows B nothing of A');
select throws_ok(format($$insert into public.orders (organization_id, number, customer_id, user_id, payment_mode, fulfilment_method,
  subtotal_minor, total_minor, return_window_days) values (%L, 'X', %L, %L, 'enquiry', 'pickup', 0, 0, 7)$$,
  :'org_a', gen_random_uuid(), :'owner_b'), '42501', null, 'B cannot insert orders');
select throws_like(format('select public.orders_transition(%L, %L)', :'order1', 'confirmed'), 'ORDER_NOT_FOUND%', 'B cannot move A orders');
select tests.clear_auth();

select tests.authenticate_as(:'scoped_a'::uuid);
select is((select count(*)::int from public.orders where id = :'order1'::uuid), 0, 'a member scoped to another branch does not see the order');
select throws_like(format('select public.orders_transition(%L, %L)', :'order1', 'confirmed'), 'ORDER_NOT_FOUND%', 'nor move it');
select tests.clear_auth();

select tests.authenticate_as(:'shopper2'::uuid);
select is((select count(*)::int from public.orders where id = :'order1'::uuid), 0, 'another customer cannot see the order');
select is((select count(*)::int from public.order_lines where order_id = :'order1'::uuid), 0, 'nor its lines');
select throws_like(format('select public.orders_transition(%L, %L, %L)', :'order1', 'cancelled', 'not mine'), 'ORDER_NOT_FOUND%',
  'nor cancel it');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Transitions: permissions, the table in SQL, versions, confirm reserves
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'shopper'::uuid);
select throws_ok(format('select public.orders_transition(%L, %L)', :'order1', 'confirmed'), '42501', null, 'customers cannot confirm');
select tests.clear_auth();
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_ok(format('select public.orders_transition(%L, %L)', :'order1', 'confirmed'), '42501', null, 'viewers cannot confirm');
select tests.clear_auth();

select tests.authenticate_as(:'staff_a'::uuid);
select throws_like(format('select public.orders_transition(%L, %L)', :'order1', 'delivered'), 'INVALID_STATE_TRANSITION%',
  'placed -> delivered is refused in SQL');
select throws_like(format('select public.orders_transition(%L, %L, null, %L, 7)', :'order1', 'confirmed', '{}'), 'CONFLICT%',
  'a stale version is a conflict');
select is(public.orders_transition(:'order1'::uuid, 'confirmed', null, '{}', 1) ->> 'status', 'confirmed', 'staff confirm the order');
select tests.clear_auth();
select is(tests.reserved(:'v_tea'::uuid, :'branch_a'::uuid), 2000::bigint, 'confirming reserves the ordered stock');
select is((select status from public.stock_reservations where reference_type = 'order' and reference_id = :'order1'::uuid), 'active',
  'the reservation is active');
select is((select version from public.orders where id = :'order1'::uuid), 2, 'the version moved');

select tests.authenticate_as(:'staff_a'::uuid);
select is(public.orders_transition(:'order1'::uuid, 'packed') ->> 'status', 'packed', 'packed');
select throws_like(format('select public.orders_transition(%L, %L, null, %L)', :'order1', 'out_for_delivery',
  jsonb_build_object('assigneeUserId', :'shopper2')), 'ORDER_ASSIGNEE_NOT_MEMBER%', 'only team members deliver');
select throws_like(format('select public.orders_transition(%L, %L)', :'order1', 'out_for_delivery'), 'ORDER_ASSIGNEE_REQUIRED%',
  'own deliveries need an assignee');
select is(public.orders_transition(:'order1'::uuid, 'out_for_delivery', null, jsonb_build_object('assigneeUserId', :'staff_a'))
  #>> '{fulfilment,assigneeUserId}', :'staff_a', 'staff head out with the order');
select throws_ok(format('select public.orders_issue_delivery_otp(%L, %L, now() + interval ''1 hour'')', :'order1', repeat('a', 64)),
  '42501', null, 'members cannot set the delivery OTP');
select throws_ok('select proof_otp_hash from public.order_fulfilments', '42501', null, 'members cannot read the OTP hash');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Delivery OTP (issued server-side), proof and delivery
-- -----------------------------------------------------------------------------
select is(public.orders_issue_delivery_otp(:'order1'::uuid, encode(digest('order-delivery:' || :'order1' || ':123456', 'sha256'), 'hex'),
  now() + interval '1 hour') #>> '{fulfilment,otp,attempts}', '0', 'the server stores a fresh OTP');
select tests.authenticate_as(:'staff_a'::uuid);
select is(public.orders_capture_proof(:'order1'::uuid, 'otp', null, encode(digest('order-delivery:' || :'order1' || ':000000', 'sha256'), 'hex'))
  ->> 'verdict', 'invalid', 'a wrong OTP is refused');
select tests.clear_auth();
select is((select otp_attempts from public.order_fulfilments where order_id = :'order1'::uuid), 1, 'and the wrong try is counted');
select tests.authenticate_as(:'staff_a'::uuid);
select is(public.orders_capture_proof(:'order1'::uuid, 'otp', null, encode(digest('order-delivery:' || :'order1' || ':123456', 'sha256'), 'hex'))
  ->> 'verdict', 'verified', 'the right OTP proves the delivery');
select throws_like(format('select public.orders_capture_proof(%L, %L, %L)', :'order1', 'photo', gen_random_uuid()),
  'ORDER_PROOF_ALREADY_CAPTURED%', 'proof is captured once');
select is(public.orders_transition(:'order1'::uuid, 'delivered', null, '{"paymentCollected": true}') ->> 'paymentStatus', 'paid',
  'delivered with cash collected');
select throws_like(format('select public.orders_transition(%L, %L, %L)', :'order1', 'cancelled', 'too late'), 'INVALID_STATE_TRANSITION%',
  'a delivered order cannot be cancelled');
select tests.clear_auth();
select is((select proof_type from public.order_fulfilments where order_id = :'order1'::uuid), 'otp', 'OTP proof stored');
select is((select count(*)::int from public.outbox_events where name = 'DeliveryProofCaptured' and payload ->> 'orderId' = :'order1'), 1,
  'DeliveryProofCaptured appended');
select is(tests.on_hand(:'v_tea'::uuid, :'branch_a'::uuid), 8000::bigint, 'delivery issued the two units');
select is(tests.reserved(:'v_tea'::uuid, :'branch_a'::uuid), 0::bigint, 'and consumed the reservation');
select is((select stock_issued_by from public.orders where id = :'order1'::uuid), 'order', 'the order issued its stock');

-- -----------------------------------------------------------------------------
-- Timeline visibility
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'staff_a'::uuid);
select is(public.orders_add_note(:'order1'::uuid, 'note', 'Customer asked for a call', 'internal') ->> 'visibility', 'internal',
  'staff add internal notes');
select throws_ok(format('select public.orders_add_note(%L, %L, %L, %L)', :'order1', 'payment', 'fake', 'customer'), '42501', null,
  'members cannot forge payment entries');
select ok((select count(*) from public.order_status_history where order_id = :'order1'::uuid and visibility = 'internal') = 1,
  'members see internal notes');
select tests.clear_auth();
select tests.authenticate_as(:'shopper'::uuid);
select is((select count(*)::int from public.order_status_history where order_id = :'order1'::uuid and visibility = 'internal'), 0,
  'customers never see internal notes');
select ok(jsonb_array_length(public.orders_history(:'order1'::uuid)) >= 5, 'customers see their status timeline');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Cancellation: customers until packed (inventory releases on the event), the business until shipped
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'shopper'::uuid);
select (public.orders_place(tests.order_payload(:'org_a'::uuid, :'v_tea'::uuid, 'order-key-0010',
  '{"fulfilment": "pickup", "paymentMode": "pay_at_store", "deliveryAddress": null}'::jsonb)) #>> '{order,id}') as order2 \gset
select (public.orders_place(tests.order_payload(:'org_a'::uuid, :'v_tea'::uuid, 'order-key-0011')) #>> '{order,id}') as order3 \gset
select tests.clear_auth();
select tests.authenticate_as(:'staff_a'::uuid);
select is(public.orders_transition(:'order2'::uuid, 'confirmed') ->> 'status', 'confirmed', 'pickup order confirmed');
select is(public.orders_transition(:'order3'::uuid, 'confirmed') ->> 'status', 'confirmed', 'delivery order confirmed');
select is(public.orders_transition(:'order3'::uuid, 'packed') ->> 'status', 'packed', 'delivery order packed');
select tests.clear_auth();
select tests.authenticate_as(:'shopper'::uuid);
select is(public.orders_transition(:'order2'::uuid, 'cancelled', 'Changed my mind') ->> 'cancelledBy', 'customer', 'the customer cancels before packing');
select throws_like(format('select public.orders_transition(%L, %L, %L)', :'order3', 'cancelled', 'late'), 'ORDER_CANCEL_NOT_ALLOWED%',
  'customers cannot cancel a packed order');
select tests.clear_auth();
select is((select status from public.stock_reservations where reference_type = 'order' and reference_id = :'order2'::uuid), 'active',
  'a customer cancel leaves the release to inventory''s OrderStatusChanged handler');
select tests.authenticate_as(:'staff_a'::uuid);
select is(public.orders_transition(:'order3'::uuid, 'cancelled', null, '{"cancelReason": "Out of stock"}') ->> 'cancelReason', 'Out of stock',
  'the business cancels a packed order');
select tests.clear_auth();
select is((select status from public.stock_reservations where reference_type = 'order' and reference_id = :'order3'::uuid), 'released',
  'cancelling releases the reservation');
select is(tests.reserved(:'v_tea'::uuid, :'branch_a'::uuid), 2000::bigint, 'only the customer-cancelled hold remains until the worker runs');

-- -----------------------------------------------------------------------------
-- Returns
-- -----------------------------------------------------------------------------
select (select id from public.order_lines where order_id = :'order1'::uuid) as line1 \gset
select gen_random_uuid() as return1 \gset
select tests.authenticate_as(:'shopper2'::uuid);
select throws_like(format('select public.orders_request_return(%L, %L, %L, %L::jsonb)', :'order1', gen_random_uuid(), 'mine?',
  jsonb_build_array(jsonb_build_object('orderLineId', :'line1', 'quantityScaled', '1000'))), 'ORDER_NOT_FOUND%', 'only the buyer asks for a return');
select tests.clear_auth();
select tests.authenticate_as(:'shopper'::uuid);
select is(public.orders_request_return(:'order1'::uuid, :'return1'::uuid, 'One box was damaged',
  jsonb_build_array(jsonb_build_object('orderLineId', :'line1', 'quantityScaled', '1000'))) ->> 'refundMinor', '10500',
  'a partial return refunds its share of the line');
select throws_like(format('select public.orders_request_return(%L, %L, %L, %L::jsonb)', :'order1', gen_random_uuid(), 'again',
  jsonb_build_array(jsonb_build_object('orderLineId', :'line1', 'quantityScaled', '1000'))), 'ORDER_RETURN_ALREADY_OPEN%',
  'one open return per order');
select throws_like(format('select public.orders_request_return(%L, %L, %L, %L::jsonb)', :'order3', gen_random_uuid(), 'cancelled',
  jsonb_build_array(jsonb_build_object('orderLineId', gen_random_uuid(), 'quantityScaled', '1000'))), 'ORDER_RETURN_NOT_ALLOWED%',
  'only delivered orders are returned');
select is((select count(*)::int from public.order_returns where id = :'return1'::uuid), 1, 'the buyer reads the return');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*)::int from public.order_returns where organization_id = :'org_a'::uuid), 0, 'B cannot read A returns');
select throws_like(format('select public.orders_decide_return(%L, %L)', :'return1', 'approved'), 'ORDER_NOT_FOUND%', 'B cannot decide A returns');
select tests.clear_auth();
select tests.authenticate_as(:'staff_a'::uuid);
select throws_like(format('select public.orders_complete_return(%L, %L)', :'return1', 'offline'), 'INVALID_STATE_TRANSITION%',
  'a return is approved before it completes');
select is(public.orders_decide_return(:'return1'::uuid, 'approved', 'Bring it back') ->> 'status', 'approved', 'the business approves');
select is((public.orders_complete_return(:'return1'::uuid, 'offline') #>> '{order,status}'), 'returned', 'completing returns the order');
select tests.clear_auth();
select is((select refunded_minor from public.orders where id = :'order1'::uuid), 10500::bigint, 'the offline refund is recorded');
select is((select payment_status from public.orders where id = :'order1'::uuid), 'partially_refunded', 'part of the payment went back');
select is(tests.on_hand(:'v_tea'::uuid, :'branch_a'::uuid), 9000::bigint, 'the returned box is back in stock');
select is((select count(*)::int from public.outbox_events where name in ('OrderReturnRequested', 'OrderReturnDecided')
  and payload ->> 'returnId' = :'return1'), 2, 'return events appended');

-- -----------------------------------------------------------------------------
-- Online payments (worker), refunds and invoices
-- -----------------------------------------------------------------------------
update public.storefronts set ordering_mode = 'pay_online' where organization_id = :'org_a'::uuid;
select tests.authenticate_as(:'shopper'::uuid);
select (public.orders_place(tests.order_payload(:'org_a'::uuid, :'v_tea'::uuid, 'order-key-0020', '{"paymentMode": "pay_online"}'::jsonb))
  #>> '{order,id}') as order4 \gset
select tests.clear_auth();
select tests.authenticate_as(:'staff_a'::uuid);
select throws_like(format('select public.orders_transition(%L, %L)', :'order4', 'confirmed'), 'ORDER_AWAITING_PAYMENT%',
  'online orders wait for their payment');
select throws_ok(format('select public.orders_transition(%L, %L, null, %L::jsonb)', :'order4', 'confirmed',
  jsonb_build_object('payment', jsonb_build_object('paymentId', gen_random_uuid(), 'amountMinor', 25000, 'currency', 'INR'))),
  '42501', null, 'members cannot claim a payment');
select tests.clear_auth();
select gen_random_uuid() as payment4, gen_random_uuid() as refund4 \gset
select is(public.orders_transition(:'order4'::uuid, 'confirmed', null,
  jsonb_build_object('payment', jsonb_build_object('paymentId', :'payment4', 'amountMinor', 25000, 'currency', 'INR'))) ->> 'paymentStatus',
  'paid', 'the captured payment confirms the order');
select is(public.orders_record_refund(:'order4'::uuid, :'refund4'::uuid, 5000, 'INR') ->> 'outcome', 'recorded', 'a refund is recorded');
select is(public.orders_record_refund(:'order4'::uuid, :'refund4'::uuid, 5000, 'INR') ->> 'outcome', 'duplicate', 'once per refund id');
select is((select refunded_minor from public.orders where id = :'order4'::uuid), 5000::bigint, 'the refund counted once');
select gen_random_uuid() as invoice4 \gset
select tests.authenticate_as(:'staff_a'::uuid);
select is(public.orders_link_invoice(:'order4'::uuid, :'invoice4'::uuid, true) ->> 'invoiceId', :'invoice4', 'the invoice is linked');
select throws_like(format('select public.orders_link_invoice(%L, %L)', :'order4', gen_random_uuid()), 'ORDER_INVOICE_MISMATCH%',
  'one invoice per order');
select tests.clear_auth();
select is((select stock_issued_by from public.orders where id = :'order4'::uuid), 'invoice', 'the invoice issued the stock');
select is((select status from public.stock_reservations where reference_type = 'order' and reference_id = :'order4'::uuid), 'released',
  'so the order''s reservation was released');

-- -----------------------------------------------------------------------------
-- Settings, slots and the worker helpers
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_ok(format('select public.orders_save_settings(%L, %L::jsonb, 0)', :'org_a', '{}'), '42501', null, 'viewers cannot change settings');
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select is((public.orders_save_settings(:'org_a'::uuid, jsonb_build_object('returnWindowDays', 14, 'defaultDeliveryMethod', 'own_delivery',
  'requireDeliveryProof', false, 'deliveryOtp', true, 'otpTtlMinutes', 60, 'deliveryRadiusKm', null, 'autoCancelUnpaidMinutes', null,
  'slots', jsonb_build_object('enabled', true, 'required', false, 'slotMinutes', 60, 'leadMinutes', 0, 'daysAhead', 7, 'capacity', 1,
    'weekly', jsonb_build_object('mon', '[{"from":"00:00","to":"23:00"}]'::jsonb, 'tue', '[{"from":"00:00","to":"23:00"}]'::jsonb,
      'wed', '[{"from":"00:00","to":"23:00"}]'::jsonb, 'thu', '[{"from":"00:00","to":"23:00"}]'::jsonb, 'fri', '[{"from":"00:00","to":"23:00"}]'::jsonb,
      'sat', '[{"from":"00:00","to":"23:00"}]'::jsonb, 'sun', '[{"from":"00:00","to":"23:00"}]'::jsonb))), 0) ->> 'version')::int, 1,
  'the owner saves settings');
select throws_like(format('select public.orders_save_settings(%L, %L::jsonb, 0)', :'org_a', public.orders_get_settings(:'org_a'::uuid)),
  'CONFLICT%', 'a stale settings version conflicts');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*)::int from public.order_settings where organization_id = :'org_a'::uuid), 0, 'B cannot read A settings');
select tests.clear_auth();
update public.storefronts set ordering_mode = 'pay_at_store_or_delivery' where organization_id = :'org_a'::uuid;
select ((now() at time zone 'Asia/Kolkata')::date + 1)::text as slot_day \gset
select tests.authenticate_as(:'shopper'::uuid);
select is((public.orders_get_settings(:'org_a'::uuid) ->> 'returnWindowDays')::int, 14, 'customers read the return window');
select is((public.orders_place(tests.order_payload(:'org_a'::uuid, :'v_tea'::uuid, 'order-key-0030',
  jsonb_build_object('deliverySlot', jsonb_build_object('date', :'slot_day', 'start', '10:00', 'end', '11:00')))) #>> '{order,deliverySlot,start}'),
  '10:00', 'a slot is booked');
select throws_like(format('select public.orders_place(%L::jsonb)', tests.order_payload(:'org_a'::uuid, :'v_tea'::uuid, 'order-key-0031',
  jsonb_build_object('deliverySlot', jsonb_build_object('date', :'slot_day', 'start', '10:00', 'end', '11:00')))),
  'ORDER_SLOT_FULL%', 'a full slot is refused');
select throws_like(format('select public.orders_place(%L::jsonb)', tests.order_payload(:'org_a'::uuid, :'v_tea'::uuid, 'order-key-0032',
  jsonb_build_object('deliverySlot', jsonb_build_object('date', :'slot_day', 'start', '10:30', 'end', '11:30')))),
  'ORDER_SLOT_UNAVAILABLE%', 'a slot off the grid is refused');
select is((public.orders_slot_usage(:'org_a'::uuid, :'slot_day'::date, :'slot_day'::date) -> 0 ->> 'count')::int, 1, 'slot usage counts live orders');
select tests.clear_auth();

select (select customer_id from public.orders where id = :'order1'::uuid) as shopper_customer \gset
insert into public.customers (organization_id, display_name) values (:'org_a'::uuid, 'Survivor') returning id as survivor \gset
select ok(public.orders_merge_customers(:'org_a'::uuid, :'survivor'::uuid, array[:'shopper_customer'::uuid]) >= 1,
  'the worker repoints a merged customer''s orders');
select is((select customer_id from public.orders where id = :'order1'::uuid), :'survivor'::uuid, 'the order follows the survivor');
select is(jsonb_array_length(public.orders_list_stale_unpaid(now() + interval '1 minute')), 0, 'no unpaid online order is left placed');

select * from finish();
rollback;
