-- =============================================================================
-- billing-plans: plans as data (features + limits), one subscription per organization (trials,
-- proration, scheduled downgrades, renewals, dunning), usage meters, entitlements and platform
-- invoices. LLD: docs/modules/billing-plans.md. Every formula here mirrors the TypeScript domain in
-- packages/modules/billing-plans/src/domain (proration, cycle arithmetic, tax, status machine), and
-- the pgTAP suite proves they agree on fixed inputs.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.plans (
  code text primary key check (code ~ '^[a-z][a-z0-9_]{1,31}$'),
  name text not null check (length(name) between 2 and 80),
  description text,
  price_month_minor bigint not null check (price_month_minor >= 0),
  price_year_minor bigint not null check (price_year_minor >= 0),
  currency char(3) not null default 'INR',
  trial_days integer not null default 0 check (trial_days between 0 and 365),
  is_public boolean not null default true,
  sort_order integer not null default 0,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.plans is 'Plans are data: prices, trial length, and (via plan_features/plan_limits) what they unlock. Retire a plan with is_public = false; rows are never deleted because subscriptions reference them.';
-- explain: sign-up and upgrade prompts list public plans in display order.
create index plans_public_sort_idx on public.plans (sort_order, code) where is_public;
select app.add_standard_triggers('public.plans');

create table public.plan_features (
  plan_code text not null references public.plans (code) on delete cascade,
  feature_key text not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (plan_code, feature_key)
);
comment on table public.plan_features is 'Feature flags per plan; keys are the FEATURE_KEYS vocabulary of @pravah/kernel.';
select app.add_standard_triggers('public.plan_features');

create table public.plan_limits (
  plan_code text not null references public.plans (code) on delete cascade,
  limit_key text not null,
  -- null = unlimited
  max_value integer check (max_value is null or max_value >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (plan_code, limit_key)
);
comment on table public.plan_limits is 'Numeric limits per plan (null = unlimited); keys are the LIMIT_KEYS vocabulary of @pravah/kernel.';
select app.add_standard_triggers('public.plan_limits');

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations (id) on delete cascade,
  plan_code text not null references public.plans (code),
  status text not null check (status in ('trialing', 'active', 'past_due', 'cancelled', 'expired')),
  billing_cycle text not null default 'month' check (billing_cycle in ('month', 'year')),
  current_period_start timestamptz not null,
  current_period_end timestamptz not null,
  trial_ends_at timestamptz,
  -- plan that takes over at scheduled_at (period end for downgrades, trial end for trials)
  scheduled_plan_code text references public.plans (code),
  scheduled_at timestamptz,
  cancel_at_period_end boolean not null default false,
  -- while past due, entitlements continue until this instant; then the subscription expires
  grace_until timestamptz,
  override_reason text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (current_period_end > current_period_start),
  check (status <> 'trialing' or trial_ends_at is not null),
  check (status <> 'past_due' or grace_until is not null),
  check ((scheduled_plan_code is null) = (scheduled_at is null))
);
comment on table public.subscriptions is 'One per organization. Writes go through the billing_* functions (ADR-0005); RLS grants reads to billing managers and platform admins.';
create index subscriptions_plan_code_idx on public.subscriptions (plan_code);
-- explain: the renewal job scans each status by its own deadline column.
create index subscriptions_due_active_idx on public.subscriptions (current_period_end) where status = 'active';
create index subscriptions_due_trial_idx on public.subscriptions (trial_ends_at) where status = 'trialing';
create index subscriptions_due_grace_idx on public.subscriptions (grace_until) where status = 'past_due';
select app.add_standard_triggers('public.subscriptions');

create table public.subscription_events (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  type text not null check (type in (
    'started', 'trial_started', 'upgraded', 'downgrade_scheduled', 'schedule_cleared', 'downgraded',
    'trial_plan_scheduled', 'trial_converted', 'renewed', 'trial_ended', 'cancel_scheduled', 'cancelled',
    'past_due', 'recovered', 'expired', 'admin_override')),
  from_plan text,
  to_plan text not null,
  proration_minor bigint not null default 0,
  reason text not null,
  at timestamptz not null default now(),
  actor uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.subscription_events is 'Append-only history of a subscription (audit trail and billing-page timeline).';
create index subscription_events_subscription_id_idx on public.subscription_events (subscription_id, at desc);
create index subscription_events_organization_id_idx on public.subscription_events (organization_id, at desc);
select app.add_standard_triggers('public.subscription_events');

create table public.billing_invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  subscription_id uuid not null references public.subscriptions (id),
  number text not null,
  kind text not null default 'subscription' check (kind in ('subscription', 'proration')),
  period_start timestamptz not null,
  period_end timestamptz not null,
  amount_minor bigint not null check (amount_minor >= 0),
  tax_minor bigint not null check (tax_minor >= 0),
  total_minor bigint not null,
  currency char(3) not null default 'INR',
  status text not null default 'due' check (status in ('draft', 'due', 'paid', 'void')),
  due_at timestamptz not null,
  paid_at timestamptz,
  payment_id uuid,
  pdf_file_id uuid,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (organization_id, number),
  check (total_minor = amount_minor + tax_minor),
  check (period_end > period_start),
  check (status <> 'paid' or (paid_at is not null and payment_id is not null))
);
comment on table public.billing_invoices is 'What the business owes the platform. Financial: never deleted, voided instead. Settled by the payments module through billing_record_platform_payment.';
create index billing_invoices_organization_id_idx on public.billing_invoices (organization_id, created_at desc);
-- explain: payments referencing a subscription settle its oldest due invoice.
create index billing_invoices_due_idx on public.billing_invoices (subscription_id, due_at) where status = 'due';
create index billing_invoices_payment_id_idx on public.billing_invoices (payment_id) where payment_id is not null;
select app.add_standard_triggers('public.billing_invoices');

-- -----------------------------------------------------------------------------
-- Seed: the default plans of SPEC "Plans and entitlements" (editable by the platform admin)
-- -----------------------------------------------------------------------------
insert into public.plans (code, name, description, price_month_minor, price_year_minor, currency, trial_days, is_public, sort_order) values
  ('starter', 'Starter', 'Free forever: billing, basic stock, coupons and a marketplace listing', 0, 0, 'INR', 0, true, 10),
  ('growth', 'Growth', 'Full accounting, inventory and POS, vouchers, gifts and loyalty', 99900, 999000, 'INR', 0, true, 20),
  ('pro', 'Pro', 'Everything, unlimited: draws, instant win, referrals, API, analytics', 299900, 2999000, 'INR', 14, true, 30);

insert into public.plan_features (plan_code, feature_key) values
  ('starter', 'accounting.basic'), ('starter', 'inventory.basic'), ('starter', 'coupons'),
  ('growth', 'accounting.basic'), ('growth', 'inventory.basic'), ('growth', 'coupons'),
  ('growth', 'accounting.full'), ('growth', 'inventory.full'), ('growth', 'pos'), ('growth', 'vouchers'),
  ('growth', 'gifts'), ('growth', 'loyalty'), ('growth', 'marketplace.showcase'),
  ('pro', 'accounting.basic'), ('pro', 'inventory.basic'), ('pro', 'coupons'),
  ('pro', 'accounting.full'), ('pro', 'inventory.full'), ('pro', 'pos'), ('pro', 'vouchers'),
  ('pro', 'gifts'), ('pro', 'loyalty'), ('pro', 'marketplace.showcase'),
  ('pro', 'accounting.advanced'), ('pro', 'inventory.advanced'), ('pro', 'lucky_draws'), ('pro', 'instant_win'),
  ('pro', 'referrals'), ('pro', 'campaign_simulation'), ('pro', 'marketplace.priority'), ('pro', 'marketplace.custom_theme'),
  ('pro', 'api_access'), ('pro', 'advanced_analytics'), ('pro', 'priority_support'), ('pro', 'accountant_workspace'),
  ('pro', 'multi_branch_consolidation');

insert into public.plan_limits (plan_code, limit_key, max_value) values
  ('starter', 'locations', 1), ('starter', 'staff', 2), ('starter', 'products', 50), ('starter', 'invoices_per_month', 100), ('starter', 'active_campaigns', 1),
  ('growth', 'locations', 3), ('growth', 'staff', 10), ('growth', 'products', null), ('growth', 'invoices_per_month', 2000), ('growth', 'active_campaigns', 5),
  ('pro', 'locations', null), ('pro', 'staff', null), ('pro', 'products', null), ('pro', 'invoices_per_month', null), ('pro', 'active_campaigns', null);

-- -----------------------------------------------------------------------------
-- Helpers (app schema): caller checks, calendar, money, status machine, json shapes
-- -----------------------------------------------------------------------------
-- The service role (jobs, event worker, direct connections) has no user; PostgREST always sets a role claim.
create or replace function app.billing_is_service() returns boolean
language sql stable as $$
  select coalesce(auth.role(), '') in ('service_role', '')
$$;

create or replace function app.billing_can_manage(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.billing_is_service() or app.is_platform_admin() or app.has_permission(p_org, 'billing.manage')
$$;

create or replace function app.billing_is_member_or_service(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.billing_is_service() or app.is_platform_admin() or app.is_member(p_org)
$$;

create or replace function app.billing_is_admin_or_service() returns boolean
language sql stable security definer set search_path = public as $$
  select app.billing_is_service() or app.is_platform_admin()
$$;

-- Free plan every organization falls back to (FALLBACK_PLAN_CODE in TypeScript).
create or replace function app.billing_fallback_plan() returns text
language sql immutable as $$ select 'starter'::text $$;

-- ISO-8601 UTC with milliseconds, the shape the event catalog validates.
create or replace function app.billing_iso(p_at timestamptz) returns text
language sql immutable as $$
  select to_char(p_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

-- One billing cycle in UTC calendar terms; day of month clamps like addBillingCycle in TypeScript.
create or replace function app.billing_add_cycle(p_from timestamptz, p_cycle text) returns timestamptz
language sql immutable as $$
  select ((p_from at time zone 'utc') + case when p_cycle = 'year' then interval '1 year' else interval '1 month' end) at time zone 'utc'
$$;

-- Whole days from a to b, any started day counts, never negative (daysBetweenCeil).
create or replace function app.billing_days_ceil(p_from timestamptz, p_to timestamptz) returns integer
language sql immutable as $$
  select greatest(0, ceil(extract(epoch from (p_to - p_from)) / 86400.0))::integer
$$;

-- price x remaining / total with HALF_UP rounding on integers (Money.multiplyRational).
create or replace function app.billing_share(p_price bigint, p_remaining integer, p_total integer) returns bigint
language sql immutable as $$
  select ((p_price * p_remaining) * 2 + p_total) / (p_total * 2)
$$;

-- Platform fees attract 18% GST (PLATFORM_GST_BASIS_POINTS), HALF_UP.
create or replace function app.billing_tax_minor(p_amount bigint) returns bigint
language sql immutable as $$
  select (p_amount * 1800 * 2 + 10000) / 20000
$$;

create or replace function app.billing_plan_price(p_plan public.plans, p_cycle text) returns bigint
language sql immutable as $$
  select case when p_cycle = 'year' then p_plan.price_year_minor else p_plan.price_month_minor end
$$;

-- The status machine of SubscriptionProps (SUBSCRIPTION_TRANSITIONS). Raises on an invalid move.
create or replace function app.billing_transition(p_from text, p_event text) returns text
language plpgsql immutable as $$
declare
  v_to text := case
    when p_from = 'trialing' and p_event = 'trial_end' then 'active'
    when p_from = 'trialing' and p_event = 'cancel' then 'cancelled'
    when p_from = 'active' and p_event = 'payment_failed' then 'past_due'
    when p_from = 'active' and p_event = 'cancel' then 'cancelled'
    when p_from = 'past_due' and p_event = 'payment_recovered' then 'active'
    when p_from = 'past_due' and p_event = 'expire' then 'expired'
    when p_from = 'past_due' and p_event = 'cancel' then 'cancelled'
    when p_from in ('cancelled', 'expired') and p_event = 'reactivate' then 'active'
  end;
begin
  if v_to is null then
    raise exception 'INVALID_STATE_TRANSITION: subscription % cannot %', p_from, p_event;
  end if;
  return v_to;
end $$;

-- SUBSCRIPTION_CHANGE_META: the SubscriptionChanged reason per change type, and whether it is published.
create or replace function app.billing_change_reason(p_type text) returns text
language sql immutable as $$
  select case p_type
    when 'started' then 'registration' when 'trial_started' then 'registration'
    when 'upgraded' then 'upgrade'
    when 'downgrade_scheduled' then 'downgrade' when 'schedule_cleared' then 'downgrade' when 'downgraded' then 'downgrade'
    when 'trial_plan_scheduled' then 'trial_ended' when 'trial_converted' then 'trial_ended' when 'trial_ended' then 'trial_ended'
    when 'renewed' then 'renewal' when 'recovered' then 'renewal'
    when 'cancel_scheduled' then 'cancellation' when 'cancelled' then 'cancellation'
    when 'past_due' then 'payment_failed' when 'expired' then 'payment_failed'
    when 'admin_override' then 'admin_override'
  end
$$;

create or replace function app.billing_change_notifies(p_type text) returns boolean
language sql immutable as $$
  select p_type not in ('downgrade_scheduled', 'schedule_cleared', 'trial_plan_scheduled', 'cancel_scheduled')
$$;

-- Appends the history row and, when entitlements changed, the SubscriptionChanged event (same transaction).
create or replace function app.billing_log_change(
  p_sub public.subscriptions,
  p_type text,
  p_from text,
  p_to text,
  p_proration bigint,
  p_at timestamptz,
  p_correlation text
) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.subscription_events (subscription_id, organization_id, type, from_plan, to_plan, proration_minor, reason, at, actor)
  values (p_sub.id, p_sub.organization_id, p_type, p_from, p_to, coalesce(p_proration, 0), app.billing_change_reason(p_type), p_at, auth.uid());
  if app.billing_change_notifies(p_type) then
    perform app.append_event('SubscriptionChanged', 1, p_sub.organization_id, auth.uid(), jsonb_build_object(
      'organizationId', p_sub.organization_id,
      'subscriptionId', p_sub.id,
      'fromPlanCode', p_from,
      'toPlanCode', p_to,
      'status', p_sub.status,
      'effectiveAt', app.billing_iso(p_at),
      'trialEndsAt', app.billing_iso(p_sub.trial_ends_at),
      'reason', app.billing_change_reason(p_type)
    ), p_correlation);
  end if;
end $$;

-- Issues a due platform invoice with a gapless PRV number; amount is exclusive of GST.
create or replace function app.billing_issue_invoice(
  p_org uuid,
  p_subscription uuid,
  p_kind text,
  p_period_start timestamptz,
  p_period_end timestamptz,
  p_amount bigint,
  p_currency char(3),
  p_due_at timestamptz
) returns public.billing_invoices
language plpgsql security definer set search_path = public as $$
declare
  v_tax bigint := app.billing_tax_minor(p_amount);
  v_number text := app.next_document_number(p_org, 'platform_invoice', app.fiscal_year((now() at time zone 'utc')::date), 'PRV', 4);
  v_inv public.billing_invoices;
begin
  insert into public.billing_invoices (organization_id, subscription_id, number, kind, period_start, period_end, amount_minor, tax_minor, total_minor, currency, status, due_at)
  values (p_org, p_subscription, v_number, p_kind, p_period_start, p_period_end, p_amount, v_tax, p_amount + v_tax, p_currency, 'due', p_due_at)
  returning * into v_inv;
  return v_inv;
end $$;

create or replace function app.billing_plan_json(p_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(p) || jsonb_build_object(
    'plan_features', coalesce((select jsonb_agg(to_jsonb(f)) from public.plan_features f where f.plan_code = p.code), '[]'::jsonb),
    'plan_limits', coalesce((select jsonb_agg(to_jsonb(l)) from public.plan_limits l where l.plan_code = p.code), '[]'::jsonb)
  )
  from public.plans p where p.code = p_code
$$;

create or replace function app.billing_write_json(p_sub public.subscriptions, p_inv public.billing_invoices, p_changed boolean) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'subscription', to_jsonb(p_sub),
    'invoice', case when p_inv.id is null then null else to_jsonb(p_inv) end,
    'changed', p_changed
  )
$$;

-- -----------------------------------------------------------------------------
-- Proration (public so clients and pgTAP can preview it). Formula, defined once in the LLD:
--   totalDays     = max(1, ceil((periodEnd - periodStart) / 1 day))
--   remainingDays = min(totalDays, max(0, ceil((periodEnd - now) / 1 day)))
--   credit        = roundHalfUp(currentPrice x remainingDays / totalDays)
--   charge        = roundHalfUp(newPrice x remainingDays / totalDays)
--   net           = max(charge - credit, 0)
-- -----------------------------------------------------------------------------
create or replace function public.billing_proration(
  p_current_minor bigint,
  p_new_minor bigint,
  p_period_start timestamptz,
  p_period_end timestamptz,
  p_now timestamptz
) returns jsonb
language plpgsql immutable as $$
declare
  v_total integer := greatest(1, app.billing_days_ceil(p_period_start, p_period_end));
  v_remaining integer;
  v_credit bigint;
  v_charge bigint;
begin
  v_remaining := least(v_total, app.billing_days_ceil(p_now, p_period_end));
  v_credit := app.billing_share(p_current_minor, v_remaining, v_total);
  v_charge := app.billing_share(p_new_minor, v_remaining, v_total);
  return jsonb_build_object(
    'totalDays', v_total,
    'remainingDays', v_remaining,
    'creditMinor', v_credit,
    'chargeMinor', v_charge,
    'netMinor', greatest(v_charge - v_credit, 0)
  );
end $$;
grant execute on function public.billing_proration(bigint, bigint, timestamptz, timestamptz, timestamptz) to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Commands for billing managers (security definer, re-checking the domain rules)
-- -----------------------------------------------------------------------------
-- Registration: the chosen plan starts now, or a trial of a higher tier that converts to it.
-- A cancelled or expired organization subscribes again on the same row (reactivate), never with a trial
-- (trials are a registration offer). The OrganizationCreated handler may start the chosen plan before the
-- sign-up flow asks for its trial: an untouched first start on the same plan then becomes the trial and
-- its first-period invoice is voided (Subscription.adoptTrial in TypeScript).
create or replace function public.billing_start_subscription(
  p_org uuid,
  p_plan text,
  p_cycle text default 'month',
  p_trial_plan text default null,
  p_correlation text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_now timestamptz := now();
  v_plan public.plans;
  v_trial public.plans;
  v_existing public.subscriptions;
  v_sub public.subscriptions;
  v_inv public.billing_invoices;
  v_from text;
  v_trial_end timestamptz;
  v_price bigint;
begin
  if not app.billing_can_manage(p_org) then
    raise exception 'FORBIDDEN: billing.manage required';
  end if;
  if p_cycle not in ('month', 'year') then
    raise exception 'VALIDATION_FAILED: billing cycle must be month or year';
  end if;
  select * into v_plan from public.plans where code = p_plan;
  if v_plan.code is null then
    raise exception 'BILLING_PLAN_NOT_FOUND: %', p_plan;
  end if;
  if not v_plan.is_public and not app.billing_is_admin_or_service() then
    raise exception 'BILLING_PLAN_NOT_PUBLIC: %', p_plan;
  end if;
  if p_trial_plan is not null then
    select * into v_trial from public.plans where code = p_trial_plan;
    if v_trial.code is null then
      raise exception 'BILLING_PLAN_NOT_FOUND: %', p_trial_plan;
    end if;
    -- the same visibility rule as the chosen plan: a hidden or retired plan is no trial offer either
    if not v_trial.is_public and not app.billing_is_admin_or_service() then
      raise exception 'BILLING_PLAN_NOT_PUBLIC: %', p_trial_plan;
    end if;
    if v_trial.trial_days <= 0 then
      raise exception 'BILLING_TRIAL_NOT_AVAILABLE: %', p_trial_plan;
    end if;
    if app.billing_plan_price(v_trial, p_cycle) < app.billing_plan_price(v_plan, p_cycle) then
      raise exception 'BILLING_TRIAL_PLAN_NOT_HIGHER: % is below %', p_trial_plan, p_plan;
    end if;
    v_trial_end := v_now + make_interval(days => v_trial.trial_days);
  end if;
  select * into v_existing from public.subscriptions where organization_id = p_org for update;
  if v_existing.id is not null then
    if v_existing.status in ('cancelled', 'expired') then
      if p_trial_plan is not null then
        raise exception 'BILLING_TRIAL_NOT_AVAILABLE: trials are offered at registration only';
      end if;
      perform app.billing_transition(v_existing.status, 'reactivate');
    elsif p_trial_plan is not null and v_existing.plan_code = v_plan.code and v_existing.status = 'active'
      and v_existing.version = 1 and v_existing.trial_ends_at is null and v_existing.scheduled_plan_code is null
      and not v_existing.cancel_at_period_end and v_existing.grace_until is null then
      -- an untouched first start (isUntouchedStart) becomes the trial; the trial replaces its first period
      update public.billing_invoices set status = 'void' where subscription_id = v_existing.id and status = 'due';
    else
      raise exception 'BILLING_SUBSCRIPTION_EXISTS: %', v_existing.status;
    end if;
    v_from := v_existing.plan_code;
  end if;
  insert into public.subscriptions as s (organization_id, plan_code, status, billing_cycle, current_period_start, current_period_end,
    trial_ends_at, scheduled_plan_code, scheduled_at, cancel_at_period_end, grace_until, override_reason)
  values (p_org, coalesce(v_trial.code, v_plan.code), case when p_trial_plan is null then 'active' else 'trialing' end, p_cycle,
    v_now, coalesce(v_trial_end, app.billing_add_cycle(v_now, p_cycle)), v_trial_end,
    case when p_trial_plan is null then null else v_plan.code end, v_trial_end, false, null, null)
  on conflict (organization_id) do update set
    plan_code = excluded.plan_code, status = excluded.status, billing_cycle = excluded.billing_cycle,
    current_period_start = excluded.current_period_start, current_period_end = excluded.current_period_end,
    trial_ends_at = excluded.trial_ends_at, scheduled_plan_code = excluded.scheduled_plan_code, scheduled_at = excluded.scheduled_at,
    cancel_at_period_end = false, grace_until = null, override_reason = null
  returning * into v_sub;
  perform app.billing_log_change(v_sub, case when p_trial_plan is null then 'started' else 'trial_started' end, v_from, v_sub.plan_code, 0, v_now, p_correlation);
  if p_trial_plan is null then
    v_price := app.billing_plan_price(v_plan, p_cycle);
    if v_price > 0 then
      v_inv := app.billing_issue_invoice(p_org, v_sub.id, 'subscription', v_now, v_sub.current_period_end, v_price, v_plan.currency, v_now + interval '7 days');
    end if;
  end if;
  return app.billing_write_json(v_sub, v_inv, true);
end $$;

-- Upgrades apply now with a prorated invoice; downgrades wait for the period end unless immediate;
-- during a trial the change picks the conversion plan unless immediate. Same rules as planChange().
create or replace function public.billing_change_plan(
  p_org uuid,
  p_plan text,
  p_immediate boolean default false,
  p_expected_version integer default null,
  p_correlation text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_now timestamptz := now();
  v_sub public.subscriptions;
  v_cur public.plans;
  v_new public.plans;
  v_inv public.billing_invoices;
  v_from text;
  v_type text;
  v_kind text;
  v_pro jsonb;
  v_net bigint := 0;
  v_end timestamptz;
  v_price bigint;
begin
  if not app.billing_can_manage(p_org) then
    raise exception 'FORBIDDEN: billing.manage required';
  end if;
  select * into v_sub from public.subscriptions where organization_id = p_org for update;
  if v_sub.id is null then
    raise exception 'BILLING_SUBSCRIPTION_NOT_FOUND: %', p_org;
  end if;
  if p_expected_version is not null and v_sub.version <> p_expected_version then
    raise exception 'CONFLICT: expected version %, found %', p_expected_version, v_sub.version;
  end if;
  select * into v_new from public.plans where code = p_plan;
  if v_new.code is null then
    raise exception 'BILLING_PLAN_NOT_FOUND: %', p_plan;
  end if;
  if not v_new.is_public and not app.billing_is_admin_or_service() then
    raise exception 'BILLING_PLAN_NOT_PUBLIC: %', p_plan;
  end if;
  select * into v_cur from public.plans where code = v_sub.plan_code;
  if v_sub.status in ('cancelled', 'expired') then
    raise exception 'INVALID_STATE_TRANSITION: subscription % cannot change_plan', v_sub.status;
  end if;
  if v_sub.status = 'past_due' then
    raise exception 'BILLING_SUBSCRIPTION_PAST_DUE: settle the outstanding invoice first';
  end if;
  v_from := v_sub.plan_code;
  if p_plan = v_sub.plan_code then
    if v_sub.scheduled_plan_code is null then
      raise exception 'BILLING_SAME_PLAN: %', p_plan;
    end if;
    update public.subscriptions set scheduled_plan_code = null, scheduled_at = null where id = v_sub.id returning * into v_sub;
    v_type := 'schedule_cleared'; v_kind := 'schedule_cleared';
  elsif v_sub.status = 'trialing' then
    if not p_immediate then
      update public.subscriptions set scheduled_plan_code = p_plan, scheduled_at = trial_ends_at where id = v_sub.id returning * into v_sub;
      v_type := 'trial_plan_scheduled'; v_kind := 'trial_plan_scheduled';
    else
      v_end := app.billing_add_cycle(v_now, v_sub.billing_cycle);
      update public.subscriptions set status = app.billing_transition(status, 'trial_end'), plan_code = p_plan, trial_ends_at = null,
        scheduled_plan_code = null, scheduled_at = null, current_period_start = v_now, current_period_end = v_end
      where id = v_sub.id returning * into v_sub;
      v_type := 'trial_converted'; v_kind := 'trial_converted';
      v_price := app.billing_plan_price(v_new, v_sub.billing_cycle);
      if v_price > 0 then
        v_inv := app.billing_issue_invoice(p_org, v_sub.id, 'subscription', v_now, v_end, v_price, v_new.currency, v_now + interval '7 days');
      end if;
    end if;
  elsif app.billing_plan_price(v_new, v_sub.billing_cycle) > app.billing_plan_price(v_cur, v_sub.billing_cycle) then
    v_pro := public.billing_proration(app.billing_plan_price(v_cur, v_sub.billing_cycle), app.billing_plan_price(v_new, v_sub.billing_cycle),
      v_sub.current_period_start, v_sub.current_period_end, v_now) || jsonb_build_object('currency', v_new.currency);
    v_net := (v_pro ->> 'netMinor')::bigint;
    update public.subscriptions set plan_code = p_plan, scheduled_plan_code = null, scheduled_at = null where id = v_sub.id returning * into v_sub;
    v_type := 'upgraded'; v_kind := 'upgrade';
    if v_net > 0 then
      v_inv := app.billing_issue_invoice(p_org, v_sub.id, 'proration', v_now, v_sub.current_period_end, v_net, v_new.currency, v_now + interval '7 days');
    end if;
  elsif p_immediate then
    update public.subscriptions set plan_code = p_plan, scheduled_plan_code = null, scheduled_at = null where id = v_sub.id returning * into v_sub;
    v_type := 'downgraded'; v_kind := 'downgrade_immediate';
  else
    update public.subscriptions set scheduled_plan_code = p_plan, scheduled_at = current_period_end where id = v_sub.id returning * into v_sub;
    v_type := 'downgrade_scheduled'; v_kind := 'downgrade_scheduled';
  end if;
  perform app.billing_log_change(v_sub, v_type, v_from, p_plan, v_net, v_now, p_correlation);
  return app.billing_write_json(v_sub, v_inv, true) || jsonb_build_object('kind', v_kind, 'proration', v_pro);
end $$;

-- Cancellation takes effect at the period (or trial) end; asking twice is a no-op.
create or replace function public.billing_cancel_subscription(
  p_org uuid,
  p_expected_version integer default null,
  p_correlation text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_now timestamptz := now();
  v_sub public.subscriptions;
  v_inv public.billing_invoices;
begin
  if not app.billing_can_manage(p_org) then
    raise exception 'FORBIDDEN: billing.manage required';
  end if;
  select * into v_sub from public.subscriptions where organization_id = p_org for update;
  if v_sub.id is null then
    raise exception 'BILLING_SUBSCRIPTION_NOT_FOUND: %', p_org;
  end if;
  if p_expected_version is not null and v_sub.version <> p_expected_version then
    raise exception 'CONFLICT: expected version %, found %', p_expected_version, v_sub.version;
  end if;
  if v_sub.status in ('cancelled', 'expired') then
    raise exception 'INVALID_STATE_TRANSITION: subscription % cannot cancel', v_sub.status;
  end if;
  if v_sub.cancel_at_period_end then
    return app.billing_write_json(v_sub, v_inv, false);
  end if;
  update public.subscriptions set cancel_at_period_end = true, scheduled_plan_code = null, scheduled_at = null where id = v_sub.id returning * into v_sub;
  perform app.billing_log_change(v_sub, 'cancel_scheduled', v_sub.plan_code, v_sub.plan_code, 0, v_now, p_correlation);
  return app.billing_write_json(v_sub, v_inv, true);
end $$;

-- -----------------------------------------------------------------------------
-- Service-role commands: the renewal job, dunning, payments
-- -----------------------------------------------------------------------------
create or replace function public.billing_due_subscriptions(p_now timestamptz default now(), p_limit integer default 100)
returns setof public.subscriptions
language plpgsql security definer set search_path = public as $$
begin
  if not app.billing_is_admin_or_service() then
    raise exception 'FORBIDDEN: service role only';
  end if;
  return query
    select * from public.subscriptions s
    where (s.status = 'trialing' and s.trial_ends_at <= p_now)
       or (s.status = 'active' and s.current_period_end <= p_now)
       or (s.status = 'past_due' and s.grace_until <= p_now)
    order by case s.status when 'trialing' then s.trial_ends_at when 'active' then s.current_period_end else s.grace_until end
    limit p_limit;
end $$;

-- One renewal step (renewal() in TypeScript): trial end, cancellation, scheduled downgrade, renewal, expiry.
-- It does not look at earlier invoices: dunning starts only from PaymentFailed (billing_mark_past_due).
-- TODO(later-overdue-sweep): the payments module's dunning job marks subscriptions with an invoice past
-- due_at as past_due before this runs, so an organization that never attempts payment cannot keep renewing.
create or replace function public.billing_renew_subscription(
  p_subscription uuid,
  p_correlation text default null,
  p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_sub public.subscriptions;
  v_target public.plans;
  v_inv public.billing_invoices;
  v_from text;
  v_type text;
  v_kind text;
  v_start timestamptz;
  v_end timestamptz;
  v_price bigint;
  v_due boolean;
begin
  if not app.billing_is_admin_or_service() then
    raise exception 'FORBIDDEN: service role only';
  end if;
  select * into v_sub from public.subscriptions where id = p_subscription for update;
  if v_sub.id is null then
    raise exception 'BILLING_SUBSCRIPTION_NOT_FOUND: %', p_subscription;
  end if;
  v_due := case v_sub.status
    when 'trialing' then v_sub.trial_ends_at <= p_now
    when 'active' then v_sub.current_period_end <= p_now
    when 'past_due' then v_sub.grace_until <= p_now
    else false end;
  if not coalesce(v_due, false) then
    return app.billing_write_json(v_sub, v_inv, false) || jsonb_build_object('kind', 'none');
  end if;
  v_from := v_sub.plan_code;
  if v_sub.status = 'past_due' then
    update public.subscriptions set status = app.billing_transition(status, 'expire'), scheduled_plan_code = null, scheduled_at = null
    where id = v_sub.id returning * into v_sub;
    v_type := 'expired'; v_kind := 'expired';
  elsif v_sub.cancel_at_period_end then
    update public.subscriptions set status = app.billing_transition(status, 'cancel'), trial_ends_at = null,
      scheduled_plan_code = null, scheduled_at = null, cancel_at_period_end = false
    where id = v_sub.id returning * into v_sub;
    v_type := 'cancelled'; v_kind := 'cancelled';
  else
    select * into v_target from public.plans where code = coalesce(v_sub.scheduled_plan_code, v_sub.plan_code);
    if v_target.code is null then
      raise exception 'BILLING_PLAN_NOT_FOUND: %', coalesce(v_sub.scheduled_plan_code, v_sub.plan_code);
    end if;
    v_start := case when v_sub.status = 'trialing' then v_sub.trial_ends_at else v_sub.current_period_end end;
    v_end := app.billing_add_cycle(v_start, v_sub.billing_cycle);
    if v_sub.status = 'trialing' then
      update public.subscriptions set status = app.billing_transition(status, 'trial_end'), plan_code = v_target.code, trial_ends_at = null,
        scheduled_plan_code = null, scheduled_at = null, current_period_start = v_start, current_period_end = v_end
      where id = v_sub.id returning * into v_sub;
      v_type := 'trial_ended'; v_kind := 'trial_ended';
    else
      v_type := case when v_sub.scheduled_plan_code is null then 'renewed' else 'downgraded' end;
      v_kind := v_type;
      update public.subscriptions set plan_code = v_target.code, scheduled_plan_code = null, scheduled_at = null,
        current_period_start = v_start, current_period_end = v_end
      where id = v_sub.id returning * into v_sub;
    end if;
    v_price := app.billing_plan_price(v_target, v_sub.billing_cycle);
    if v_price > 0 then
      v_inv := app.billing_issue_invoice(v_sub.organization_id, v_sub.id, 'subscription', v_start, v_end, v_price, v_target.currency, v_start + interval '7 days');
    end if;
  end if;
  perform app.billing_log_change(v_sub, v_type, v_from, v_sub.plan_code, 0, p_now, p_correlation);
  return app.billing_write_json(v_sub, v_inv, true) || jsonb_build_object('kind', v_kind);
end $$;

-- A failed platform payment starts dunning: entitlements continue for the grace period, then expire.
create or replace function public.billing_mark_past_due(
  p_org uuid,
  p_grace_days integer default 7,
  p_correlation text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_now timestamptz := now();
  v_sub public.subscriptions;
  v_inv public.billing_invoices;
begin
  if not app.billing_is_admin_or_service() then
    raise exception 'FORBIDDEN: service role only';
  end if;
  select * into v_sub from public.subscriptions where organization_id = p_org for update;
  if v_sub.id is null then
    raise exception 'BILLING_SUBSCRIPTION_NOT_FOUND: %', p_org;
  end if;
  if v_sub.status = 'past_due' then
    return app.billing_write_json(v_sub, v_inv, false);
  end if;
  update public.subscriptions set status = app.billing_transition(status, 'payment_failed'), grace_until = v_now + make_interval(days => p_grace_days)
  where id = v_sub.id returning * into v_sub;
  perform app.billing_log_change(v_sub, 'past_due', v_sub.plan_code, v_sub.plan_code, 0, v_now, p_correlation);
  return app.billing_write_json(v_sub, v_inv, true);
end $$;

create or replace function public.billing_recover_subscription(p_org uuid, p_correlation text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_now timestamptz := now();
  v_sub public.subscriptions;
  v_inv public.billing_invoices;
begin
  if not app.billing_is_admin_or_service() then
    raise exception 'FORBIDDEN: service role only';
  end if;
  select * into v_sub from public.subscriptions where organization_id = p_org for update;
  if v_sub.id is null then
    raise exception 'BILLING_SUBSCRIPTION_NOT_FOUND: %', p_org;
  end if;
  if v_sub.status = 'active' then
    return app.billing_write_json(v_sub, v_inv, false);
  end if;
  update public.subscriptions set status = app.billing_transition(status, 'payment_recovered'), grace_until = null
  where id = v_sub.id returning * into v_sub;
  perform app.billing_log_change(v_sub, 'recovered', v_sub.plan_code, v_sub.plan_code, 0, v_now, p_correlation);
  return app.billing_write_json(v_sub, v_inv, true);
end $$;

-- Called by the payments module: marks the invoice paid and ends dunning in one transaction.
-- A repeat of the same payment is a no-op; a different payment on a paid invoice is an error.
create or replace function public.billing_record_platform_payment(
  p_org uuid,
  p_invoice uuid,
  p_subscription uuid,
  p_payment uuid,
  p_amount_minor bigint,
  p_currency char(3),
  p_paid_at timestamptz,
  p_correlation text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_inv public.billing_invoices;
  v_sub public.subscriptions;
  v_recovered boolean := false;
begin
  if not app.billing_is_admin_or_service() then
    raise exception 'FORBIDDEN: service role only';
  end if;
  if p_invoice is not null then
    select * into v_inv from public.billing_invoices where id = p_invoice and organization_id = p_org for update;
  else
    select * into v_inv from public.billing_invoices
    where organization_id = p_org and subscription_id = p_subscription and status = 'due'
    order by due_at, number limit 1 for update;
  end if;
  if v_inv.id is null then
    raise exception 'BILLING_INVOICE_NOT_FOUND: invoice % subscription %', p_invoice, p_subscription;
  end if;
  if v_inv.status = 'paid' then
    if v_inv.payment_id = p_payment then
      return jsonb_build_object('invoice', to_jsonb(v_inv), 'changed', false, 'subscriptionRecovered', false);
    end if;
    raise exception 'BILLING_INVOICE_ALREADY_PAID: % paid by %', v_inv.number, v_inv.payment_id;
  end if;
  if v_inv.status <> 'due' then
    raise exception 'INVALID_STATE_TRANSITION: billing_invoice % cannot pay', v_inv.status;
  end if;
  if p_currency <> v_inv.currency or p_amount_minor < v_inv.total_minor then
    raise exception 'BILLING_PAYMENT_AMOUNT_MISMATCH: expected % %, received % %', v_inv.total_minor, v_inv.currency, p_amount_minor, p_currency;
  end if;
  update public.billing_invoices set status = 'paid', paid_at = p_paid_at, payment_id = p_payment where id = v_inv.id returning * into v_inv;
  select * into v_sub from public.subscriptions where id = v_inv.subscription_id for update;
  if v_sub.status = 'past_due' then
    update public.subscriptions set status = app.billing_transition(status, 'payment_recovered'), grace_until = null
    where id = v_sub.id returning * into v_sub;
    perform app.billing_log_change(v_sub, 'recovered', v_sub.plan_code, v_sub.plan_code, 0, now(), p_correlation);
    v_recovered := true;
  end if;
  return jsonb_build_object('invoice', to_jsonb(v_inv), 'changed', true, 'subscriptionRecovered', v_recovered);
end $$;

-- TODO(later-platform-invoice-pdf): the files module's PDF job links the rendered invoice here.
create or replace function public.billing_attach_invoice_pdf(p_invoice uuid, p_file uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_inv public.billing_invoices;
begin
  if not app.billing_is_admin_or_service() then
    raise exception 'FORBIDDEN: service role only';
  end if;
  update public.billing_invoices set pdf_file_id = p_file where id = p_invoice returning * into v_inv;
  if v_inv.id is null then
    raise exception 'BILLING_INVOICE_NOT_FOUND: %', p_invoice;
  end if;
  return to_jsonb(v_inv);
end $$;

-- -----------------------------------------------------------------------------
-- Platform admin commands
-- -----------------------------------------------------------------------------
create or replace function public.billing_admin_override_subscription(
  p_org uuid,
  p_plan text,
  p_reason text,
  p_cycle text default null,
  p_correlation text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_now timestamptz := now();
  v_plan public.plans;
  v_sub public.subscriptions;
  v_inv public.billing_invoices;
  v_cycle text;
  v_from text;
begin
  if not app.billing_is_admin_or_service() then
    raise exception 'FORBIDDEN: platform admin only';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'VALIDATION_FAILED: reason too short';
  end if;
  if p_cycle is not null and p_cycle not in ('month', 'year') then
    raise exception 'VALIDATION_FAILED: billing cycle must be month or year';
  end if;
  select * into v_plan from public.plans where code = p_plan;
  if v_plan.code is null then
    raise exception 'BILLING_PLAN_NOT_FOUND: %', p_plan;
  end if;
  select * into v_sub from public.subscriptions where organization_id = p_org for update;
  if v_sub.id is null then
    raise exception 'BILLING_SUBSCRIPTION_NOT_FOUND: %', p_org;
  end if;
  v_from := v_sub.plan_code;
  v_cycle := coalesce(p_cycle, v_sub.billing_cycle);
  update public.subscriptions set status = 'active', plan_code = p_plan, billing_cycle = v_cycle,
    current_period_start = v_now, current_period_end = app.billing_add_cycle(v_now, v_cycle), trial_ends_at = null,
    scheduled_plan_code = null, scheduled_at = null, cancel_at_period_end = false, grace_until = null, override_reason = trim(p_reason)
  where id = v_sub.id returning * into v_sub;
  perform app.billing_log_change(v_sub, 'admin_override', v_from, p_plan, 0, v_now, p_correlation);
  return app.billing_write_json(v_sub, v_inv, true);
end $$;

-- Creates (expectedVersion null) or updates a plan with its features and limits atomically.
create or replace function public.billing_admin_update_plan(p_plan jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_code text := p_plan ->> 'code';
  v_expected integer := (p_plan ->> 'expectedVersion')::integer;
  v_existing public.plans;
  v_month bigint := (p_plan ->> 'priceMonthMinor')::bigint;
  v_year bigint := (p_plan ->> 'priceYearMinor')::bigint;
  v_trial integer := coalesce((p_plan ->> 'trialDays')::integer, 0);
begin
  if not app.billing_is_admin_or_service() then
    raise exception 'FORBIDDEN: platform admin only';
  end if;
  if v_code is null or v_code !~ '^[a-z][a-z0-9_]{1,31}$' then
    raise exception 'VALIDATION_FAILED: plan code';
  end if;
  if v_month is null or v_year is null or v_month < 0 or v_year < 0 then
    raise exception 'VALIDATION_FAILED: prices must be non-negative minor units';
  end if;
  if v_trial < 0 or v_trial > 365 then
    raise exception 'VALIDATION_FAILED: trialDays must be 0-365';
  end if;
  if v_expected is null then
    if exists (select 1 from public.plans where code = v_code) then
      raise exception 'BILLING_PLAN_EXISTS: %', v_code;
    end if;
    insert into public.plans (code, name, description, price_month_minor, price_year_minor, currency, trial_days, is_public, sort_order)
    values (v_code, p_plan ->> 'name', p_plan ->> 'description', v_month, v_year, coalesce(p_plan ->> 'currency', 'INR'), v_trial,
      coalesce((p_plan ->> 'isPublic')::boolean, true), coalesce((p_plan ->> 'sortOrder')::integer, 0));
  else
    select * into v_existing from public.plans where code = v_code for update;
    if v_existing.code is null then
      raise exception 'BILLING_PLAN_NOT_FOUND: %', v_code;
    end if;
    if v_existing.version <> v_expected then
      raise exception 'CONFLICT: expected version %, found %', v_expected, v_existing.version;
    end if;
    update public.plans set name = p_plan ->> 'name', description = p_plan ->> 'description', price_month_minor = v_month, price_year_minor = v_year,
      currency = coalesce(p_plan ->> 'currency', currency), trial_days = v_trial,
      is_public = coalesce((p_plan ->> 'isPublic')::boolean, is_public), sort_order = coalesce((p_plan ->> 'sortOrder')::integer, sort_order)
    where code = v_code;
  end if;
  delete from public.plan_features where plan_code = v_code;
  insert into public.plan_features (plan_code, feature_key, enabled)
  select distinct v_code, value, true from jsonb_array_elements_text(coalesce(p_plan -> 'features', '[]'::jsonb));
  delete from public.plan_limits where plan_code = v_code;
  insert into public.plan_limits (plan_code, limit_key, max_value)
  select v_code, key, case when jsonb_typeof(value) = 'null' then null else (value #>> '{}')::integer end
  from jsonb_each(coalesce(p_plan -> 'limits', '{}'::jsonb));
  return app.billing_plan_json(v_code);
end $$;

-- -----------------------------------------------------------------------------
-- Member reads: usage counts and entitlements (security definer: any active member, bypassing RLS on subscriptions)
-- -----------------------------------------------------------------------------
-- Counts rows of a table that may not exist yet (later waves). Missing tables or columns count as 0
-- with a warning, so the limit is visible as unenforced in the logs rather than silently wrong.
create or replace function app.billing_count_table(p_table text, p_columns text[], p_where text, p_org uuid, p_since timestamptz) returns integer
language plpgsql stable security definer set search_path = public as $$
declare
  v_count integer := 0;
  v_missing text;
begin
  if to_regclass(p_table) is null then
    return 0;
  end if;
  select string_agg(c, ', ') into v_missing from unnest(p_columns) c
  where not exists (select 1 from pg_attribute where attrelid = to_regclass(p_table) and attname = c and not attisdropped);
  if v_missing is not null then
    raise warning 'billing_usage: % lacks columns % (counted as 0)', p_table, v_missing;
    return 0;
  end if;
  execute format('select count(*) from %s where %s', p_table, p_where) into v_count using p_org, p_since;
  return v_count;
end $$;

create or replace function app.billing_count(p_key text, p_org uuid, p_month_start timestamptz) returns integer
language plpgsql stable security definer set search_path = public as $$
begin
  return case p_key
    when 'locations' then (select count(*)::integer from public.branches where organization_id = p_org and deleted_at is null and is_active)
    when 'staff' then (select count(*)::integer from public.organization_members where organization_id = p_org and status = 'active')
    when 'products' then app.billing_count_table('public.products', array['organization_id', 'deleted_at'], 'organization_id = $1 and deleted_at is null', p_org, p_month_start)
    when 'invoices_per_month' then app.billing_count_table('public.invoices', array['organization_id', 'status', 'issued_at'], 'organization_id = $1 and status not in (''draft'', ''void'') and issued_at >= $2', p_org, p_month_start)
    when 'active_campaigns' then app.billing_count_table('public.campaigns', array['organization_id', 'status'], 'organization_id = $1 and status = ''active''', p_org, p_month_start)
    else 0
  end;
end $$;

create or replace function public.billing_usage(p_org uuid, p_keys text[] default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_keys text[] := coalesce(p_keys, array['locations', 'staff', 'products', 'invoices_per_month', 'active_campaigns']);
  v_tz text;
  v_month_start timestamptz;
  v_result jsonb := '{}'::jsonb;
  v_key text;
begin
  if not app.billing_is_member_or_service(p_org) then
    raise exception 'FORBIDDEN: members only';
  end if;
  select timezone into v_tz from public.organizations where id = p_org;
  v_tz := coalesce(v_tz, 'Asia/Kolkata');
  v_month_start := date_trunc('month', now() at time zone v_tz) at time zone v_tz;
  foreach v_key in array v_keys loop
    v_result := v_result || jsonb_build_object(v_key, app.billing_count(v_key, p_org, v_month_start));
  end loop;
  return v_result;
end $$;

-- The organization's subscription row for any active member (null when none). RLS on the table admits
-- only billing.manage holders, but dashboard meters, upgrade prompts, plan previews and the billing page
-- are for every member; SubscriptionRepository.findByOrganization reads through this function.
create or replace function public.billing_subscription(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_sub public.subscriptions;
begin
  if not app.billing_is_member_or_service(p_org) then
    raise exception 'FORBIDDEN: members only';
  end if;
  select * into v_sub from public.subscriptions where organization_id = p_org;
  return case when v_sub.id is null then null else to_jsonb(v_sub) end;
end $$;

-- effectivePlanCode() in TypeScript: trialing/active use the plan; past_due keeps it until grace_until;
-- cancelled, expired, lapsed grace and "no subscription" fall back to the free plan, never to nothing.
create or replace function public.billing_entitlements(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_sub public.subscriptions;
  v_effective text;
begin
  if not app.billing_is_member_or_service(p_org) then
    raise exception 'FORBIDDEN: members only';
  end if;
  select * into v_sub from public.subscriptions where organization_id = p_org;
  v_effective := case
    when v_sub.id is null then app.billing_fallback_plan()
    when v_sub.status in ('trialing', 'active') then v_sub.plan_code
    when v_sub.status = 'past_due' and v_sub.grace_until > now() then v_sub.plan_code
    else app.billing_fallback_plan() end;
  if not exists (select 1 from public.plans where code = v_effective) then
    raise exception 'BILLING_PLAN_NOT_FOUND: %', v_effective;
  end if;
  return jsonb_build_object(
    'subscriptionId', v_sub.id,
    'planCode', coalesce(v_sub.plan_code, v_effective),
    'effectivePlanCode', v_effective,
    'status', v_sub.status,
    'features', coalesce((select jsonb_agg(feature_key order by feature_key) from public.plan_features where plan_code = v_effective and enabled), '[]'::jsonb),
    'limits', coalesce((select jsonb_object_agg(limit_key, max_value) from public.plan_limits where plan_code = v_effective), '{}'::jsonb),
    'trialEndsAt', app.billing_iso(v_sub.trial_ends_at),
    'graceUntil', app.billing_iso(v_sub.grace_until),
    'currentPeriodEnd', app.billing_iso(v_sub.current_period_end)
  );
end $$;

-- Other modules report a blocked action so the owner is notified and the UI offers an upgrade.
create or replace function public.billing_report_limit_reached(
  p_org uuid,
  p_limit_key text,
  p_limit integer,
  p_used integer,
  p_correlation text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if not app.billing_is_member_or_service(p_org) then
    raise exception 'FORBIDDEN: members only';
  end if;
  return app.append_event('PlanLimitReached', 1, p_org, auth.uid(),
    jsonb_build_object('organizationId', p_org, 'limitKey', p_limit_key, 'limit', p_limit, 'used', p_used), p_correlation);
end $$;

-- -----------------------------------------------------------------------------
-- Grants. Supabase's default privileges grant EXECUTE on every new public function to anon,
-- authenticated and service_role directly (not through PUBLIC), so every function is revoked from all
-- of them by name and granted back to exactly its callers; supabase/tests/billing-plans.sql checks
-- the matrix. Only the proration preview is for visitors (the pricing page): it computes numbers from
-- its arguments and reads nothing.
-- Manager commands and member reads go to authenticated (each checks billing.manage or membership
-- inside) and to the service role (event handlers, jobs and other modules' entitlement checks). The
-- job, payment and plan-admin commands go to the service role and to authenticated too, because
-- platform admins run them from the request-scoped client; each of them rejects everyone else with
-- FORBIDDEN (app.billing_is_admin_or_service).
-- -----------------------------------------------------------------------------
revoke all on function
  public.billing_proration(bigint, bigint, timestamptz, timestamptz, timestamptz),
  public.billing_start_subscription(uuid, text, text, text, text),
  public.billing_change_plan(uuid, text, boolean, integer, text),
  public.billing_cancel_subscription(uuid, integer, text),
  public.billing_usage(uuid, text[]),
  public.billing_subscription(uuid),
  public.billing_entitlements(uuid),
  public.billing_report_limit_reached(uuid, text, integer, integer, text),
  public.billing_admin_override_subscription(uuid, text, text, text, text),
  public.billing_admin_update_plan(jsonb),
  public.billing_due_subscriptions(timestamptz, integer),
  public.billing_renew_subscription(uuid, text, timestamptz),
  public.billing_mark_past_due(uuid, integer, text),
  public.billing_recover_subscription(uuid, text),
  public.billing_record_platform_payment(uuid, uuid, uuid, uuid, bigint, char, timestamptz, text),
  public.billing_attach_invoice_pdf(uuid, uuid)
from public, anon, authenticated, service_role;

grant execute on function public.billing_proration(bigint, bigint, timestamptz, timestamptz, timestamptz)
to anon, authenticated, service_role;

grant execute on function
  public.billing_start_subscription(uuid, text, text, text, text),
  public.billing_change_plan(uuid, text, boolean, integer, text),
  public.billing_cancel_subscription(uuid, integer, text),
  public.billing_usage(uuid, text[]),
  public.billing_subscription(uuid),
  public.billing_entitlements(uuid),
  public.billing_report_limit_reached(uuid, text, integer, integer, text),
  public.billing_admin_override_subscription(uuid, text, text, text, text),
  public.billing_admin_update_plan(jsonb),
  public.billing_due_subscriptions(timestamptz, integer),
  public.billing_renew_subscription(uuid, text, timestamptz),
  public.billing_mark_past_due(uuid, integer, text),
  public.billing_recover_subscription(uuid, text),
  public.billing_record_platform_payment(uuid, uuid, uuid, uuid, bigint, char, timestamptz, text),
  public.billing_attach_invoice_pdf(uuid, uuid)
to authenticated, service_role;

-- Helpers run only inside the definer functions above (as their owner), except the two pure
-- arithmetic helpers the invoker-rights proration preview calls with the visitor's rights.
revoke all on function
  app.billing_is_service(), app.billing_can_manage(uuid), app.billing_is_member_or_service(uuid),
  app.billing_is_admin_or_service(), app.billing_fallback_plan(), app.billing_iso(timestamptz),
  app.billing_add_cycle(timestamptz, text), app.billing_days_ceil(timestamptz, timestamptz),
  app.billing_share(bigint, integer, integer), app.billing_tax_minor(bigint), app.billing_plan_price(public.plans, text),
  app.billing_transition(text, text), app.billing_change_reason(text), app.billing_change_notifies(text),
  app.billing_log_change(public.subscriptions, text, text, text, bigint, timestamptz, text),
  app.billing_issue_invoice(uuid, uuid, text, timestamptz, timestamptz, bigint, char, timestamptz),
  app.billing_plan_json(text), app.billing_write_json(public.subscriptions, public.billing_invoices, boolean),
  app.billing_count_table(text, text[], text, uuid, timestamptz), app.billing_count(text, uuid, timestamptz)
from public, anon, authenticated, service_role;
grant execute on function app.billing_days_ceil(timestamptz, timestamptz), app.billing_share(bigint, integer, integer)
to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Row Level Security: plans are public; tenant tables are readable by billing managers and platform
-- admins and written only through the functions above (money-bearing columns are never client-writable).
-- -----------------------------------------------------------------------------
alter table public.plans enable row level security;
alter table public.plan_features enable row level security;
alter table public.plan_limits enable row level security;
alter table public.subscriptions enable row level security;
alter table public.subscription_events enable row level security;
alter table public.billing_invoices enable row level security;

-- Table privileges. Plans are public by design (the pricing page reads them with the anon client), so
-- anon keeps select on the three plan tables and nothing else; members keep exactly the operations
-- their policies allow (plan writes are for platform admins; tenant tables are read-only, written
-- through the functions above). Supabase's default privileges would otherwise hand anon and
-- authenticated every privilege, leaving RLS as the only barrier.
revoke all on public.plans, public.plan_features, public.plan_limits, public.subscriptions,
  public.subscription_events, public.billing_invoices
from anon, authenticated;
grant select on public.plans, public.plan_features, public.plan_limits to anon;
grant select, insert, update, delete on public.plans, public.plan_features, public.plan_limits to authenticated;
grant select on public.subscriptions, public.subscription_events, public.billing_invoices to authenticated;

create policy plans_select_all on public.plans for select to anon, authenticated using (true);
create policy plans_write_platform_admins on public.plans for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());
create policy plan_features_select_all on public.plan_features for select to anon, authenticated using (true);
create policy plan_features_write_platform_admins on public.plan_features for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());
create policy plan_limits_select_all on public.plan_limits for select to anon, authenticated using (true);
create policy plan_limits_write_platform_admins on public.plan_limits for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

create policy subscriptions_select_billing_managers on public.subscriptions for select to authenticated
  using (app.has_permission(organization_id, 'billing.manage') or app.is_platform_admin());
create policy subscription_events_select_billing_managers on public.subscription_events for select to authenticated
  using (app.has_permission(organization_id, 'billing.manage') or app.is_platform_admin());
create policy billing_invoices_select_billing_managers on public.billing_invoices for select to authenticated
  using (app.has_permission(organization_id, 'billing.manage') or app.is_platform_admin());
