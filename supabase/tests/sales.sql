-- pgTAP: sales module. Tenant isolation for every table, customer-side reads, branch scoping, the
-- invoice unit of work (gapless numbering incl. a rolled-back issue, idempotency, fingerprint,
-- inventory issue and the ADR-0076 no-double-issue rule, plan limit), payments, advances, refunds,
-- credit notes with restock, void and write-off rules, POS checkout and cash close, quotations,
-- sales orders, challans, recurring runs, worker jobs, lookups for other modules and the grant matrix.
begin;
-- digest() lives in `extensions` on Supabase and in `public` in the ephemeral test database
set local search_path = public, extensions;
select plan(173);

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------
select has_table('public', 'invoices', 'invoices exists');
select has_table('public', 'invoice_lines', 'invoice_lines exists');
select has_table('public', 'quotations', 'quotations exists');
select has_table('public', 'quotation_lines', 'quotation_lines exists');
select has_table('public', 'sales_orders', 'sales_orders exists');
select has_table('public', 'sales_order_lines', 'sales_order_lines exists');
select has_table('public', 'credit_notes', 'credit_notes exists');
select has_table('public', 'credit_note_lines', 'credit_note_lines exists');
select has_table('public', 'delivery_challans', 'delivery_challans exists');
select has_table('public', 'delivery_challan_lines', 'delivery_challan_lines exists');
select has_table('public', 'recurring_invoices', 'recurring_invoices exists');
select has_table('public', 'cash_sessions', 'cash_sessions exists');
select has_table('public', 'payment_records', 'payment_records exists');
select has_table('public', 'invoice_reminders', 'invoice_reminders exists');
select has_table('public', 'sales_pending_orders', 'sales_pending_orders exists');
select has_function('public', 'sales_issue_invoice', 'sales_issue_invoice exists');
select has_function('public', 'sales_pos_checkout', 'sales_pos_checkout exists');

-- -----------------------------------------------------------------------------
-- Fixtures (superuser)
-- -----------------------------------------------------------------------------
-- A priced document (every line at 18%, CGST/SGST halves, no round-off) shaped as the adapters send it.
create function tests.sales_doc(p_id uuid, p_org uuid, p_branch uuid, p_customer uuid, p_lines jsonb, p_extra jsonb default '{}')
returns jsonb language plpgsql as $$
declare l jsonb; v_lines jsonb := '[]'; n integer := 0; v_gross bigint; v_half bigint; t_taxable bigint := 0; t_half bigint := 0;
begin
  for l in select value from jsonb_array_elements(p_lines) loop
    n := n + 1;
    v_gross := (l ->> 'price')::bigint * (l ->> 'qty')::bigint;
    v_half := round(v_gross * 9 / 100.0);
    v_lines := v_lines || jsonb_build_object('id', gen_random_uuid(), 'line_no', n,
      'description', coalesce(l ->> 'description', 'Item ' || n), 'variant_id', l ->> 'variant', 'product_id', l ->> 'product',
      'quantity_scaled', (l ->> 'qty')::bigint * 1000, 'unit', 'pcs', 'unit_price_minor', (l ->> 'price')::bigint,
      'gross_minor', v_gross, 'discount_minor', 0, 'taxable_minor', v_gross, 'tax_rate_bp', 1800,
      'tax_minor', 2 * v_half, 'total_minor', v_gross + 2 * v_half,
      'taxes', jsonb_build_array(
        jsonb_build_object('taxType', 'CGST', 'rateBasisPoints', '900', 'ratePercent', '9', 'amountMinor', v_half::text),
        jsonb_build_object('taxType', 'SGST', 'rateBasisPoints', '900', 'ratePercent', '9', 'amountMinor', v_half::text)));
    t_taxable := t_taxable + v_gross;
    t_half := t_half + v_half;
  end loop;
  return jsonb_build_object('id', p_id, 'organization_id', p_org, 'branch_id', p_branch, 'customer_id', p_customer,
    'place_of_supply_state_code', '27', 'supplier_state_code', '27', 'currency', 'INR',
    'subtotal_minor', t_taxable, 'discount_minor', 0, 'taxable_minor', t_taxable, 'tax_minor', 2 * t_half,
    'round_off_minor', 0, 'grand_total_minor', t_taxable + 2 * t_half, 'payment_terms_days', 30, 'amount_in_words', 'test',
    'tax_breakup', jsonb_build_array(
      jsonb_build_object('taxType', 'CGST', 'rateBasisPoints', '900', 'ratePercent', '9', 'taxableMinor', t_taxable::text, 'taxMinor', t_half::text),
      jsonb_build_object('taxType', 'SGST', 'rateBasisPoints', '900', 'ratePercent', '9', 'taxableMinor', t_taxable::text, 'taxMinor', t_half::text)),
    'lines', v_lines) || p_extra;
end $$;
grant execute on function tests.sales_doc(uuid, uuid, uuid, uuid, jsonb, jsonb) to authenticated;

select tests.two_tenants('sales') as fx \gset
select (:'fx'::jsonb ->> 'ownerA') as owner_a, (:'fx'::jsonb ->> 'orgA') as org_a,
       (:'fx'::jsonb ->> 'ownerB') as owner_b, (:'fx'::jsonb ->> 'orgB') as org_b \gset
select tests.default_branch(:'org_a'::uuid) as branch_a, tests.default_branch(:'org_b'::uuid) as branch_b \gset
insert into public.branches (organization_id, name, code) values (:'org_a', 'Warehouse', 'WH') returning id as branch_a2 \gset
select tests.create_user('sales-cashier@example.com') as cashier, tests.create_user('sales-viewer@example.com') as viewer,
       tests.create_user('sales-buyer@example.com') as buyer \gset
select tests.add_member(:'org_a', :'cashier', 'cashier', array[:'branch_a'::uuid]);
select tests.add_member(:'org_a', :'viewer', 'viewer');
insert into public.customers (organization_id, display_name, phone, user_id, linked_at)
  values (:'org_a', 'Asha', '+919876543210', :'buyer', now()) returning id as cust_a \gset
insert into public.customers (organization_id, display_name) values (:'org_a', 'Walk-in Ravi') returning id as cust_a2 \gset
insert into public.customers (organization_id, display_name) values (:'org_b', 'Bina') returning id as cust_b \gset
insert into public.products (organization_id, type, name, slug, unit, tax_rate_bp)
  values (:'org_a', 'product', 'Laptop', 'laptop', 'pcs', 1800) returning id as laptop_p \gset
insert into public.product_variants (product_id, organization_id, selling_minor, is_default)
  values (:'laptop_p', :'org_a', 10000, true) returning id as laptop_v \gset
select public.inventory_receive(:'org_a', :'branch_a', 'opening', gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('variantId', :'laptop_v', 'quantityScaled', '5000', 'unitCostMinor', 6000)));
-- organizations without a subscription get the free plan; give it POS so the POS paths can run
insert into public.plan_features (plan_code, feature_key) values ('starter', 'pos') on conflict do nothing;
select app.fiscal_year((now() at time zone 'Asia/Kolkata')::date) as fy \gset
select gen_random_uuid() as inv1, gen_random_uuid() as inv2, gen_random_uuid() as inv3, gen_random_uuid() as inv4,
       gen_random_uuid() as inv5, gen_random_uuid() as inv6, gen_random_uuid() as inv_b, gen_random_uuid() as pi1,
       gen_random_uuid() as cn1, gen_random_uuid() as session_a, gen_random_uuid() as session_b, gen_random_uuid() as order_id,
       gen_random_uuid() as late1, gen_random_uuid() as order_inv, gen_random_uuid() as q1, gen_random_uuid() as so1,
       gen_random_uuid() as dc1, gen_random_uuid() as rec1, gen_random_uuid() as pending_order \gset

-- Organization B's rows in every table, written by B's owner through the functions
select tests.authenticate_as(:'owner_b');
select public.sales_save_invoice_draft(tests.sales_doc(:'inv_b', :'org_b', :'branch_b', :'cust_b',
  '[{"description":"Service B","price":10000,"qty":1}]'::jsonb));
select public.sales_issue_invoice(:'inv_b', 'issue-key-b-01');
select public.sales_record_payment(jsonb_build_object('id', gen_random_uuid(), 'organization_id', :'org_b', 'invoice_id', :'inv_b',
  'method', 'cash', 'amount_minor', 1000));
select public.sales_issue_credit_note(jsonb_build_object('id', gen_random_uuid(), 'organization_id', :'org_b', 'invoice_id', :'inv_b',
  'reason', 'Price correction', 'subtotal_minor', 1000, 'tax_minor', 180, 'total_minor', 1180,
  'lines', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'line_no', 1, 'kind', 'adjustment',
    'invoice_line_id', (select id from public.invoice_lines where invoice_id = :'inv_b'), 'description', 'Discount',
    'taxable_minor', 1000, 'tax_minor', 180, 'total_minor', 1180,
    'taxes', '[{"taxType":"CGST","amountMinor":"90"},{"taxType":"SGST","amountMinor":"90"}]'::jsonb))),
  'credit-key-b-01');
select public.sales_save_quotation(tests.sales_doc(gen_random_uuid(), :'org_b', :'branch_b', :'cust_b', '[{"price":1000,"qty":1}]'::jsonb));
select public.sales_save_sales_order(tests.sales_doc(gen_random_uuid(), :'org_b', :'branch_b', :'cust_b', '[{"price":1000,"qty":1}]'::jsonb));
select public.sales_create_challan(jsonb_build_object('id', gen_random_uuid(), 'organization_id', :'org_b', 'branch_id', :'branch_b',
  'purpose', 'delivery',
  'lines', '[{"id":"c0000000-0000-4000-8000-000000000001","line_no":1,"description":"Box","quantity_scaled":1000,"unit":"box"}]'::jsonb));
select public.sales_save_recurring_invoice(jsonb_build_object('id', gen_random_uuid(), 'organization_id', :'org_b', 'name', 'Rent',
  'customer_id', :'cust_b', 'template', '{}'::jsonb, 'frequency', 'monthly', 'start_on', current_date, 'next_run_on', current_date + 30));
select public.sales_open_cash_session(jsonb_build_object('id', :'session_b', 'organization_id', :'org_b', 'branch_id', :'branch_b',
  'opening_float_minor', 0));
select tests.clear_auth();
select public.sales_record_reminder(:'inv_b', 'due_soon', current_date, null);
select public.sales_store_pending_order(jsonb_build_object('organization_id', :'org_b', 'order_id', gen_random_uuid(),
  'order_number', 'ORD-B', 'customer_id', :'cust_b', 'lines', '[]'::jsonb, 'total_minor', 0, 'placed_at', now()));

-- -----------------------------------------------------------------------------
-- Tenant isolation: owner A neither reads nor writes B's rows, in any table
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a');
select is((select count(*) from public.invoices where organization_id = :'org_b'), 0::bigint, 'A cannot read B invoices');
select is((select count(*) from public.invoice_lines where organization_id = :'org_b'), 0::bigint, 'A cannot read B invoice lines');
select is((select count(*) from public.quotations where organization_id = :'org_b'), 0::bigint, 'A cannot read B quotations');
select is((select count(*) from public.quotation_lines where organization_id = :'org_b'), 0::bigint, 'A cannot read B quotation lines');
select is((select count(*) from public.sales_orders where organization_id = :'org_b'), 0::bigint, 'A cannot read B sales orders');
select is((select count(*) from public.sales_order_lines where organization_id = :'org_b'), 0::bigint, 'A cannot read B sales order lines');
select is((select count(*) from public.credit_notes where organization_id = :'org_b'), 0::bigint, 'A cannot read B credit notes');
select is((select count(*) from public.credit_note_lines where organization_id = :'org_b'), 0::bigint, 'A cannot read B credit note lines');
select is((select count(*) from public.delivery_challans where organization_id = :'org_b'), 0::bigint, 'A cannot read B challans');
select is((select count(*) from public.delivery_challan_lines where organization_id = :'org_b'), 0::bigint, 'A cannot read B challan lines');
select is((select count(*) from public.recurring_invoices where organization_id = :'org_b'), 0::bigint, 'A cannot read B recurring invoices');
select is((select count(*) from public.cash_sessions where organization_id = :'org_b'), 0::bigint, 'A cannot read B cash sessions');
select is((select count(*) from public.payment_records where organization_id = :'org_b'), 0::bigint, 'A cannot read B payments');
select is((select count(*) from public.invoice_reminders where organization_id = :'org_b'), 0::bigint, 'A cannot read B reminders');
select throws_ok($$select count(*) from public.sales_pending_orders$$, '42501', null, 'members cannot read pending orders at all');
select throws_ok(format($$insert into public.invoices (id, organization_id, place_of_supply_state_code, supplier_state_code)
  values (gen_random_uuid(), %L, '27', '27')$$, :'org_b'), '42501', null, 'A cannot insert B invoices');
select throws_ok(format($$insert into public.invoice_lines (id, invoice_id, organization_id) values (gen_random_uuid(), %L, %L)$$, :'inv_b', :'org_b'),
  '42501', null, 'A cannot insert B invoice lines');
select throws_ok(format($$insert into public.quotations (id, organization_id) values (gen_random_uuid(), %L)$$, :'org_b'),
  '42501', null, 'A cannot insert B quotations');
select throws_ok(format($$insert into public.quotation_lines (id, organization_id) values (gen_random_uuid(), %L)$$, :'org_b'),
  '42501', null, 'A cannot insert B quotation lines');
select throws_ok(format($$insert into public.sales_orders (id, organization_id) values (gen_random_uuid(), %L)$$, :'org_b'),
  '42501', null, 'A cannot insert B sales orders');
select throws_ok(format($$insert into public.sales_order_lines (id, organization_id) values (gen_random_uuid(), %L)$$, :'org_b'),
  '42501', null, 'A cannot insert B sales order lines');
select throws_ok(format($$insert into public.credit_notes (id, organization_id) values (gen_random_uuid(), %L)$$, :'org_b'),
  '42501', null, 'A cannot insert B credit notes');
select throws_ok(format($$insert into public.credit_note_lines (id, organization_id) values (gen_random_uuid(), %L)$$, :'org_b'),
  '42501', null, 'A cannot insert B credit note lines');
select throws_ok(format($$insert into public.delivery_challans (id, organization_id) values (gen_random_uuid(), %L)$$, :'org_b'),
  '42501', null, 'A cannot insert B challans');
select throws_ok(format($$insert into public.delivery_challan_lines (id, organization_id) values (gen_random_uuid(), %L)$$, :'org_b'),
  '42501', null, 'A cannot insert B challan lines');
select throws_ok(format($$insert into public.recurring_invoices (id, organization_id) values (gen_random_uuid(), %L)$$, :'org_b'),
  '42501', null, 'A cannot insert B recurring invoices');
select throws_ok(format($$insert into public.cash_sessions (id, organization_id) values (gen_random_uuid(), %L)$$, :'org_b'),
  '42501', null, 'A cannot insert B cash sessions');
select throws_ok(format($$insert into public.payment_records (id, organization_id) values (gen_random_uuid(), %L)$$, :'org_b'),
  '42501', null, 'A cannot insert B payments');
select throws_ok(format($$insert into public.invoice_reminders (organization_id) values (%L)$$, :'org_b'),
  '42501', null, 'A cannot insert B reminders');
select throws_ok(format($$insert into public.sales_pending_orders (organization_id) values (%L)$$, :'org_b'),
  '42501', null, 'A cannot insert pending orders');
select throws_ok(format($$update public.invoices set notes = 'x' where organization_id = %L$$, :'org_b'),
  '42501', null, 'members cannot update invoices directly');
select throws_like(format($$select public.sales_record_payment(jsonb_build_object('id', gen_random_uuid(), 'organization_id', %L,
  'invoice_id', %L, 'method', 'cash', 'amount_minor', 1))$$, :'org_b', :'inv_b'), 'FORBIDDEN%', 'A cannot pay B invoices through the function');
select throws_like(format($$select public.sales_issue_invoice(%L, 'issue-key-x-01')$$, :'inv_b'), 'FORBIDDEN%', 'A cannot issue B invoices');

-- -----------------------------------------------------------------------------
-- Drafts and the issue unit of work
-- -----------------------------------------------------------------------------
select is(public.sales_save_invoice_draft(tests.sales_doc(:'inv1', :'org_a', :'branch_a', :'cust_a',
  jsonb_build_array(jsonb_build_object('variant', :'laptop_v', 'product', :'laptop_p', 'description', 'Laptop', 'price', 10000, 'qty', 2),
                    jsonb_build_object('description', 'Repair', 'price', 50000, 'qty', 1)))) ->> 'status', 'draft', 'the owner saves a draft');
select throws_like(format($$select public.sales_save_invoice_draft(tests.sales_doc(%L, %L, %L, null, '[{"price":100,"qty":1}]'::jsonb,
  '{"grand_total_minor": 99999}'::jsonb))$$, :'inv2', :'org_a', :'branch_a'), 'SALES_TOTALS_INVALID%', 'a draft whose totals do not add up is refused');
select public.sales_save_invoice_draft(tests.sales_doc(:'inv2', :'org_a', :'branch_a', :'cust_a',
  jsonb_build_array(jsonb_build_object('variant', :'laptop_v', 'product', :'laptop_p', 'price', 10000, 'qty', 1))));
select public.sales_save_invoice_draft(tests.sales_doc(:'inv3', :'org_a', :'branch_a', :'cust_a2',
  jsonb_build_array(jsonb_build_object('variant', :'laptop_v', 'product', :'laptop_p', 'price', 10000, 'qty', 1))));
select is(public.sales_issue_invoice(:'inv1', 'issue-key-0001') -> 'invoice' ->> 'number', 'INV/' || :'fy' || '/0001', 'the first issue takes number 0001');
select is((select fingerprint from public.invoices where id = :'inv1'),
  encode(digest(lower(:'org_a') || '|' || upper(regexp_replace('INV/' || :'fy' || '/0001', '[^A-Za-z0-9]', '', 'g')) || '|82600|'
    || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD'), 'sha256'), 'hex'), 'the fingerprint is sha256(org|number|total|date)');
select is((public.sales_issue_invoice(:'inv1', 'issue-key-0001') ->> 'replayed')::boolean, true, 'the same key replays the issue');
select throws_like(format($$select public.sales_issue_invoice(%L, 'issue-key-0001')$$, :'inv2'), 'SALES_IDEMPOTENCY_KEY_REUSED%',
  'a key reused for another invoice is refused');
select throws_like(format($$select public.sales_issue_invoice(%L, 'issue-key-other')$$, :'inv1'), 'SALES_INVOICE_NOT_DRAFT%',
  'an issued invoice cannot be issued again');
select throws_like(format($$select public.sales_save_invoice_draft(tests.sales_doc(%L, %L, %L, null, '[{"price":100,"qty":1}]'::jsonb), 2)$$,
  :'inv1', :'org_a', :'branch_a'), 'SALES_INVOICE_NOT_DRAFT%', 'an issued invoice cannot be edited');
-- gapless: an issue rolled back to a savepoint gives its number back
savepoint before_issue;
select public.sales_issue_invoice(:'inv2', 'issue-key-0002');
rollback to savepoint before_issue;
select is(public.sales_issue_invoice(:'inv3', 'issue-key-0003') -> 'invoice' ->> 'number', 'INV/' || :'fy' || '/0002', 'a rolled-back issue consumed no number');
select is(public.sales_issue_invoice(:'inv2', 'issue-key-0002') -> 'invoice' ->> 'number', 'INV/' || :'fy' || '/0003', 'numbers stay consecutive');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'InvoiceIssued' and payload ->> 'invoiceId' = :'inv1'), 1::bigint,
  'InvoiceIssued is appended once despite the replay');
select is((select jsonb_array_length(payload -> 'lines') from public.outbox_events where name = 'InvoiceIssued' and payload ->> 'invoiceId' = :'inv1'), 2,
  'InvoiceIssued carries the lines');
select ok((select payload ? 'fingerprint' and payload -> 'grandTotal' = '{"amount":"82600","currency":"INR"}'::jsonb
  from public.outbox_events where name = 'InvoiceIssued' and payload ->> 'invoiceId' = :'inv1'), 'InvoiceIssued carries minor-unit money strings and the fingerprint');
select is((select -sum(quantity_scaled) from public.stock_movements where reference_type = 'invoice' and reference_id = :'inv1'), 2000::numeric,
  'issuing moved two laptops out of stock');
select throws_like($$update public.invoices set grand_total_minor = 1 where number is not null$$, 'SALES_INVOICE_NOT_DRAFT%',
  'issued invoices are immutable even for direct writes');
select throws_like(format($$delete from public.invoice_lines where invoice_id = %L$$, :'inv1'), 'SALES_INVOICE_NOT_DRAFT%',
  'lines of an issued invoice cannot be removed');
-- inventory refuses an oversell inside the issue: nothing is issued and no number is taken
insert into public.inventory_settings (organization_id, allow_negative_stock) values (:'org_a', false)
  on conflict (organization_id) do update set allow_negative_stock = excluded.allow_negative_stock;
select tests.authenticate_as(:'owner_a');
select public.sales_save_invoice_draft(tests.sales_doc(:'inv4', :'org_a', :'branch_a', :'cust_a',
  jsonb_build_array(jsonb_build_object('variant', :'laptop_v', 'product', :'laptop_p', 'price', 10000, 'qty', 9))));
select throws_like(format($$select public.sales_issue_invoice(%L, 'issue-key-0004')$$, :'inv4'), 'INSUFFICIENT_STOCK%', 'an oversold issue is refused by inventory');
select is((select status from public.invoices where id = :'inv4'), 'draft', 'the refused invoice stays a draft');
select public.sales_save_invoice_draft(tests.sales_doc(:'inv4', :'org_a', :'branch_a', :'cust_a', '[{"description":"Consulting","price":50000,"qty":1}]'::jsonb),
  (select version from public.invoices where id = :'inv4'));
select is(public.sales_issue_invoice(:'inv4', 'issue-key-0004') -> 'invoice' ->> 'number', 'INV/' || :'fy' || '/0004', 'the refused issue gave no number away');
-- the plan limit (no subscription: the free plan) is counted inside the issue
select tests.clear_auth();
update public.plan_limits set max_value = 4 where plan_code = 'starter' and limit_key = 'invoices_per_month';
select tests.authenticate_as(:'owner_a');
select public.sales_save_invoice_draft(tests.sales_doc(:'inv5', :'org_a', :'branch_a', :'cust_a', '[{"price":10000,"qty":1}]'::jsonb));
select throws_like(format($$select public.sales_issue_invoice(%L, 'issue-key-0005')$$, :'inv5'), 'LIMIT_EXCEEDED%', 'the monthly invoice limit is enforced in SQL');
select tests.clear_auth();
update public.plan_limits set max_value = 100 where plan_code = 'starter' and limit_key = 'invoices_per_month';
select tests.authenticate_as(:'viewer');
select throws_like(format($$select public.sales_save_invoice_draft(tests.sales_doc(gen_random_uuid(), %L, null, null, '[{"price":100,"qty":1}]'::jsonb))$$, :'org_a'),
  'FORBIDDEN%', 'a viewer cannot create invoices');
select throws_like(format($$select public.sales_issue_invoice(%L, 'issue-key-0005')$$, :'inv5'), 'FORBIDDEN%', 'a viewer cannot issue invoices');
select tests.authenticate_as(:'owner_a');
select is(public.sales_save_invoice_draft(tests.sales_doc(:'pi1', :'org_a', :'branch_a', :'cust_a', '[{"price":10000,"qty":1}]'::jsonb,
  '{"is_proforma": true}'::jsonb)) ->> 'number', 'PI/' || :'fy' || '/0001', 'a proforma is numbered from its own series');
select throws_like(format($$select public.sales_issue_invoice(%L, 'issue-key-pi01')$$, :'pi1'), 'SALES_PROFORMA_NOT_ISSUABLE%', 'a proforma is never issued');
select lives_ok(format($$select public.sales_attach_qr_signature(%L, %L)$$, :'inv1', repeat('ab', 32)), 'the QR signature is cached on an issued invoice');
select throws_like(format($$select public.sales_attach_qr_signature(%L, %L)$$, :'inv5', repeat('ab', 32)), 'SALES_INVOICE_NOT_OPEN%', 'drafts carry no QR code');

-- -----------------------------------------------------------------------------
-- Payments, advances, refunds, write-off, void
-- -----------------------------------------------------------------------------
select is(public.sales_record_payment(jsonb_build_object('id', gen_random_uuid(), 'organization_id', :'org_a', 'invoice_id', :'inv1',
  'method', 'cash', 'amount_minor', 50000, 'idempotency_key', 'pay-key-0001')) -> 'invoice' ->> 'status', 'partially_paid', 'a partial payment');
select is((public.sales_record_payment(jsonb_build_object('id', gen_random_uuid(), 'organization_id', :'org_a', 'invoice_id', :'inv1',
  'method', 'cash', 'amount_minor', 50000, 'idempotency_key', 'pay-key-0001')) ->> 'replayed')::boolean, true, 'the same payment key replays');
select is((select paid_minor::bigint from public.invoices where id = :'inv1'), 50000::bigint, 'a replayed payment is not counted twice');
select throws_like(format($$select public.sales_record_payment(jsonb_build_object('id', gen_random_uuid(), 'organization_id', %L, 'invoice_id', %L,
  'method', 'upi', 'amount_minor', 32601))$$, :'org_a', :'inv1'), 'SALES_PAYMENT_EXCEEDS_OUTSTANDING%', 'overpaying is refused');
select throws_like(format($$select public.sales_void_invoice(%L, 'Wrong bill', (select version from public.invoices where id = %L))$$, :'inv1', :'inv1'),
  'SALES_INVOICE_HAS_PAYMENTS%', 'an invoice with payments cannot be voided');
select is(public.sales_record_payment(jsonb_build_object('id', gen_random_uuid(), 'organization_id', :'org_a', 'invoice_id', :'inv1',
  'method', 'upi', 'amount_minor', 32600, 'gateway_payment_id', 'pay_gw_1')) -> 'invoice' ->> 'status', 'paid', 'the rest settles it');
select tests.authenticate_as(:'viewer');
select throws_like(format($$select public.sales_record_payment(jsonb_build_object('id', gen_random_uuid(), 'organization_id', %L, 'invoice_id', %L,
  'method', 'cash', 'amount_minor', 1))$$, :'org_a', :'inv4'), 'FORBIDDEN%', 'a viewer cannot record payments');
select tests.authenticate_as(:'owner_a');
select is(public.sales_record_advance(jsonb_build_object('id', gen_random_uuid(), 'organization_id', :'org_a', 'customer_id', :'cust_a',
  'method', 'bank_transfer', 'amount_minor', 100000, 'idempotency_key', 'adv-key-0001')) -> 'payment' ->> 'kind', 'advance', 'an advance is held for the customer');
select id as advance_a from public.payment_records where kind = 'advance' and organization_id = :'org_a' \gset
select is(public.sales_allocate_advance(gen_random_uuid(), :'org_a', :'advance_a', :'inv4', 59000) -> 'invoice' ->> 'status', 'paid',
  'part of the advance settles an invoice');
select throws_like(format($$select public.sales_allocate_advance(gen_random_uuid(), %L, %L, %L, 1)$$, :'org_a', :'advance_a', :'inv3'),
  'SALES_ADVANCE_CUSTOMER_MISMATCH%', 'an advance pays only its own customer''s invoices');
select throws_like(format($$select public.sales_allocate_advance(gen_random_uuid(), %L, %L, %L, 41001)$$, :'org_a', :'advance_a', :'inv2'),
  'SALES_ADVANCE_EXCEEDED%', 'an advance cannot be over-allocated');
select throws_ok(format($$select public.sales_record_refund(%L, 'pay_gw_1', 'rf_1', 1000, 'test')$$, :'org_a'), '42501', null,
  'members cannot record gateway refunds');
select tests.clear_auth();
select is(public.sales_record_refund(:'org_a', 'pay_gw_1', 'rf_1', 2600, 'damaged') -> 'invoice' ->> 'status', 'partially_paid',
  'a gateway refund moves a paid invoice back');
select is((public.sales_record_refund(:'org_a', 'pay_gw_1', 'rf_1', 2600, 'damaged') ->> 'applied')::boolean, false, 'the same refund id applies once');
select is((select count(*) from public.outbox_events where name = 'InvoicePaid' and payload ->> 'invoiceId' = :'inv1'), 1::bigint,
  'InvoicePaid is appended when settled');
select is((select count(*) from public.outbox_events where name = 'InvoicePaymentRecorded' and payload ->> 'invoiceId' = :'inv1'), 2::bigint,
  'one InvoicePaymentRecorded per payment');
select tests.authenticate_as(:'owner_a');
select is((public.sales_write_off(:'inv1', 'Damaged goods allowance', (select version from public.invoices where id = :'inv1')) ->> 'written_off_minor')::bigint,
  2600::bigint, 'the balance is written off');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'InvoiceWrittenOff' and payload ->> 'invoiceId' = :'inv1'), 1::bigint, 'InvoiceWrittenOff is appended');
select tests.authenticate_as(:'owner_a');
select is(public.sales_void_invoice(:'inv3', 'Wrong customer', (select version from public.invoices where id = :'inv3')) ->> 'status', 'void',
  'an untouched issued invoice is voided');
select throws_like(format($$select public.sales_void_invoice(%L, 'Again please', (select version from public.invoices where id = %L))$$, :'inv3', :'inv3'),
  'INVALID_STATE_TRANSITION%', 'a void invoice stays void');
select tests.clear_auth();
select is((select count(*) from public.invoices where id = :'inv3'), 1::bigint, 'voiding never deletes the invoice');
select is((select count(*) from public.outbox_events where name = 'InvoiceVoided' and payload ->> 'invoiceId' = :'inv3'), 1::bigint, 'InvoiceVoided is appended');
select is((select sum(quantity_scaled) from public.stock_movements where reference_type = 'invoice_void' and reference_id = :'inv3'), 1000::numeric,
  'the void brought the laptop back');

-- -----------------------------------------------------------------------------
-- Credit notes
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a');
select id as inv2_line from public.invoice_lines where invoice_id = :'inv2' \gset
select is(public.sales_issue_credit_note(jsonb_build_object('id', :'cn1', 'organization_id', :'org_a', 'invoice_id', :'inv2', 'reason', 'Laptop returned',
  'subtotal_minor', 10000, 'tax_minor', 1800, 'total_minor', 11800,
  'tax_breakup', '[{"taxType":"CGST","rateBasisPoints":"900","ratePercent":"9","taxableMinor":"10000","taxMinor":"900"},{"taxType":"SGST","rateBasisPoints":"900","ratePercent":"9","taxableMinor":"10000","taxMinor":"900"}]'::jsonb,
  'lines', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'line_no', 1, 'kind', 'return', 'invoice_line_id', :'inv2_line',
    'product_id', :'laptop_p', 'variant_id', :'laptop_v', 'description', 'Laptop', 'quantity_scaled', 1000, 'unit', 'pcs',
    'taxable_minor', 10000, 'tax_minor', 1800, 'total_minor', 11800, 'restock', true,
    'taxes', '[{"taxType":"CGST","amountMinor":"900"},{"taxType":"SGST","amountMinor":"900"}]'::jsonb))), 'credit-key-0001') -> 'creditNote' ->> 'number',
  'CN/' || :'fy' || '/0001', 'a credit note is numbered from its own series');
select is((select status || ':' || credited_minor from public.invoices where id = :'inv2'), 'paid:11800', 'the credit settles the unpaid invoice');
select throws_like(format($$select public.sales_issue_credit_note(jsonb_build_object('id', gen_random_uuid(), 'organization_id', %L, 'invoice_id', %L,
  'reason', 'Again', 'subtotal_minor', 10000, 'tax_minor', 1800, 'total_minor', 11800, 'lines', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(),
  'line_no', 1, 'kind', 'return', 'invoice_line_id', %L, 'description', 'Laptop', 'quantity_scaled', 1000, 'unit', 'pcs', 'taxable_minor', 10000,
  'tax_minor', 1800, 'total_minor', 11800))), 'credit-key-0002')$$, :'org_a', :'inv2', :'inv2_line'),
  'SALES_CREDIT_NOTE_LINE_INVALID%', 'a line cannot be returned twice');
select is((public.sales_issue_credit_note(jsonb_build_object('id', gen_random_uuid(), 'organization_id', :'org_a', 'invoice_id', :'inv2'),
  'credit-key-0001') ->> 'replayed')::boolean, true, 'the same credit key replays');
select throws_like(format($$select public.sales_issue_credit_note(jsonb_build_object('id', gen_random_uuid(), 'organization_id', %L, 'invoice_id', %L,
  'reason', 'Too much', 'subtotal_minor', 60000, 'tax_minor', 10800, 'total_minor', 70800, 'lines', jsonb_build_array(jsonb_build_object(
  'id', gen_random_uuid(), 'line_no', 1, 'kind', 'adjustment', 'invoice_line_id', (select id from public.invoice_lines where invoice_id = %L),
  'description', 'Discount', 'taxable_minor', 60000, 'tax_minor', 10800, 'total_minor', 70800))), 'credit-key-0003')$$, :'org_a', :'inv4', :'inv4'),
  'SALES_CREDIT_NOTE_LINE_INVALID%', 'a credit beyond the line is refused');
select tests.clear_auth();
select is((select sum(quantity_scaled) from public.stock_movements where reference_type = 'credit_note' and reference_id = :'cn1'), 1000::numeric,
  'the returned laptop is back in stock');
select is((select payload ->> 'creditNoteNumber' from public.outbox_events where name = 'CreditNoteIssued' and payload ->> 'creditNoteId' = :'cn1'),
  'CN/' || :'fy' || '/0001', 'CreditNoteIssued is appended');

-- -----------------------------------------------------------------------------
-- POS and cash sessions
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'cashier');
select is(public.sales_open_cash_session(jsonb_build_object('id', :'session_a', 'organization_id', :'org_a', 'branch_id', :'branch_a',
  'opening_float_minor', 100000)) ->> 'status', 'open', 'the cashier opens the till');
select throws_ok(format($$select public.sales_open_cash_session(jsonb_build_object('id', gen_random_uuid(), 'organization_id', %L, 'branch_id', %L,
  'opening_float_minor', 0))$$, :'org_a', :'branch_a'), '23505', null, 'one open till per branch');
select is(public.sales_pos_checkout(jsonb_build_object('invoice', tests.sales_doc(:'inv6', :'org_a', :'branch_a', null,
    '[{"description":"Haircut","price":50000,"qty":1}]'::jsonb, '{"payment_terms_days": 0}'::jsonb),
  'cash_session_id', :'session_a', 'idempotency_key', 'pos-key-0001',
  'tenders', '[{"method":"cash","amount_minor":30000,"tendered_minor":50000},{"method":"upi","amount_minor":29000}]'::jsonb)) -> 'invoice' ->> 'status',
  'paid', 'a split-tender POS sale is issued and settled at once');
select is((select count(*) from public.payment_records where invoice_id = :'inv6' and cash_session_id = :'session_a'), 2::bigint,
  'both tenders belong to the open till');
select is((public.sales_pos_checkout(jsonb_build_object('invoice', tests.sales_doc(:'inv6', :'org_a', :'branch_a', null, '[{"price":1,"qty":1}]'::jsonb),
  'cash_session_id', :'session_a', 'idempotency_key', 'pos-key-0001', 'tenders', '[]'::jsonb)) ->> 'replayed')::boolean, true, 'a POS retry replays');
select throws_like(format($$select public.sales_pos_checkout(jsonb_build_object('invoice', tests.sales_doc(gen_random_uuid(), %L, %L, null,
  '[{"price":50000,"qty":1}]'::jsonb), 'cash_session_id', %L, 'idempotency_key', 'pos-key-0002',
  'tenders', '[{"method":"cash","amount_minor":1000}]'::jsonb))$$, :'org_a', :'branch_a', :'session_a'),
  'SALES_CREDIT_REQUIRES_CUSTOMER%', 'a walk-in sale must be paid in full');
select throws_like(format($$select public.sales_pos_checkout(jsonb_build_object('invoice', tests.sales_doc(gen_random_uuid(), %L, %L, null,
  '[{"price":100,"qty":1}]'::jsonb), 'cash_session_id', gen_random_uuid(), 'idempotency_key', 'pos-key-0003', 'tenders', '[]'::jsonb))$$,
  :'org_a', :'branch_a'), 'SALES_CASH_SESSION_NOT_OPEN%', 'POS needs an open till');
select is((public.sales_close_cash_session(:'session_a', '{"cash":"129900","upi":"29000"}'::jsonb, 'short by one rupee',
  (select version from public.cash_sessions where id = :'session_a')) ->> 'variance_minor')::bigint, -100::bigint,
  'closing the till reports the variance (float + cash taken against cash counted)');
select tests.clear_auth();
select is((select payload -> 'variance' ->> 'amount' from public.outbox_events where name = 'CashSessionClosed' and payload ->> 'cashSessionId' = :'session_a'),
  '-100', 'CashSessionClosed is appended');
delete from public.plan_features where plan_code = 'starter' and feature_key = 'pos';
select tests.authenticate_as(:'cashier');
select throws_like(format($$select public.sales_open_cash_session(jsonb_build_object('id', gen_random_uuid(), 'organization_id', %L, 'branch_id', %L))$$,
  :'org_a', :'branch_a'), 'FEATURE_NOT_IN_PLAN%', 'POS needs the pos feature');

-- -----------------------------------------------------------------------------
-- Branch scoping and the customer's own invoices
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a');
select public.sales_save_invoice_draft(tests.sales_doc(gen_random_uuid(), :'org_a', :'branch_a2', null, '[{"price":100,"qty":1}]'::jsonb));
select tests.authenticate_as(:'cashier');
select is((select count(*) from public.invoices where branch_id = :'branch_a2'), 0::bigint, 'a branch-scoped cashier cannot see other branches');
select ok((select count(*) from public.invoices where branch_id = :'branch_a') > 0, 'the cashier sees their own branch');
select throws_like(format($$select public.sales_save_invoice_draft(tests.sales_doc(gen_random_uuid(), %L, %L, null, '[{"price":100,"qty":1}]'::jsonb))$$,
  :'org_a', :'branch_a2'), 'FORBIDDEN%', 'a cashier cannot bill for another branch');
select tests.authenticate_as(:'buyer');
select is((select count(*) from public.invoices), 3::bigint, 'the customer reads exactly their three issued invoices');
select is((select count(*) from public.invoice_lines), 4::bigint, 'the customer reads the lines of those invoices');
select is((select count(*) from public.invoice_lines where invoice_id = :'inv5'), 0::bigint, 'the customer never reads a draft''s lines');
select is((select count(*) from public.payment_records), 0::bigint, 'the customer cannot read payment records');
select is(jsonb_array_length(public.sales_list_my_invoices() -> 'rows'), 3, 'sales_list_my_invoices lists exactly those');

-- -----------------------------------------------------------------------------
-- Quotations, sales orders, challans, recurring invoices
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a');
select is(public.sales_save_quotation(tests.sales_doc(:'q1', :'org_a', :'branch_a', :'cust_a', '[{"price":10000,"qty":2}]'::jsonb,
  jsonb_build_object('valid_until', current_date + 10))) ->> 'status', 'draft', 'a quotation starts as a draft');
select is(public.sales_quotation_transition(:'q1', 'send', 1) ->> 'number', 'QTN/' || :'fy' || '/0001', 'sending numbers the quotation');
select throws_like(format($$select public.sales_quotation_transition(%L, 'send', 2)$$, :'q1'), 'INVALID_STATE_TRANSITION%',
  'a sent quotation cannot be sent again');
select is(public.sales_quotation_transition(:'q1', 'accept', 2) ->> 'status', 'accepted', 'the customer accepts (one version step per transition)');
select is(public.sales_quotation_transition(:'q1', 'convert', 3, null, 'sales_order', :'so1') ->> 'status', 'converted', 'the quotation converts');
select is(public.sales_save_sales_order(tests.sales_doc(:'so1', :'org_a', :'branch_a', :'cust_a', '[{"price":10000,"qty":2}]'::jsonb,
  jsonb_build_object('quotation_id', :'q1'))) ->> 'status', 'draft', 'a sales order is saved');
select is(public.sales_sales_order_transition(:'so1', 'confirm', 1) ->> 'number', 'SO/' || :'fy' || '/0001', 'confirming numbers the order');
select is(public.sales_sales_order_transition(:'so1', 'cancel', 2, 'Customer changed mind') ->> 'status', 'cancelled', 'a confirmed order can be cancelled');
select is(public.sales_create_challan(jsonb_build_object('id', :'dc1', 'organization_id', :'org_a', 'branch_id', :'branch_a', 'purpose', 'job_work',
  'lines', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'line_no', 1, 'description', 'Cartons', 'quantity_scaled', 4000, 'unit', 'box'))))
  ->> 'number', 'DC/' || :'fy' || '/0001', 'a challan is numbered when created');
select is(public.sales_challan_transition(:'dc1', 'deliver') ->> 'status', 'delivered', 'the challan is delivered');
select throws_like(format($$select public.sales_challan_transition(%L, 'cancel', 'Too late')$$, :'dc1'), 'INVALID_STATE_TRANSITION%',
  'a delivered challan cannot be cancelled');
select is(public.sales_save_recurring_invoice(jsonb_build_object('id', :'rec1', 'organization_id', :'org_a', 'name', 'Monthly AMC',
  'customer_id', :'cust_a', 'template', '{"lines":[]}'::jsonb, 'frequency', 'monthly', 'start_on', current_date, 'next_run_on', current_date))
  ->> 'status', 'active', 'a recurring schedule is saved');
select tests.clear_auth();
select ok(public.sales_due_recurring(current_date) @> jsonb_build_array(jsonb_build_object('id', :'rec1')), 'the worker sees it due today');
select is((public.sales_record_recurring_run(:'org_a', :'rec1', current_date, :'inv5', current_date + 30, 'active') ->> 'run_count')::integer, 1,
  'a run is recorded');
select is((public.sales_record_recurring_run(:'org_a', :'rec1', current_date, :'inv5', current_date + 30, 'active') ->> 'run_count')::integer, 1,
  'recording the same run again changes nothing');
select throws_like(format($$select public.sales_record_recurring_run(%L, %L, current_date - 1, gen_random_uuid(), current_date, 'active')$$, :'org_a', :'rec1'),
  'SALES_SCHEDULE_INVALID%', 'only the next run can be recorded');

-- -----------------------------------------------------------------------------
-- Worker jobs: overdue sweep, reminders, merged customers, storefront orders
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a');
select public.sales_save_invoice_draft(tests.sales_doc(:'late1', :'org_a', :'branch_a', :'cust_a2', '[{"price":20000,"qty":1}]'::jsonb));
select public.sales_issue_invoice(:'late1', 'issue-key-late1');
select throws_ok($$select public.sales_mark_overdue()$$, '42501', null, 'members cannot run the overdue sweep');
select throws_ok(format($$select public.sales_store_pending_order(jsonb_build_object('organization_id', %L))$$, :'org_a'), '42501', null,
  'members cannot store storefront orders');
select tests.clear_auth();
update public.invoices set due_at = now() - interval '2 days' where id = :'late1';
select ok(public.sales_mark_overdue() >= 1, 'the sweep marks past-due invoices');
select is((select status from public.invoices where id = :'late1'), 'overdue', 'the invoice is overdue');
select ok(public.sales_reminder_candidates(now(), 3) @> jsonb_build_array(jsonb_build_object('invoiceId', :'late1')), 'it is a reminder candidate');
select is(public.sales_record_reminder(:'late1', 'overdue', current_date, 'sms'), true, 'the overdue reminder is recorded');
select is(public.sales_record_reminder(:'late1', 'overdue', current_date, 'sms'), false, 'at most one reminder of a kind a day');
select is((select count(*) from public.outbox_events where name = 'InvoiceOverdue' and payload ->> 'invoiceId' = :'late1'), 1::bigint,
  'InvoiceOverdue is appended once');
select is(public.sales_reassign_customer(:'org_a', :'cust_a', array[:'cust_a2'::uuid]), 2, 'merged customers'' invoices (void ones too) move to the survivor');
select is((select count(*) from public.invoices where customer_id = :'cust_a2'), 0::bigint, 'nothing is left on the merged customer');
select public.sales_store_pending_order(jsonb_build_object('organization_id', :'org_a', 'order_id', :'pending_order', 'order_number', 'ORD-A-1',
  'customer_id', :'cust_a', 'lines', '[]'::jsonb, 'total_minor', 5000, 'placed_at', now()));
select public.sales_add_pending_payment(:'org_a', :'pending_order', '{"paymentId":"p1","amountMinor":"5000"}'::jsonb);
select is(jsonb_array_length(public.sales_add_pending_payment(:'org_a', :'pending_order', '{"paymentId":"p1","amountMinor":"5000"}'::jsonb) -> 'payments'), 1,
  'a captured payment is kept once per pending order');
select public.sales_mark_order_invoiced(:'org_a', :'pending_order', :'inv4');
select is((select invoice_id from public.sales_pending_orders where order_id = :'pending_order'), :'inv4'::uuid, 'the pending order remembers its invoice');

-- -----------------------------------------------------------------------------
-- ADR-0076: an order whose delivery issued the stock is invoiced without issuing it again
-- -----------------------------------------------------------------------------
select to_regclass('public.orders') is null as orders_missing \gset
\if :orders_missing
create table public.orders (id uuid primary key, organization_id uuid not null, stock_issued_by text);
insert into public.orders (id, organization_id, stock_issued_by) values (:'order_id', :'org_a', 'order');
\else
insert into public.orders (id, organization_id, number, customer_id, user_id, payment_mode, fulfilment_method, subtotal_minor, total_minor,
  return_window_days, stock_issued_by, placed_at)
values (:'order_id', :'org_a', 'ORD-T-0001', :'cust_a', :'buyer', 'pay_at_store', 'pickup', 11800, 11800, 7, 'order', date_trunc('milliseconds', now()));
\endif
select tests.authenticate_as(:'owner_a');
select public.sales_save_invoice_draft(tests.sales_doc(:'order_inv', :'org_a', :'branch_a', :'cust_a',
  jsonb_build_array(jsonb_build_object('variant', :'laptop_v', 'product', :'laptop_p', 'price', 10000, 'qty', 1)),
  jsonb_build_object('source_type', 'order', 'source_id', :'order_id')));
select is(public.sales_issue_invoice(:'order_inv', 'order:' || :'order_id') -> 'invoice' ->> 'status', 'issued', 'the order''s invoice is issued');
select tests.clear_auth();
select is((select count(*) from public.stock_movements where reference_type = 'invoice' and reference_id = :'order_inv'), 0::bigint,
  'the invoice did not issue stock the delivery already issued');

-- -----------------------------------------------------------------------------
-- Lookups for other modules, lists, settings
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a');
select is(public.sales_invoice_facts(:'org_a', null, lower(replace('INV/' || :'fy' || '/0001', '/', ' - '))) ->> 'id', :'inv1',
  'facts by a typed number (any separators or case)');
select is(public.sales_invoice_facts(:'org_a', null, null, (select fingerprint from public.invoices where id = :'inv1')) ->> 'id', :'inv1', 'facts by fingerprint');
select is(public.sales_invoice_facts(:'org_a', :'inv5'), null::jsonb, 'drafts are not facts');
select ok(jsonb_array_length(public.sales_list_invoices(:'org_a', '{"statuses":["issued","paid"]}'::jsonb, 5) -> 'rows') > 0, 'members list their invoices');
select is(jsonb_array_length(public.sales_list_invoices(:'org_b') -> 'rows'), 0, 'listing another organization returns nothing');
select is(jsonb_array_length(public.sales_list_documents('quotation', :'org_a') -> 'rows'), 1, 'documents are listed by kind');
select is(public.sales_settings(:'org_a') ->> 'supplierStateCode', '27', 'settings carry the supplier state');
select is(public.sales_seller_profile(:'org_a', :'branch_a') ->> 'stateCode', '27', 'the seller profile prints the organization');
select is(public.sales_invoice_purchase(:'owner_a', :'org_a', :'inv1'), null::jsonb, 'an unlinked member has no purchase on it');
select tests.authenticate_as(:'buyer');
select is(public.sales_invoice_purchase(:'buyer', :'org_a', :'inv1') ->> 'customerId', :'cust_a', 'the linked customer owns the purchase');
select throws_like(format($$select public.sales_invoice_purchase(%L, %L, %L)$$, :'owner_a', :'org_a', :'inv1'), 'FORBIDDEN%',
  'nobody asks about another user''s purchases');
select throws_like(format($$select public.sales_settings(%L)$$, :'org_a'), 'FORBIDDEN%', 'settings are for members');
select tests.authenticate_as_anon();
select throws_ok(format($$select public.sales_invoice_facts(%L, %L)$$, :'org_a', :'inv1'), '42501', null, 'anonymous callers cannot look invoices up');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Grant matrix: anon nothing; members exactly the user-facing functions and SELECT; worker functions
-- for the service role only
-- -----------------------------------------------------------------------------
select is((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'sales\_%' and has_function_privilege('anon', p.oid, 'execute')), 0::bigint,
  'anon executes no sales function');
select is((select array_agg(p.proname::text order by p.proname collate "C") from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'sales\_%' and has_function_privilege('authenticated', p.oid, 'execute')),
  array['sales_allocate_advance', 'sales_attach_qr_signature', 'sales_challan_transition', 'sales_close_cash_session', 'sales_create_challan',
        'sales_invoice_facts', 'sales_invoice_purchase', 'sales_issue_credit_note', 'sales_issue_invoice', 'sales_list_documents',
        'sales_list_invoices', 'sales_list_my_invoices', 'sales_open_cash_session', 'sales_pos_checkout', 'sales_quotation_transition',
        'sales_record_advance', 'sales_record_payment', 'sales_sales_order_transition', 'sales_save_invoice_draft', 'sales_save_quotation',
        'sales_save_recurring_invoice', 'sales_save_sales_order', 'sales_seller_profile', 'sales_settings', 'sales_void_invoice', 'sales_write_off'],
  'members execute exactly the user-facing functions');
select is((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'sales\_%' and not has_function_privilege('service_role', p.oid, 'execute')), 0::bigint,
  'the service role executes every sales function');
select is((select array_agg(p.proname::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app' and p.proname like 'sales\_%' and has_function_privilege('authenticated', p.oid, 'execute')),
  array['sales_customer_of_user'], 'of the internal helpers members execute only the RLS helper');
select is((select count(*) from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'
  and table_name in ('invoices', 'invoice_lines', 'quotations', 'quotation_lines', 'sales_orders', 'sales_order_lines', 'credit_notes',
    'credit_note_lines', 'delivery_challans', 'delivery_challan_lines', 'recurring_invoices', 'cash_sessions', 'payment_records',
    'invoice_reminders', 'sales_pending_orders')), 0::bigint, 'anon holds no privilege on any sales table');
select is((select array_agg(distinct privilege_type::text) from information_schema.role_table_grants where grantee = 'authenticated'
  and table_schema = 'public' and table_name in ('invoices', 'invoice_lines', 'quotations', 'quotation_lines', 'sales_orders', 'sales_order_lines',
    'credit_notes', 'credit_note_lines', 'delivery_challans', 'delivery_challan_lines', 'recurring_invoices', 'cash_sessions', 'payment_records',
    'invoice_reminders', 'sales_pending_orders')), array['SELECT'], 'members only read sales tables (writes go through the functions)');

select * from finish();
rollback;
