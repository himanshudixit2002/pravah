-- pgTAP: billing-plans. Tenant isolation for every table, the plan seed against the SPEC, the proration
-- formula against the TypeScript fixed example, the status machine, dunning and payments.
-- Fixtures are built as superuser and ids captured with \gset so they survive role switches.
begin;
select plan(222);

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------
select has_table('public', 'plans', 'plans table exists');
select has_table('public', 'plan_features', 'plan_features table exists');
select has_table('public', 'plan_limits', 'plan_limits table exists');
select has_table('public', 'subscriptions', 'subscriptions table exists');
select has_table('public', 'subscription_events', 'subscription_events table exists');
select has_table('public', 'billing_invoices', 'billing_invoices table exists');
select has_function('public', 'billing_change_plan', 'billing_change_plan exists');
select has_function('public', 'billing_usage', 'billing_usage exists');
select has_function('public', 'billing_entitlements', 'billing_entitlements exists');
select has_function('public', 'billing_subscription', 'billing_subscription exists');
select has_function('public', 'billing_proration', 'billing_proration exists');

-- -----------------------------------------------------------------------------
-- Seed matches the SPEC table
-- -----------------------------------------------------------------------------
select is((select count(*) from public.plans where is_public), 3::bigint, 'three public plans seeded');
select is((select price_month_minor from public.plans where code = 'starter'), 0::bigint, 'starter is free');
select is((select price_month_minor from public.plans where code = 'growth'), 99900::bigint, 'growth is Rs 999/month');
select is((select price_year_minor from public.plans where code = 'growth'), 999000::bigint, 'growth is Rs 9,990/year');
select is((select price_month_minor from public.plans where code = 'pro'), 299900::bigint, 'pro is Rs 2,999/month');
select is((select price_year_minor from public.plans where code = 'pro'), 2999000::bigint, 'pro is Rs 29,990/year');
select is((select trial_days from public.plans where code = 'pro'), 14, 'pro has a 14-day trial');
select is((select trial_days from public.plans where code = 'growth'), 0, 'growth has no trial');
select is((select max_value from public.plan_limits where plan_code = 'starter' and limit_key = 'locations'), 1, 'starter: 1 location');
select is((select max_value from public.plan_limits where plan_code = 'starter' and limit_key = 'staff'), 2, 'starter: 2 staff');
select is((select max_value from public.plan_limits where plan_code = 'starter' and limit_key = 'products'), 50, 'starter: 50 products');
select is((select max_value from public.plan_limits where plan_code = 'starter' and limit_key = 'invoices_per_month'), 100, 'starter: 100 invoices/month');
select is((select max_value from public.plan_limits where plan_code = 'starter' and limit_key = 'active_campaigns'), 1, 'starter: 1 active campaign');
select is((select max_value from public.plan_limits where plan_code = 'growth' and limit_key = 'locations'), 3, 'growth: 3 locations');
select is((select max_value from public.plan_limits where plan_code = 'growth' and limit_key = 'staff'), 10, 'growth: 10 staff');
select is((select max_value from public.plan_limits where plan_code = 'growth' and limit_key = 'products'), null::integer, 'growth: unlimited products');
select is((select max_value from public.plan_limits where plan_code = 'growth' and limit_key = 'invoices_per_month'), 2000, 'growth: 2000 invoices/month');
select is((select max_value from public.plan_limits where plan_code = 'growth' and limit_key = 'active_campaigns'), 5, 'growth: 5 active campaigns');
select is((select count(*) from public.plan_limits where plan_code = 'pro' and max_value is not null), 0::bigint, 'pro: everything unlimited');
select ok(exists (select 1 from public.plan_features where plan_code = 'starter' and feature_key = 'coupons'), 'starter has coupons');
select ok(not exists (select 1 from public.plan_features where plan_code = 'starter' and feature_key = 'vouchers'), 'starter lacks vouchers');
select ok(exists (select 1 from public.plan_features where plan_code = 'growth' and feature_key = 'pos'), 'growth has pos');
select ok(not exists (select 1 from public.plan_features where plan_code = 'growth' and feature_key = 'lucky_draws'), 'growth lacks lucky draws');
select is((select count(*) from public.plan_features where plan_code = 'pro'), 23::bigint, 'pro has every feature key');

-- -----------------------------------------------------------------------------
-- Pure formulas agree with the TypeScript domain (fixed inputs from proration.test.ts)
-- -----------------------------------------------------------------------------
select public.billing_proration(99900, 299900, '2026-04-01T00:00:00Z', '2026-05-01T00:00:00Z', '2026-04-11T00:00:00Z') as pro \gset
select is((:'pro'::jsonb ->> 'totalDays')::int, 30, 'proration: 30-day period');
select is((:'pro'::jsonb ->> 'remainingDays')::int, 20, 'proration: 20 days remain');
select is((:'pro'::jsonb ->> 'creditMinor')::bigint, 66600::bigint, 'proration: credit for unused Growth days');
select is((:'pro'::jsonb ->> 'chargeMinor')::bigint, 199933::bigint, 'proration: charge for remaining Pro days');
select is((:'pro'::jsonb ->> 'netMinor')::bigint, 133333::bigint, 'proration: net matches TypeScript');
select is((public.billing_proration(0, 101, '2026-04-01T00:00:00Z', '2026-05-01T00:00:00Z', '2026-04-16T00:00:00Z') ->> 'chargeMinor')::bigint, 51::bigint, 'proration rounds half up (50.5 -> 51)');
select is((public.billing_proration(3000, 6000, '2026-04-01T00:00:00Z', '2026-05-01T00:00:00Z', '2026-04-10T13:00:00Z') ->> 'remainingDays')::int, 21, 'a started day counts as a whole day');
select is((public.billing_proration(3000, 6000, '2026-04-01T00:00:00Z', '2026-05-01T00:00:00Z', '2026-06-01T00:00:00Z') ->> 'netMinor')::bigint, 0::bigint, 'nothing to charge after the period');
select is((public.billing_proration(3000, 6000, '2026-04-01T00:00:00Z', '2026-05-01T00:00:00Z', '2026-03-01T00:00:00Z') ->> 'remainingDays')::int, 30, 'before the period the whole period remains');
select is((public.billing_proration(6000, 3000, '2026-04-01T00:00:00Z', '2026-05-01T00:00:00Z', '2026-04-11T00:00:00Z') ->> 'netMinor')::bigint, 0::bigint, 'downgrades never charge');
select is(app.billing_tax_minor(99900), 17982::bigint, '18% GST on Growth');
select is(app.billing_add_cycle('2026-01-31T10:00:00Z', 'month'), '2026-02-28T10:00:00Z'::timestamptz, 'month arithmetic clamps the day');
select is(app.billing_add_cycle('2024-02-29T00:00:00Z', 'year'), '2025-02-28T00:00:00Z'::timestamptz, 'year arithmetic clamps Feb 29');
select is(app.billing_transition('trialing', 'trial_end'), 'active', 'trial_end moves to active');
select is(app.billing_transition('past_due', 'expire'), 'expired', 'expire moves to expired');
select throws_like($$select app.billing_transition('cancelled', 'cancel')$$, 'INVALID_STATE_TRANSITION%', 'cancelled cannot cancel again');
select throws_like($$select app.billing_transition('trialing', 'payment_failed')$$, 'INVALID_STATE_TRANSITION%', 'a trial cannot be past due');

-- -----------------------------------------------------------------------------
-- Fixtures: two tenants, a cashier in A, a platform admin
-- -----------------------------------------------------------------------------
select tests.two_tenants('bill') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.create_user('bill-cashier@example.com') as cashier \gset
select tests.add_member(:'org_a'::uuid, :'cashier'::uuid, 'cashier');
select tests.create_user('bill-admin@example.com') as admin \gset
insert into public.platform_admins (user_id) values (:'admin'::uuid);
select is((select count(*) from public.subscriptions), 0::bigint, 'no subscription until registration starts one');

-- Anon reads plans, nothing else; anon cannot call the manager commands or the member reads
select tests.authenticate_as_anon();
select is((select count(*) from public.plans), 3::bigint, 'anon can read plans');
select is((select count(*) from public.plan_features where plan_code = 'pro'), 23::bigint, 'anon can read plan features');
select is((select count(*) from public.plan_limits), 15::bigint, 'anon can read plan limits');
select throws_ok($$select count(*) from public.subscriptions$$, '42501', null, 'anon cannot read subscriptions');
select throws_ok($$select count(*) from public.billing_invoices$$, '42501', null, 'anon cannot read billing invoices');
select throws_ok($$select public.billing_start_subscription('00000000-0000-4000-8000-000000000000'::uuid, 'growth')$$, '42501', null, 'anon cannot call billing_start_subscription');
select throws_ok($$select public.billing_subscription('00000000-0000-4000-8000-000000000000'::uuid)$$, '42501', null, 'anon cannot call billing_subscription');
select tests.clear_auth();

-- A hidden plan with trial days (retired offer) is no trial for members
insert into public.plans (code, name, price_month_minor, price_year_minor, trial_days, is_public, sort_order)
values ('vip', 'VIP', 0, 0, 30, false, 99);

-- -----------------------------------------------------------------------------
-- Owner A starts Growth monthly; owner B starts Starter with a Pro trial
-- -----------------------------------------------------------------------------
-- The cycle helper is internal (members cannot execute it), so the expected period end is computed
-- before the role switch; now() is the transaction's start time, the same inside the function.
select app.billing_add_cycle(now(), 'month') as month_end_a \gset
select tests.authenticate_as(:'owner_a'::uuid);
select public.billing_start_subscription(:'org_a'::uuid, 'growth', 'month', null, 'corr-start-a') as start_a \gset
select is(:'start_a'::jsonb -> 'subscription' ->> 'status', 'active', 'A: paid plan starts active');
select is(:'start_a'::jsonb -> 'subscription' ->> 'plan_code', 'growth', 'A: on growth');
select is((:'start_a'::jsonb -> 'subscription' ->> 'current_period_end')::timestamptz, :'month_end_a'::timestamptz, 'A: monthly period');
select is((:'start_a'::jsonb -> 'invoice' ->> 'amount_minor')::bigint, 99900::bigint, 'A: first invoice for the full month');
select is((:'start_a'::jsonb -> 'invoice' ->> 'tax_minor')::bigint, 17982::bigint, 'A: GST on the invoice');
select is((:'start_a'::jsonb -> 'invoice' ->> 'total_minor')::bigint, 117882::bigint, 'A: invoice total includes GST');
select is(:'start_a'::jsonb -> 'invoice' ->> 'status', 'due', 'A: invoice is due');
select alike(:'start_a'::jsonb -> 'invoice' ->> 'number', 'PRV/%/0001', 'A: gapless PRV number');
select (:'start_a'::jsonb -> 'subscription' ->> 'id') as sub_a, (:'start_a'::jsonb -> 'invoice' ->> 'id') as inv_a1 \gset
select is((select count(*) from public.subscription_events where organization_id = :'org_a'::uuid), 1::bigint, 'A: owner sees the started event');
select is((select type from public.subscription_events where organization_id = :'org_a'::uuid), 'started', 'A: history row is started');
select throws_like(format($f$select public.billing_start_subscription(%L::uuid, 'growth')$f$, :'org_a'), 'BILLING_SUBSCRIPTION_EXISTS%', 'A: cannot start twice');
select throws_like(format($f$select public.billing_start_subscription(%L::uuid, 'growth')$f$, :'org_b'), 'FORBIDDEN%', 'A: cannot start a subscription for B');
select throws_like(format($f$select public.billing_start_subscription(%L::uuid, 'nope')$f$, :'org_a'), 'BILLING_PLAN_NOT_FOUND%', 'unknown plan is rejected');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'SubscriptionChanged' and organization_id = :'org_a'::uuid), 1::bigint, 'A: SubscriptionChanged appended in the same transaction');
select is((select payload ->> 'reason' from public.outbox_events where name = 'SubscriptionChanged' and organization_id = :'org_a'::uuid), 'registration', 'A: reason is registration');
select is((select correlation_id from public.outbox_events where name = 'SubscriptionChanged' and organization_id = :'org_a'::uuid), 'corr-start-a', 'A: correlation id carried through');

select tests.authenticate_as(:'owner_b'::uuid);
select throws_like(format($f$select public.billing_start_subscription(%L::uuid, 'starter', 'month', 'growth')$f$, :'org_b'), 'BILLING_TRIAL_NOT_AVAILABLE%', 'B: growth has no trial');
select throws_like(format($f$select public.billing_start_subscription(%L::uuid, 'pro', 'month', 'starter')$f$, :'org_b'), 'BILLING_TRIAL_NOT_AVAILABLE%', 'B: starter has no trial either');
select throws_like(format($f$select public.billing_start_subscription(%L::uuid, 'starter', 'month', 'vip')$f$, :'org_b'), 'BILLING_PLAN_NOT_PUBLIC%', 'B: a hidden plan is no trial offer');
select public.billing_start_subscription(:'org_b'::uuid, 'starter', 'month', 'pro', 'corr-start-b') as start_b \gset
select is(:'start_b'::jsonb -> 'subscription' ->> 'status', 'trialing', 'B: trial starts trialing');
select is(:'start_b'::jsonb -> 'subscription' ->> 'plan_code', 'pro', 'B: trial runs on pro');
select is(:'start_b'::jsonb -> 'subscription' ->> 'scheduled_plan_code', 'starter', 'B: converts to starter');
select is((:'start_b'::jsonb -> 'subscription' ->> 'trial_ends_at')::timestamptz, now() + interval '14 days', 'B: 14-day trial');
select is(:'start_b'::jsonb -> 'invoice', 'null'::jsonb, 'B: no invoice during the trial');
select (:'start_b'::jsonb -> 'subscription' ->> 'id') as sub_b \gset
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Tenant isolation: A never reads or writes B (subscriptions, subscription_events, billing_invoices)
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.subscriptions), 1::bigint, 'A sees exactly one subscription');
select is((select count(*) from public.subscriptions where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot select B subscription');
select is((select count(*) from public.subscription_events where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot select B subscription events');
select is((select count(*) from public.billing_invoices where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot select B invoices');
select throws_ok(format($f$insert into public.subscriptions (organization_id, plan_code, status, billing_cycle, current_period_start, current_period_end)
  values (%L::uuid, 'pro', 'active', 'month', now(), now() + interval '1 month')$f$, :'org_b'), '42501', null, 'A cannot insert a subscription for B');
select throws_ok(format($f$insert into public.subscriptions (organization_id, plan_code, status, billing_cycle, current_period_start, current_period_end)
  values (%L::uuid, 'pro', 'active', 'month', now(), now() + interval '1 month')$f$, :'org_a'), '42501', null, 'subscriptions are written only through functions');
select throws_ok(format($f$insert into public.subscription_events (subscription_id, organization_id, type, to_plan, reason)
  values (%L::uuid, %L::uuid, 'started', 'pro', 'registration')$f$, :'sub_b', :'org_b'), '42501', null, 'A cannot insert B subscription events');
select throws_ok(format($f$insert into public.billing_invoices (organization_id, subscription_id, number, period_start, period_end, amount_minor, tax_minor, total_minor, due_at)
  values (%L::uuid, %L::uuid, 'X/1', now(), now() + interval '1 day', 1, 0, 1, now())$f$, :'org_b', :'sub_b'), '42501', null, 'A cannot insert B invoices');
select throws_ok(format($f$update public.subscriptions set plan_code = 'pro' where organization_id = %L::uuid$f$, :'org_b'), '42501', null, 'A holds no update privilege on subscriptions (B)');
select throws_ok(format($f$update public.subscriptions set plan_code = 'pro' where organization_id = %L::uuid$f$, :'org_a'), '42501', null, 'members hold no update privilege on their own subscription');
select throws_ok(format($f$update public.billing_invoices set status = 'paid' where id = %L::uuid$f$, :'inv_a1'), '42501', null, 'members hold no update privilege on invoices');
select throws_ok($$insert into public.plans (code, name, price_month_minor, price_year_minor) values ('hack', 'Hack', 0, 0)$$, '42501', null, 'members cannot create plans');
select throws_ok($$insert into public.plan_features (plan_code, feature_key) values ('starter', 'api_access')$$, '42501', null, 'members cannot add plan features');
select throws_ok($$insert into public.plan_limits (plan_code, limit_key, max_value) values ('starter', 'staff', 999)$$, '42501', null, 'members cannot add plan limits');
update public.plan_limits set max_value = 999 where plan_code = 'starter' and limit_key = 'staff';
select throws_like(format($f$select public.billing_change_plan(%L::uuid, 'pro')$f$, :'org_b'), 'FORBIDDEN%', 'A cannot change B plan');
select throws_like(format($f$select public.billing_subscription(%L::uuid)$f$, :'org_b'), 'FORBIDDEN%', 'A cannot read B subscription through the member function');
select throws_like(format($f$select public.billing_entitlements(%L::uuid)$f$, :'org_b'), 'FORBIDDEN%', 'A cannot read B entitlements');
select throws_like(format($f$select public.billing_usage(%L::uuid)$f$, :'org_b'), 'FORBIDDEN%', 'A cannot read B usage');
select tests.clear_auth();
select is((select plan_code from public.subscriptions where organization_id = :'org_b'::uuid), 'pro', 'cross-tenant update was a no-op (B still on its trial plan)');
select is((select plan_code from public.subscriptions where organization_id = :'org_a'::uuid), 'growth', 'direct update of own subscription was a no-op');
select is((select status from public.billing_invoices where id = :'inv_a1'::uuid), 'due', 'direct update of own invoice was a no-op');
select is((select count(*) from public.plans where code = 'hack'), 0::bigint, 'no rogue plan');
select is((select max_value from public.plan_limits where plan_code = 'starter' and limit_key = 'staff'), 2, 'member update of plan_limits was a no-op');

-- A cashier (no billing.manage) sees no billing rows but reads the subscription, entitlements and usage
-- through the member functions (dashboard meters, upgrade prompts and the billing page are for every member)
select tests.authenticate_as(:'cashier'::uuid);
select is((select count(*) from public.subscriptions), 0::bigint, 'cashier cannot see subscriptions');
select is((select count(*) from public.billing_invoices), 0::bigint, 'cashier cannot see invoices');
select throws_like(format($f$select public.billing_change_plan(%L::uuid, 'pro')$f$, :'org_a'), 'FORBIDDEN%', 'cashier cannot change the plan');
select public.billing_subscription(:'org_a'::uuid) as sub_cashier \gset
select is(:'sub_cashier'::jsonb ->> 'id', :'sub_a', 'cashier: billing_subscription returns the organization row');
select is(:'sub_cashier'::jsonb ->> 'plan_code', 'growth', 'cashier: the row carries the real plan, not the free fallback');
select public.billing_entitlements(:'org_a'::uuid) as ent_cashier \gset
select is(:'ent_cashier'::jsonb ->> 'effectivePlanCode', 'growth', 'cashier: entitlements resolve to growth');
select ok((:'ent_cashier'::jsonb -> 'features') ? 'pos', 'cashier: growth includes pos');
select ok(not ((:'ent_cashier'::jsonb -> 'features') ? 'api_access'), 'cashier: growth excludes api access');
select is((:'ent_cashier'::jsonb -> 'limits' ->> 'staff')::int, 10, 'cashier: staff limit is 10');
select is(jsonb_typeof(:'ent_cashier'::jsonb -> 'limits' -> 'products'), 'null', 'cashier: products unlimited');
select public.billing_usage(:'org_a'::uuid) as usage_a \gset
select is((:'usage_a'::jsonb ->> 'staff')::int, 2, 'usage: owner and cashier are staff');
select is((:'usage_a'::jsonb ->> 'locations')::int, 1, 'usage: one branch');
select is((:'usage_a'::jsonb ->> 'products')::int, 0, 'usage: products count 0 before the catalog migration exists');
select is(public.billing_usage(:'org_a'::uuid, array['staff']), '{"staff": 2}'::jsonb, 'usage: only the requested keys');
select lives_ok(format($f$select public.billing_report_limit_reached(%L::uuid, 'products', 50, 50, 'corr-limit')$f$, :'org_a'), 'cashier can report a reached limit');
select tests.clear_auth();
select is((select payload ->> 'limitKey' from public.outbox_events where name = 'PlanLimitReached'), 'products', 'PlanLimitReached appended');

-- The dynamic-SQL branch of app.billing_count_table, against a products table (a stub until the catalog
-- module lands; with the real table the expected count is computed from it the same way)
select set_config('tests.billing_org_a', :'org_a', true);
do $do$
begin
  if to_regclass('public.products') is null then
    create table public.products (id uuid primary key default gen_random_uuid(), organization_id uuid not null, deleted_at timestamptz);
    insert into public.products (organization_id, deleted_at) values
      (current_setting('tests.billing_org_a')::uuid, null),
      (current_setting('tests.billing_org_a')::uuid, null),
      (current_setting('tests.billing_org_a')::uuid, now());
  end if;
end $do$;
select is((public.billing_usage(:'org_a'::uuid, array['products']) ->> 'products')::int,
  (select count(*)::int from public.products where organization_id = :'org_a'::uuid and deleted_at is null),
  'usage: products are counted through the dynamic-SQL branch (deleted rows excluded)');
select is((public.billing_usage(:'org_a'::uuid, array['active_campaigns']) ->> 'active_campaigns')::int, 0, 'usage: no campaigns counts 0');

-- -----------------------------------------------------------------------------
-- billing_change_plan: proration mid-period, conflicts, downgrades, cancellation
-- -----------------------------------------------------------------------------
update public.subscriptions set current_period_start = now() - interval '10 days', current_period_end = now() + interval '20 days' where id = :'sub_a'::uuid;
select tests.authenticate_as(:'owner_a'::uuid);
select version as version_a from public.subscriptions where id = :'sub_a'::uuid \gset
select throws_like(format($f$select public.billing_change_plan(%L::uuid, 'pro', false, 999)$f$, :'org_a'), 'CONFLICT%', 'stale version is rejected');
select throws_like(format($f$select public.billing_change_plan(%L::uuid, 'growth')$f$, :'org_a'), 'BILLING_SAME_PLAN%', 'same plan is rejected');
select public.billing_change_plan(:'org_a'::uuid, 'pro', false, :'version_a'::int, 'corr-upgrade') as up_a \gset
select is(:'up_a'::jsonb ->> 'kind', 'upgrade', 'upgrade applies immediately');
select is(:'up_a'::jsonb -> 'subscription' ->> 'plan_code', 'pro', 'now on pro');
select is((:'up_a'::jsonb -> 'proration' ->> 'remainingDays')::int, 20, 'proration counts the remaining 20 days');
select is((:'up_a'::jsonb -> 'proration' ->> 'netMinor')::bigint, 133333::bigint, 'proration net charged matches TypeScript');
select is((:'up_a'::jsonb -> 'invoice' ->> 'amount_minor')::bigint, 133333::bigint, 'proration invoice issued for the net');
select is(:'up_a'::jsonb -> 'invoice' ->> 'kind', 'proration', 'invoice kind is proration');
select is((select proration_minor from public.subscription_events where subscription_id = :'sub_a'::uuid and type = 'upgraded'), 133333::bigint, 'history records the proration');
select public.billing_change_plan(:'org_a'::uuid, 'growth') as down_a \gset
select is(:'down_a'::jsonb ->> 'kind', 'downgrade_scheduled', 'downgrade is scheduled');
select is(:'down_a'::jsonb -> 'subscription' ->> 'plan_code', 'pro', 'still on pro until the period end');
select is(:'down_a'::jsonb -> 'subscription' ->> 'scheduled_plan_code', 'growth', 'growth scheduled');
select is((public.billing_change_plan(:'org_a'::uuid, 'pro')) ->> 'kind', 'schedule_cleared', 'choosing the current plan clears the schedule');
select public.billing_cancel_subscription(:'org_a'::uuid) as cancel_a \gset
select is((:'cancel_a'::jsonb -> 'subscription' ->> 'cancel_at_period_end')::boolean, true, 'cancellation scheduled');
select is((public.billing_cancel_subscription(:'org_a'::uuid) ->> 'changed')::boolean, false, 'cancelling twice is a no-op');
select throws_like(format($f$select public.billing_renew_subscription(%L::uuid)$f$, :'sub_a'), 'FORBIDDEN%', 'members cannot run the renewal job');
select throws_like(format($f$select public.billing_mark_past_due(%L::uuid)$f$, :'org_a'), 'FORBIDDEN%', 'members cannot start dunning');
select throws_like($$select count(*) from public.billing_due_subscriptions()$$, 'FORBIDDEN%', 'members cannot list due subscriptions');
select throws_like(format($f$select public.billing_admin_override_subscription(%L::uuid, 'pro', 'because')$f$, :'org_a'), 'FORBIDDEN%', 'owners cannot override plans');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'SubscriptionChanged' and organization_id = :'org_a'::uuid), 2::bigint, 'scheduling and cancelling do not publish; the upgrade did');

-- B converts the trial immediately; A still cannot see B's new invoice
select tests.authenticate_as(:'owner_b'::uuid);
select public.billing_change_plan(:'org_b'::uuid, 'growth', true) as conv_b \gset
select is(:'conv_b'::jsonb ->> 'kind', 'trial_converted', 'immediate change during trial converts it');
select is(:'conv_b'::jsonb -> 'subscription' ->> 'status', 'active', 'B is active');
select is(:'conv_b'::jsonb -> 'subscription' ->> 'trial_ends_at', null, 'B trial cleared');
select is((:'conv_b'::jsonb -> 'invoice' ->> 'total_minor')::bigint, 117882::bigint, 'B invoiced a full Growth month');
select (:'conv_b'::jsonb -> 'invoice' ->> 'id') as inv_b1 \gset
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.billing_invoices where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot see B invoice');
select tests.clear_auth();
select is((select count(*) from public.billing_invoices where organization_id = :'org_b'::uuid), 1::bigint, 'superuser sees B invoice');

-- -----------------------------------------------------------------------------
-- Renewal job, resubscription, dunning, payments, expiry (service context = superuser here)
-- -----------------------------------------------------------------------------
select is((select count(*) from public.billing_due_subscriptions()), 0::bigint, 'nothing due yet');
update public.subscriptions set current_period_end = now() - interval '1 second' where id = :'sub_a'::uuid;
select is((select count(*) from public.billing_due_subscriptions()), 1::bigint, 'A is due');
select public.billing_renew_subscription(:'sub_a'::uuid, 'corr-renew') as renew_a \gset
select is(:'renew_a'::jsonb ->> 'kind', 'cancelled', 'cancellation applies at the period end');
select is(:'renew_a'::jsonb -> 'subscription' ->> 'status', 'cancelled', 'A is cancelled');
select is(public.billing_entitlements(:'org_a'::uuid) ->> 'effectivePlanCode', 'starter', 'cancelled falls back to starter');
select is((public.billing_renew_subscription(:'sub_a'::uuid)) ->> 'kind', 'none', 'cancelled subscriptions are never due');
select throws_like(format($f$select public.billing_change_plan(%L::uuid, 'pro')$f$, :'org_a'), 'INVALID_STATE_TRANSITION%', 'cancelled must resubscribe');

select tests.authenticate_as(:'owner_a'::uuid);
select throws_like(format($f$select public.billing_start_subscription(%L::uuid, 'starter', 'month', 'pro')$f$, :'org_a'), 'BILLING_TRIAL_NOT_AVAILABLE%', 'trials are a registration offer: no second trial on re-subscription');
select public.billing_start_subscription(:'org_a'::uuid, 'growth', 'year', null, 'corr-restart') as restart_a \gset
select is(:'restart_a'::jsonb -> 'subscription' ->> 'status', 'active', 'resubscribed on the same row');
select is(:'restart_a'::jsonb -> 'subscription' ->> 'id', :'sub_a', 'same subscription id');
select is((:'restart_a'::jsonb -> 'invoice' ->> 'amount_minor')::bigint, 999000::bigint, 'yearly invoice');
select (:'restart_a'::jsonb -> 'invoice' ->> 'id') as inv_a2 \gset
select tests.clear_auth();

select public.billing_mark_past_due(:'org_a'::uuid, 7, 'corr-dunning') as dun_a \gset
select is(:'dun_a'::jsonb -> 'subscription' ->> 'status', 'past_due', 'failed payment starts dunning');
select is((:'dun_a'::jsonb -> 'subscription' ->> 'grace_until')::timestamptz, now() + interval '7 days', '7-day grace');
select is((public.billing_mark_past_due(:'org_a'::uuid) ->> 'changed')::boolean, false, 'dunning twice is a no-op');
select is(public.billing_entitlements(:'org_a'::uuid) ->> 'effectivePlanCode', 'growth', 'entitlements continue during grace');
select tests.authenticate_as(:'owner_a'::uuid);
select throws_like(format($f$select public.billing_change_plan(%L::uuid, 'pro')$f$, :'org_a'), 'BILLING_SUBSCRIPTION_PAST_DUE%', 'past due must settle first');
select tests.clear_auth();

select throws_like(format($f$select public.billing_record_platform_payment(%L::uuid, %L::uuid, null, gen_random_uuid(), 100, 'INR', now())$f$, :'org_a', :'inv_a2'), 'BILLING_PAYMENT_AMOUNT_MISMATCH%', 'short payment is rejected');
select public.billing_record_platform_payment(:'org_a'::uuid, :'inv_a2'::uuid, null, 'dddddddd-0000-4000-8000-000000000001', 1178820, 'INR', now(), 'corr-pay') as pay_a \gset
select is(:'pay_a'::jsonb -> 'invoice' ->> 'status', 'paid', 'invoice paid');
select is((:'pay_a'::jsonb ->> 'subscriptionRecovered')::boolean, true, 'payment ends dunning');
select is((select status from public.subscriptions where id = :'sub_a'::uuid), 'active', 'A active again');
select is((select grace_until from public.subscriptions where id = :'sub_a'::uuid), null::timestamptz, 'grace cleared');
select is((public.billing_record_platform_payment(:'org_a'::uuid, :'inv_a2'::uuid, null, 'dddddddd-0000-4000-8000-000000000001', 1178820, 'INR', now()) ->> 'changed')::boolean, false, 'same payment again is a no-op');
select throws_like(format($f$select public.billing_record_platform_payment(%L::uuid, %L::uuid, null, gen_random_uuid(), 1178820, 'INR', now())$f$, :'org_a', :'inv_a2'), 'BILLING_INVOICE_ALREADY_PAID%', 'a different payment on a paid invoice is an error');
select public.billing_record_platform_payment(:'org_b'::uuid, null, :'sub_b'::uuid, gen_random_uuid(), 117882, 'INR', now()) as pay_b \gset
select is(:'pay_b'::jsonb -> 'invoice' ->> 'id', :'inv_b1', 'payment by subscription settles the oldest due invoice');
select throws_like(format($f$select public.billing_record_platform_payment(%L::uuid, null, %L::uuid, gen_random_uuid(), 117882, 'INR', now())$f$, :'org_b', :'sub_b'), 'BILLING_INVOICE_NOT_FOUND%', 'nothing left to settle');

-- grace runs out: expiry, then the free fallback
select public.billing_mark_past_due(:'org_a'::uuid, 7);
update public.subscriptions set grace_until = now() - interval '1 second' where id = :'sub_a'::uuid;
select is((public.billing_renew_subscription(:'sub_a'::uuid)) ->> 'kind', 'expired', 'grace lapsed: expired');
select is(public.billing_entitlements(:'org_a'::uuid) ->> 'effectivePlanCode', 'starter', 'expired falls back to starter');

-- renewal of an active period and a scheduled downgrade
update public.subscriptions set current_period_end = now() - interval '1 second', current_period_start = now() - interval '1 month' where id = :'sub_b'::uuid;
select public.billing_renew_subscription(:'sub_b'::uuid) as renew_b \gset
select is(:'renew_b'::jsonb ->> 'kind', 'renewed', 'B renewed');
select is((:'renew_b'::jsonb -> 'invoice' ->> 'amount_minor')::bigint, 99900::bigint, 'B renewal invoice');
select is((:'renew_b'::jsonb -> 'subscription' ->> 'current_period_start')::timestamptz, now() - interval '1 second', 'periods stay contiguous');
select tests.authenticate_as(:'owner_b'::uuid);
select public.billing_change_plan(:'org_b'::uuid, 'starter');
select tests.clear_auth();
update public.subscriptions set current_period_start = now() - interval '1 month', current_period_end = now() - interval '1 second' where id = :'sub_b'::uuid;
select public.billing_renew_subscription(:'sub_b'::uuid) as down_b \gset
select is(:'down_b'::jsonb ->> 'kind', 'downgraded', 'scheduled downgrade applied at period end');
select is(:'down_b'::jsonb -> 'subscription' ->> 'plan_code', 'starter', 'B on starter');
select is(:'down_b'::jsonb -> 'invoice', 'null'::jsonb, 'free plan: no invoice');

-- -----------------------------------------------------------------------------
-- Platform admin: override subscriptions and edit plans
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'admin'::uuid);
select is((select count(*) from public.subscriptions), 2::bigint, 'platform admin sees every subscription');
-- operator functions are callable from the request-scoped client by platform admins (requireOperator)
select is((select count(*) from public.billing_due_subscriptions()), 0::bigint, 'platform admin can run the renewal query');
select is((public.billing_recover_subscription(:'org_b'::uuid) ->> 'changed')::boolean, false, 'platform admin can call the dunning functions');
select public.billing_admin_override_subscription(:'org_a'::uuid, 'pro', 'Partner programme', 'year', 'corr-admin') as ovr_a \gset
select is(:'ovr_a'::jsonb -> 'subscription' ->> 'status', 'active', 'override reactivates');
select is(:'ovr_a'::jsonb -> 'subscription' ->> 'plan_code', 'pro', 'override puts A on pro');
select is(:'ovr_a'::jsonb -> 'subscription' ->> 'override_reason', 'Partner programme', 'reason recorded');
select is(:'ovr_a'::jsonb -> 'subscription' ->> 'billing_cycle', 'year', 'cycle changed');
select throws_like(format($f$select public.billing_admin_override_subscription(%L::uuid, 'pro', 'x')$f$, :'org_a'), 'VALIDATION_FAILED%', 'override needs a reason');
select public.billing_admin_update_plan('{"code":"team","name":"Team","description":null,"priceMonthMinor":"49900","priceYearMinor":"499000","currency":"INR","trialDays":0,"isPublic":true,"sortOrder":15,"features":["pos","coupons"],"limits":{"staff":5,"products":null},"expectedVersion":null}'::jsonb) as plan_team \gset
select is(:'plan_team'::jsonb ->> 'code', 'team', 'plan created');
select is((:'plan_team'::jsonb ->> 'price_month_minor')::bigint, 49900::bigint, 'plan price stored');
select is(jsonb_array_length(:'plan_team'::jsonb -> 'plan_features'), 2, 'plan features stored');
select is((select max_value from public.plan_limits where plan_code = 'team' and limit_key = 'staff'), 5, 'plan limit stored');
select is((select max_value from public.plan_limits where plan_code = 'team' and limit_key = 'products'), null::integer, 'null limit means unlimited');
select throws_like($$select public.billing_admin_update_plan('{"code":"team","name":"Team","priceMonthMinor":1,"priceYearMinor":1,"features":[],"limits":{},"expectedVersion":null}'::jsonb)$$, 'BILLING_PLAN_EXISTS%', 'cannot create an existing plan');
select throws_like($$select public.billing_admin_update_plan('{"code":"team","name":"Team","priceMonthMinor":1,"priceYearMinor":1,"features":[],"limits":{},"expectedVersion":99}'::jsonb)$$, 'CONFLICT%', 'stale plan version is rejected');
select public.billing_admin_update_plan('{"code":"team","name":"Team Plus","priceMonthMinor":59900,"priceYearMinor":599000,"features":["pos"],"limits":{"staff":8},"expectedVersion":1}'::jsonb) as plan_team2 \gset
select is((:'plan_team2'::jsonb ->> 'version')::int, 2, 'plan version bumped');
select is(jsonb_array_length(:'plan_team2'::jsonb -> 'plan_features'), 1, 'features replaced');
select throws_like($$select public.billing_admin_update_plan('{"code":"Bad Code","name":"x","priceMonthMinor":1,"priceYearMinor":1,"features":[],"limits":{}}'::jsonb)$$, 'VALIDATION_FAILED%', 'bad plan code rejected');
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select throws_like($$select public.billing_admin_update_plan('{"code":"x1","name":"x","priceMonthMinor":1,"priceYearMinor":1}'::jsonb)$$, 'FORBIDDEN%', 'owners cannot edit plans');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Registration race: the OrganizationCreated handler (service) starts the chosen plan before the sign-up
-- flow asks for its trial; the untouched start becomes the trial and its first-period invoice is voided
-- -----------------------------------------------------------------------------
select tests.create_user('bill-owner-c@example.com') as owner_c \gset
select tests.create_org(:'owner_c'::uuid, 'bill-c') as org_c \gset
select is(public.billing_subscription(:'org_c'::uuid), null::jsonb, 'C: billing_subscription is null before registration');
select public.billing_start_subscription(:'org_c'::uuid, 'growth', 'month', null, 'corr-handler') as start_c \gset
select (:'start_c'::jsonb -> 'subscription' ->> 'id') as sub_c, (:'start_c'::jsonb -> 'invoice' ->> 'id') as inv_c \gset
select tests.authenticate_as(:'owner_c'::uuid);
select public.billing_start_subscription(:'org_c'::uuid, 'growth', 'month', 'pro', 'corr-signup') as trial_c \gset
select is(:'trial_c'::jsonb -> 'subscription' ->> 'id', :'sub_c', 'C: the same subscription row');
select is(:'trial_c'::jsonb -> 'subscription' ->> 'status', 'trialing', 'C: the untouched start became the trial');
select is(:'trial_c'::jsonb -> 'subscription' ->> 'plan_code', 'pro', 'C: trial runs on pro');
select is(:'trial_c'::jsonb -> 'subscription' ->> 'scheduled_plan_code', 'growth', 'C: converts to the chosen plan');
select is(:'trial_c'::jsonb -> 'invoice', 'null'::jsonb, 'C: no invoice during the trial');
select throws_like(format($f$select public.billing_start_subscription(%L::uuid, 'growth', 'month', 'pro')$f$, :'org_c'), 'BILLING_SUBSCRIPTION_EXISTS%', 'C: a touched subscription takes no trial');
select tests.clear_auth();
select is((select status from public.billing_invoices where id = :'inv_c'::uuid), 'void', 'C: the first-period invoice was voided');
select is((select array_agg(type order by type) from public.subscription_events where subscription_id = :'sub_c'::uuid), array['started', 'trial_started'], 'C: history holds the start and the trial');

-- -----------------------------------------------------------------------------
-- Invariants the database enforces on its own
-- -----------------------------------------------------------------------------
select throws_ok(format($f$insert into public.billing_invoices (organization_id, subscription_id, number, period_start, period_end, amount_minor, tax_minor, total_minor, due_at)
  values (%L::uuid, %L::uuid, 'X/2', now(), now() + interval '1 day', 100, 18, 100, now())$f$, :'org_a', :'sub_a'), '23514', null, 'total must equal amount plus tax');
select throws_ok(format($f$insert into public.billing_invoices (organization_id, subscription_id, number, period_start, period_end, amount_minor, tax_minor, total_minor, due_at, status)
  values (%L::uuid, %L::uuid, 'X/3', now(), now() + interval '1 day', 100, 18, 118, now(), 'paid')$f$, :'org_a', :'sub_a'), '23514', null, 'paid invoices carry payment id and date');
select throws_ok(format($f$update public.subscriptions set status = 'trialing', trial_ends_at = null where id = %L::uuid$f$, :'sub_a'), '23514', null, 'trialing requires trial_ends_at');
select throws_ok(format($f$update public.subscriptions set current_period_end = current_period_start where id = %L::uuid$f$, :'sub_a'), '23514', null, 'period end after start');
select throws_ok(format($f$insert into public.subscriptions (organization_id, plan_code, status, billing_cycle, current_period_start, current_period_end)
  values (%L::uuid, 'pro', 'active', 'month', now(), now() + interval '1 month')$f$, :'org_a'), '23505', null, 'one subscription per organization');
select is((select count(*) from public.subscription_events where subscription_id = :'sub_a'::uuid), 12::bigint, 'A history is complete');

-- -----------------------------------------------------------------------------
-- Grants. Supabase's default privileges hand anon, authenticated and service_role EXECUTE on every
-- new function and every privilege on every new table, so the migration revokes each by name and
-- grants back exactly its callers. The matrix lists every billing function; an unlisted one fails.
-- -----------------------------------------------------------------------------
with matrix(fn, anon_may, authenticated_may, service_may) as (values
  ('public.billing_proration(bigint, bigint, timestamptz, timestamptz, timestamptz)', true, true, true),
  ('public.billing_start_subscription(uuid, text, text, text, text)', false, true, true),
  ('public.billing_change_plan(uuid, text, boolean, integer, text)', false, true, true),
  ('public.billing_cancel_subscription(uuid, integer, text)', false, true, true),
  ('public.billing_usage(uuid, text[])', false, true, true),
  ('public.billing_subscription(uuid)', false, true, true),
  ('public.billing_entitlements(uuid)', false, true, true),
  ('public.billing_report_limit_reached(uuid, text, integer, integer, text)', false, true, true),
  ('public.billing_admin_override_subscription(uuid, text, text, text, text)', false, true, true),
  ('public.billing_admin_update_plan(jsonb)', false, true, true),
  ('public.billing_due_subscriptions(timestamptz, integer)', false, true, true),
  ('public.billing_renew_subscription(uuid, text, timestamptz)', false, true, true),
  ('public.billing_mark_past_due(uuid, integer, text)', false, true, true),
  ('public.billing_recover_subscription(uuid, text)', false, true, true),
  ('public.billing_record_platform_payment(uuid, uuid, uuid, uuid, bigint, char, timestamptz, text)', false, true, true),
  ('public.billing_attach_invoice_pdf(uuid, uuid)', false, true, true),
  ('app.billing_days_ceil(timestamptz, timestamptz)', true, true, true),
  ('app.billing_share(bigint, integer, integer)', true, true, true),
  ('app.billing_is_service()', false, false, false),
  ('app.billing_can_manage(uuid)', false, false, false),
  ('app.billing_is_member_or_service(uuid)', false, false, false),
  ('app.billing_is_admin_or_service()', false, false, false),
  ('app.billing_fallback_plan()', false, false, false),
  ('app.billing_iso(timestamptz)', false, false, false),
  ('app.billing_add_cycle(timestamptz, text)', false, false, false),
  ('app.billing_tax_minor(bigint)', false, false, false),
  ('app.billing_plan_price(public.plans, text)', false, false, false),
  ('app.billing_transition(text, text)', false, false, false),
  ('app.billing_change_reason(text)', false, false, false),
  ('app.billing_change_notifies(text)', false, false, false),
  ('app.billing_log_change(public.subscriptions, text, text, text, bigint, timestamptz, text)', false, false, false),
  ('app.billing_issue_invoice(uuid, uuid, text, timestamptz, timestamptz, bigint, char, timestamptz)', false, false, false),
  ('app.billing_plan_json(text)', false, false, false),
  ('app.billing_write_json(public.subscriptions, public.billing_invoices, boolean)', false, false, false),
  ('app.billing_count_table(text, text[], text, uuid, timestamptz)', false, false, false),
  ('app.billing_count(text, uuid, timestamptz)', false, false, false)
), problems as (
  select r.role || ' ' || m.fn as problem
  from matrix m
  cross join lateral (values ('anon', m.anon_may), ('authenticated', m.authenticated_may), ('service_role', m.service_may)) as r(role, expected)
  where has_function_privilege(r.role, m.fn, 'execute') <> r.expected
  union all
  select 'unlisted ' || p.oid::regprocedure::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'app') and p.proname like 'billing\_%'
    and p.oid not in (select m.fn::regprocedure::oid from matrix m)
)
select is((select array_agg(problem order by problem) from problems), null::text[],
  'execute grants match the matrix for every billing-plans function');
select is(
  (select array_agg(r.role || ' ' || t.tbl || ' ' || p.priv order by t.tbl, r.role, p.priv)
   from (values ('public.plans', array['select'], array['select', 'insert', 'update', 'delete']),
                ('public.plan_features', array['select'], array['select', 'insert', 'update', 'delete']),
                ('public.plan_limits', array['select'], array['select', 'insert', 'update', 'delete']),
                ('public.subscriptions', array[]::text[], array['select']),
                ('public.subscription_events', array[]::text[], array['select']),
                ('public.billing_invoices', array[]::text[], array['select'])) as t(tbl, anon_privs, member_privs)
   cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger'), ('maintain')) as p(priv)
   cross join (values ('anon'), ('authenticated')) as r(role)
   where has_table_privilege(r.role, t.tbl, p.priv)
         <> (p.priv = any (case when r.role = 'anon' then t.anon_privs else t.member_privs end))),
  null::text[], 'anon reads the plan tables only; members hold exactly the operations their policies allow');
select tests.authenticate_as_anon();
select is((public.billing_proration(30000, 100000, '2026-01-01T00:00:00Z', '2026-01-31T00:00:00Z', '2026-01-16T00:00:00Z') ->> 'totalDays')::integer, 30,
  'visitors can preview proration (pricing page)');
select throws_ok(format($f$select public.billing_record_platform_payment(%L::uuid, null, %L::uuid, gen_random_uuid(), 1, 'INR', now())$f$, :'org_a', :'sub_a'),
  '42501', null, 'anon cannot record a platform payment');
select tests.clear_auth();

select * from finish();
rollback;
