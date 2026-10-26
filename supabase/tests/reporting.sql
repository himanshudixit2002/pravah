-- pgTAP: reporting. Schema, projection functions (happy path, dedupe per event, out-of-order
-- delivery, currency and tenant guards), maintenance, read functions (report.view, branch scope,
-- tenant), search (organization and per-kind permissions), grants, and tenant isolation for
-- every table and the monthly view.
begin;
select plan(219);

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------
select has_table('public', 'reporting_applied_events', 'reporting_applied_events exists');
select has_table('public', 'rm_daily_sales', 'rm_daily_sales exists');
select has_table('public', 'rm_product_sales', 'rm_product_sales exists');
select has_table('public', 'rm_customer_sales', 'rm_customer_sales exists');
select has_table('public', 'rm_daily_expenses', 'rm_daily_expenses exists');
select has_table('public', 'rm_invoice_facts', 'rm_invoice_facts exists');
select has_table('public', 'rm_sales_adjustments', 'rm_sales_adjustments exists');
select has_table('public', 'rm_orders', 'rm_orders exists');
select has_table('public', 'rm_bill_facts', 'rm_bill_facts exists');
select has_table('public', 'rm_receivables', 'rm_receivables exists');
select has_table('public', 'rm_low_stock', 'rm_low_stock exists');
select has_table('public', 'rm_stock_deltas', 'rm_stock_deltas exists');
select has_table('public', 'rm_campaign_funnel', 'rm_campaign_funnel exists');
select has_table('public', 'rm_campaign_invoices', 'rm_campaign_invoices exists');
select has_table('public', 'rm_participants', 'rm_participants exists');
select has_table('public', 'rm_claims', 'rm_claims exists');
select has_table('public', 'rm_draws', 'rm_draws exists');
select has_table('public', 'rm_customers', 'rm_customers exists');
select has_table('public', 'rm_platform_daily', 'rm_platform_daily exists');
select has_table('public', 'rm_platform_org_days', 'rm_platform_org_days exists');
select has_table('public', 'rm_subscriptions', 'rm_subscriptions exists');
select has_table('public', 'dashboard_layouts', 'dashboard_layouts exists');
select has_table('public', 'saved_report_filters', 'saved_report_filters exists');
select has_table('public', 'report_schedules', 'report_schedules exists');
select has_table('public', 'report_exports', 'report_exports exists');
select ok(exists (select 1 from pg_matviews where schemaname = 'public' and matviewname = 'mv_kpi_monthly'), 'mv_kpi_monthly exists');
select has_function('public', 'reporting_apply_daily_sales', 'reporting_apply_daily_sales exists');
select has_function('public', 'reporting_kpis', 'reporting_kpis exists');
select has_function('public', 'reporting_search', 'reporting_search exists');
select has_function('public', 'reporting_refresh', 'reporting_refresh exists');
select ok((select bool_and(relrowsecurity) from pg_class where relnamespace = 'public'::regnamespace
  and relname in ('reporting_applied_events', 'rm_daily_sales', 'rm_product_sales', 'rm_customer_sales', 'rm_daily_expenses',
    'rm_invoice_facts', 'rm_sales_adjustments', 'rm_orders', 'rm_bill_facts', 'rm_receivables', 'rm_low_stock', 'rm_stock_deltas',
    'rm_campaign_funnel', 'rm_campaign_invoices', 'rm_participants', 'rm_claims', 'rm_draws', 'rm_customers', 'rm_platform_daily',
    'rm_platform_org_days', 'rm_subscriptions', 'dashboard_layouts', 'saved_report_filters', 'report_schedules', 'report_exports')),
  'RLS is enabled on every reporting table');

-- -----------------------------------------------------------------------------
-- Fixtures (superuser): two tenants, a second branch in A, members with different roles
-- -----------------------------------------------------------------------------
select tests.two_tenants('rep') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.default_branch(:'org_a'::uuid) as branch_a \gset
select tests.default_branch(:'org_b'::uuid) as branch_b \gset
insert into public.branches (organization_id, name, code) values (:'org_a', 'Second', 'SECOND') returning id as branch_a2 \gset
select tests.create_user('rep-viewer@example.com') as viewer_a \gset
select tests.add_member(:'org_a'::uuid, :'viewer_a'::uuid, 'viewer') as m1 \gset
select tests.create_user('rep-cashier@example.com') as cashier_a \gset
select tests.add_member(:'org_a'::uuid, :'cashier_a'::uuid, 'cashier') as m2 \gset
select tests.create_user('rep-manager@example.com') as manager_a \gset
select tests.add_member(:'org_a'::uuid, :'manager_a'::uuid, 'manager', array[:'branch_a'::uuid]) as m3 \gset
select tests.create_user('rep-stock@example.com') as stock_a \gset
select tests.add_member(:'org_a'::uuid, :'stock_a'::uuid, 'inventory') as m4 \gset
select tests.create_user('rep-admin@example.com') as admin_user \gset
insert into public.platform_admins (user_id) values (:'admin_user');

\set i1 '20000000-0000-4000-8000-000000000001'
\set i2 '20000000-0000-4000-8000-000000000002'
\set i3 '20000000-0000-4000-8000-000000000003'
\set i4 '20000000-0000-4000-8000-000000000004'
\set c1 '30000000-0000-4000-8000-000000000001'
\set c2 '30000000-0000-4000-8000-000000000002'
\set p1 '40000000-0000-4000-8000-000000000001'
\set p2 '40000000-0000-4000-8000-000000000002'
\set o1 '50000000-0000-4000-8000-000000000001'
\set k1 '60000000-0000-4000-8000-000000000001'
\set k2 '60000000-0000-4000-8000-000000000002'
\set cl1 '70000000-0000-4000-8000-000000000001'
\set d1 '80000000-0000-4000-8000-000000000001'
\set bl1 '90000000-0000-4000-8000-000000000001'

select jsonb_build_object('organization_id', :'org_a', 'invoice_id', :'i1', 'branch_id', :'branch_a', 'customer_id', :'c1',
  'day', '2026-10-20', 'due_day', '2026-11-19', 'currency', 'INR', 'subtotal_minor', '100000', 'discount_minor', '0',
  'tax_minor', '18000', 'total_minor', '118000',
  'lines', jsonb_build_array(jsonb_build_object('product_id', :'p1', 'variant_id', null, 'label', 'Masala chai', 'unit', 'pcs',
    'quantity_scaled', '2000', 'revenue_minor', '118000')))::text as fact1 \gset
select jsonb_build_object('organization_id', :'org_a', 'invoice_id', :'i2', 'branch_id', :'branch_a2', 'customer_id', :'c2',
  'day', '2026-10-21', 'due_day', '2026-11-20', 'currency', 'INR', 'subtotal_minor', '50000', 'discount_minor', '0',
  'tax_minor', '9000', 'total_minor', '59000',
  'lines', jsonb_build_array(jsonb_build_object('product_id', :'p2', 'variant_id', null, 'label', 'Samosa', 'unit', 'pcs',
    'quantity_scaled', '1000', 'revenue_minor', '59000')))::text as fact2 \gset
select jsonb_build_object('organization_id', :'org_a', 'invoice_id', :'i3', 'branch_id', :'branch_a', 'customer_id', null,
  'day', '2026-10-24', 'due_day', null, 'currency', 'INR', 'subtotal_minor', '1000', 'discount_minor', '0', 'tax_minor', '180',
  'total_minor', '1180', 'lines', '[]'::jsonb)::text as fact3 \gset
select jsonb_build_object('organization_id', :'org_a', 'invoice_id', '20000000-0000-4000-8000-000000000009', 'branch_id', :'branch_a2',
  'customer_id', null, 'day', '2026-10-21', 'due_day', null, 'currency', 'USD', 'subtotal_minor', '100', 'discount_minor', '0',
  'tax_minor', '0', 'total_minor', '100', 'lines', '[]'::jsonb)::text as fact_usd \gset
select jsonb_build_object('organization_id', :'org_b', 'invoice_id', :'i4', 'branch_id', :'branch_b', 'customer_id', :'c1',
  'day', '2026-10-23', 'due_day', null, 'currency', 'INR', 'subtotal_minor', '100000', 'discount_minor', '0', 'tax_minor', '0',
  'total_minor', '100000', 'lines', jsonb_build_array(jsonb_build_object('product_id', :'p1', 'variant_id', null, 'label', 'Chai',
    'unit', 'pcs', 'quantity_scaled', '1000', 'revenue_minor', '100000')))::text as fact4 \gset

-- -----------------------------------------------------------------------------
-- Sales projections: dedupe, re-homing, voids in any order, guards
-- -----------------------------------------------------------------------------
select is(public.reporting_apply_invoice_issued('a0000000-0000-4000-8000-000000000001', :'fact1'::jsonb), 'applied', 'InvoiceIssued is projected');
select is(public.reporting_apply_invoice_issued('a0000000-0000-4000-8000-000000000001', :'fact1'::jsonb), 'duplicate', 'a redelivered event is a duplicate');
select is((select total_minor from public.rm_daily_sales where organization_id = :'org_a' and branch_id = :'branch_a' and day = '2026-10-20'),
  118000::bigint, 'daily sales add the invoice once');
select is((select revenue_minor from public.rm_product_sales where organization_id = :'org_a' and product_id = :'p1'), 118000::bigint, 'product sales add its lines');
select is((select revenue_minor from public.rm_customer_sales where organization_id = :'org_a' and customer_id = :'c1'), 118000::bigint, 'customer sales add its total');
select is((select count(*) from public.reporting_applied_events where event_id = 'a0000000-0000-4000-8000-000000000001'), 1::bigint, 'the event is recorded once in the ledger');

select is(public.reporting_apply_daily_sales('a0000000-0000-4000-8000-000000000002', jsonb_build_object('organization_id', :'org_a',
  'kind', 'payment', 'document_type', 'invoice', 'document_id', :'i2', 'day', '2026-10-22', 'currency', 'INR',
  'amount_minor', '20000', 'taxable_minor', '0', 'method', 'cash')), 'applied', 'a payment before its invoice is accepted');
select is((select collected_minor from public.rm_daily_sales where organization_id = :'org_a' and branch_id is null and day = '2026-10-22'),
  20000::bigint, 'and waits unassigned');
select is(public.reporting_apply_invoice_issued('a0000000-0000-4000-8000-000000000003', :'fact2'::jsonb), 'applied', 'the late invoice is projected');
select is((select collected_minor from public.rm_daily_sales where organization_id = :'org_a' and branch_id = :'branch_a2' and day = '2026-10-22'),
  20000::bigint, 'the payment moves to the invoice branch');
select is((select collected_minor from public.rm_daily_sales where organization_id = :'org_a' and branch_id is null and day = '2026-10-22'),
  0::bigint, 'and leaves the unassigned row');
select is((select settled_minor from public.rm_invoice_facts where invoice_id = :'i2'), 20000::bigint, 'the payment settles the invoice');

select is(public.reporting_apply_invoice_voided('a0000000-0000-4000-8000-000000000004', :'org_a', :'i1'), 'applied', 'InvoiceVoided is projected');
select is((select total_minor || '/' || invoice_count from public.rm_daily_sales where organization_id = :'org_a' and branch_id = :'branch_a' and day = '2026-10-20'),
  '0/0', 'a void reverses the invoice');
select is((select gmv_minor from public.rm_platform_daily where day = '2026-10-20'), 0::bigint, 'and its GMV');
select lives_ok(format('select public.reporting_apply_invoice_voided(%L, %L, %L)', 'a0000000-0000-4000-8000-000000000005', :'org_a', :'i3'),
  'a void may arrive before its invoice');
select lives_ok(format('select public.reporting_apply_invoice_issued(%L, %L::jsonb)', 'a0000000-0000-4000-8000-000000000006', :'fact3'),
  'and the invoice after it');
select is((select issued and voided from public.rm_invoice_facts where invoice_id = :'i3'), true, 'the invoice is known and voided');
select is((select count(*) from public.rm_daily_sales where organization_id = :'org_a' and day = '2026-10-24'), 0::bigint, 'and was never counted');
select throws_like(format('select public.reporting_apply_invoice_issued(%L, %L::jsonb)', 'a0000000-0000-4000-8000-000000000007', :'fact_usd'),
  'REPORTING_CURRENCY_MISMATCH%', 'a second currency in one row is refused');
select is((select count(*) from public.reporting_applied_events where event_id = 'a0000000-0000-4000-8000-000000000007'), 0::bigint,
  'and the refused event is not marked applied');
select throws_like(format('select public.reporting_apply_invoice_issued(%L, %L::jsonb)', 'a0000000-0000-4000-8000-000000000008',
  jsonb_set(:'fact2'::jsonb, '{organization_id}', to_jsonb(:'org_b'::text))), 'REPORTING_EVENT_INVALID%', 'an invoice id of another organization is refused');

-- -----------------------------------------------------------------------------
-- Other projections: orders, stock, campaigns, claims, draws, customers, costs, platform
-- -----------------------------------------------------------------------------
select lives_ok(format('select public.reporting_apply_order(%L, %L::jsonb)', 'a0000000-0000-4000-8000-000000000010',
  jsonb_build_object('organization_id', :'org_a', 'order_id', :'o1', 'customer_id', :'c1', 'status', 'packed',
    'at', '2026-10-20T10:00:00Z', 'placement', null)), 'an order status may arrive before the order');
select lives_ok(format('select public.reporting_apply_order(%L, %L::jsonb)', 'a0000000-0000-4000-8000-000000000011',
  jsonb_build_object('organization_id', :'org_a', 'order_id', :'o1', 'customer_id', :'c1', 'status', 'placed',
    'at', '2026-10-20T08:00:00Z', 'placement', jsonb_build_object('branch_id', :'branch_a', 'day', '2026-10-20',
      'total_minor', '25000', 'currency', 'INR'))), 'and the placement after it');
select is((select status || '/' || placed from public.rm_orders where order_id = :'o1'), 'packed/true', 'the later status wins over a late placement');
select is((select order_count from public.rm_daily_sales where organization_id = :'org_a' and branch_id = :'branch_a' and day = '2026-10-20'),
  1, 'the order counts once on its day');

select lives_ok(format('select public.reporting_apply_stock(%L, %L::jsonb)', 'a0000000-0000-4000-8000-000000000012',
  jsonb_build_object('kind', 'deltas', 'deltas', jsonb_build_array(jsonb_build_object('organization_id', :'org_a',
    'location_id', :'branch_a', 'product_id', :'p1', 'variant_id', null, 'delta_scaled', '6000', 'unit', 'pcs',
    'at', '2026-10-20T12:00:00Z')))), 'a stock change may arrive before StockLow');
select lives_ok(format('select public.reporting_apply_stock(%L, %L::jsonb)', 'a0000000-0000-4000-8000-000000000013',
  jsonb_build_object('kind', 'snapshot', 'item', jsonb_build_object('organization_id', :'org_a', 'location_id', :'branch_a',
    'product_id', :'p1', 'variant_id', null), 'on_hand_scaled', '2000', 'reorder_scaled', '10000', 'unit', 'pcs',
    'at', '2026-10-20T10:00:00Z')), 'StockLow opens a low-stock row');
select is((select estimated_scaled || '/' || is_low from public.rm_low_stock where organization_id = :'org_a' and product_id = :'p1'),
  '8000/true', 'the late StockLow counts the later change');

select lives_ok(format('select public.reporting_apply_campaign(%L, %L::jsonb)', 'a0000000-0000-4000-8000-000000000014',
  jsonb_build_object('organization_id', :'org_a', 'campaign_id', :'k1', 'at', '2026-10-01T00:00:00Z',
    'status', jsonb_build_object('status', 'active', 'details', jsonb_build_object('name', 'Diwali', 'template_key', 'festival',
      'starts_at', '2026-10-01T00:00:00Z', 'ends_at', null)), 'increments', '{}'::jsonb, 'reward_cost_minor', '0',
    'currency', null, 'branch', null, 'participant', null, 'invoice_id', null)), 'CampaignActivated opens the funnel');
select jsonb_build_object('organization_id', :'org_a', 'campaign_id', :'k1', 'at', '2026-10-12T00:00:00Z', 'status', null,
  'increments', jsonb_build_object('redeemed', 1), 'reward_cost_minor', '5000', 'currency', 'INR',
  'branch', jsonb_build_object('key', :'branch_a', 'redeemed', 1, 'reward_cost_minor', '5000'), 'participant', :'c1',
  'invoice_id', :'i2')::text as redeemed \gset
select is(public.reporting_apply_campaign('a0000000-0000-4000-8000-000000000015', :'redeemed'::jsonb), 'applied', 'VoucherRedeemed moves the funnel');
select is(public.reporting_apply_campaign('a0000000-0000-4000-8000-000000000015', :'redeemed'::jsonb), 'duplicate', 'funnel counters are deduped per event');
select is((select redeemed || '/' || reward_cost_minor || '/' || (by_branch -> :'branch_a' ->> 'redeemed') from public.rm_campaign_funnel
  where campaign_id = :'k1'), '1/5000/1', 'redemption, reward cost and branch performance');

select lives_ok(format('select public.reporting_apply_claim(%L, %L::jsonb)', 'a0000000-0000-4000-8000-000000000016',
  jsonb_build_object('kind', 'approved', 'organization_id', :'org_a', 'claim_id', :'cl1', 'campaign_id', :'k1',
    'customer_id', :'c1', 'requires_review', null, 'at', '2026-10-16T00:00:00Z')), 'a claim decision may arrive first');
select lives_ok(format('select public.reporting_apply_claim(%L, %L::jsonb)', 'a0000000-0000-4000-8000-000000000017',
  jsonb_build_object('kind', 'submitted', 'organization_id', :'org_a', 'claim_id', :'cl1', 'campaign_id', :'k1',
    'customer_id', :'c1', 'requires_review', true, 'at', '2026-10-15T00:00:00Z')), 'and its submission later');
select is((select status || '/' || requires_review from public.rm_claims where claim_id = :'cl1'), 'approved/true', 'the decision stays');
select is((select claims_submitted || '/' || claimed from public.rm_campaign_funnel where campaign_id = :'k1'), '1/1', 'claim counters move with the claims');

select lives_ok(format('select public.reporting_apply_draw(%L, %L::jsonb)', 'a0000000-0000-4000-8000-000000000018',
  jsonb_build_object('kind', 'completed', 'organization_id', :'org_a', 'draw_id', :'d1', 'campaign_id', :'k1',
    'completed_at', '2026-11-01T12:05:00Z', 'entry_count', 7, 'winner_count', 2)), 'DrawCompleted may arrive first');
select lives_ok(format('select public.reporting_apply_draw(%L, %L::jsonb)', 'a0000000-0000-4000-8000-000000000019',
  jsonb_build_object('kind', 'scheduled', 'organization_id', :'org_a', 'draw_id', :'d1', 'campaign_id', :'k1',
    'scheduled_at', '2026-11-01T12:00:00Z', 'at', '2026-10-01T00:00:00Z')), 'DrawScheduled arrives late');
select public.reporting_apply_draw('a0000000-0000-4000-8000-000000000020', jsonb_build_object('kind', 'entries', 'organization_id', :'org_a',
  'draw_id', :'d1', 'campaign_id', :'k1', 'customer_id', :'c1', 'entries', 3)) as e20 \gset
select public.reporting_apply_draw('a0000000-0000-4000-8000-000000000021', jsonb_build_object('kind', 'entries', 'organization_id', :'org_a',
  'draw_id', :'d1', 'campaign_id', :'k1', 'customer_id', :'c1', 'entries', 2)) as e21 \gset
select is((select status from public.rm_draws where draw_id = :'d1'), 'completed', 'a late schedule never reopens a completed draw');
select is((select live_entries || '/' || participants || '/' || final_entries from public.rm_draws where draw_id = :'d1'), '5/1/7',
  'entries add up per distinct participant, the final count is kept');

select public.reporting_apply_customer('a0000000-0000-4000-8000-000000000022', :'org_a', :'c1', '2026-10-05T00:00:00Z', '2026-10-05') as e22 \gset
select public.reporting_apply_customer('a0000000-0000-4000-8000-000000000023', :'org_a', :'c1', '2026-09-20T00:00:00Z', '2026-09-20') as e23 \gset
select is((select created_day from public.rm_customers where organization_id = :'org_a' and customer_id = :'c1'), '2026-09-20'::date,
  'the earliest customer creation wins');

select public.reporting_apply_expense('a0000000-0000-4000-8000-000000000024', jsonb_build_object('organization_id', :'org_a',
  'day', '2026-10-20', 'currency', 'INR', 'expenses_minor', '10000', 'expense_tax_minor', '1800', 'bill_expenses_minor', '0',
  'purchases_minor', '0', 'cogs_minor', '4000', 'promo_cost_minor', '0')) as e24 \gset
select is((select expenses_minor || '/' || cogs_minor from public.rm_daily_expenses where organization_id = :'org_a' and day = '2026-10-20'),
  '10000/4000', 'costs are recorded per day');
select public.reporting_apply_bill('a0000000-0000-4000-8000-000000000025', jsonb_build_object('kind', 'paid', 'organization_id', :'org_a',
  'bill_id', :'bl1', 'amount_minor', '3000')) as e25 \gset
select public.reporting_apply_bill('a0000000-0000-4000-8000-000000000026', jsonb_build_object('kind', 'recorded', 'organization_id', :'org_a',
  'bill_id', :'bl1', 'vendor_id', :'c2', 'day', '2026-09-01', 'due_day', '2026-09-15', 'total_minor', '10000', 'currency', 'INR')) as e26 \gset
select is((select total_minor - paid_minor from public.rm_bill_facts where bill_id = :'bl1'), 7000::bigint, 'a bill payment that arrived first is kept');

select public.reporting_apply_platform('a0000000-0000-4000-8000-000000000027', jsonb_build_object('day', '2026-10-20', 'signups', 2,
  'new_orgs', 1, 'campaigns_activated', 0, 'vouchers_issued', 0, 'vouchers_redeemed', 0, 'online_payments_minor', '0',
  'billing_revenue_minor', '0')) as e27 \gset
select is((select signups || '/' || new_orgs from public.rm_platform_daily where day = '2026-10-20'), '2/1', 'platform counters add up');
select public.reporting_apply_subscription('a0000000-0000-4000-8000-000000000028', jsonb_build_object('organization_id', :'org_a',
  'plan_code', 'pro', 'status', 'active', 'effective_at', '2026-10-10T00:00:00Z', 'mrr_minor', '299900', 'currency', 'INR'), '2026-10-26') as e28 \gset
select public.reporting_apply_subscription('a0000000-0000-4000-8000-000000000029', jsonb_build_object('organization_id', :'org_a',
  'plan_code', 'growth', 'status', 'active', 'effective_at', '2026-10-01T00:00:00Z', 'mrr_minor', '99900', 'currency', 'INR'), '2026-10-26') as e29 \gset
select is((select plan_code from public.rm_subscriptions where organization_id = :'org_a'), 'pro', 'the latest subscription change wins in any order');
select is((select mrr_minor from public.rm_platform_daily where day = '2026-10-26'), 299900::bigint, 'today records the MRR gauge');
select is(public.reporting_plan_price(:'org_a', 'growth') ->> 'amount_minor', '99900', 'plan prices come from billing-plans');
select is(public.reporting_plan_price(:'org_a', 'no_such_plan'), null, 'an unknown plan has no price');

-- Organization B gets a row in every table so the isolation checks below mean something.
select is(public.reporting_apply_invoice_issued('b0000000-0000-4000-8000-000000000001', :'fact4'::jsonb), 'applied', 'organization B has its own sales');
select public.reporting_apply_daily_sales('b0000000-0000-4000-8000-000000000002', jsonb_build_object('organization_id', :'org_b',
  'kind', 'payment', 'document_type', 'invoice', 'document_id', :'i4', 'day', '2026-10-23', 'currency', 'INR',
  'amount_minor', '1000', 'taxable_minor', '0', 'method', 'upi')) as b2 \gset
select public.reporting_apply_expense('b0000000-0000-4000-8000-000000000003', jsonb_build_object('organization_id', :'org_b',
  'day', '2026-10-23', 'currency', 'INR', 'expenses_minor', '500')) as b3 \gset
select public.reporting_apply_bill('b0000000-0000-4000-8000-000000000004', jsonb_build_object('kind', 'recorded', 'organization_id', :'org_b',
  'bill_id', '90000000-0000-4000-8000-000000000002', 'vendor_id', :'c2', 'day', '2026-10-01', 'due_day', null,
  'total_minor', '800', 'currency', 'INR')) as b4 \gset
select public.reporting_apply_stock('b0000000-0000-4000-8000-000000000005', jsonb_build_object('kind', 'snapshot',
  'item', jsonb_build_object('organization_id', :'org_b', 'location_id', :'branch_b', 'product_id', :'p2', 'variant_id', null),
  'on_hand_scaled', '0', 'reorder_scaled', '5000', 'unit', 'pcs', 'at', '2026-10-22T10:00:00Z')) as b5 \gset
select public.reporting_apply_stock('b0000000-0000-4000-8000-000000000006', jsonb_build_object('kind', 'deltas',
  'deltas', jsonb_build_array(jsonb_build_object('organization_id', :'org_b', 'location_id', :'branch_b', 'product_id', :'p2',
    'variant_id', null, 'delta_scaled', '100', 'unit', 'pcs', 'at', '2026-10-23T10:00:00Z')))) as b6 \gset
select public.reporting_apply_campaign('b0000000-0000-4000-8000-000000000007', jsonb_build_object('organization_id', :'org_b',
  'campaign_id', :'k2', 'at', '2026-10-05T00:00:00Z', 'status', jsonb_build_object('status', 'active', 'details',
    jsonb_build_object('name', 'B offer', 'template_key', null, 'starts_at', '2026-10-05T00:00:00Z', 'ends_at', null)),
  'increments', jsonb_build_object('redeemed', 1), 'reward_cost_minor', '100', 'currency', 'INR', 'branch', null,
  'participant', :'c1', 'invoice_id', :'i4')) as b7 \gset
select public.reporting_apply_claim('b0000000-0000-4000-8000-000000000008', jsonb_build_object('kind', 'submitted', 'organization_id', :'org_b',
  'claim_id', '70000000-0000-4000-8000-000000000002', 'campaign_id', :'k2', 'customer_id', :'c1', 'requires_review', true,
  'at', '2026-10-15T00:00:00Z')) as b8 \gset
select public.reporting_apply_draw('b0000000-0000-4000-8000-000000000009', jsonb_build_object('kind', 'entries', 'organization_id', :'org_b',
  'draw_id', '80000000-0000-4000-8000-000000000002', 'campaign_id', :'k2', 'customer_id', :'c1', 'entries', 1)) as b9 \gset
select public.reporting_apply_order('b0000000-0000-4000-8000-000000000010', jsonb_build_object('organization_id', :'org_b',
  'order_id', '50000000-0000-4000-8000-000000000002', 'customer_id', :'c1', 'status', 'placed', 'at', '2026-10-23T08:00:00Z',
  'placement', jsonb_build_object('branch_id', :'branch_b', 'day', '2026-10-23', 'total_minor', '700', 'currency', 'INR'))) as b10 \gset
select public.reporting_apply_customer('b0000000-0000-4000-8000-000000000011', :'org_b', :'c1', '2026-10-01T00:00:00Z', '2026-10-01') as b11 \gset
select public.reporting_apply_subscription('b0000000-0000-4000-8000-000000000012', jsonb_build_object('organization_id', :'org_b',
  'plan_code', 'growth', 'status', 'trialing', 'effective_at', '2026-10-02T00:00:00Z', 'mrr_minor', '0', 'currency', 'INR'), '2026-10-26') as b12 \gset

-- -----------------------------------------------------------------------------
-- Maintenance: ageing snapshots and the refresh
-- -----------------------------------------------------------------------------
select is(public.reporting_snapshot_aging('2026-10-26'), 4, 'one ageing snapshot per organization, kind and currency');
select is((select total_minor || '/' || bucket_0_30_minor from public.rm_receivables where organization_id = :'org_a' and kind = 'receivable'
  and snapshot_date = '2026-10-26'), '39000/39000', 'receivables: total minus settled, not yet due');
select is((select bucket_31_60_minor from public.rm_receivables where organization_id = :'org_a' and kind = 'payable' and snapshot_date = '2026-10-26'),
  7000::bigint, 'payables: 41 days past due');
select is(public.reporting_refresh('2026-10-26') ->> 'aging_snapshots', '4', 'the refresh snapshots ageing too');
select is((select sum(total_minor)::bigint from public.mv_kpi_monthly where organization_id = :'org_a'),
  (select sum(total_minor)::bigint from public.rm_daily_sales where organization_id = :'org_a'), 'the monthly view matches the daily rows');
select is((select attributed_revenue_minor || '/' || returning_customers from public.rm_campaign_funnel where campaign_id = :'k1'), '59000/1',
  'the refresh attributes redemption invoices and classifies participants');
select is((select campaigns_active from public.rm_platform_daily where day = '2026-10-26'), 2, 'and records the active campaigns gauge');

-- -----------------------------------------------------------------------------
-- Grants: members never write projections or run maintenance; anonymous users read nothing
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok(format('select public.reporting_apply_invoice_issued(%L, %L::jsonb)', gen_random_uuid(), :'fact1'),
  '42501', null, 'members cannot call projection writes');
select throws_ok('select public.reporting_refresh(null)', '42501', null, 'members cannot run the refresh');
select throws_ok('select app.reporting_claim(gen_random_uuid(), ''invoice'')', '42501', null, 'members cannot touch the dedupe ledger');
select throws_ok(format('select * from public.reporting_claim_due_schedules(now(), 10)'), '42501', null, 'members cannot lease schedules');
select tests.clear_auth();
select tests.authenticate_as_anon();
select throws_ok(format('select public.reporting_kpis(%L, null, ''2026-10-20'', ''2026-10-26'', ''2026-10-13'', ''2026-10-19'')', :'org_a'),
  '42501', null, 'anonymous users cannot read KPIs');
select throws_ok('select count(*) from public.rm_daily_sales', '42501', null, 'anonymous users cannot read read models');
select throws_ok('select count(*) from public.dashboard_layouts', '42501', null, 'anonymous users cannot read layouts');
select tests.clear_auth();

-- The grant matrix itself (Supabase's default privileges grant every new function and table to
-- anon, authenticated and service_role, so each one must be revoked and granted back by name).
select is(
  (select array_agg(r.role || ' ' || f.fn order by f.fn, r.role)
   from (values
     ('public.reporting_apply_invoice_issued(uuid, jsonb)', false),
     ('public.reporting_apply_invoice_voided(uuid, uuid, uuid)', false),
     ('public.reporting_apply_daily_sales(uuid, jsonb)', false),
     ('public.reporting_apply_order(uuid, jsonb)', false),
     ('public.reporting_apply_expense(uuid, jsonb)', false),
     ('public.reporting_apply_bill(uuid, jsonb)', false),
     ('public.reporting_apply_stock(uuid, jsonb)', false),
     ('public.reporting_apply_campaign(uuid, jsonb)', false),
     ('public.reporting_apply_claim(uuid, jsonb)', false),
     ('public.reporting_apply_draw(uuid, jsonb)', false),
     ('public.reporting_apply_customer(uuid, uuid, uuid, timestamptz, date)', false),
     ('public.reporting_apply_platform(uuid, jsonb)', false),
     ('public.reporting_apply_subscription(uuid, jsonb, date)', false),
     ('public.reporting_snapshot_aging(date)', false),
     ('public.reporting_refresh(date)', false),
     ('public.reporting_plan_price(uuid, text)', false),
     ('public.reporting_claim_due_schedules(timestamptz, integer)', false),
     ('public.reporting_kpis(uuid, uuid, date, date, date, date)', true),
     ('public.reporting_sales_series(uuid, uuid, date, date, text)', true),
     ('public.reporting_top_products(uuid, uuid, date, date, integer)', true),
     ('public.reporting_top_customers(uuid, uuid, date, date, integer)', true),
     ('public.reporting_campaign_analytics(uuid)', true),
     ('public.reporting_task_counts(uuid, uuid)', true),
     ('public.reporting_platform_analytics(date, date)', true),
     ('public.reporting_search(uuid, text, text[], integer)', true)
   ) as f(fn, members_may)
   cross join lateral (values ('anon', false), ('authenticated', f.members_may), ('service_role', true)) as r(role, expected)
   where has_function_privilege(r.role, f.fn, 'execute') <> r.expected),
  null::text[], 'execute grants match the matrix: worker functions for service_role, reads for members too, nothing for anon');
select is((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'reporting\_%'),
  25::bigint, 'the matrix lists every public reporting function');
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'app') and p.proname like 'reporting\_%' and has_function_privilege('anon', p.oid, 'execute')),
  'anon cannot execute any reporting function');
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app' and p.proname like 'reporting\_%'
    and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))),
  'internal reporting helpers are not executable by API roles');
select ok(not exists (select 1 from pg_class c
  where c.relnamespace = 'public'::regnamespace
    and (c.relname in ('reporting_applied_events', 'mv_kpi_monthly', 'dashboard_layouts', 'saved_report_filters', 'report_schedules', 'report_exports')
      or c.relname like 'rm\_%')
    and has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger')),
  'anon holds no privilege on any reporting table or view');
select is(
  (select array_agg(t.tbl || ' ' || p.priv order by t.tbl, p.priv)
   from (values
     ('reporting_applied_events', ''), ('rm_invoice_facts', ''), ('rm_sales_adjustments', ''), ('rm_bill_facts', ''),
     ('rm_stock_deltas', ''), ('rm_campaign_invoices', ''), ('rm_participants', ''), ('rm_customers', ''),
     ('mv_kpi_monthly', ''),
     ('rm_daily_sales', 'select'), ('rm_product_sales', 'select'), ('rm_customer_sales', 'select'),
     ('rm_daily_expenses', 'select'), ('rm_receivables', 'select'), ('rm_orders', 'select'), ('rm_low_stock', 'select'),
     ('rm_campaign_funnel', 'select'), ('rm_claims', 'select'), ('rm_draws', 'select'), ('rm_platform_daily', 'select'),
     ('rm_platform_org_days', 'select'), ('rm_subscriptions', 'select'),
     ('dashboard_layouts', 'select,insert,update,delete'), ('report_schedules', 'select,insert,update,delete'),
     ('saved_report_filters', 'select,insert,delete'), ('report_exports', 'select,insert,update')
   ) as t(tbl, allowed)
   cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) as p(priv)
   where has_table_privilege('authenticated', ('public.' || t.tbl)::regclass, p.priv)
         <> (p.priv = any (string_to_array(t.allowed, ',')))),
  null::text[], 'members hold exactly the table privileges their policies cover');
select ok((select bool_and(has_table_privilege('service_role', ('public.' || t)::regclass, p))
  from unnest(array['report_schedules', 'report_exports', 'dashboard_layouts', 'saved_report_filters', 'rm_low_stock', 'rm_receivables']) as t
  cross join unnest(array['select', 'insert', 'update', 'delete']) as p)
  and has_table_privilege('service_role', 'public.mv_kpi_monthly', 'select'),
  'the service role keeps the access the jobs and scheduled reports need');

-- -----------------------------------------------------------------------------
-- Reads: report.view, branch scope, tenant
-- -----------------------------------------------------------------------------
\set kpi_args '''2026-10-20'', ''2026-10-26'', ''2026-10-13'', ''2026-10-19'''
select tests.authenticate_as(:'owner_a'::uuid);
select is(public.reporting_kpis(:'org_a', null, '2026-10-20', '2026-10-26', '2026-10-13', '2026-10-19') -> 'current' ->> 'total_minor',
  '59000', 'KPIs sum the organization');
select is(public.reporting_kpis(:'org_a', null, '2026-10-20', '2026-10-26', '2026-10-13', '2026-10-19') -> 'current' -> 'costs' ->> 'expenses_minor',
  '10000', 'organization-level costs come with them');
select is(public.reporting_kpis(:'org_a', null, '2026-10-20', '2026-10-26', '2026-10-13', '2026-10-19') -> 'current' ->> 'new_customers',
  '0', 'and new customers of the range');
select is(public.reporting_kpis(:'org_a', :'branch_a2', '2026-10-20', '2026-10-26', '2026-10-13', '2026-10-19') -> 'current' ->> 'collected_minor',
  '20000', 'a branch filter scopes the totals');
select is(public.reporting_kpis(:'org_a', :'branch_a2', '2026-10-20', '2026-10-26', '2026-10-13', '2026-10-19') -> 'current' -> 'costs',
  'null'::jsonb, 'and hides organization-level costs');
select is(jsonb_array_length(public.reporting_kpis(:'org_a', null, '2026-10-20', '2026-10-26', '2026-10-13', '2026-10-19') -> 'series'), 7,
  'the KPI series has one point per day');
select is(jsonb_array_length(public.reporting_sales_series(:'org_a', null, '2026-10-20', '2026-10-26', 'day')), 7, 'the daily trend fills every day');
select is(public.reporting_sales_series(:'org_a', null, '2026-10-20', '2026-10-26', 'day') -> 1 ->> 'total_minor', '59000', 'with the day''s sales');
select is(public.reporting_sales_series(:'org_a', null, '2026-10-14', '2026-10-26', 'week') -> 1 ->> 'start', '2026-10-19',
  'weekly buckets start on Monday');
select is(public.reporting_sales_series(:'org_a', null, '2026-09-01', '2026-10-26', 'month') -> 1 ->> 'total_minor', '59000',
  'the current month comes from the daily rows');
select throws_like(format('select public.reporting_sales_series(%L, null, ''2026-10-01'', ''2026-10-26'', ''hour'')', :'org_a'),
  'VALIDATION_FAILED%', 'an unknown granularity is refused');
select is(public.reporting_top_products(:'org_a', null, '2026-10-01', '2026-10-31', 5) -> 'items' -> 0 ->> 'product_id', :'p2',
  'products are ranked by revenue, voided ones netting to nothing');
select is(public.reporting_top_customers(:'org_a', null, '2026-10-01', '2026-10-31', 5) ->> 'total', '59000', 'customers carry the ranking total');
select is(public.reporting_campaign_analytics(:'k1') ->> 'attributed_revenue_minor', '59000', 'campaign analytics are computed live');
select is(public.reporting_task_counts(:'org_a', null) ->> 'orders_to_fulfil', '1', 'tasks count orders to fulfil');
select is(public.reporting_task_counts(:'org_a', null) ->> 'low_stock_items', '1', 'and low stock');
select throws_like(format('select public.reporting_kpis(%L, null, %s)', :'org_b', :'kpi_args'), 'FORBIDDEN%', 'another organization''s KPIs are refused');
select throws_like('select public.reporting_platform_analytics(''2026-10-20'', ''2026-10-26'')', 'FORBIDDEN%', 'platform analytics are for admins');
select tests.clear_auth();

select tests.authenticate_as(:'owner_b'::uuid);
select throws_like(format('select public.reporting_campaign_analytics(%L)', :'k1'), 'FORBIDDEN%', 'another organization''s campaign is refused');
select tests.clear_auth();

select tests.authenticate_as(:'manager_a'::uuid);
select is(public.reporting_kpis(:'org_a', null, '2026-10-20', '2026-10-26', '2026-10-13', '2026-10-19') -> 'current' ->> 'total_minor',
  '0', 'a branch-restricted manager sees only their branch and unassigned rows');
select is(public.reporting_kpis(:'org_a', null, '2026-10-20', '2026-10-26', '2026-10-13', '2026-10-19') -> 'current' -> 'costs',
  'null'::jsonb, 'and no organization-level costs');
select throws_like(format('select public.reporting_kpis(%L, %L, %s)', :'org_a', :'branch_a2', :'kpi_args'), 'FORBIDDEN%',
  'and cannot filter on another branch');
select is((select count(*) from public.rm_daily_sales where organization_id = :'org_a' and branch_id = :'branch_a2'), 0::bigint,
  'RLS hides the other branch''s rows too');
select tests.clear_auth();

select tests.authenticate_as(:'cashier_a'::uuid);
select throws_like(format('select public.reporting_kpis(%L, null, %s)', :'org_a', :'kpi_args'), 'FORBIDDEN%', 'members without report.view are refused');
select is((select count(*) from public.rm_daily_sales), 0::bigint, 'and read no read models');
select tests.clear_auth();

select tests.authenticate_as(:'admin_user'::uuid);
select is((public.reporting_platform_analytics('2026-10-20', '2026-10-26') ->> 'active_organizations')::integer, 2,
  'admins see distinct active organizations');
select is(public.reporting_platform_analytics('2026-10-20', '2026-10-26') ->> 'current_mrr_minor', '299900', 'and current MRR');
select throws_like('select public.reporting_platform_analytics(''2025-01-01'', ''2026-10-26'')', 'REPORTING_RANGE_INVALID%',
  'platform ranges are bounded');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Dashboard search: organization, per-kind permissions (customers and products tables exist)
-- -----------------------------------------------------------------------------
insert into public.customers (organization_id, display_name, phone) values (:'org_a', 'Rahul Sharma', '+919876543210');
insert into public.customers (organization_id, display_name, phone) values (:'org_b', 'Rahul Verma', '+919876543211');
insert into public.products (organization_id, name, slug) values (:'org_a', 'Masala chai', 'masala-chai');
select tests.authenticate_as(:'owner_a'::uuid);
select is(jsonb_array_length(public.reporting_search(:'org_a', 'rahul')), 1, 'search finds only the organization''s records');
select is(public.reporting_search(:'org_a', 'rahul') -> 0 ->> 'title', 'Rahul Sharma', 'by name');
select is(public.reporting_search(:'org_a', 'masla chai') -> 0 ->> 'kind', 'product', 'with typo tolerance');
select is(jsonb_array_length(public.reporting_search(:'org_a', 'rahul', array['product'])), 0, 'and only the kinds asked for');
select throws_like(format('select public.reporting_search(%L, ''rahul'')', :'org_b'), 'FORBIDDEN%', 'search in another organization is refused');
select throws_like(format('select public.reporting_search(%L, ''r'')', :'org_a'), 'REPORTING_SEARCH_QUERY_INVALID%', 'a one-letter query is refused');
select tests.clear_auth();
select tests.authenticate_as(:'stock_a'::uuid);
select is(jsonb_array_length(public.reporting_search(:'org_a', 'rahul')), 0, 'kinds without view permission are left out');
select is(public.reporting_search(:'org_a', 'masala') -> 0 ->> 'kind', 'product', 'while permitted kinds are searched');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Tenant isolation: read models (owner A never reads, inserts or updates B's rows)
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select ok((select count(*) from public.rm_daily_sales where organization_id = :'org_a') > 0, 'A reads its own daily sales');
select ok((select count(*) from public.rm_campaign_funnel where organization_id = :'org_a') > 0, 'A reads its own campaign funnel');
select is((select count(*) from public.rm_daily_sales where organization_id = :'org_b'), 0::bigint, 'A cannot read B daily sales');
select is((select count(*) from public.rm_product_sales where organization_id = :'org_b'), 0::bigint, 'A cannot read B product sales');
select is((select count(*) from public.rm_customer_sales where organization_id = :'org_b'), 0::bigint, 'A cannot read B customer sales');
select is((select count(*) from public.rm_daily_expenses where organization_id = :'org_b'), 0::bigint, 'A cannot read B costs');
select is((select count(*) from public.rm_receivables where organization_id = :'org_b'), 0::bigint, 'A cannot read B ageing');
select is((select count(*) from public.rm_orders where organization_id = :'org_b'), 0::bigint, 'A cannot read B orders');
select is((select count(*) from public.rm_low_stock where organization_id = :'org_b'), 0::bigint, 'A cannot read B low stock');
select is((select count(*) from public.rm_campaign_funnel where organization_id = :'org_b'), 0::bigint, 'A cannot read B campaign funnel');
select is((select count(*) from public.rm_claims where organization_id = :'org_b'), 0::bigint, 'A cannot read B claims');
select is((select count(*) from public.rm_draws where organization_id = :'org_b'), 0::bigint, 'A cannot read B draws');

select throws_ok(format('insert into public.rm_daily_sales (organization_id, day, currency) values (%L, current_date, ''INR'')', :'org_b'),
  '42501', null, 'A cannot insert B daily sales');
select throws_ok(format('insert into public.rm_product_sales (organization_id, day, product_id, currency) values (%L, current_date, %L, ''INR'')', :'org_b', :'p1'),
  '42501', null, 'A cannot insert B product sales');
select throws_ok(format('insert into public.rm_customer_sales (organization_id, day, customer_id, currency) values (%L, current_date, %L, ''INR'')', :'org_b', :'c1'),
  '42501', null, 'A cannot insert B customer sales');
select throws_ok(format('insert into public.rm_daily_expenses (organization_id, day, currency) values (%L, current_date, ''INR'')', :'org_b'),
  '42501', null, 'A cannot insert B costs');
select throws_ok(format('insert into public.rm_receivables (organization_id, kind, snapshot_date, currency) values (%L, ''receivable'', current_date, ''INR'')', :'org_b'),
  '42501', null, 'A cannot insert B ageing');
select throws_ok(format('insert into public.rm_orders (order_id, organization_id) values (gen_random_uuid(), %L)', :'org_b'),
  '42501', null, 'A cannot insert B orders');
select throws_ok(format('insert into public.rm_low_stock (organization_id, location_id, product_id, on_hand_scaled, reorder_scaled, alerted_at) values (%L, %L, %L, 0, 1, now())', :'org_b', :'branch_b', :'p1'),
  '42501', null, 'A cannot insert B low stock');
select throws_ok(format('insert into public.rm_campaign_funnel (campaign_id, organization_id) values (gen_random_uuid(), %L)', :'org_b'),
  '42501', null, 'A cannot insert B campaign funnel');
select throws_ok(format('insert into public.rm_claims (claim_id, organization_id) values (gen_random_uuid(), %L)', :'org_b'),
  '42501', null, 'A cannot insert B claims');
select throws_ok(format('insert into public.rm_draws (draw_id, organization_id) values (gen_random_uuid(), %L)', :'org_b'),
  '42501', null, 'A cannot insert B draws');

select throws_ok(format('update public.rm_daily_sales set total_minor = 0 where organization_id = %L', :'org_b'), '42501', null, 'A cannot update B daily sales');
select throws_ok(format('update public.rm_product_sales set revenue_minor = 0 where organization_id = %L', :'org_b'), '42501', null, 'A cannot update B product sales');
select throws_ok(format('update public.rm_customer_sales set revenue_minor = 0 where organization_id = %L', :'org_b'), '42501', null, 'A cannot update B customer sales');
select throws_ok(format('update public.rm_daily_expenses set expenses_minor = 0 where organization_id = %L', :'org_b'), '42501', null, 'A cannot update B costs');
select throws_ok(format('update public.rm_receivables set total_minor = 0 where organization_id = %L', :'org_b'), '42501', null, 'A cannot update B ageing');
select throws_ok(format('update public.rm_orders set status = ''cancelled'' where organization_id = %L', :'org_b'), '42501', null, 'A cannot update B orders');
select throws_ok(format('update public.rm_low_stock set on_hand_scaled = 99 where organization_id = %L', :'org_b'), '42501', null, 'A cannot update B low stock');
select throws_ok(format('update public.rm_campaign_funnel set redeemed = 0 where organization_id = %L', :'org_b'), '42501', null, 'A cannot update B campaign funnel');
select throws_ok(format('update public.rm_claims set status = ''approved'' where organization_id = %L', :'org_b'), '42501', null, 'A cannot update B claims');
select throws_ok(format('update public.rm_draws set winners = 9 where organization_id = %L', :'org_b'), '42501', null, 'A cannot update B draws');

-- Facts and ledgers: no privilege for members, not even on their own organization's rows.
select throws_ok('select count(*) from public.reporting_applied_events', '42501', null, 'members cannot read the dedupe ledger');
select throws_ok('select count(*) from public.rm_invoice_facts', '42501', null, 'members cannot read invoice facts');
select throws_ok('select count(*) from public.rm_sales_adjustments', '42501', null, 'members cannot read sales adjustments');
select throws_ok('select count(*) from public.rm_bill_facts', '42501', null, 'members cannot read bill facts');
select throws_ok('select count(*) from public.rm_stock_deltas', '42501', null, 'members cannot read stock deltas');
select throws_ok('select count(*) from public.rm_campaign_invoices', '42501', null, 'members cannot read campaign invoice links');
select throws_ok('select count(*) from public.rm_participants', '42501', null, 'members cannot read participants');
select throws_ok('select count(*) from public.rm_customers', '42501', null, 'members cannot read customer first-seen dates');
select throws_ok('insert into public.reporting_applied_events (event_id, aggregate) values (gen_random_uuid(), ''invoice'')', '42501', null,
  'members cannot pre-claim events');
select throws_ok(format('insert into public.rm_invoice_facts (invoice_id, organization_id) values (gen_random_uuid(), %L)', :'org_a'), '42501', null,
  'members cannot insert invoice facts');
select throws_ok(format('insert into public.rm_sales_adjustments (event_id, organization_id, kind, day, currency, amount_minor, branch_resolved) values (gen_random_uuid(), %L, ''refund'', current_date, ''INR'', 1, true)', :'org_a'),
  '42501', null, 'members cannot insert sales adjustments');
select throws_ok(format('insert into public.rm_bill_facts (bill_id, organization_id) values (gen_random_uuid(), %L)', :'org_a'), '42501', null,
  'members cannot insert bill facts');
select throws_ok(format('insert into public.rm_stock_deltas (event_id, line_no, organization_id, location_id, product_id, delta_scaled, unit, occurred_at) values (gen_random_uuid(), 1, %L, %L, %L, 1, ''pcs'', now())', :'org_a', :'branch_a', :'p1'),
  '42501', null, 'members cannot insert stock deltas');
select throws_ok(format('insert into public.rm_campaign_invoices (campaign_id, invoice_id, organization_id) values (%L, gen_random_uuid(), %L)', :'k1', :'org_a'),
  '42501', null, 'members cannot insert campaign invoice links');
select throws_ok(format('insert into public.rm_participants (scope, scope_id, customer_id, organization_id) values (''campaign'', %L, gen_random_uuid(), %L)', :'k1', :'org_a'),
  '42501', null, 'members cannot insert participants');
select throws_ok(format('insert into public.rm_customers (organization_id, customer_id, first_seen_at, created_day) values (%L, gen_random_uuid(), now(), current_date)', :'org_a'),
  '42501', null, 'members cannot insert customer first-seen dates');

-- Platform tables: platform admins only.
select is((select count(*) from public.rm_platform_daily), 0::bigint, 'members cannot read platform analytics');
select is((select count(*) from public.rm_platform_org_days), 0::bigint, 'members cannot read platform activity');
select is((select count(*) from public.rm_subscriptions), 0::bigint, 'members cannot read subscriptions MRR');
select throws_ok('select count(*) from public.mv_kpi_monthly', '42501', null, 'members cannot read the monthly view directly');
select tests.clear_auth();
select tests.authenticate_as(:'admin_user'::uuid);
select ok((select count(*) from public.rm_platform_daily) > 0, 'platform admins read platform analytics');
select ok((select count(*) from public.rm_platform_org_days) > 0, 'platform admins read platform activity');
select ok((select count(*) from public.rm_subscriptions) = 2, 'platform admins read every organization''s subscription');
select throws_ok('insert into public.rm_platform_daily (day) values (current_date + 1)', '42501', null, 'not even admins write platform analytics');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Layouts, saved filters, schedules and exports (members write under RLS)
-- -----------------------------------------------------------------------------
\set layout '[{"widgetId":"kpi_cards","x":0,"y":0,"w":12,"h":2}]'
insert into public.dashboard_layouts (user_id, organization_id, layout) values (:'owner_b', :'org_b', :'layout');
insert into public.saved_report_filters (organization_id, user_id, report_id, name) values (:'org_b', :'owner_b', 'sales.daily-summary', 'B filter');
insert into public.report_schedules (organization_id, report_id, name, format, cadence, hour, recipients, next_run_at, created_by)
values (:'org_b', 'sales.daily-summary', 'B daily', 'csv', 'daily', 8, array['b@example.com'], '2026-10-27T02:30:00Z', :'owner_b')
returning id as schedule_b \gset
insert into public.report_exports (organization_id, report_id, format, requested_by) values (:'org_b', 'sales.daily-summary', 'csv', :'owner_b')
returning id as export_b \gset

select tests.authenticate_as(:'owner_a'::uuid);
select lives_ok(format('insert into public.dashboard_layouts (user_id, organization_id, layout) values (%L, %L, %L)', :'owner_a', :'org_a', :'layout'),
  'A saves its own layout');
select throws_ok(format('insert into public.dashboard_layouts (user_id, organization_id, layout) values (%L, %L, %L)', :'owner_a', :'org_b', :'layout'),
  '42501', null, 'A cannot save a layout in B');
select is((select count(*) from public.dashboard_layouts where organization_id = :'org_b'), 0::bigint, 'A cannot read B layouts');
update public.dashboard_layouts set layout = :'layout' where organization_id = :'org_b';
select lives_ok(format('insert into public.saved_report_filters (organization_id, user_id, report_id, name) values (%L, %L, ''sales.daily-summary'', ''Mine'')', :'org_a', :'owner_a'),
  'A saves its own filter');
select throws_ok(format('insert into public.saved_report_filters (organization_id, user_id, report_id, name) values (%L, %L, ''sales.daily-summary'', ''x'')', :'org_b', :'owner_a'),
  '42501', null, 'A cannot save a filter in B');
select throws_ok(format('insert into public.saved_report_filters (organization_id, user_id, report_id, name) values (%L, %L, ''sales.daily-summary'', ''Mine'')', :'org_a', :'owner_a'),
  '23505', null, 'filter names are unique per user and report');
select is((select count(*) from public.saved_report_filters where organization_id = :'org_b'), 0::bigint, 'A cannot read B filters');
select lives_ok(format('insert into public.report_schedules (organization_id, report_id, name, format, cadence, hour, recipients, next_run_at, created_by) values (%L, ''sales.daily-summary'', ''Daily'', ''csv'', ''daily'', 8, array[''ca@example.com''], ''2026-10-26T02:30:00Z'', %L)', :'org_a', :'owner_a'),
  'A schedules a report');
select throws_ok(format('insert into public.report_schedules (organization_id, report_id, name, format, cadence, hour, recipients, next_run_at, created_by) values (%L, ''sales.daily-summary'', ''x'', ''csv'', ''weekly'', 8, array[''ca@example.com''], now(), %L)', :'org_a', :'owner_a'),
  '23514', null, 'a weekly schedule needs its weekday');
select is((select count(*) from public.report_schedules where organization_id = :'org_b'), 0::bigint, 'A cannot read B schedules');
update public.report_schedules set is_active = false where organization_id = :'org_b';
select lives_ok(format('insert into public.report_exports (organization_id, report_id, format, requested_by) values (%L, ''sales.daily-summary'', ''csv'', %L)', :'org_a', :'owner_a'),
  'A requests an export');
select throws_ok(format('insert into public.report_exports (organization_id, report_id, format, requested_by) values (%L, ''sales.daily-summary'', ''csv'', %L)', :'org_a', :'viewer_a'),
  '42501', null, 'an export is requested in one''s own name');
select is((select count(*) from public.report_exports where organization_id = :'org_b'), 0::bigint, 'A cannot read B exports');
update public.report_exports set status = 'failed' where organization_id = :'org_b';
select tests.clear_auth();
select is((select layout from public.dashboard_layouts where organization_id = :'org_b'), :'layout'::jsonb, 'cross-tenant layout update is a no-op');
select is((select is_active from public.report_schedules where id = :'schedule_b'), true, 'cross-tenant schedule update is a no-op');
select is((select status from public.report_exports where id = :'export_b'), 'pending', 'cross-tenant export update is a no-op');

select tests.authenticate_as(:'viewer_a'::uuid);
select is((select count(*) from public.dashboard_layouts), 0::bigint, 'a layout belongs to its owner only');
select is((select count(*) from public.saved_report_filters), 0::bigint, 'a filter belongs to its owner only');
select is((select count(*) from public.report_schedules), 0::bigint, 'schedules need report.export');
select is((select count(*) from public.report_exports), 0::bigint, 'exports need report.export');
select throws_ok(format('insert into public.report_schedules (organization_id, report_id, name, format, cadence, hour, recipients, next_run_at, created_by) values (%L, ''sales.daily-summary'', ''x'', ''csv'', ''daily'', 8, array[''v@example.com''], now(), %L)', :'org_a', :'viewer_a'),
  '42501', null, 'a viewer cannot schedule reports');
select tests.clear_auth();

select tests.authenticate_as(:'cashier_a'::uuid);
select throws_ok(format('insert into public.saved_report_filters (organization_id, user_id, report_id, name) values (%L, %L, ''sales.daily-summary'', ''c'')', :'org_a', :'cashier_a'),
  '42501', null, 'members without report.view cannot save filters');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- The scheduled_reports job leases due schedules once
-- -----------------------------------------------------------------------------
select is((select count(*) from public.reporting_claim_due_schedules('2026-10-26T06:30:00Z', 10)), 1::bigint, 'the job leases the due schedule');
select is((select count(*) from public.reporting_claim_due_schedules('2026-10-26T06:31:00Z', 10)), 0::bigint, 'a leased schedule is not handed out twice');
select is((select count(*) from public.reporting_claim_due_schedules('2026-10-27T02:45:00Z', 10)), 2::bigint,
  'expired leases and newly due schedules are claimable again');

select * from finish();
rollback;
