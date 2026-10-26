-- pgTAP: purchasing module. Schema and grant matrix, tenant isolation for every table, and the SQL
-- functions: purchase orders (numbering, state steps), goods receipts (no over-receipt, stock in
-- through inventory_receive, idempotent), vendor bills (numbering, 3-way cap, duplicate invoice,
-- totals), payments (overpay refused), debit notes (caps, returns through inventory_adjust), void,
-- expenses, categories, recurring expenses and payables reminders (service role only).
begin;
select plan(156);

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------
select has_table('public', t, t || ' exists')
from unnest(array['vendors', 'purchase_orders', 'purchase_order_lines', 'goods_receipts', 'goods_receipt_lines',
  'vendor_bills', 'vendor_bill_lines', 'vendor_bill_reminders', 'debit_notes', 'debit_note_lines', 'vendor_payments',
  'expense_categories', 'recurring_expenses', 'expenses']) t;

-- -----------------------------------------------------------------------------
-- Grant matrix: user functions for authenticated and the service role, jobs for the service role
-- only, nothing for anon; anon has no table privileges at all.
-- -----------------------------------------------------------------------------
select is(
  array[has_function_privilege('anon', f.sig, 'execute'), has_function_privilege('authenticated', f.sig, 'execute'),
        has_function_privilege('service_role', f.sig, 'execute')],
  f.expected, f.sig || ' grants')
from (values
  ('public.purchasing_ensure_categories(uuid)', array[false, true, true]),
  ('public.purchasing_product_snapshots(uuid, uuid[])', array[false, true, true]),
  ('public.purchasing_save_purchase_order(uuid, jsonb, integer, text, text)', array[false, true, true]),
  ('public.purchasing_receive_goods(uuid, jsonb, text, text)', array[false, true, true]),
  ('public.purchasing_record_bill(uuid, jsonb, boolean, integer, text, text)', array[false, true, true]),
  ('public.purchasing_void_bill(uuid, uuid, text, integer, text)', array[false, true, true]),
  ('public.purchasing_record_payment(uuid, jsonb, text, text)', array[false, true, true]),
  ('public.purchasing_issue_debit_note(uuid, jsonb, text, text)', array[false, true, true]),
  ('public.purchasing_record_expense(uuid, jsonb, text, text)', array[false, true, true]),
  ('public.purchasing_payables_summary(uuid, timestamptz, integer, integer)', array[false, true, true]),
  ('public.purchasing_expense_totals(uuid, timestamptz, timestamptz)', array[false, true, true]),
  ('public.purchasing_due_recurring_expenses(date, integer)', array[false, false, true]),
  ('public.purchasing_run_recurring_expense(uuid, date, uuid, text)', array[false, false, true]),
  ('public.purchasing_remind_payables_due(timestamptz, integer, integer, text)', array[false, false, true])
) as f(sig, expected);

select is(
  (select count(*)::integer from unnest(array['vendors', 'purchase_orders', 'purchase_order_lines', 'goods_receipts',
    'goods_receipt_lines', 'vendor_bills', 'vendor_bill_lines', 'vendor_bill_reminders', 'debit_notes', 'debit_note_lines',
    'vendor_payments', 'expense_categories', 'recurring_expenses', 'expenses']) t
   where has_table_privilege('anon', 'public.' || t, 'select') or has_table_privilege('anon', 'public.' || t, 'insert')
      or has_table_privilege('anon', 'public.' || t, 'update') or has_table_privilege('anon', 'public.' || t, 'delete')),
  0, 'anon holds no privilege on any purchasing table');
select is(
  (select count(*)::integer from unnest(array['purchase_orders', 'purchase_order_lines', 'goods_receipts',
    'goods_receipt_lines', 'vendor_bills', 'vendor_bill_lines', 'vendor_bill_reminders', 'debit_notes', 'debit_note_lines',
    'vendor_payments', 'expenses']) t
   where has_table_privilege('authenticated', 'public.' || t, 'insert')
      or has_table_privilege('authenticated', 'public.' || t, 'update')
      or has_table_privilege('authenticated', 'public.' || t, 'delete')),
  0, 'members cannot write documents directly');
select is(
  array[has_function_privilege('authenticated', 'app.purchasing_can_view(uuid)', 'execute'),
        has_function_privilege('authenticated', 'app.purchasing_insert_expense(uuid, jsonb, uuid, uuid, date, timestamptz, text)', 'execute'),
        has_function_privilege('anon', 'app.purchasing_require(uuid, text[])', 'execute')],
  array[true, false, false], 'app helpers: only the RLS predicates are callable by members');

-- -----------------------------------------------------------------------------
-- Fixtures: two tenants, a second branch, catalog items, members with different roles
-- -----------------------------------------------------------------------------
select tests.two_tenants('purch') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.default_branch(:'org_a'::uuid) as branch_a, tests.default_branch(:'org_b'::uuid) as branch_b \gset
insert into public.branches (organization_id, name, code) values (:'org_a'::uuid, 'Second', 'SECOND') returning id as branch_a2 \gset

select gen_random_uuid() as pa1, gen_random_uuid() as va1, gen_random_uuid() as psvc, gen_random_uuid() as vsvc,
       gen_random_uuid() as pb1, gen_random_uuid() as vb1 \gset
insert into public.products (id, organization_id, type, name, slug, status, hsn_sac, tax_rate_bp, unit) values
  (:'pa1'::uuid, :'org_a'::uuid, 'product', 'Masala Chai', 'masala-chai', 'active', '0902', 1800, 'pcs'),
  (:'psvc'::uuid, :'org_a'::uuid, 'service', 'Pest Control', 'pest-control', 'active', '998531', 1800, 'unit'),
  (:'pb1'::uuid, :'org_b'::uuid, 'product', 'Other Chai', 'other-chai', 'active', null, 0, 'pcs');
insert into public.product_variants (id, product_id, organization_id, sku, selling_minor, cost_minor, is_default) values
  (:'va1'::uuid, :'pa1'::uuid, :'org_a'::uuid, 'CHAI', 20000, 15000, true),
  (:'vsvc'::uuid, :'psvc'::uuid, :'org_a'::uuid, 'PEST', 100000, null, true),
  (:'vb1'::uuid, :'pb1'::uuid, :'org_b'::uuid, 'CHAI-B', 10000, 5000, true);

select tests.create_user('purch-viewer@example.com') as viewer_a \gset
select tests.add_member(:'org_a'::uuid, :'viewer_a'::uuid, 'viewer');
select tests.create_user('purch-accountant@example.com') as accountant_a \gset
select tests.add_member(:'org_a'::uuid, :'accountant_a'::uuid, 'accountant');
select tests.create_user('purch-cashier@example.com') as cashier_a \gset
select tests.add_member(:'org_a'::uuid, :'cashier_a'::uuid, 'cashier');
select tests.create_user('purch-scoped@example.com') as scoped_a \gset
select tests.add_member(:'org_a'::uuid, :'scoped_a'::uuid, 'inventory', array[:'branch_a2'::uuid]);

-- -----------------------------------------------------------------------------
-- Organization B's documents, built by the service role (no JWT): one row in every table
-- -----------------------------------------------------------------------------
select gen_random_uuid() as vendor_b, gen_random_uuid() as po_b, gen_random_uuid() as pol_b, gen_random_uuid() as grn_b,
       gen_random_uuid() as grl_b, gen_random_uuid() as bill_b, gen_random_uuid() as bl_b, gen_random_uuid() as pay_b,
       gen_random_uuid() as dn_b, gen_random_uuid() as dnl_b, gen_random_uuid() as exp_b, gen_random_uuid() as rec_b \gset
insert into public.vendors (id, organization_id, name, state_code) values (:'vendor_b'::uuid, :'org_b'::uuid, 'B Supplier', '27');
select public.purchasing_save_purchase_order(:'org_b'::uuid, jsonb_build_object('id', :'po_b', 'vendorId', :'vendor_b',
  'status', 'draft', 'orderedAt', '2026-06-01T05:00:00Z', 'currency', 'INR', 'subtotalMinor', '50000', 'taxTotalMinor', '0',
  'taxBreakup', '[]'::jsonb, 'lines', jsonb_build_array(jsonb_build_object('id', :'pol_b', 'lineNo', 1, 'productId', :'pb1',
  'variantId', :'vb1', 'description', 'Other Chai', 'unit', 'pcs', 'quantityScaled', '10000', 'unitCostMinor', '5000',
  'taxRateBasisPoints', 0, 'cessBasisPoints', 0, 'taxableMinor', '50000', 'taxMinor', '0'))), null, null, null) is not null as ok_b \gset
select public.purchasing_save_purchase_order(:'org_b'::uuid, jsonb_build_object('id', :'po_b', 'vendorId', :'vendor_b',
  'status', 'sent'), 1, null, null) is not null as ok_b \gset
select public.purchasing_receive_goods(:'org_b'::uuid, jsonb_build_object('id', :'grn_b', 'vendorId', :'vendor_b',
  'purchaseOrderId', :'po_b', 'locationId', :'branch_b', 'receivedAt', '2026-06-01T06:00:00Z', 'currency', 'INR',
  'lines', jsonb_build_array(jsonb_build_object('id', :'grl_b', 'lineNo', 1, 'purchaseOrderLineId', :'pol_b',
  'productId', :'pb1', 'variantId', :'vb1', 'description', 'Other Chai', 'unit', 'pcs', 'quantityScaled', '10000',
  'unitCostMinor', '5000'))), null, null) is not null as ok_b \gset
select public.purchasing_record_bill(:'org_b'::uuid, jsonb_build_object('id', :'bill_b', 'vendorId', :'vendor_b',
  'billDate', '2026-06-02T05:00:00Z', 'dueAt', '2026-06-05T05:00:00Z', 'chargesGst', false, 'reverseCharge', false,
  'currency', 'INR', 'subtotalMinor', '50000', 'taxTotalMinor', '0', 'totalMinor', '50000', 'payableMinor', '50000',
  'taxBreakup', '[]'::jsonb, 'lines', jsonb_build_array(jsonb_build_object('id', :'bl_b', 'lineNo', 1, 'kind', 'inventory',
  'goodsReceiptLineId', :'grl_b', 'productId', :'pb1', 'variantId', :'vb1', 'description', 'Other Chai', 'unit', 'pcs',
  'quantityScaled', '10000', 'unitCostMinor', '5000', 'taxRateBasisPoints', 0, 'cessBasisPoints', 0,
  'supplyType', 'taxable', 'taxableMinor', '50000', 'taxMinor', '0'))), false, null, null, null) is not null as ok_b \gset
select public.purchasing_record_payment(:'org_b'::uuid, jsonb_build_object('groupId', :'pay_b', 'vendorId', :'vendor_b',
  'method', 'cash', 'paidAt', '2026-06-03T05:00:00Z', 'allocations', jsonb_build_array(jsonb_build_object('id', :'pay_b',
  'billId', :'bill_b', 'amountMinor', '10000'))), null, null) is not null as ok_b \gset
select public.purchasing_issue_debit_note(:'org_b'::uuid, jsonb_build_object('id', :'dn_b', 'billId', :'bill_b',
  'issuedAt', '2026-06-03T06:00:00Z', 'reason', 'discount', 'currency', 'INR', 'subtotalMinor', '5000', 'taxTotalMinor', '0',
  'totalMinor', '5000', 'appliedMinor', '5000', 'taxBreakup', '[]'::jsonb, 'lines', jsonb_build_array(jsonb_build_object(
  'id', :'dnl_b', 'lineNo', 1, 'billLineId', :'bl_b', 'taxableMinor', '5000', 'taxMinor', '0'))), null, null) is not null as ok_b \gset
select jsonb_array_length(public.purchasing_remind_payables_due('2026-06-10T00:00:00Z', 3, 100, null)) as reminded_b \gset
select public.purchasing_record_expense(:'org_b'::uuid, jsonb_build_object('id', :'exp_b', 'categoryKey', 'rent',
  'description', 'B rent', 'at', '2026-06-04T05:00:00Z', 'currency', 'INR', 'taxRateBasisPoints', 0, 'subtotalMinor', '100000',
  'taxTotalMinor', '0', 'totalMinor', '100000', 'taxBreakup', '[]'::jsonb, 'method', 'cash'), null, null) is not null as ok_b \gset
insert into public.recurring_expenses (id, organization_id, name, category_key, description, subtotal_minor, tax_total_minor,
  total_minor, method, frequency, start_on, next_run_on)
values (:'rec_b'::uuid, :'org_b'::uuid, 'B rent', 'rent', 'B rent', 100000, 0, 100000, 'cash', 'monthly', '2026-06-01', '2026-06-01');

select is(:reminded_b::integer, 1, 'the reminders job announces the overdue bill of B');
select is((select on_hand_scaled from public.stock_levels where variant_id = :'vb1'::uuid and location_id = :'branch_b'::uuid),
  10000::bigint, 'a receipt puts its stock in through inventory_receive');

-- -----------------------------------------------------------------------------
-- Tenant isolation: owner A never reads or writes B's rows in any purchasing table
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*)::integer from public.vendors where organization_id = :'org_b'::uuid), 0, 'A cannot read B vendors');
select is((select count(*)::integer from public.purchase_orders where organization_id = :'org_b'::uuid), 0, 'A cannot read B purchase orders');
select is((select count(*)::integer from public.purchase_order_lines where organization_id = :'org_b'::uuid), 0, 'A cannot read B order lines');
select is((select count(*)::integer from public.goods_receipts where organization_id = :'org_b'::uuid), 0, 'A cannot read B receipts');
select is((select count(*)::integer from public.goods_receipt_lines where organization_id = :'org_b'::uuid), 0, 'A cannot read B receipt lines');
select is((select count(*)::integer from public.vendor_bills where organization_id = :'org_b'::uuid), 0, 'A cannot read B bills');
select is((select count(*)::integer from public.vendor_bill_lines where organization_id = :'org_b'::uuid), 0, 'A cannot read B bill lines');
select is((select count(*)::integer from public.vendor_bill_reminders where organization_id = :'org_b'::uuid), 0, 'A cannot read B reminders');
select is((select count(*)::integer from public.debit_notes where organization_id = :'org_b'::uuid), 0, 'A cannot read B debit notes');
select is((select count(*)::integer from public.debit_note_lines where organization_id = :'org_b'::uuid), 0, 'A cannot read B debit note lines');
select is((select count(*)::integer from public.vendor_payments where organization_id = :'org_b'::uuid), 0, 'A cannot read B payments');
select is((select count(*)::integer from public.expense_categories where organization_id = :'org_b'::uuid), 0, 'A cannot read B categories');
select is((select count(*)::integer from public.recurring_expenses where organization_id = :'org_b'::uuid), 0, 'A cannot read B recurring expenses');
select is((select count(*)::integer from public.expenses where organization_id = :'org_b'::uuid), 0, 'A cannot read B expenses');

select throws_ok(format($$insert into public.vendors (organization_id, name) values (%L, 'Intruder')$$, :'org_b'),
  '42501', null, 'A cannot insert a vendor into B');
select throws_ok(format($$insert into public.expense_categories (organization_id, key, name) values (%L, 'hack', 'Hack')$$, :'org_b'),
  '42501', null, 'A cannot insert a category into B');
select throws_ok(format($$insert into public.recurring_expenses (organization_id, name, category_key, description, subtotal_minor,
  tax_total_minor, total_minor, method, frequency, start_on) values (%L, 'Hack', 'rent', 'x', 1, 0, 1, 'cash', 'monthly', '2026-06-01')$$, :'org_b'),
  '42501', null, 'A cannot insert a recurring expense into B');
select throws_ok(format($$insert into public.vendor_bills (organization_id, vendor_id, bill_date, charges_gst, subtotal_minor,
  tax_total_minor, total_minor, payable_minor) values (%L, %L, now(), false, 0, 0, 0, 0)$$, :'org_a', :'vendor_b'),
  '42501', null, 'members cannot insert bills directly, even in their own organization');
update public.vendors set name = 'Renamed by A' where id = :'vendor_b'::uuid;
update public.recurring_expenses set name = 'Renamed by A' where id = :'rec_b'::uuid;
select throws_like(format($$select public.purchasing_record_payment(%L, '{"groupId":"%s","vendorId":"%s","method":"cash","allocations":[{"id":"%s","billId":"%s","amountMinor":"1"}]}'::jsonb)$$,
  :'org_b', :'pay_b', :'vendor_b', :'grn_b', :'bill_b'), 'FORBIDDEN%', 'A cannot pay B''s bills through the function');
select throws_like(format($$select public.purchasing_void_bill(%L, %L, 'mine now', 1)$$, :'org_b', :'bill_b'), 'FORBIDDEN%',
  'A cannot void B''s bills');
select throws_like(format($$select public.purchasing_ensure_categories(%L)$$, :'org_b'), 'FORBIDDEN%', 'A cannot seed B''s categories');
select throws_like(format($$select public.purchasing_payables_summary(%L)$$, :'org_b'), 'FORBIDDEN%', 'A cannot read B''s payables');
select tests.clear_auth();
select is((select name from public.vendors where id = :'vendor_b'::uuid), 'B Supplier', 'cross-tenant vendor update is a no-op');
select is((select name from public.recurring_expenses where id = :'rec_b'::uuid), 'B rent', 'cross-tenant recurring update is a no-op');

-- -----------------------------------------------------------------------------
-- Vendors (direct writes under RLS) and catalog facts
-- -----------------------------------------------------------------------------
select gen_random_uuid() as vendor_a \gset
select tests.authenticate_as(:'owner_a'::uuid);
insert into public.vendors (id, organization_id, name, gst_treatment, gstin, state_code, payment_terms_days, bank_account_masked)
values (:'vendor_a'::uuid, :'org_a'::uuid, 'Sharma Traders', 'registered', '27AAPFU0939F1ZV', '27', 30, 'XXXXXXXX9012');
select is((select name_key from public.vendors where id = :'vendor_a'::uuid), 'sharma traders', 'vendors carry a lower-case sort key');
select throws_ok(format($$insert into public.vendors (organization_id, name, gst_treatment, gstin, state_code) values (%L, 'Twin', 'registered', '27AAPFU0939F1ZV', '27')$$, :'org_a'),
  '23505', null, 'a live GSTIN is unique per organization');
select throws_ok(format($$insert into public.vendors (organization_id, name, bank_account_masked) values (%L, 'Leaky', '123456789012')$$, :'org_a'),
  '23514', null, 'a full account number is refused: only the masked form is stored');
select throws_ok(format($$insert into public.vendors (organization_id, name, gst_treatment) values (%L, 'No Gstin', 'registered')$$, :'org_a'),
  '23514', null, 'a registered vendor needs a GSTIN');
select is(jsonb_array_length(public.purchasing_product_snapshots(:'org_a'::uuid, array[:'va1'::uuid, :'vb1'::uuid])), 1,
  'catalog facts come only from the organization''s own variants');
select is(public.purchasing_product_snapshots(:'org_a'::uuid, array[:'va1'::uuid]) -> 0 ->> 'costMinor', '15000',
  'catalog facts carry the cost price');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Purchase orders: numbering, idempotent create, state steps
-- -----------------------------------------------------------------------------
select gen_random_uuid() as po_a, gen_random_uuid() as pol_a, gen_random_uuid() as po_a2 \gset
select jsonb_build_object('id', :'po_a', 'vendorId', :'vendor_a', 'locationId', :'branch_a', 'status', 'draft',
  'orderedAt', '2026-06-15T05:00:00Z', 'currency', 'INR', 'subtotalMinor', '150000', 'taxTotalMinor', '27000',
  'taxBreakup', jsonb_build_array(
    jsonb_build_object('taxType', 'CGST', 'rateBasisPoints', '900', 'taxableAmount', jsonb_build_object('amount', '150000', 'currency', 'INR'), 'taxAmount', jsonb_build_object('amount', '13500', 'currency', 'INR')),
    jsonb_build_object('taxType', 'SGST', 'rateBasisPoints', '900', 'taxableAmount', jsonb_build_object('amount', '150000', 'currency', 'INR'), 'taxAmount', jsonb_build_object('amount', '13500', 'currency', 'INR'))),
  'lines', jsonb_build_array(jsonb_build_object('id', :'pol_a', 'lineNo', 1, 'productId', :'pa1', 'variantId', :'va1',
    'description', 'Masala Chai', 'hsnSac', '0902', 'unit', 'pcs', 'quantityScaled', '10000', 'unitCostMinor', '15000',
    'taxRateBasisPoints', 1800, 'cessBasisPoints', 0, 'taxableMinor', '150000', 'taxMinor', '27000'))) as po_json \gset

select tests.authenticate_as(:'owner_a'::uuid);
select is(public.purchasing_save_purchase_order(:'org_a'::uuid, :'po_json'::jsonb, null, 'po-key-0001', null) ->> 'number',
  'PO/2026-27/0001', 'a new order is numbered in the PO series of its fiscal year');
select is(public.purchasing_save_purchase_order(:'org_a'::uuid, :'po_json'::jsonb, null, 'po-key-0001', null) ->> 'id',
  :'po_a', 'a retried create with the same key returns the first order');
select is((select count(*)::integer from public.purchase_orders where organization_id = :'org_a'::uuid), 1, 'the retry created nothing');
select throws_like(format($$select public.purchasing_save_purchase_order(%L, (%L::jsonb || '{"id":"%s","subtotalMinor":"1"}'::jsonb), null, null, null)$$,
  :'org_a', :'po_json', :'po_a2'), 'PURCHASING_TOTALS_MISMATCH%', 'totals that do not add up are refused');
select throws_like(format($$select public.purchasing_save_purchase_order(%L, jsonb_set(jsonb_set(%L::jsonb, '{id}', '"%s"'), '{lines,0,variantId}', '"%s"'), null, null, null)$$,
  :'org_a', :'po_json', :'po_a2', :'vsvc'), 'PURCHASING_PRODUCT_NOT_FOUND%', 'a line must name the variant of its product');
select throws_like(format($$select public.purchasing_save_purchase_order(%L, jsonb_set(jsonb_set(jsonb_set(%L::jsonb, '{id}', '"%s"'), '{lines,0,variantId}', '"%s"'), '{lines,0,productId}', '"%s"'), null, null, null)$$,
  :'org_a', :'po_json', :'po_a2', :'vsvc', :'psvc'), 'PURCHASING_NOT_STOCKABLE%', 'services cannot be ordered as stock');
select throws_like(format($$select public.purchasing_save_purchase_order(%L, (%L::jsonb || '{"status":"closed"}'::jsonb), 1, null, null)$$,
  :'org_a', :'po_json'), 'INVALID_STATE_TRANSITION%', 'a draft cannot be closed');
select throws_like(format($$select public.purchasing_save_purchase_order(%L, (%L::jsonb || '{"status":"sent"}'::jsonb), 7, null, null)$$,
  :'org_a', :'po_json'), 'CONFLICT%', 'a stale version is a conflict');
select is(public.purchasing_save_purchase_order(:'org_a'::uuid, (:'po_json'::jsonb || '{"status":"sent"}'::jsonb), 1, null, null) ->> 'status',
  'sent', 'a draft is sent');
select throws_like(format($$select public.purchasing_save_purchase_order(%L, (%L::jsonb || '{"status":"sent","notes":"changed"}'::jsonb), 2, null, null)$$, :'org_a', :'po_json'),
  'PURCHASING_PO_NOT_EDITABLE%', 'a sent order cannot be edited');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Goods receipts: partial, over-receipt refused, stock in, event, idempotent
-- -----------------------------------------------------------------------------
select gen_random_uuid() as grn_a, gen_random_uuid() as grl_a, gen_random_uuid() as grn_a2, gen_random_uuid() as grl_a2 \gset
select jsonb_build_object('id', :'grn_a', 'vendorId', :'vendor_a', 'purchaseOrderId', :'po_a', 'locationId', :'branch_a',
  'receivedAt', '2026-06-16T05:00:00Z', 'vendorReference', 'DC-101', 'currency', 'INR',
  'lines', jsonb_build_array(jsonb_build_object('id', :'grl_a', 'lineNo', 1, 'purchaseOrderLineId', :'pol_a',
    'productId', :'pa1', 'variantId', :'va1', 'description', 'Masala Chai', 'unit', 'pcs', 'quantityScaled', '4000',
    'unitCostMinor', '15000'))) as grn_json \gset

select tests.authenticate_as(:'owner_a'::uuid);
select is(public.purchasing_receive_goods(:'org_a'::uuid, :'grn_json'::jsonb, 'grn-key-0001', 'corr-grn') -> 'receipt' ->> 'number',
  'GRN/2026-27/0001', 'a receipt is numbered in the GRN series');
select is((select status from public.purchase_orders where id = :'po_a'::uuid), 'partially_received', 'a partial receipt moves the order to partially received');
select is((select received_scaled from public.purchase_order_lines where id = :'pol_a'::uuid), 4000::bigint, 'the order line records what arrived');
select is((select total_value_minor from public.goods_receipts where id = :'grn_a'::uuid), 60000::bigint, 'the receipt is valued at unit cost x quantity');
select is(public.purchasing_receive_goods(:'org_a'::uuid, :'grn_json'::jsonb, 'grn-key-0001', 'corr-grn') -> 'receipt' ->> 'id',
  :'grn_a', 'a retried receipt with the same key returns the first one');
select throws_like(format($$select public.purchasing_receive_goods(%L, jsonb_set(jsonb_set(jsonb_set(%L::jsonb, '{id}', '"%s"'), '{lines,0,id}', '"%s"'), '{lines,0,quantityScaled}', '"7000"'), null, null)$$,
  :'org_a', :'grn_json', :'grn_a2', :'grl_a2'), 'PURCHASING_OVER_RECEIPT%', 'receiving more than is open is refused');
select throws_like(format($$select public.purchasing_receive_goods(%L, jsonb_set(%L::jsonb, '{locationId}', '"%s"'), null, null)$$,
  :'org_a', :'grn_json', :'branch_b'), 'PURCHASING_LOCATION_NOT_FOUND%', 'goods arrive only at a branch of the organization');
select tests.clear_auth();
select is((select on_hand_scaled from public.stock_levels where variant_id = :'va1'::uuid and location_id = :'branch_a'::uuid),
  4000::bigint, 'the receipt updates inventory''s stock level in the same transaction');
select is((select count(*)::integer from public.stock_movements where reference_type = 'goods_receipt' and reference_id = :'grn_a'::uuid),
  1, 'one purchase movement per receipt, whatever the retries');
select is((select count(*)::integer from public.outbox_events where name = 'GoodsReceived' and payload ->> 'receiptId' = :'grn_a'),
  1, 'GoodsReceived is appended once');
select is((select payload -> 'lines' -> 0 -> 'unitCost' ->> 'amount' from public.outbox_events where name = 'GoodsReceived'
  and payload ->> 'receiptId' = :'grn_a'), '15000', 'GoodsReceived carries the unit cost accounting posts');

select tests.authenticate_as(:'scoped_a'::uuid);
select throws_like(format($$select public.purchasing_receive_goods(%L, jsonb_set(jsonb_set(%L::jsonb, '{id}', '"%s"'), '{lines,0,id}', '"%s"'), null, null)$$,
  :'org_a', :'grn_json', :'grn_a2', :'grl_a2'), 'FORBIDDEN%', 'a member scoped to another branch cannot receive at this one');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Vendor bills: numbering, 3-way cap, duplicate vendor invoice, totals, drafts
-- -----------------------------------------------------------------------------
select gen_random_uuid() as bill_a, gen_random_uuid() as bl_a, gen_random_uuid() as bill_a2, gen_random_uuid() as bl_a2,
       gen_random_uuid() as draft_a, gen_random_uuid() as dl_a \gset
select jsonb_build_object('id', :'bill_a', 'vendorId', :'vendor_a', 'vendorInvoiceNumber', 'ST/1001', 'purchaseOrderId', :'po_a',
  'billDate', '2026-06-17T05:00:00Z', 'dueAt', '2026-07-17T05:00:00Z', 'supplierStateCode', '27', 'placeOfSupplyStateCode', '27',
  'chargesGst', true, 'reverseCharge', false, 'currency', 'INR', 'subtotalMinor', '60000', 'taxTotalMinor', '10800',
  'totalMinor', '70800', 'payableMinor', '70800',
  'taxBreakup', jsonb_build_array(
    jsonb_build_object('taxType', 'CGST', 'rateBasisPoints', '900', 'taxableAmount', jsonb_build_object('amount', '60000', 'currency', 'INR'), 'taxAmount', jsonb_build_object('amount', '5400', 'currency', 'INR')),
    jsonb_build_object('taxType', 'SGST', 'rateBasisPoints', '900', 'taxableAmount', jsonb_build_object('amount', '60000', 'currency', 'INR'), 'taxAmount', jsonb_build_object('amount', '5400', 'currency', 'INR'))),
  'lines', jsonb_build_array(jsonb_build_object('id', :'bl_a', 'lineNo', 1, 'kind', 'inventory', 'goodsReceiptLineId', :'grl_a',
    'productId', :'pa1', 'variantId', :'va1', 'description', 'Masala Chai', 'hsnSac', '0902', 'unit', 'pcs',
    'quantityScaled', '4000', 'unitCostMinor', '15000', 'taxRateBasisPoints', 1800, 'cessBasisPoints', 0,
    'supplyType', 'taxable', 'taxableMinor', '60000', 'taxMinor', '10800'))) as bill_json \gset

select tests.authenticate_as(:'owner_a'::uuid);
select is(public.purchasing_record_bill(:'org_a'::uuid, :'bill_json'::jsonb, false, null, 'bill-key-0001', 'corr-bill') ->> 'number',
  'BILL/2026-27/0001', 'a recorded bill is numbered in the BILL series');
select is((select billed_scaled from public.goods_receipt_lines where id = :'grl_a'::uuid), 4000::bigint, 'the bill books its quantity on the receipt line');
select is(public.purchasing_record_bill(:'org_a'::uuid, :'bill_json'::jsonb, false, null, 'bill-key-0001', 'corr-bill') ->> 'id',
  :'bill_a', 'a retried record with the same key returns the first bill');
select throws_like(format($$select public.purchasing_record_bill(%L, jsonb_set(jsonb_set(jsonb_set(%L::jsonb, '{id}', '"%s"'), '{lines,0,id}', '"%s"'), '{vendorInvoiceNumber}', '"ST/1002"'), false, null, null, null)$$,
  :'org_a', :'bill_json', :'bill_a2', :'bl_a2'), 'PURCHASING_OVER_BILLED%', 'billing more than was received is refused');
select jsonb_build_object('id', :'bill_a2', 'vendorId', :'vendor_a', 'vendorInvoiceNumber', 'st/1001',
  'billDate', '2026-06-17T05:00:00Z', 'chargesGst', false, 'reverseCharge', false, 'currency', 'INR',
  'subtotalMinor', '1000', 'taxTotalMinor', '0', 'totalMinor', '1000', 'payableMinor', '1000', 'taxBreakup', '[]'::jsonb,
  'lines', jsonb_build_array(jsonb_build_object('id', :'bl_a2', 'lineNo', 1, 'kind', 'asset', 'description', 'Display rack',
    'taxRateBasisPoints', 0, 'cessBasisPoints', 0, 'supplyType', 'taxable', 'taxableMinor', '1000', 'taxMinor', '0'))) as asset_json \gset
select throws_like(format($$select public.purchasing_record_bill(%L, %L::jsonb, false, null, null, null)$$, :'org_a', :'asset_json'),
  'PURCHASING_DUPLICATE_VENDOR_INVOICE%', 'a vendor invoice number is recorded once (case-insensitively)');
select throws_like(format($$select public.purchasing_record_bill(%L, (%L::jsonb || '{"vendorInvoiceNumber":"ST/2000","payableMinor":"999"}'::jsonb), false, null, null, null)$$,
  :'org_a', :'asset_json'), 'PURCHASING_TOTALS_MISMATCH%', 'the payable must follow the reverse-charge flag');
-- a draft: no number, no receipt booking, no event; then voided without a number
select is(public.purchasing_record_bill(:'org_a'::uuid, jsonb_set(jsonb_set(jsonb_set(:'bill_json'::jsonb, '{id}', to_jsonb(:'draft_a'::text)),
  '{lines,0,id}', to_jsonb(:'dl_a'::text)), '{vendorInvoiceNumber}', '"DRAFT-1"'), true, null, null, null) ->> 'status',
  'draft', 'a bill can be saved as a draft');
select is((select number from public.vendor_bills where id = :'draft_a'::uuid), null, 'drafts have no number');
select is(public.purchasing_void_bill(:'org_a'::uuid, :'draft_a'::uuid, 'not needed', 1) ->> 'status', 'void', 'a draft can be voided');
select tests.clear_auth();
select is((select billed_scaled from public.goods_receipt_lines where id = :'grl_a'::uuid), 4000::bigint, 'drafts never book receipt quantities');
select is((select count(*)::integer from public.outbox_events where name = 'VendorBillRecorded' and payload ->> 'billId' = :'bill_a'),
  1, 'VendorBillRecorded is appended once');
select is((select payload ->> 'billNumber' from public.outbox_events where name = 'VendorBillRecorded' and payload ->> 'billId' = :'bill_a'),
  'BILL/2026-27/0001', 'the event carries the bill number');
select is((select count(*)::integer from public.outbox_events where name in ('VendorBillRecorded', 'VendorBillVoided')
  and payload ->> 'billId' = :'draft_a'), 0, 'a draft announces nothing, not even its void');

-- -----------------------------------------------------------------------------
-- Payments: overpayment refused, partial then settled, one event per payment row
-- -----------------------------------------------------------------------------
select gen_random_uuid() as pay_a1, gen_random_uuid() as pay_a2 \gset
select tests.authenticate_as(:'owner_a'::uuid);
select throws_like(format($$select public.purchasing_record_payment(%L, '{"groupId":"%s","vendorId":"%s","method":"cash","allocations":[{"id":"%s","billId":"%s","amountMinor":"70801"}]}'::jsonb)$$,
  :'org_a', :'pay_a1', :'vendor_a', :'pay_a1', :'bill_a'), 'PURCHASING_OVERPAYMENT%', 'paying more than is outstanding is refused');
select throws_like(format($$select public.purchasing_record_payment(%L, '{"groupId":"%s","vendorId":"%s","method":"bank_transfer","bankAccountId":"%s","allocations":[{"id":"%s","billId":"%s","amountMinor":"100"}]}'::jsonb)$$,
  :'org_a', :'pay_a1', :'vendor_a', :'pay_b', :'pay_a1', :'bill_a'), 'PURCHASING_ACCOUNT_NOT_FOUND%', 'an unknown bank account is refused');
select is((public.purchasing_record_payment(:'org_a'::uuid, jsonb_build_object('groupId', :'pay_a1', 'vendorId', :'vendor_a',
  'method', 'upi', 'reference', 'UTR123', 'paidAt', '2026-06-20T05:00:00Z', 'allocations', jsonb_build_array(
  jsonb_build_object('id', :'pay_a1', 'billId', :'bill_a', 'amountMinor', '20000'))), 'pay-key-0001', null) -> 'bills' -> 0 ->> 'status'),
  'partially_paid', 'a partial payment leaves the bill partially paid');
select is((public.purchasing_record_payment(:'org_a'::uuid, jsonb_build_object('groupId', :'pay_a1', 'vendorId', :'vendor_a',
  'method', 'upi', 'reference', 'UTR123', 'paidAt', '2026-06-20T05:00:00Z', 'allocations', jsonb_build_array(
  jsonb_build_object('id', :'pay_a1', 'billId', :'bill_a', 'amountMinor', '20000'))), 'pay-key-0001', null) -> 'payments' -> 0 ->> 'id'),
  :'pay_a1', 'a retried payment with the same key returns the first one');
select throws_like(format($$select public.purchasing_void_bill(%L, %L, 'oops', %s)$$, :'org_a', :'bill_a',
  (select version from public.vendor_bills where id = :'bill_a'::uuid)), 'PURCHASING_BILL_NOT_VOIDABLE%', 'a paid bill cannot be voided');
select tests.clear_auth();
select is((select paid_minor from public.vendor_bills where id = :'bill_a'::uuid), 20000::bigint, 'the retry paid nothing more');
select is((select count(*)::integer from public.outbox_events where name = 'VendorBillPaid' and payload ->> 'billId' = :'bill_a'),
  1, 'one VendorBillPaid per payment row');

-- -----------------------------------------------------------------------------
-- Debit notes: caps, return to vendor with stock out through inventory_adjust
-- -----------------------------------------------------------------------------
select gen_random_uuid() as dn_a, gen_random_uuid() as dnl_a, gen_random_uuid() as dn_a2, gen_random_uuid() as dnl_a2 \gset
select jsonb_build_object('id', :'dn_a', 'billId', :'bill_a', 'issuedAt', '2026-06-21T05:00:00Z', 'reason', 'return',
  'notes', 'broken seals', 'currency', 'INR', 'subtotalMinor', '15000', 'taxTotalMinor', '2700', 'totalMinor', '17700',
  'appliedMinor', '17700', 'taxBreakup', jsonb_build_array(
    jsonb_build_object('taxType', 'CGST', 'rateBasisPoints', '900', 'taxableAmount', jsonb_build_object('amount', '15000', 'currency', 'INR'), 'taxAmount', jsonb_build_object('amount', '1350', 'currency', 'INR')),
    jsonb_build_object('taxType', 'SGST', 'rateBasisPoints', '900', 'taxableAmount', jsonb_build_object('amount', '15000', 'currency', 'INR'), 'taxAmount', jsonb_build_object('amount', '1350', 'currency', 'INR'))),
  'lines', jsonb_build_array(jsonb_build_object('id', :'dnl_a', 'lineNo', 1, 'billLineId', :'bl_a', 'quantityScaled', '1000',
    'returnedScaled', '1000', 'taxableMinor', '15000', 'taxMinor', '2700'))) as dn_json \gset

select tests.authenticate_as(:'accountant_a'::uuid);
select throws_like(format($$select public.purchasing_issue_debit_note(%L, %L::jsonb, null, null)$$, :'org_a', :'dn_json'),
  'FORBIDDEN%', 'returning goods needs inventory.adjust (the stock leaves through inventory_adjust)');
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select is(public.purchasing_issue_debit_note(:'org_a'::uuid, :'dn_json'::jsonb, 'dn-key-0001', 'corr-dn') -> 'note' ->> 'number',
  'DN/2026-27/0001', 'a debit note is numbered in the DN series');
select throws_like(format($$select public.purchasing_issue_debit_note(%L, jsonb_set(jsonb_set(jsonb_set(jsonb_set(%L::jsonb, '{id}', '"%s"'), '{lines,0,id}', '"%s"'), '{lines,0,quantityScaled}', '"4000"'), '{lines,0,returnedScaled}', '"4000"'), null, null)$$,
  :'org_a', :'dn_json', :'dn_a2', :'dnl_a2'), 'PURCHASING_DEBIT_QUANTITY_EXCEEDED%', 'a debit note cannot take more quantity than is left on the line');
select throws_like(format($$select public.purchasing_issue_debit_note(%L, '{"id":"%s","billId":"%s","issuedAt":"2026-06-21T06:00:00Z","reason":"price_difference","currency":"INR","subtotalMinor":"45001","taxTotalMinor":"0","totalMinor":"45001","appliedMinor":"45001","taxBreakup":[],"lines":[{"id":"%s","lineNo":1,"billLineId":"%s","taxableMinor":"45001","taxMinor":"0"}]}'::jsonb, null, null)$$,
  :'org_a', :'dn_a2', :'bill_a', :'dnl_a2', :'bl_a'), 'PURCHASING_DEBIT_AMOUNT_EXCEEDED%', 'a debit note cannot take more value than is left on the line');
select tests.clear_auth();
select is((select on_hand_scaled from public.stock_levels where variant_id = :'va1'::uuid and location_id = :'branch_a'::uuid),
  3000::bigint, 'returned goods leave stock from the receipt location');
select is((select returned_scaled from public.goods_receipt_lines where id = :'grl_a'::uuid), 1000::bigint, 'the receipt line records the return');
select is((select debited_minor from public.vendor_bills where id = :'bill_a'::uuid), 17700::bigint, 'the note reduces what the bill owes');
select is((select count(*)::integer from public.outbox_events where name = 'DebitNoteIssued' and payload ->> 'debitNoteId' = :'dn_a'),
  1, 'DebitNoteIssued is appended');
select is((select payload -> 'lines' -> 0 -> 'returnedQuantity' ->> 'scaled' from public.outbox_events where name = 'DebitNoteIssued'
  and payload ->> 'debitNoteId' = :'dn_a'), '1000', 'the event carries the returned quantity');
select is((select count(*)::integer from public.outbox_events where name = 'StockAdjusted' and payload ->> 'reason' = 'Returned to vendor: DN/2026-27/0001'),
  1, 'inventory records the return as an adjustment with the debit note number');
-- settle the rest with a value note: outstanding 70800 - 20000 - 17700 = 33100
select tests.authenticate_as(:'owner_a'::uuid);
select throws_like(format($$select public.purchasing_issue_debit_note(%L, '{"id":"%s","billId":"%s","issuedAt":"2026-06-22T05:00:00Z","reason":"discount","currency":"INR","subtotalMinor":"33101","taxTotalMinor":"0","totalMinor":"33101","appliedMinor":"33101","taxBreakup":[],"lines":[{"id":"%s","lineNo":1,"billLineId":"%s","taxableMinor":"33101","taxMinor":"0"}]}'::jsonb, null, null)$$,
  :'org_a', :'dn_a2', :'bill_a', :'dnl_a2', :'bl_a'), 'PURCHASING_DEBIT_EXCEEDS_OUTSTANDING%', 'a debit note never exceeds the outstanding amount');
select is((public.purchasing_issue_debit_note(:'org_a'::uuid, jsonb_build_object('id', :'dn_a2', 'billId', :'bill_a',
  'issuedAt', '2026-06-22T05:00:00Z', 'reason', 'discount', 'currency', 'INR', 'subtotalMinor', '33100', 'taxTotalMinor', '0',
  'totalMinor', '33100', 'appliedMinor', '33100', 'taxBreakup', '[]'::jsonb, 'lines', jsonb_build_array(jsonb_build_object(
  'id', :'dnl_a2', 'lineNo', 1, 'billLineId', :'bl_a', 'taxableMinor', '33100', 'taxMinor', '0'))), null, null) -> 'bill' ->> 'status'),
  'paid', 'a debit note that settles the outstanding amount marks the bill paid');
select throws_like(format($$select public.purchasing_record_payment(%L, '{"groupId":"%s","vendorId":"%s","method":"cash","allocations":[{"id":"%s","billId":"%s","amountMinor":"1"}]}'::jsonb)$$,
  :'org_a', :'pay_a2', :'vendor_a', :'pay_a2', :'bill_a'), 'PURCHASING_BILL_NOT_PAYABLE%', 'a settled bill takes no more payments');
select tests.clear_auth();

-- Voiding a recorded bill releases the receipt quantities it billed and announces the void
select gen_random_uuid() as grn_v, gen_random_uuid() as grl_v, gen_random_uuid() as bill_v, gen_random_uuid() as bl_v \gset
select tests.authenticate_as(:'owner_a'::uuid);
select public.purchasing_receive_goods(:'org_a'::uuid, jsonb_build_object('id', :'grn_v', 'vendorId', :'vendor_a',
  'locationId', :'branch_a', 'receivedAt', '2026-06-23T05:00:00Z', 'currency', 'INR', 'lines', jsonb_build_array(
  jsonb_build_object('id', :'grl_v', 'lineNo', 1, 'productId', :'pa1', 'variantId', :'va1', 'description', 'Masala Chai',
  'unit', 'pcs', 'quantityScaled', '1000', 'unitCostMinor', '15000'))), null, null) is not null as ok_v \gset
select public.purchasing_record_bill(:'org_a'::uuid, jsonb_build_object('id', :'bill_v', 'vendorId', :'vendor_a',
  'billDate', '2026-06-23T06:00:00Z', 'chargesGst', false, 'reverseCharge', false, 'currency', 'INR', 'subtotalMinor', '15000',
  'taxTotalMinor', '0', 'totalMinor', '15000', 'payableMinor', '15000', 'taxBreakup', '[]'::jsonb,
  'lines', jsonb_build_array(jsonb_build_object('id', :'bl_v', 'lineNo', 1, 'kind', 'inventory', 'goodsReceiptLineId', :'grl_v',
    'productId', :'pa1', 'variantId', :'va1', 'description', 'Masala Chai', 'unit', 'pcs', 'quantityScaled', '1000',
    'unitCostMinor', '15000', 'taxRateBasisPoints', 0, 'cessBasisPoints', 0, 'supplyType', 'taxable',
    'taxableMinor', '15000', 'taxMinor', '0'))), false, null, null, null) is not null as ok_v \gset
select is(public.purchasing_void_bill(:'org_a'::uuid, :'bill_v'::uuid, 'entered twice',
  (select version from public.vendor_bills where id = :'bill_v'::uuid)) ->> 'status', 'void', 'an untouched recorded bill can be voided');
select tests.clear_auth();
select is((select billed_scaled from public.goods_receipt_lines where id = :'grl_v'::uuid), 0::bigint,
  'the void releases the billed receipt quantity');
select is((select payload ->> 'reason' from public.outbox_events where name = 'VendorBillVoided' and payload ->> 'billId' = :'bill_v'),
  'entered twice', 'VendorBillVoided carries the reason');

-- -----------------------------------------------------------------------------
-- Expenses and categories
-- -----------------------------------------------------------------------------
select gen_random_uuid() as exp_a, gen_random_uuid() as exp_a2 \gset
select tests.authenticate_as(:'owner_a'::uuid);
select is(jsonb_array_length(public.purchasing_ensure_categories(:'org_a'::uuid)), 8, 'the default categories are seeded on first use');
select is(jsonb_array_length(public.purchasing_ensure_categories(:'org_a'::uuid)), 8, 'seeding twice changes nothing');
insert into public.expense_categories (organization_id, key, name, is_system) values (:'org_a'::uuid, 'repairs', 'Repairs', true);
select is((select is_system from public.expense_categories where organization_id = :'org_a'::uuid and key = 'repairs'), false,
  'members cannot create system categories');
update public.expense_categories set key = 'renamed' where organization_id = :'org_a'::uuid and key = 'repairs';
select is((select count(*)::integer from public.expense_categories where organization_id = :'org_a'::uuid and key = 'repairs'), 1,
  'a category key never changes');
select is(public.purchasing_record_expense(:'org_a'::uuid, jsonb_build_object('id', :'exp_a', 'categoryKey', 'software',
  'description', 'Accounting app', 'at', '2026-06-25T05:00:00Z', 'currency', 'INR', 'taxRateBasisPoints', 1800,
  'subtotalMinor', '100000', 'taxTotalMinor', '18000', 'totalMinor', '118000', 'taxBreakup', jsonb_build_array(
    jsonb_build_object('taxType', 'CGST', 'rateBasisPoints', '900', 'taxableAmount', jsonb_build_object('amount', '100000', 'currency', 'INR'), 'taxAmount', jsonb_build_object('amount', '9000', 'currency', 'INR')),
    jsonb_build_object('taxType', 'SGST', 'rateBasisPoints', '900', 'taxableAmount', jsonb_build_object('amount', '100000', 'currency', 'INR'), 'taxAmount', jsonb_build_object('amount', '9000', 'currency', 'INR'))),
  'method', 'card'), 'exp-key-0001', null) ->> 'number', 'EXP/2026-27/0001', 'an expense is numbered in the EXP series');
select throws_like(format($$select public.purchasing_record_expense(%L, '{"id":"%s","categoryKey":"travel","description":"Taxi","currency":"INR","subtotalMinor":"100","taxTotalMinor":"0","totalMinor":"100","taxBreakup":[],"method":"cash"}'::jsonb)$$,
  :'org_a', :'exp_a2'), 'PURCHASING_CATEGORY_NOT_FOUND%', 'an unknown category is refused');
select throws_like(format($$select public.purchasing_record_expense(%L, '{"id":"%s","categoryKey":"rent","description":"Rent","currency":"INR","subtotalMinor":"100","taxTotalMinor":"0","totalMinor":"100","taxBreakup":[],"method":"cash","paidFromAccountId":"%s"}'::jsonb)$$,
  :'org_a', :'exp_a2', :'pay_b'), 'PURCHASING_ACCOUNT_NOT_FOUND%', 'an unknown paying account is refused');
select throws_like(format($$select public.purchasing_record_expense(%L, '{"id":"%s","categoryKey":"rent","description":"Rent","currency":"INR","subtotalMinor":"100","taxTotalMinor":"0","totalMinor":"100","taxBreakup":[],"method":"cash","receiptFileId":"%s"}'::jsonb)$$,
  :'org_a', :'exp_a2', :'pay_b'), 'PURCHASING_FILE_NOT_FOUND%', 'an unknown receipt photo is refused');
select throws_like(format($$select public.purchasing_record_expense(%L, '{"id":"%s","categoryKey":"rent","description":"Rent","currency":"INR","subtotalMinor":"100","taxTotalMinor":"1","totalMinor":"100","taxBreakup":[],"method":"cash"}'::jsonb)$$,
  :'org_a', :'exp_a2'), 'PURCHASING_TOTALS_MISMATCH%', 'amount and tax must add up to the total');
select is(public.purchasing_expense_totals(:'org_a'::uuid, '2026-06-01T00:00:00Z', '2026-07-01T00:00:00Z') -> 0 ->> 'totalMinor',
  '118000', 'expense totals per category for a period');
select tests.clear_auth();
select is((select payload ->> 'categoryKey' from public.outbox_events where name = 'ExpenseRecorded' and payload ->> 'expenseId' = :'exp_a'),
  'software', 'ExpenseRecorded is appended with its category');

-- -----------------------------------------------------------------------------
-- Recurring expenses: member writes are guarded, the job runs each occurrence once
-- -----------------------------------------------------------------------------
select gen_random_uuid() as rec_a, gen_random_uuid() as rexp_a1, gen_random_uuid() as rexp_a2 \gset
select tests.authenticate_as(:'owner_a'::uuid);
insert into public.recurring_expenses (id, organization_id, name, category_key, description, subtotal_minor, tax_total_minor,
  total_minor, method, frequency, start_on, occurrences_run, next_run_on)
values (:'rec_a'::uuid, :'org_a'::uuid, 'Shop rent', 'rent', 'Monthly shop rent', 2500000, 0, 2500000, 'bank_transfer', 'monthly',
  '2026-01-31', 5, '2030-01-01');
select is((select next_run_on::text || '/' || occurrences_run from public.recurring_expenses where id = :'rec_a'::uuid),
  '2026-01-31/0', 'a new template starts at its first date whatever the member sends');
update public.recurring_expenses set total_minor = 1, subtotal_minor = 1, is_active = true where id = :'rec_a'::uuid;
select is((select total_minor from public.recurring_expenses where id = :'rec_a'::uuid), 2500000::bigint,
  'members cannot change the priced amounts of a template');
select throws_like($$select public.purchasing_due_recurring_expenses(null, 10)$$, 'permission denied%',
  'members cannot run the recurring job');
select tests.clear_auth();
select is((select count(*)::integer from jsonb_array_elements(public.purchasing_due_recurring_expenses('2026-03-31', 100)) r
  where r ->> 'id' = :'rec_a'), 1, 'the job finds the due template');
select is(public.purchasing_run_recurring_expense(:'rec_a'::uuid, '2026-01-31', :'rexp_a1'::uuid, null) -> 'recurring' ->> 'next_run_on',
  '2026-02-28', 'an occurrence is recorded and the schedule moves to the clamped month end');
select is(public.purchasing_run_recurring_expense(:'rec_a'::uuid, '2026-01-31', :'rexp_a2'::uuid, null), 'null'::jsonb,
  'running the same occurrence again records nothing');
select is((select at from public.expenses where id = :'rexp_a1'::uuid), '2026-01-30 18:30:00+00'::timestamptz,
  'the expense is dated at the start of the day in the organization''s time zone');
select is(public.purchasing_run_recurring_expense(:'rec_a'::uuid, '2026-02-28', :'rexp_a2'::uuid, null) -> 'recurring' ->> 'next_run_on',
  '2026-03-31', 'the schedule returns to the 31st after a short month');

-- -----------------------------------------------------------------------------
-- Payables reminders (service role) and the summary
-- -----------------------------------------------------------------------------
select gen_random_uuid() as bill_a3, gen_random_uuid() as bl_a3 \gset
select tests.authenticate_as(:'owner_a'::uuid);
select is(public.purchasing_record_bill(:'org_a'::uuid, jsonb_build_object('id', :'bill_a3', 'vendorId', :'vendor_a',
  'billDate', '2026-06-01T05:00:00Z', 'dueAt', '2026-06-30T05:00:00Z', 'supplierStateCode', '29', 'placeOfSupplyStateCode', '27',
  'chargesGst', false, 'reverseCharge', true, 'currency', 'INR', 'subtotalMinor', '100000', 'taxTotalMinor', '5000',
  'totalMinor', '105000', 'payableMinor', '100000', 'taxBreakup', jsonb_build_array(jsonb_build_object('taxType', 'IGST',
  'rateBasisPoints', '500', 'taxableAmount', jsonb_build_object('amount', '100000', 'currency', 'INR'),
  'taxAmount', jsonb_build_object('amount', '5000', 'currency', 'INR'))),
  'lines', jsonb_build_array(jsonb_build_object('id', :'bl_a3', 'lineNo', 1, 'kind', 'expense', 'expenseCategoryKey', 'transport',
    'description', 'GTA freight', 'taxRateBasisPoints', 500, 'cessBasisPoints', 0, 'supplyType', 'taxable',
    'taxableMinor', '100000', 'taxMinor', '5000'))), false, null, null, null) ->> 'payable_minor', '100000',
  'under reverse charge the vendor is owed only the taxable value');
select throws_like($$select public.purchasing_remind_payables_due(now(), 3, 10, null)$$, 'permission denied%',
  'members cannot run the reminders job');
select is((public.purchasing_payables_summary(:'org_a'::uuid, '2026-07-02T00:00:00Z', 7, 5) ->> 'outstandingMinor'), '100000',
  'the payables summary adds up what is still owed');
select is((public.purchasing_payables_summary(:'org_a'::uuid, '2026-07-02T00:00:00Z', 7, 5) -> 'aging' ->> 'days_1_30'), '100000',
  'aging buckets by days past due');
select tests.clear_auth();
select is(jsonb_array_length(public.purchasing_remind_payables_due('2026-06-28T05:00:00Z', 3, 100, null)), 1,
  'a bill falling due within the window is announced');
select is(jsonb_array_length(public.purchasing_remind_payables_due('2026-06-29T05:00:00Z', 3, 100, null)), 0,
  'each bill and stage is announced once');
select is((public.purchasing_remind_payables_due('2026-07-01T05:00:00Z', 3, 100, null) -> 0 ->> 'stage'), 'overdue',
  'a bill past due is announced again as overdue');
select is((select count(*)::integer from public.outbox_events where name = 'VendorBillDue' and payload ->> 'billId' = :'bill_a3'),
  2, 'VendorBillDue once per stage');

-- -----------------------------------------------------------------------------
-- Readers: accountants and viewers read, cashiers do not; viewers cannot write
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'viewer_a'::uuid);
select is((select count(*)::integer from public.vendor_bills where organization_id = :'org_a'::uuid), 4, 'ledger viewers read bills');
select is((select count(*)::integer from public.expenses where organization_id = :'org_a'::uuid), 3, 'ledger viewers read expenses');
select throws_like(format($$select public.purchasing_record_bill(%L, %L::jsonb, true, null, null, null)$$, :'org_a', :'bill_json'),
  'FORBIDDEN%', 'viewers cannot record bills');
select throws_ok(format($$insert into public.vendors (organization_id, name) values (%L, 'Viewer Vendor')$$, :'org_a'),
  '42501', null, 'viewers cannot add vendors');
select tests.clear_auth();
select tests.authenticate_as(:'cashier_a'::uuid);
select is((select count(*)::integer from public.vendor_bills), 0, 'cashiers read no bills');
select is((select count(*)::integer from public.vendors), 0, 'cashiers read no vendors');
select throws_like(format($$select public.purchasing_record_expense(%L, '{}'::jsonb)$$, :'org_a'), 'FORBIDDEN%',
  'cashiers cannot record expenses');
select tests.clear_auth();
select tests.authenticate_as_anon();
select throws_ok($$select count(*) from public.vendors$$, '42501', null, 'anon cannot read vendors');
select tests.clear_auth();

select * from finish();
rollback;
