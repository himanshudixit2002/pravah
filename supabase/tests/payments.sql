-- pgTAP: payments module. Tenant isolation for every table (reads and refused writes), anonymous
-- access, customer and role visibility, every SQL function's happy path, permission failure and
-- invariants (idempotent orders, provider event uniqueness, duplicate and out-of-order webhooks,
-- refund caps, transfers, autopay, reconciliation), the SQL twin of the state machine, and grants.
begin;
select plan(154);

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------
select has_table('public', t, t || ' exists')
  from unnest(array['payments', 'payment_refunds', 'payment_events', 'payment_links', 'gateway_accounts',
                    'payment_transfers', 'gateway_subscriptions', 'settlements', 'reconciliation_runs',
                    'reconciliation_mismatches']) as t;
select has_function('public', f, f || ' exists')
  from unnest(array['payments_create_order', 'payments_apply_webhook', 'payments_record_refund',
                    'payments_settle_refund', 'payments_create_link', 'payments_reconciliation_ledger']) as f;

-- -----------------------------------------------------------------------------
-- Fixtures (superuser)
-- -----------------------------------------------------------------------------
select tests.two_tenants('pay') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.create_org(:'owner_a'::uuid, 'pay-c') as org_c \gset
select tests.create_user('pay-cashier-a@example.com') as cashier_a \gset
select tests.add_member(:'org_a'::uuid, :'cashier_a'::uuid, 'cashier');
select tests.create_user('pay-viewer-a@example.com') as viewer_a \gset
select tests.add_member(:'org_a'::uuid, :'viewer_a'::uuid, 'viewer');
select tests.create_user('pay-marketing-a@example.com') as marketer_a \gset
select tests.add_member(:'org_a'::uuid, :'marketer_a'::uuid, 'marketing');
select tests.create_user('pay-shopper@example.com') as shopper \gset
select tests.create_user('pay-stranger@example.com') as stranger \gset
select tests.create_user('pay-admin@example.com') as admin \gset
insert into public.platform_admins (user_id) values (:'admin'::uuid);

insert into public.customers (organization_id, display_name, user_id, linked_at)
values (:'org_a'::uuid, 'Ravi', :'shopper'::uuid, now()) returning id as cust_a \gset
insert into public.customers (organization_id, display_name) values (:'org_a'::uuid, 'Meera') returning id as cust_a2 \gset
insert into public.customers (organization_id, display_name) values (:'org_b'::uuid, 'Bina') returning id as cust_b \gset

insert into public.gateway_accounts (organization_id, provider, mode, status, linked_account_id, activated_at, bank_details_masked)
values (:'org_a'::uuid, 'mock', 'route', 'active', 'acc_mock_a', now(), '{"ifsc":"HDFC0001234","accountLast4":"9012","beneficiaryName":"Pay A"}'),
       (:'org_b'::uuid, 'mock', 'route', 'active', 'acc_mock_b', now(), null);

insert into public.payments (organization_id, flow, reference_type, reference_id, customer_id, provider, collection_mode,
                             gateway_order_id, gateway_payment_id, status, amount_minor, idempotency_key, captured_at, method)
values (:'org_a'::uuid, 'business_collection', 'invoice', gen_random_uuid(), :'cust_a'::uuid, 'mock', 'route',
        'order_a1', 'pay_a1', 'captured', 118000, 'fixture-a-captured', now(), 'upi') returning id as pay_a \gset
insert into public.payments (organization_id, flow, reference_type, reference_id, customer_id, provider, collection_mode,
                             gateway_order_id, amount_minor, idempotency_key)
values (:'org_a'::uuid, 'business_collection', 'invoice', gen_random_uuid(), :'cust_a2'::uuid, 'mock', 'route',
        'order_a2', 50000, 'fixture-a-open') returning id as pay_a_open \gset
insert into public.payments (organization_id, flow, reference_type, reference_id, provider, amount_minor, idempotency_key)
values (:'org_a'::uuid, 'platform_billing', 'invoice', gen_random_uuid(), 'mock', 117882, 'fixture-a-billing') returning id as pay_a_billing \gset
insert into public.payments (organization_id, flow, reference_type, reference_id, provider, collection_mode, gateway_order_id,
                             amount_minor, idempotency_key)
values (:'org_a'::uuid, 'business_collection', 'order', gen_random_uuid(), 'mock', 'route', 'order_a3', 20000, 'fixture-a-early')
returning id as pay_early \gset
insert into public.payments (organization_id, flow, reference_type, reference_id, provider, collection_mode, gateway_order_id,
                             amount_minor, idempotency_key)
values (:'org_a'::uuid, 'business_collection', 'order', gen_random_uuid(), 'mock', 'route', 'order_a4', 30000, 'fixture-a-mismatch')
returning id as pay_mismatch \gset
insert into public.payments (organization_id, flow, reference_type, reference_id, customer_id, provider, collection_mode,
                             gateway_order_id, gateway_payment_id, status, amount_minor, refunded_minor, idempotency_key, captured_at, method)
values (:'org_b'::uuid, 'business_collection', 'invoice', gen_random_uuid(), :'cust_b'::uuid, 'mock', 'route',
        'order_b1', 'pay_b1', 'captured', 120000, 1000, 'fixture-b-captured', now(), 'card') returning id as pay_b \gset
insert into public.payments (organization_id, flow, reference_type, reference_id, provider, collection_mode, amount_minor, idempotency_key)
values (:'org_b'::uuid, 'business_collection', 'invoice', gen_random_uuid(), 'mock', 'route', 25000, 'fixture-b-link') returning id as pay_b_link \gset

insert into public.payment_refunds (payment_id, organization_id, provider, gateway_refund_id, amount_minor, status, reason, processed_at)
values (:'pay_b'::uuid, :'org_b'::uuid, 'mock', 'rfnd_b1', 1000, 'processed', 'fixture', now()) returning id as refund_b \gset
insert into public.payment_events (provider, provider_event_id, event_type, payload, signature_valid, status, organization_id, payment_id)
values ('mock', 'evt_fixture_b', 'payment.captured', '{}', true, 'processed', :'org_b'::uuid, :'pay_b'::uuid) returning id as event_b \gset
insert into public.payment_links (organization_id, invoice_id, payment_id, provider, gateway_link_id, short_url, amount_minor)
values (:'org_a'::uuid, gen_random_uuid(), :'pay_a_open'::uuid, 'mock', 'plink_a', 'https://pay.mock/plink_a', 50000) returning id as link_a \gset
insert into public.payment_links (organization_id, invoice_id, payment_id, provider, gateway_link_id, short_url, amount_minor)
values (:'org_b'::uuid, gen_random_uuid(), :'pay_b_link'::uuid, 'mock', 'plink_b', 'https://pay.mock/plink_b', 25000) returning id as link_b \gset
insert into public.payment_transfers (organization_id, payment_id, provider, linked_account_id, amount_minor, platform_fee_minor)
values (:'org_b'::uuid, :'pay_b'::uuid, 'mock', 'acc_mock_b', 117000, 2000) returning id as transfer_b \gset
insert into public.subscriptions (organization_id, plan_code, status, billing_cycle, current_period_start, current_period_end)
values (:'org_a'::uuid, 'growth', 'active', 'month', now(), now() + interval '30 days') returning id as sub_a \gset
insert into public.subscriptions (organization_id, plan_code, status, billing_cycle, current_period_start, current_period_end)
values (:'org_b'::uuid, 'growth', 'active', 'month', now(), now() + interval '30 days') returning id as sub_b \gset
insert into public.gateway_subscriptions (organization_id, billing_subscription_id, provider, gateway_subscription_id, gateway_plan_id, amount_minor, status)
values (:'org_b'::uuid, :'sub_b'::uuid, 'mock', 'sub_mock_b', 'plan_growth', 117882, 'active') returning id as gsub_b \gset
insert into public.settlements (organization_id, provider, provider_settlement_id, amount_minor, status, settled_at)
values (:'org_b'::uuid, 'mock', 'setl_b', 100000, 'processed', now()), (null, 'mock', 'setl_platform', 500000, 'processed', now());
insert into public.reconciliation_runs (run_date, provider, status, started_at)
values (current_date - 1, 'mock', 'completed', now()) returning id as run_1 \gset
insert into public.reconciliation_mismatches (run_id, organization_id, kind, payment_id)
values (:'run_1'::uuid, :'org_b'::uuid, 'missing_in_gateway', :'pay_b'::uuid);
insert into public.billing_invoices (organization_id, subscription_id, number, period_start, period_end, amount_minor, tax_minor, total_minor, status, due_at)
values (:'org_a'::uuid, :'sub_a'::uuid, 'PRV/2026-27/9001', now(), now() + interval '30 days', 99900, 17982, 117882, 'due', now() + interval '7 days')
returning id as billing_invoice_a \gset

-- -----------------------------------------------------------------------------
-- Tenant isolation: owner A never reads B's rows in any table ...
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.payments where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B payments');
select is((select count(*) from public.payment_refunds where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B refunds');
select is((select count(*) from public.payment_events), 0::bigint, 'members read no webhook events (platform admins only)');
select is((select count(*) from public.payment_links where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B payment links');
select is((select count(*) from public.gateway_accounts where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B collection account');
select is((select count(*) from public.payment_transfers where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B transfers');
select is((select count(*) from public.gateway_subscriptions where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B autopay');
select is((select count(*) from public.settlements), 0::bigint, 'A reads neither B settlements nor the platform account');
select is((select count(*) from public.reconciliation_runs), 0::bigint, 'members read no reconciliation runs');
select is((select count(*) from public.reconciliation_mismatches), 0::bigint, 'members read no reconciliation mismatches');
select is((select count(*) from public.payments where organization_id = :'org_a'::uuid), 5::bigint, 'the owner reads every payment of A (both flows)');
select is((select count(*) from public.gateway_accounts), 1::bigint, 'the owner reads the own collection account');

-- ... and can write none of them directly, not even for its own organization (functions only).
select throws_ok(format($$ insert into public.payments (organization_id, flow, reference_type, reference_id, provider, collection_mode, amount_minor, idempotency_key) values (%L, 'business_collection', 'order', gen_random_uuid(), 'mock', 'route', 100, 'direct-insert-1') $$, :'org_b'), '42501', null, 'A cannot insert payments for B');
select throws_ok(format($$ insert into public.payments (organization_id, flow, reference_type, reference_id, provider, collection_mode, amount_minor, idempotency_key) values (%L, 'business_collection', 'order', gen_random_uuid(), 'mock', 'route', 100, 'direct-insert-2') $$, :'org_a'), '42501', null, 'members cannot insert payments directly, even for their own organization');
select throws_ok(format($$ insert into public.payment_refunds (payment_id, organization_id, provider, amount_minor, reason) values (%L, %L, 'mock', 1, 'x') $$, :'pay_b', :'org_b'), '42501', null, 'A cannot insert refunds for B');
select throws_ok($$ insert into public.payment_events (provider, provider_event_id, event_type, payload, signature_valid, status) values ('mock', 'evt_direct', 'x', '{}', true, 'processed') $$, '42501', null, 'members cannot insert webhook events');
select throws_ok(format($$ insert into public.payment_links (organization_id, invoice_id, payment_id, provider, gateway_link_id, short_url, amount_minor) values (%L, gen_random_uuid(), %L, 'mock', 'plink_x', 'https://x', 1) $$, :'org_b', :'pay_b'), '42501', null, 'A cannot insert links for B');
select throws_ok(format($$ insert into public.gateway_accounts (organization_id, provider, status) values (%L, 'mock', 'pending') $$, :'org_c'), '42501', null, 'members cannot write collection accounts directly');
select throws_ok(format($$ insert into public.payment_transfers (organization_id, payment_id, provider, linked_account_id, amount_minor) values (%L, %L, 'mock', 'acc_x', 1) $$, :'org_b', :'pay_b'), '42501', null, 'A cannot insert transfers for B');
select throws_ok(format($$ insert into public.gateway_subscriptions (organization_id, billing_subscription_id, provider, gateway_subscription_id, gateway_plan_id, amount_minor, status) values (%L, %L, 'mock', 'sub_x', 'plan_x', 1, 'active') $$, :'org_b', :'sub_b'), '42501', null, 'A cannot insert autopay for B');
select throws_ok(format($$ insert into public.settlements (organization_id, provider, provider_settlement_id, amount_minor, status, settled_at) values (%L, 'mock', 'setl_x', 1, 'processed', now()) $$, :'org_b'), '42501', null, 'A cannot insert settlements for B');
select throws_ok($$ insert into public.reconciliation_runs (run_date, provider, status, started_at) values (current_date, 'mock', 'completed', now()) $$, '42501', null, 'members cannot insert reconciliation runs');
select throws_ok(format($$ insert into public.reconciliation_mismatches (run_id, kind, gateway_payment_id) values (%L, 'missing_in_ledger', 'pay_x') $$, :'run_1'), '42501', null, 'members cannot insert reconciliation mismatches');
select throws_ok(format($$ update public.payments set status = 'refunded' where id = %L $$, :'pay_b'), '42501', null, 'A cannot update B payments');
select throws_ok(format($$ update public.payments set amount_minor = 1 where id = %L $$, :'pay_a'), '42501', null, 'members cannot update their own payments directly');
select throws_ok(format($$ update public.gateway_accounts set status = 'active' where organization_id = %L $$, :'org_a'), '42501', null, 'members cannot activate their own collection account directly');
select throws_ok(format($$ update public.payment_links set status = 'paid' where id = %L $$, :'link_b'), '42501', null, 'A cannot update B links');
select throws_ok(format($$ delete from public.payment_refunds where id = %L $$, :'refund_b'), '42501', null, 'refunds are never deleted by clients');
select tests.clear_auth();

-- Anonymous callers hold no privilege on any payments table or function.
select tests.authenticate_as_anon();
select throws_ok($$ select count(*) from public.payments $$, '42501', null, 'anon cannot read payments');
select throws_ok($$ select count(*) from public.payment_links $$, '42501', null, 'anon cannot read payment links');
select throws_ok(format($$ select public.payments_get(%L) $$, :'pay_a'), '42501', null, 'anon cannot call payments_get');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Who sees what: the paying customer, cashier/viewer/marketing roles, platform admins
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'shopper'::uuid);
select is((select count(*) from public.payments), 1::bigint, 'the customer reads only the payments of their linked record');
select is(jsonb_array_length(public.payments_my_payments()), 1, 'payments_my_payments lists exactly that payment');
select is(public.payments_get(:'pay_b'::uuid), null, 'payments_get hides another tenant payment from the customer');
select is((select count(*) from public.payment_links), 0::bigint, 'and links of payments that are not theirs');
select tests.clear_auth();
select tests.authenticate_as(:'stranger'::uuid);
select is((select count(*) from public.payments), 0::bigint, 'an unlinked user reads no payments');
select tests.clear_auth();

select tests.authenticate_as(:'cashier_a'::uuid);
select is((select count(*) from public.payments where flow = 'business_collection'), 4::bigint, 'a cashier (payment.record) reads business collections');
select is((select count(*) from public.payments where flow = 'platform_billing'), 0::bigint, 'but not platform billing (billing.manage)');
select tests.clear_auth();
select tests.authenticate_as(:'viewer_a'::uuid);
select is((select count(*) from public.payments), 4::bigint, 'a viewer (invoice.view) reads business collections only');
select tests.clear_auth();
select tests.authenticate_as(:'marketer_a'::uuid);
select is((select count(*) from public.payments), 0::bigint, 'marketing (no payment permission) reads nothing');
select tests.clear_auth();
select tests.authenticate_as(:'admin'::uuid);
select is((select count(*) from public.payment_events where id = :'event_b'::uuid), 1::bigint, 'platform admins read webhook events');
select is((select count(*) from public.reconciliation_mismatches), 1::bigint, 'and reconciliation mismatches');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- payments_create_order: idempotent, permission-checked, re-checks platform invoices
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'cashier_a'::uuid);
select public.payments_create_order(gen_random_uuid(), :'org_a'::uuid, 'business_collection', 'order', gen_random_uuid(), null, 'mock', 'route', 'order_pg_1', 45000, 'INR', 'pgtap-order-0001') as created1 \gset
select is((:'created1'::jsonb ->> 'created')::boolean, true, 'a cashier creates an order');
select is(:'created1'::jsonb -> 'payment' ->> 'status', 'created', 'the payment starts created');
select public.payments_create_order(gen_random_uuid(), :'org_a'::uuid, 'business_collection', 'order', gen_random_uuid(), null, 'mock', 'route', 'order_pg_2', 45000, 'INR', 'pgtap-order-0001') as created2 \gset
select is((:'created2'::jsonb ->> 'created')::boolean, false, 'a repeated idempotency key creates nothing');
select is(:'created2'::jsonb -> 'payment' ->> 'id', :'created1'::jsonb -> 'payment' ->> 'id', 'and returns the first payment');
select is(public.payments_get_by_key(:'org_a'::uuid, 'pgtap-order-0001') ->> 'id', :'created1'::jsonb -> 'payment' ->> 'id', 'payments_get_by_key finds it');
select ok(jsonb_array_length(public.payments_list(:'org_a'::uuid)) >= 5, 'payments_list returns the organization payments under RLS');
select throws_like(format($$ select public.payments_create_order(gen_random_uuid(), %L, 'business_collection', 'order', gen_random_uuid(), null, 'mock', 'route', 'o', 100, 'INR', 'pgtap-order-0002') $$, :'org_b'), 'FORBIDDEN%', 'a cashier of A cannot create orders for B');
select throws_like(format($$ select public.payments_create_order(gen_random_uuid(), %L, 'platform_billing', 'invoice', %L, null, 'mock', null, 'o', 117882, 'INR', 'pgtap-billing-0001') $$, :'org_a', :'billing_invoice_a'), 'FORBIDDEN%', 'platform billing needs billing.manage');
select tests.clear_auth();
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like(format($$ select public.payments_create_order(gen_random_uuid(), %L, 'business_collection', 'order', gen_random_uuid(), null, 'mock', 'route', 'o', 100, 'INR', 'pgtap-order-0003') $$, :'org_a'), 'FORBIDDEN%', 'a viewer cannot create orders');
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select throws_like(format($$ select public.payments_create_order(gen_random_uuid(), %L, 'business_collection', 'order', gen_random_uuid(), null, 'mock', 'route', 'o', 100, 'INR', 'pgtap-order-0004') $$, :'org_c'), 'PAYMENTS_COLLECTIONS_NOT_ACTIVE%', 'business collections need an active collection account');
select is((public.payments_create_order(gen_random_uuid(), :'org_a'::uuid, 'platform_billing', 'invoice', :'billing_invoice_a'::uuid, null, 'mock', null, 'order_pg_bill', 117882, 'INR', 'pgtap-billing-0002') ->> 'created')::boolean, true, 'a billing manager pays a due platform invoice for its total');
select throws_like(format($$ select public.payments_create_order(gen_random_uuid(), %L, 'platform_billing', 'invoice', %L, null, 'mock', null, 'o', 100, 'INR', 'pgtap-billing-0003') $$, :'org_a', :'billing_invoice_a'), 'PAYMENTS_REFERENCE_NOT_PAYABLE%', 'a platform invoice is never paid for another amount');
select tests.clear_auth();
select throws_ok(format($$ select public.payments_create_order(gen_random_uuid(), %L, 'business_collection', 'subscription', gen_random_uuid(), null, 'mock', 'route', 'o', 100, 'INR', 'pgtap-bad-0001') $$, :'org_a'), '23514', null, 'a business collection cannot settle a subscription (flow/reference check)');

-- -----------------------------------------------------------------------------
-- payments_apply_webhook (service role)
-- -----------------------------------------------------------------------------
select public.payments_apply_webhook('mock', 'evt_real_1', 'payment.captured', '{"forged":true}', null, false) as rejected \gset
select is(:'rejected'::jsonb ->> 'status', 'rejected', 'a body with a bad signature is rejected');
select is((select count(*) from public.payment_events where provider_event_id = 'evt_real_1' and not signature_valid and status = 'rejected'), 1::bigint, 'and stored for the audit trail');
select jsonb_build_object('kind', 'payment.captured', 'at', '2026-04-01T09:01:00.000Z', 'notes', '{}'::jsonb,
  'gatewayPaymentId', 'pay_a2', 'gatewayOrderId', 'order_a2', 'amountMinor', '50000', 'currency', 'INR',
  'feeMinor', '1000', 'taxMinor', '180', 'method', 'card') as capture_a2 \gset
select public.payments_apply_webhook('mock', 'evt_real_1', 'payment.captured', '{"genuine":true}', :'capture_a2'::jsonb) as captured \gset
select is(:'captured'::jsonb ->> 'status', 'processed', 'the verified delivery is processed: the forged body never claimed its id');
select is((select status from public.payments where id = :'pay_a_open'::uuid), 'captured', 'the payment is captured');
select is((select count(*) from public.outbox_events where name = 'PaymentCaptured' and payload ->> 'paymentId' = :'pay_a_open'), 1::bigint, 'PaymentCaptured is appended in the same transaction');
select is((select (payload -> 'amount' ->> 'amount') || ' ' || (payload ->> 'method') || ' ' || (payload ->> 'capturedAt') from public.outbox_events where name = 'PaymentCaptured' and payload ->> 'paymentId' = :'pay_a_open'), '50000 card 2026-04-01T09:01:00.000Z', 'with the catalog payload');
select is((select status from public.payment_links where id = :'link_a'::uuid), 'paid', 'capturing a payment marks its open link paid');
select is(public.payments_apply_webhook('mock', 'evt_real_1', 'payment.captured', '{}', :'capture_a2'::jsonb) ->> 'status', 'duplicate', 'a redelivered event is a no-op');
select is((select count(*) from public.outbox_events where name = 'PaymentCaptured' and payload ->> 'paymentId' = :'pay_a_open'), 1::bigint, 'still one PaymentCaptured after the redelivery');
select throws_ok($$ insert into public.payment_events (provider, provider_event_id, event_type, payload, signature_valid, status) values ('mock', 'evt_real_1', 'x', '{}', true, 'processed') $$, '23505', null, 'a verified provider event id is unique');
select lives_ok($$ insert into public.payment_events (provider, provider_event_id, event_type, payload, signature_valid, status) values ('mock', 'evt_real_1', 'x', '{}', false, 'rejected') $$, 'unverified copies never claim the id');

-- out of order: a refund before its capture parks, leaves nothing behind, and applies on retry
select jsonb_build_object('kind', 'refund.processed', 'at', '2026-04-01T10:00:00.000Z',
  'notes', jsonb_build_object('pravah_payment_id', :'pay_early'), 'gatewayRefundId', 'rfnd_early',
  'gatewayPaymentId', 'pay_early_gw', 'amountMinor', '5000', 'currency', 'INR', 'reason', 'damaged') as refund_early \gset
select public.payments_apply_webhook('mock', 'evt_refund_early', 'refund.processed', '{}', :'refund_early'::jsonb) as early \gset
select is(:'early'::jsonb ->> 'status', 'parked', 'a refund before its capture is parked');
select is(:'early'::jsonb ->> 'errorCode', 'PAYMENTS_EVENT_OUT_OF_ORDER', 'with the out-of-order code');
select is((select count(*) from public.payment_refunds where payment_id = :'pay_early'::uuid), 0::bigint, 'a parked event leaves no partial change');
select public.payments_apply_webhook('mock', 'evt_capture_early', 'payment.captured', '{}', jsonb_build_object('kind', 'payment.captured', 'at', '2026-04-01T09:30:00.000Z', 'notes', '{}'::jsonb, 'gatewayPaymentId', 'pay_early_gw', 'gatewayOrderId', 'order_a3', 'amountMinor', '20000', 'currency', 'INR', 'feeMinor', null, 'taxMinor', null, 'method', 'upi'));
select is(public.payments_apply_webhook('mock', 'evt_refund_early', 'refund.processed', '{}', :'refund_early'::jsonb) ->> 'status', 'processed', 'the parked refund applies once the capture is in');
select is((select refunded_minor from public.payments where id = :'pay_early'::uuid), 5000::bigint, 'the refund is recorded');
select is((select (payload ->> 'isPartial')::boolean from public.outbox_events where name = 'PaymentRefunded' and payload ->> 'paymentId' = :'pay_early'), true, 'PaymentRefunded says the refund is partial');
select is((select attempts from public.payment_events where provider_event_id = 'evt_refund_early' and signature_valid), 2, 'the retry counted as a second attempt');

-- refusals park: a capture for another amount, a second capture on a captured order
select is(public.payments_apply_webhook('mock', 'evt_mismatch', 'payment.captured', '{}', jsonb_build_object('kind', 'payment.captured', 'at', '2026-04-01T09:40:00.000Z', 'notes', '{}'::jsonb, 'gatewayPaymentId', 'pay_mismatch_gw', 'gatewayOrderId', 'order_a4', 'amountMinor', '100', 'currency', 'INR', 'method', 'upi')) ->> 'errorCode', 'PAYMENTS_AMOUNT_MISMATCH', 'a capture for another amount is parked');
select is((select status from public.payments where id = :'pay_mismatch'::uuid), 'created', 'and the payment is untouched');
select is(public.payments_apply_webhook('mock', 'evt_double', 'payment.captured', '{}', jsonb_build_object('kind', 'payment.captured', 'at', '2026-04-01T09:41:00.000Z', 'notes', '{}'::jsonb, 'gatewayPaymentId', 'pay_a1_other', 'gatewayOrderId', 'order_a1', 'amountMinor', '118000', 'currency', 'INR', 'method', 'upi')) ->> 'errorCode', 'PAYMENTS_DOUBLE_CAPTURE', 'a second capture on a captured order is parked for review');
select is(public.payments_apply_webhook('mock', 'evt_failed', 'payment.failed', '{}', jsonb_build_object('kind', 'payment.failed', 'at', '2026-04-01T09:42:00.000Z', 'notes', '{}'::jsonb, 'gatewayPaymentId', 'pay_mismatch_fail', 'gatewayOrderId', 'order_a4', 'amountMinor', '30000', 'currency', 'INR', 'reason', 'declined')) ->> 'status', 'processed', 'a failed attempt is processed');
select is((select status || ' ' || failure_reason from public.payments where id = :'pay_mismatch'::uuid), 'failed declined', 'the payment is failed with the reason');
select is((select count(*) from public.outbox_events where name = 'PaymentFailed' and payload ->> 'paymentId' = :'pay_mismatch'), 1::bigint, 'PaymentFailed is appended');

-- links, autopay charges and dunning, Route transfers, ignored events
select is(public.payments_apply_webhook('mock', 'evt_link_b', 'payment_link.paid', '{}', jsonb_build_object('kind', 'payment_link.paid', 'at', '2026-04-01T09:50:00.000Z', 'notes', '{}'::jsonb, 'gatewayLinkId', 'plink_b', 'gatewayPaymentId', 'pay_link_b', 'gatewayOrderId', 'order_link_b', 'amountMinor', '25000', 'currency', 'INR', 'method', 'upi')) ->> 'status', 'processed', 'a paid link is processed');
select is((select l.status || ' ' || p.status from public.payment_links l join public.payments p on p.id = l.payment_id where l.id = :'link_b'::uuid), 'paid captured', 'the link is paid and its payment captured');
select is(public.payments_apply_webhook('mock', 'evt_sub_charge', 'subscription.charged', '{}', jsonb_build_object('kind', 'subscription.charged', 'at', '2026-04-01T09:55:00.000Z', 'notes', '{}'::jsonb, 'gatewaySubscriptionId', 'sub_mock_b', 'gatewayPaymentId', 'pay_sub_b1', 'amountMinor', '117882', 'currency', 'INR', 'method', 'card')) ->> 'status', 'processed', 'an autopay charge is processed');
select is((select payload ->> 'referenceType' from public.outbox_events where name = 'PaymentCaptured' and payload ->> 'providerPaymentId' = 'pay_sub_b1'), 'subscription', 'as a platform-billing PaymentCaptured for the subscription');
select is(public.payments_apply_webhook('mock', 'evt_sub_halt', 'subscription.halted', '{}', jsonb_build_object('kind', 'subscription.updated', 'at', '2026-04-02T09:00:00.000Z', 'notes', '{}'::jsonb, 'gatewaySubscriptionId', 'sub_mock_b', 'status', 'halted', 'reason', 'subscription.halted')) ->> 'status', 'processed', 'a halted mandate is processed');
select is((select count(*) from public.outbox_events where name = 'PaymentFailed' and payload ->> 'organizationId' = :'org_b' and payload ->> 'reason' = 'autopay halted'), 1::bigint, 'and signals dunning with PaymentFailed');
select is(public.payments_apply_webhook('mock', 'evt_transfer_b', 'transfer.processed', '{}', jsonb_build_object('kind', 'transfer.processed', 'at', '2026-04-01T10:05:00.000Z', 'notes', jsonb_build_object('pravah_transfer_id', :'transfer_b'), 'gatewayTransferId', 'trf_b1', 'gatewayPaymentId', 'pay_b1', 'amountMinor', '117000', 'currency', 'INR', 'reason', null)) ->> 'status', 'processed', 'a processed transfer is matched by our id in the notes');
select is((select status || ' ' || gateway_transfer_id from public.payment_transfers where id = :'transfer_b'::uuid), 'processed trf_b1', 'and recorded');
select is(public.payments_apply_webhook('mock', 'evt_order_paid', 'order.paid', '{}', jsonb_build_object('kind', 'ignored', 'at', '2026-04-01T10:06:00.000Z', 'notes', '{}'::jsonb, 'eventType', 'order.paid')) ->> 'status', 'ignored', 'events we do not act on are stored as ignored');
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok($$ select public.payments_apply_webhook('mock', 'evt_member', 'payment.captured', '{}') $$, '42501', null, 'members cannot call the webhook function');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Refunds: reserve under the row lock, settle, cap
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'cashier_a'::uuid);
select public.payments_record_refund(:'pay_a'::uuid, gen_random_uuid(), 18000, 'returned', 'pgtap-refund-0001') as r1 \gset
select is((:'r1'::jsonb ->> 'changed')::boolean, true, 'a cashier reserves a refund');
select is((public.payments_record_refund(:'pay_a'::uuid, gen_random_uuid(), 18000, 'returned', 'pgtap-refund-0001') ->> 'refundId'), :'r1'::jsonb ->> 'refundId', 'a repeated key returns the first refund');
select throws_like(format($$ select public.payments_record_refund(%L, gen_random_uuid(), 100, 'x', 'pgtap-refund-0001') $$, :'pay_a'), 'PAYMENTS_IDEMPOTENCY_KEY_REUSED%', 'the same key for another amount is refused');
select throws_like(format($$ select public.payments_record_refund(%L, gen_random_uuid(), 100001, 'x', 'pgtap-refund-0002') $$, :'pay_a'), 'PAYMENTS_REFUND_EXCEEDS_AMOUNT%', 'never more than what is left');
select throws_like(format($$ select public.payments_record_refund(%L, gen_random_uuid(), 100, 'x', 'pgtap-refund-0003') $$, :'pay_mismatch'), 'PAYMENTS_NOT_REFUNDABLE%', 'only captured payments are refunded');
select public.payments_settle_refund(:'pay_a'::uuid, (:'r1'::jsonb ->> 'refundId')::uuid, 'rfnd_pg_1', 18000, 'processed') as s1 \gset
select is((select refunded_minor from public.payments where id = :'pay_a'::uuid), 18000::bigint, 'a processed refund updates the refunded amount');
select is((public.payments_settle_refund(:'pay_a'::uuid, (:'r1'::jsonb ->> 'refundId')::uuid, 'rfnd_pg_1', 18000, 'processed') ->> 'changed')::boolean, false, 'settling twice is a no-op');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'PaymentRefunded' and payload ->> 'refundId' = :'r1'::jsonb ->> 'refundId'), 1::bigint, 'PaymentRefunded is appended once');
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like(format($$ select public.payments_record_refund(%L, gen_random_uuid(), 100, 'x', 'pgtap-refund-0004') $$, :'pay_a'), 'FORBIDDEN%', 'a viewer cannot refund');
select tests.clear_auth();
select throws_like(format($$ insert into public.payment_refunds (payment_id, organization_id, provider, amount_minor, status, reason) values (%L, %L, 'mock', 999999, 'pending', 'x') $$, :'pay_b', :'org_b'), 'PAYMENTS_REFUND_EXCEEDS_AMOUNT%', 'the refund cap trigger guards every write path');

-- the SQL state machine is the TypeScript table
select is(
  (select string_agg(s || '>' || e || '=' || app.payments_next_status(s, e), ',' order by s, e)
     from unnest(array['authorized', 'cancelled', 'captured', 'created', 'failed', 'refunded']) s,
          unnest(array['authorize', 'cancel', 'capture', 'fail', 'refund_full', 'refund_partial']) e
    where app.payments_next_status(s, e) is not null),
  'authorized>capture=captured,authorized>fail=failed,cancelled>capture=captured,captured>refund_full=refunded,captured>refund_partial=captured,created>authorize=authorized,created>cancel=cancelled,created>capture=captured,created>fail=failed,failed>authorize=authorized,failed>cancel=cancelled,failed>capture=captured,failed>fail=failed',
  'app.payments_next_status matches paymentStateMachine');

-- -----------------------------------------------------------------------------
-- Payment links
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'cashier_a'::uuid);
select public.payments_create_link(gen_random_uuid(), gen_random_uuid(), :'org_a'::uuid, gen_random_uuid(), null, 'mock', 'route', 'plink_pg_1', 'https://pay.mock/plink_pg_1', 25000, 'INR', 'pgtap-link-0001') as l1 \gset
select is((:'l1'::jsonb ->> 'created')::boolean, true, 'a cashier creates a payment link with its payment');
select is((public.payments_create_link(gen_random_uuid(), gen_random_uuid(), :'org_a'::uuid, gen_random_uuid(), null, 'mock', 'route', 'plink_pg_2', 'https://pay.mock/plink_pg_2', 25000, 'INR', 'pgtap-link-0001') -> 'link' ->> 'id'), :'l1'::jsonb -> 'link' ->> 'id', 'idempotent by key');
select is(public.payments_cancel_link((:'l1'::jsonb -> 'link' ->> 'id')::uuid) ->> 'status', 'cancelled', 'an open link is cancelled');
select is((select status from public.payments where id = (:'l1'::jsonb -> 'payment' ->> 'id')::uuid), 'cancelled', 'and its open payment abandoned');
select throws_like(format($$ select public.payments_cancel_link(%L) $$, :'l1'::jsonb -> 'link' ->> 'id'), 'PAYMENTS_LINK_NOT_ACTIVE%', 'a closed link cannot be cancelled again');
select throws_like(format($$ select public.payments_cancel_link(%L) $$, :'link_b'), 'FORBIDDEN%', 'nor a link of another tenant');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Collection accounts: member read without the vault reference, server-held onboarding writes
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'cashier_a'::uuid);
select is(public.payments_gateway_account(:'org_a'::uuid) ->> 'status', 'active', 'a cashier reads the collection account');
select is(public.payments_gateway_account(:'org_a'::uuid) ->> 'credentials_ref', null, 'without the vault reference');
select throws_like(format($$ select public.payments_gateway_account(%L) $$, :'org_b'), 'FORBIDDEN%', 'but not another tenant account');
select throws_ok(format($$ select public.payments_save_gateway_account(%L, '{}'::jsonb, 1) $$, :'org_a'), '42501', null, 'members cannot write onboarding results');
select throws_like(format($$ select public.payments_update_collection_profile(%L, 'x@ybl', null, 1) $$, :'org_a'), 'FORBIDDEN%', 'a cashier cannot change the UPI profile');
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select is(public.payments_update_collection_profile(:'org_a'::uuid, ' Shop.A@YBL ', 'Pay A Shop', 1) ->> 'upi_vpa', 'shop.a@ybl', 'a billing manager changes the UPI profile');
select throws_like(format($$ select public.payments_update_collection_profile(%L, 'y@ybl', null, 1) $$, :'org_a'), 'CONFLICT%', 'with an optimistic version');
select tests.clear_auth();
select is((public.payments_save_gateway_account(:'org_c'::uuid, jsonb_build_object('provider', 'mock', 'mode', 'route', 'status', 'active', 'linkedAccountId', 'acc_c', 'activatedAt', '2026-04-01T09:00:00Z', 'bankDetailsMasked', jsonb_build_object('ifsc', 'HDFC0001234', 'accountLast4', '1234', 'beneficiaryName', 'Pay C')), null) ->> 'version')::int, 1, 'the service role records onboarding results');
select throws_like(format($$ select public.payments_save_gateway_account(%L, '{"provider":"mock","mode":"route","status":"pending"}'::jsonb, null) $$, :'org_c'), 'CONFLICT%', 'inserting twice is a conflict');
select throws_ok(format($$ update public.gateway_accounts set bank_details_masked = '{"ifsc":"HDFC0001234","accountLast4":"1234","beneficiaryName":"C","accountNumber":"123456789012"}' where organization_id = %L $$, :'org_c'), '23514', null, 'a full bank account number is never stored');

-- -----------------------------------------------------------------------------
-- Route transfers (service role)
-- -----------------------------------------------------------------------------
select public.payments_reserve_transfer(gen_random_uuid(), :'pay_early'::uuid, 'acc_mock_a', 14700, 300) as t1 \gset
select is((:'t1'::jsonb ->> 'created')::boolean, true, 'a captured Route collection reserves its transfer');
select is((public.payments_reserve_transfer(gen_random_uuid(), :'pay_early'::uuid, 'acc_mock_a', 14700, 300) -> 'transfer' ->> 'id'), :'t1'::jsonb -> 'transfer' ->> 'id', 'once per payment');
select throws_like(format($$ select public.payments_reserve_transfer(gen_random_uuid(), %L, 'acc_mock_a', 50001, 0) $$, :'pay_a_open'), 'VALIDATION_FAILED%', 'never more than was kept');
select throws_like(format($$ select public.payments_reserve_transfer(gen_random_uuid(), %L, 'acc_mock_a', 1, 0) $$, :'pay_a_billing'), 'PAYMENTS_TRANSFER_NOT_APPLICABLE%', 'platform billing is never transferred');
select is(public.payments_complete_transfer((:'t1'::jsonb -> 'transfer' ->> 'id')::uuid, 'trf_pg_1', 'processed', now(), null) ->> 'status', 'processed', 'the gateway answer completes it');
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok(format($$ select public.payments_reserve_transfer(gen_random_uuid(), %L, 'acc_mock_a', 1, 0) $$, :'pay_a_open'), '42501', null, 'members cannot reserve transfers');

-- -----------------------------------------------------------------------------
-- Autopay
-- -----------------------------------------------------------------------------
select throws_like(format($$ select public.payments_save_gateway_subscription(jsonb_build_object('id', gen_random_uuid(), 'organizationId', %L, 'billingSubscriptionId', %L, 'provider', 'mock', 'gatewaySubscriptionId', 'sub_pg_x', 'gatewayPlanId', 'plan_x', 'amountMinor', '117882', 'status', 'created')) $$, :'org_a', :'sub_b'), 'NOT_FOUND%', 'autopay cannot point at another tenant subscription');
select is(public.payments_save_gateway_subscription(jsonb_build_object('id', gen_random_uuid(), 'organizationId', :'org_a', 'billingSubscriptionId', :'sub_a', 'provider', 'mock', 'gatewaySubscriptionId', 'sub_pg_a', 'gatewayPlanId', 'plan_growth', 'amountMinor', '117882', 'status', 'created')) ->> 'status', 'created', 'a billing manager records the autopay mandate');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Reconciliation and settlements
-- -----------------------------------------------------------------------------
select is((public.payments_save_reconciliation(
  jsonb_build_object('id', gen_random_uuid(), 'runDate', '2026-04-01', 'provider', 'mock', 'status', 'completed', 'gatewayCount', 1, 'ledgerCount', 1, 'gatewayTotalMinor', '100', 'ledgerTotalMinor', '100', 'startedAt', '2026-04-02T00:00:00Z'),
  jsonb_build_array(jsonb_build_object('kind', 'missing_in_ledger', 'gatewayPaymentId', 'pay_x', 'details', '{}'::jsonb),
                    jsonb_build_object('kind', 'amount_mismatch', 'gatewayPaymentId', 'pay_a1', 'paymentId', :'pay_a', 'organizationId', :'org_a'))) ->> 'mismatches')::int, 2, 'a run stores its mismatches');
select public.payments_save_reconciliation(
  jsonb_build_object('id', gen_random_uuid(), 'runDate', '2026-04-01', 'provider', 'mock', 'status', 'completed', 'gatewayCount', 1, 'ledgerCount', 1, 'gatewayTotalMinor', '100', 'ledgerTotalMinor', '100', 'startedAt', '2026-04-02T01:00:00Z'),
  jsonb_build_array(jsonb_build_object('kind', 'missing_in_gateway', 'paymentId', :'pay_a', 'organizationId', :'org_a')));
select is((select count(*) from public.reconciliation_mismatches m join public.reconciliation_runs r on r.id = m.run_id where r.run_date = '2026-04-01' and r.provider = 'mock'), 1::bigint, 'rerunning a day replaces its mismatches');
select ok(exists (select 1 from public.payments_reconciliation_ledger('mock', '2000-01-01', '2100-01-01') where payment_id = :'pay_a'::uuid), 'the ledger lists captured platform-account payments');
select is((select bool_and(recorded_in_sales is null) from public.payments_reconciliation_ledger('mock', '2000-01-01', '2100-01-01')), to_regclass('public.payment_records') is null, 'the sales receipt check runs only when the sales ledger exists');
select is(public.payments_upsert_settlements('mock', :'org_b'::uuid, jsonb_build_array(jsonb_build_object('providerSettlementId', 'setl_pg_1', 'amountMinor', '98', 'feesMinor', '2', 'taxMinor', '0', 'status', 'processed', 'settledAt', '2026-04-02T00:00:00Z', 'gatewayPaymentIds', jsonb_build_array('pay_b1')))), 1, 'settlements are upserted');
select is((select payment_ids from public.settlements where provider_settlement_id = 'setl_pg_1'), array[:'pay_b'::uuid], 'their gateway payment ids resolve to our payments');
select tests.authenticate_as(:'owner_a'::uuid);
select throws_like($$ select * from public.payments_reconciliation_ledger('mock', '2000-01-01', '2100-01-01') $$, 'FORBIDDEN%', 'members cannot read the reconciliation ledger');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select is(jsonb_array_length(public.payments_list_settlements(:'org_b'::uuid)), 2, 'members list their own settlements under RLS');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- CustomerMerged fold (ADR-0075) and the vault
-- -----------------------------------------------------------------------------
select is(public.payments_fold_customers(:'org_a'::uuid, :'cust_a'::uuid, array[:'cust_a2'::uuid]), 1, 'a merge moves the losers payments to the survivor');
select is((select customer_id from public.payments where id = :'pay_a_open'::uuid), :'cust_a'::uuid, 'the payment now names the survivor');
select is(public.payments_fold_customers(:'org_a'::uuid, :'cust_a'::uuid, array[:'cust_a2'::uuid]), 0, 'and folding again moves nothing');
select case when to_regclass('vault.secrets') is null
  then throws_like(format($$ select public.payments_store_gateway_secret(%L, '{"keyId":"k","keySecret":"s","webhookSecret":"w"}'::jsonb) $$, :'org_a'), 'PAYMENTS_VAULT_UNAVAILABLE%', 'connected keys need the vault')
  else pass('the vault is installed') end;

-- -----------------------------------------------------------------------------
-- Grants: Supabase hands EXECUTE on new functions to anon and authenticated, so every function is
-- revoked by name and granted back to exactly its callers. Lists the (role, function) pairs that deviate.
-- -----------------------------------------------------------------------------
select is(
  (select array_agg(r.role || ' ' || f.fn order by f.fn, r.role)
   from (values
     ('public.payments_create_order(uuid, uuid, text, text, uuid, uuid, text, text, text, bigint, char, text, text, jsonb)', false, true, true),
     ('public.payments_record_refund(uuid, uuid, bigint, text, text, text)', false, true, true),
     ('public.payments_settle_refund(uuid, uuid, text, bigint, text, text, timestamptz, text)', false, true, true),
     ('public.payments_apply_webhook(text, text, text, jsonb, jsonb, boolean, timestamptz, text)', false, false, true),
     ('public.payments_create_link(uuid, uuid, uuid, uuid, uuid, text, text, text, text, bigint, char, text, text, timestamptz)', false, true, true),
     ('public.payments_cancel_link(uuid, text)', false, true, true),
     ('public.payments_gateway_account(uuid)', false, true, true),
     ('public.payments_save_gateway_account(uuid, jsonb, integer)', false, false, true),
     ('public.payments_update_collection_profile(uuid, text, text, integer)', false, true, true),
     ('public.payments_reserve_transfer(uuid, uuid, text, bigint, bigint)', false, false, true),
     ('public.payments_complete_transfer(uuid, text, text, timestamptz, text)', false, false, true),
     ('public.payments_save_gateway_subscription(jsonb)', false, true, true),
     ('public.payments_save_reconciliation(jsonb, jsonb)', false, true, true),
     ('public.payments_reconciliation_ledger(text, timestamptz, timestamptz)', false, true, true),
     ('public.payments_upsert_settlements(text, uuid, jsonb)', false, true, true),
     ('public.payments_fold_customers(uuid, uuid, uuid[])', false, false, true),
     ('public.payments_store_gateway_secret(uuid, jsonb)', false, false, true),
     ('public.payments_gateway_secret(uuid)', false, false, true),
     ('public.payments_get(uuid)', false, true, true),
     ('public.payments_get_by_key(uuid, text)', false, true, true),
     ('public.payments_list(uuid, text, text, text, uuid, uuid, timestamptz, uuid, integer)', false, true, true),
     ('public.payments_my_payments(timestamptz, uuid, integer)', false, true, false),
     ('public.payments_list_events(text, text, text, timestamptz, uuid, integer)', false, true, true),
     ('public.payments_parked_events(integer, integer)', false, true, true),
     ('public.payments_list_runs(text, date, uuid, integer)', false, true, true),
     ('public.payments_list_mismatches(uuid, uuid, text, timestamptz, uuid, integer)', false, true, true),
     ('public.payments_list_settlements(uuid, timestamptz, uuid, integer)', false, true, true),
     ('app.payments_require(uuid, text)', false, false, false),
     ('app.payments_require_billing(uuid)', false, false, false),
     ('app.payments_payment_json(uuid)', false, false, false),
     ('app.payments_apply_event(text, jsonb, text)', false, false, false),
     ('app.payments_settle_refund_core(public.payments, uuid, text, bigint, text, text, text, timestamptz, uuid, uuid, text)', false, false, false),
     ('app.payments_on_captured(public.payments, jsonb, text)', false, false, false)
   ) as f(fn, anon_may, authenticated_may, service_may)
   cross join lateral (values ('anon', f.anon_may), ('authenticated', f.authenticated_may), ('service_role', f.service_may)) as r(role, expected)
   where has_function_privilege(r.role, f.fn, 'execute') <> r.expected),
  null::text[], 'execute grants match the matrix for every payments function');
select is(
  (select array_agg(t || ' ' || p order by t, p)
     from unnest(array['payments', 'payment_refunds', 'payment_events', 'payment_links', 'gateway_accounts', 'payment_transfers',
                       'gateway_subscriptions', 'settlements', 'reconciliation_runs', 'reconciliation_mismatches']) as t,
          unnest(array['select', 'insert', 'update', 'delete']) as p
    where has_table_privilege('anon', 'public.' || t, p)
       or (p <> 'select' and has_table_privilege('authenticated', 'public.' || t, p))),
  null::text[], 'anon holds no table privilege and authenticated may only select');

select * from finish();
rollback;
