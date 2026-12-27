-- =============================================================================
-- payments: gateway orders and payments, refunds, webhook events, payment links, collection
-- accounts (Route / connected), Route transfers, platform-billing autopay, settlements and daily
-- reconciliation. See docs/modules/payments.md and ADR-0009.
-- Convention: functions raise 'CODE: detail'; the TypeScript adapters map CODE to domain errors.
-- Every write goes through a function (clients hold no insert/update/delete privilege); reads go
-- through RLS (invoker functions and table selects) or member-checked security definer functions.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  flow text not null check (flow in ('platform_billing', 'business_collection')),
  reference_type text not null check (reference_type in ('invoice', 'order', 'subscription', 'storefront_checkout')),
  reference_id uuid not null,
  customer_id uuid,
  provider text not null check (provider in ('mock', 'razorpay', 'stripe')),
  collection_mode text check (collection_mode in ('route', 'connected')),
  gateway_order_id text,
  gateway_payment_id text,
  status text not null default 'created'
    check (status in ('created', 'authorized', 'captured', 'failed', 'refunded', 'cancelled')),
  amount_minor bigint not null check (amount_minor > 0),
  refunded_minor bigint not null default 0,
  currency char(3) not null default 'INR',
  fee_minor bigint check (fee_minor is null or fee_minor >= 0),
  tax_minor bigint check (tax_minor is null or tax_minor >= 0),
  method text check (method is null or method in ('cash', 'upi', 'card', 'netbanking', 'wallet', 'bank_transfer', 'cheque', 'credit', 'other')),
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9_.:-]{8,128}$'),
  description text check (description is null or length(description) <= 255),
  metadata jsonb not null default '{}' check (jsonb_typeof(metadata) = 'object'),
  authorized_at timestamptz,
  captured_at timestamptz,
  failed_at timestamptz,
  failure_reason text check (failure_reason is null or length(failure_reason) <= 500),
  version integer not null default 1,
  -- millisecond precision so keyset cursors carried as JavaScript dates match their row exactly
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint payments_id_organization_id_key unique (id, organization_id),
  constraint payments_organization_id_idempotency_key_key unique (organization_id, idempotency_key),
  -- a payment can only name a customer of its own organization
  constraint payments_customer_fk foreign key (customer_id, organization_id)
    references public.customers (id, organization_id),
  -- platform billing always uses the platform account; business collections say how they collect
  constraint payments_mode_matches_flow check ((flow = 'platform_billing') = (collection_mode is null)),
  constraint payments_reference_check check (
    (flow = 'platform_billing' and reference_type in ('invoice', 'subscription'))
    or (flow = 'business_collection' and reference_type in ('invoice', 'order', 'storefront_checkout'))),
  constraint payments_refunded_check check (refunded_minor >= 0 and refunded_minor <= amount_minor),
  constraint payments_captured_check check (
    status not in ('captured', 'refunded') or (captured_at is not null and gateway_payment_id is not null)),
  constraint payments_failed_check check (status <> 'failed' or failed_at is not null),
  constraint payments_refunded_status_check check (status <> 'refunded' or refunded_minor = amount_minor)
);
comment on table public.payments is 'One gateway order and the attempt that settled it. Status moves only through webhooks (payments_apply_webhook).';
-- explain: a gateway payment id is recorded once per provider (webhook lookups, duplicate captures)
create unique index payments_gateway_payment_idx on public.payments (provider, gateway_payment_id) where gateway_payment_id is not null;
-- explain: webhooks of a new attempt find the payment by its order
create index payments_gateway_order_idx on public.payments (provider, gateway_order_id) where gateway_order_id is not null;
create index payments_organization_created_idx on public.payments (organization_id, created_at desc, id desc);
create index payments_reference_idx on public.payments (organization_id, reference_type, reference_id);
create index payments_customer_idx on public.payments (customer_id) where customer_id is not null;
-- explain: the reconciliation job reads one day of captures per provider
create index payments_captured_idx on public.payments (provider, captured_at) where captured_at is not null;
select app.add_standard_triggers('public.payments');

create table public.payment_refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  provider text not null check (provider in ('mock', 'razorpay', 'stripe')),
  gateway_refund_id text,
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null default 'INR',
  status text not null default 'pending' check (status in ('pending', 'processed', 'failed')),
  reason text not null check (length(reason) between 1 and 500),
  idempotency_key text check (idempotency_key is null or idempotency_key ~ '^[A-Za-z0-9_.:-]{8,128}$'),
  failure_reason text,
  processed_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint payment_refunds_payment_fk foreign key (payment_id, organization_id)
    references public.payments (id, organization_id),
  constraint payment_refunds_payment_id_idempotency_key_key unique (payment_id, idempotency_key),
  constraint payment_refunds_processed_check check (status <> 'processed' or processed_at is not null)
);
comment on table public.payment_refunds is 'Refunds of a payment; failed ones stay for the audit trail. Sum of non-failed refunds never exceeds the payment amount.';
create unique index payment_refunds_gateway_idx on public.payment_refunds (provider, gateway_refund_id) where gateway_refund_id is not null;
create index payment_refunds_payment_idx on public.payment_refunds (payment_id, created_at);
create index payment_refunds_organization_idx on public.payment_refunds (organization_id, created_at desc);
select app.add_standard_triggers('public.payment_refunds');

create table public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('mock', 'razorpay', 'stripe')),
  provider_event_id text not null check (length(provider_event_id) between 1 and 200),
  event_type text not null check (length(event_type) between 1 and 100),
  payload jsonb not null,
  signature_valid boolean not null,
  status text not null check (status in ('processed', 'parked', 'ignored', 'rejected')),
  attempts integer not null default 0 check (attempts >= 0),
  organization_id uuid references public.organizations (id) on delete set null,
  payment_id uuid references public.payments (id),
  received_at timestamptz not null default date_trunc('milliseconds', now()),
  processed_at timestamptz,
  processing_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint payment_events_rejected_check check (signature_valid or status = 'rejected')
);
comment on table public.payment_events is 'Every webhook body, stored before it is processed (ADR-0009). Only verified events claim their provider event id.';
-- explain: a provider event is processed once; forged (unverified) bodies never claim an id
create unique index payment_events_provider_event_idx on public.payment_events (provider, provider_event_id) where signature_valid;
create index payment_events_received_idx on public.payment_events (received_at desc, id desc);
-- explain: the retry job reads parked events oldest first
create index payment_events_parked_idx on public.payment_events (received_at, id) where status = 'parked';
create index payment_events_payment_idx on public.payment_events (payment_id) where payment_id is not null;
select app.add_standard_triggers('public.payment_events');

create table public.payment_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- The sales invoice (owned by @pravah/sales, validated through its query port; see the LLD).
  invoice_id uuid not null,
  payment_id uuid not null,
  provider text not null check (provider in ('mock', 'razorpay', 'stripe')),
  gateway_link_id text not null,
  short_url text not null check (short_url ~ '^https://'),
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null default 'INR',
  status text not null default 'created' check (status in ('created', 'paid', 'cancelled', 'expired')),
  expires_at timestamptz,
  paid_at timestamptz,
  cancelled_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint payment_links_payment_fk foreign key (payment_id, organization_id)
    references public.payments (id, organization_id),
  constraint payment_links_payment_id_key unique (payment_id),
  constraint payment_links_paid_check check (status <> 'paid' or paid_at is not null)
);
create unique index payment_links_gateway_idx on public.payment_links (provider, gateway_link_id);
create index payment_links_invoice_idx on public.payment_links (organization_id, invoice_id, created_at desc);
select app.add_standard_triggers('public.payment_links');

create table public.gateway_accounts (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  provider text not null check (provider in ('mock', 'razorpay', 'stripe')),
  mode text not null default 'route' check (mode in ('route', 'connected')),
  status text not null default 'pending' check (status in ('pending', 'active', 'rejected')),
  linked_account_id text,
  -- the vault secret's name, never the secret itself
  credentials_ref text check (credentials_ref is null or credentials_ref ~ '^payments/[0-9a-f-]{36}/gateway$'),
  bank_details_masked jsonb check (
    bank_details_masked is null or (
      jsonb_typeof(bank_details_masked) = 'object'
      and bank_details_masked ?& array['ifsc', 'accountLast4', 'beneficiaryName']
      and not bank_details_masked ? 'accountNumber'
      and bank_details_masked ->> 'accountLast4' ~ '^[0-9]{4}$'
      and bank_details_masked ->> 'ifsc' ~ '^[A-Z]{4}0[A-Z0-9]{6}$')),
  upi_vpa text check (upi_vpa is null or upi_vpa ~ '^[a-z0-9][a-z0-9._-]{1,255}@[a-z][a-z0-9]{1,63}$'),
  payee_name text check (payee_name is null or length(payee_name) between 1 and 99),
  rejection_reason text,
  activated_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint gateway_accounts_connected_check check (mode <> 'connected' or credentials_ref is not null),
  constraint gateway_accounts_route_check check (mode <> 'route' or status = 'pending' or linked_account_id is not null),
  constraint gateway_accounts_active_check check (status <> 'active' or activated_at is not null)
);
comment on table public.gateway_accounts is 'How an organization collects (ADR-0009). Onboarding results are written by the service role only; members may change the UPI profile.';
create unique index gateway_accounts_linked_account_idx on public.gateway_accounts (provider, linked_account_id) where linked_account_id is not null;
select app.add_standard_triggers('public.gateway_accounts');

create table public.payment_transfers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  payment_id uuid not null,
  provider text not null check (provider in ('mock', 'razorpay', 'stripe')),
  linked_account_id text not null,
  gateway_transfer_id text,
  amount_minor bigint not null check (amount_minor >= 0),
  platform_fee_minor bigint not null default 0 check (platform_fee_minor >= 0),
  currency char(3) not null default 'INR',
  status text not null default 'pending' check (status in ('pending', 'processed', 'failed', 'reversed')),
  processed_at timestamptz,
  failure_reason text,
  version integer not null default 1,
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint payment_transfers_payment_fk foreign key (payment_id, organization_id)
    references public.payments (id, organization_id),
  constraint payment_transfers_payment_id_key unique (payment_id)
);
comment on table public.payment_transfers is 'Route transfers: a captured collection minus the platform fee moves to the linked account, once per payment.';
create unique index payment_transfers_gateway_idx on public.payment_transfers (provider, gateway_transfer_id) where gateway_transfer_id is not null;
create index payment_transfers_organization_idx on public.payment_transfers (organization_id, created_at desc);
select app.add_standard_triggers('public.payment_transfers');

create table public.gateway_subscriptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  billing_subscription_id uuid not null references public.subscriptions (id),
  provider text not null check (provider in ('mock', 'razorpay', 'stripe')),
  gateway_subscription_id text not null,
  gateway_plan_id text not null,
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null default 'INR',
  status text not null check (status in ('created', 'authenticated', 'active', 'pending', 'halted', 'paused', 'cancelled', 'completed')),
  short_url text,
  current_start timestamptz,
  current_end timestamptz,
  cancelled_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint gateway_subscriptions_gateway_key unique (provider, gateway_subscription_id)
);
comment on table public.gateway_subscriptions is 'Platform billing autopay mandates; charges arrive as subscription.charged webhooks.';
create index gateway_subscriptions_organization_idx on public.gateway_subscriptions (organization_id, created_at desc);
select app.add_standard_triggers('public.gateway_subscriptions');

create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  -- null: a settlement of the platform account itself
  organization_id uuid references public.organizations (id) on delete cascade,
  provider text not null check (provider in ('mock', 'razorpay', 'stripe')),
  provider_settlement_id text not null,
  amount_minor bigint not null,
  fees_minor bigint not null default 0,
  tax_minor bigint not null default 0,
  currency char(3) not null default 'INR',
  status text not null,
  utr text,
  settled_at timestamptz not null,
  payment_ids uuid[] not null default '{}',
  gateway_payment_ids text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint settlements_provider_settlement_key unique (provider, provider_settlement_id)
);
create index settlements_organization_idx on public.settlements (organization_id, settled_at desc, id desc);
select app.add_standard_triggers('public.settlements');

create table public.reconciliation_runs (
  id uuid primary key default gen_random_uuid(),
  run_date date not null,
  provider text not null check (provider in ('mock', 'razorpay', 'stripe')),
  status text not null check (status in ('running', 'completed', 'failed')),
  gateway_count integer not null default 0 check (gateway_count >= 0),
  ledger_count integer not null default 0 check (ledger_count >= 0),
  gateway_total_minor bigint not null default 0,
  ledger_total_minor bigint not null default 0,
  currency char(3) not null default 'INR',
  mismatches integer not null default 0 check (mismatches >= 0),
  error text,
  started_at timestamptz not null,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint reconciliation_runs_provider_run_date_key unique (provider, run_date)
);
select app.add_standard_triggers('public.reconciliation_runs');

create table public.reconciliation_mismatches (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.reconciliation_runs (id) on delete cascade,
  organization_id uuid references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('missing_in_ledger', 'missing_in_gateway', 'amount_mismatch')),
  gateway_payment_id text,
  payment_id uuid references public.payments (id),
  gateway_amount_minor bigint,
  ledger_amount_minor bigint,
  currency char(3) not null default 'INR',
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint reconciliation_mismatches_side_check check (gateway_payment_id is not null or payment_id is not null)
);
create index reconciliation_mismatches_run_idx on public.reconciliation_mismatches (run_id, created_at desc, id desc);
create index reconciliation_mismatches_organization_idx on public.reconciliation_mismatches (organization_id, created_at desc) where organization_id is not null;
select app.add_standard_triggers('public.reconciliation_mismatches');

-- Refund cap, the second line of defence behind payments_record_refund's row lock: whatever path
-- writes a refund, non-failed refunds never add up to more than the payment.
create or replace function app.payments_check_refund_cap() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_amount bigint; v_reserved bigint;
begin
  select amount_minor into v_amount from public.payments where id = new.payment_id;
  select coalesce(sum(amount_minor), 0) into v_reserved
    from public.payment_refunds where payment_id = new.payment_id and status <> 'failed';
  if v_reserved > v_amount then
    raise exception 'PAYMENTS_REFUND_EXCEEDS_AMOUNT: refunds % exceed payment %', v_reserved, v_amount;
  end if;
  return null;
end $$;
create constraint trigger payment_refunds_cap after insert or update on public.payment_refunds
  deferrable initially immediate for each row execute function app.payments_check_refund_cap();

-- -----------------------------------------------------------------------------
-- Row Level Security. Nothing here is public: anon holds no table privilege, and authenticated
-- holds select only (every write is a function).
-- -----------------------------------------------------------------------------
alter table public.payments enable row level security;
alter table public.payment_refunds enable row level security;
alter table public.payment_events enable row level security;
alter table public.payment_links enable row level security;
alter table public.gateway_accounts enable row level security;
alter table public.payment_transfers enable row level security;
alter table public.gateway_subscriptions enable row level security;
alter table public.settlements enable row level security;
alter table public.reconciliation_runs enable row level security;
alter table public.reconciliation_mismatches enable row level security;

revoke all on public.payments, public.payment_refunds, public.payment_events, public.payment_links,
  public.gateway_accounts, public.payment_transfers, public.gateway_subscriptions, public.settlements,
  public.reconciliation_runs, public.reconciliation_mismatches from anon;
revoke insert, update, delete, truncate on public.payments, public.payment_refunds, public.payment_events,
  public.payment_links, public.gateway_accounts, public.payment_transfers, public.gateway_subscriptions,
  public.settlements, public.reconciliation_runs, public.reconciliation_mismatches from authenticated;

-- payments: business collections for payment.record / invoice.view, platform billing for
-- billing.manage, platform admins, and the customer whose linked record the payment names.
create policy payments_select_members_or_payer on public.payments for select to authenticated
  using (
    (flow = 'business_collection' and (app.has_permission(organization_id, 'payment.record') or app.has_permission(organization_id, 'invoice.view')))
    or (flow = 'platform_billing' and app.has_permission(organization_id, 'billing.manage'))
    or app.is_platform_admin()
    or (customer_id is not null and exists (
      select 1 from public.customers c
       where c.id = payments.customer_id and c.organization_id = payments.organization_id and c.user_id = auth.uid())));

-- refunds and links are visible exactly when their payment is
create policy payment_refunds_select_with_payment on public.payment_refunds for select to authenticated
  using (exists (select 1 from public.payments p where p.id = payment_refunds.payment_id));
create policy payment_links_select_with_payment on public.payment_links for select to authenticated
  using (exists (select 1 from public.payments p where p.id = payment_links.payment_id));

-- webhook logs and reconciliation: platform admins only (the service role bypasses RLS)
create policy payment_events_select_admins on public.payment_events for select to authenticated
  using (app.is_platform_admin());
create policy reconciliation_runs_select_admins on public.reconciliation_runs for select to authenticated
  using (app.is_platform_admin());
create policy reconciliation_mismatches_select_admins on public.reconciliation_mismatches for select to authenticated
  using (app.is_platform_admin());

-- collection settings: billing managers (others read the safe profile through payments_gateway_account)
create policy gateway_accounts_select_billing on public.gateway_accounts for select to authenticated
  using (app.has_permission(organization_id, 'billing.manage') or app.is_platform_admin());
create policy gateway_subscriptions_select_billing on public.gateway_subscriptions for select to authenticated
  using (app.has_permission(organization_id, 'billing.manage') or app.is_platform_admin());

-- payouts: members who handle money see their organization's transfers and settlements
create policy payment_transfers_select_members on public.payment_transfers for select to authenticated
  using (app.has_permission(organization_id, 'payment.record') or app.has_permission(organization_id, 'billing.manage') or app.is_platform_admin());
create policy settlements_select_members on public.settlements for select to authenticated
  using (
    (organization_id is not null and (app.has_permission(organization_id, 'payment.record') or app.has_permission(organization_id, 'billing.manage')))
    or app.is_platform_admin());

-- -----------------------------------------------------------------------------
-- Helpers (app schema; revoked from every client role at the end of this file)
-- -----------------------------------------------------------------------------
-- ISO-8601 UTC with milliseconds, the shape the event catalog validates.
create or replace function app.payments_iso(p_at timestamptz) returns text
language sql immutable as $$
  select case when p_at is null then null else to_char(p_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end
$$;

create or replace function app.payments_money(p_minor bigint, p_currency char(3)) returns jsonb
language sql immutable as $$
  select case when p_minor is null then null else jsonb_build_object('amount', p_minor::text, 'currency', p_currency) end
$$;

-- The service role (webhook endpoint, worker, jobs) has no user; PostgREST always sets a role claim.
create or replace function app.payments_is_service() returns boolean
language sql stable as $$
  select auth.uid() is null and coalesce(auth.role(), '') in ('service_role', '')
$$;

create or replace function app.payments_require_service() returns void
language plpgsql stable set search_path = public as $$
begin
  if not app.payments_is_service() then
    raise exception 'FORBIDDEN: service role only' using errcode = '42501';
  end if;
end $$;

-- Jobs and the admin console: the service role or a platform admin.
create or replace function app.payments_require_operator() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if app.payments_is_service() or app.is_platform_admin() then return; end if;
  if auth.uid() is null then raise exception 'UNAUTHENTICATED: sign in' using errcode = '28000'; end if;
  raise exception 'FORBIDDEN: service role or platform admin only' using errcode = '42501';
end $$;

-- A member holding p_permission, or the service role.
create or replace function app.payments_require(p_org uuid, p_permission text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if app.payments_is_service() then return; end if;
  if auth.uid() is null then raise exception 'UNAUTHENTICATED: sign in' using errcode = '28000'; end if;
  if not app.has_permission(p_org, p_permission) then
    raise exception 'FORBIDDEN: % required', p_permission using errcode = '42501';
  end if;
end $$;

-- Collection settings, autopay and platform invoices: billing.manage, a platform admin or the service role.
create or replace function app.payments_require_billing(p_org uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if app.is_platform_admin() then return; end if;
  perform app.payments_require(p_org, 'billing.manage');
end $$;

-- Who acts on a payment: platform billing is the platform's call, business payments need payment.record.
create or replace function app.payments_require_payment_writer(p public.payments) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p.flow = 'platform_billing' then perform app.payments_require_operator();
  else perform app.payments_require(p.organization_id, 'payment.record');
  end if;
end $$;

-- The payment state machine (twin of paymentStateMachine in TypeScript; both tested on one table).
-- Null means the transition is not allowed.
create or replace function app.payments_next_status(p_from text, p_event text) returns text
language sql immutable as $$
  select case p_from
    when 'created' then case p_event when 'authorize' then 'authorized' when 'capture' then 'captured'
                                     when 'fail' then 'failed' when 'cancel' then 'cancelled' end
    when 'authorized' then case p_event when 'capture' then 'captured' when 'fail' then 'failed' end
    when 'failed' then case p_event when 'authorize' then 'authorized' when 'capture' then 'captured'
                                    when 'fail' then 'failed' when 'cancel' then 'cancelled' end
    when 'captured' then case p_event when 'refund_partial' then 'captured' when 'refund_full' then 'refunded' end
    when 'cancelled' then case p_event when 'capture' then 'captured' end
  end
$$;

-- A payment with its refunds, as every function returns it (read by the adapters' row schemas).
create or replace function app.payments_payment_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(p) || jsonb_build_object('refunds', coalesce((
    select jsonb_agg(to_jsonb(r) order by r.created_at, r.id) from public.payment_refunds r where r.payment_id = p.id), '[]'::jsonb))
    from public.payments p where p.id = p_id
$$;

-- Event payloads, field for field what the TypeScript builders produce (payment-events.ts).
create or replace function app.payments_captured_payload(p public.payments) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'organizationId', p.organization_id, 'paymentId', p.id, 'provider', p.provider,
    'providerPaymentId', p.gateway_payment_id, 'flow', p.flow, 'referenceType', p.reference_type,
    'referenceId', p.reference_id, 'customerId', p.customer_id,
    'amount', app.payments_money(p.amount_minor, p.currency),
    'fee', app.payments_money(p.fee_minor, p.currency), 'tax', app.payments_money(p.tax_minor, p.currency),
    'method', coalesce(p.method, 'other'), 'capturedAt', app.payments_iso(p.captured_at))
$$;

create or replace function app.payments_failed_payload(p public.payments) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'organizationId', p.organization_id, 'paymentId', p.id, 'flow', p.flow,
    'referenceType', p.reference_type, 'referenceId', p.reference_id,
    'reason', coalesce(p.failure_reason, 'payment failed'),
    'failedAt', app.payments_iso(coalesce(p.failed_at, p.updated_at)))
$$;

create or replace function app.payments_refunded_payload(p public.payments, r public.payment_refunds, p_is_partial boolean) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'organizationId', p.organization_id, 'paymentId', p.id, 'refundId', r.id,
    'providerRefundId', r.gateway_refund_id, 'flow', p.flow, 'referenceType', p.reference_type,
    'referenceId', p.reference_id, 'customerId', p.customer_id,
    'amount', app.payments_money(r.amount_minor, r.currency), 'isPartial', p_is_partial,
    'reason', r.reason, 'refundedAt', app.payments_iso(coalesce(r.processed_at, r.created_at)))
$$;

create or replace function app.payments_uuid_or_null(p_value text) returns uuid
language sql immutable as $$
  select case when p_value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_value::uuid end
$$;

-- -----------------------------------------------------------------------------
-- Transitions applied from gateway facts (twins of the Payment aggregate's methods)
-- -----------------------------------------------------------------------------
-- payment.captured / payment_link.paid / subscription.charged. Returns false for a duplicate.
create or replace function app.payments_on_captured(p public.payments, p_event jsonb, p_correlation_id text) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_gateway_id text := p_event ->> 'gatewayPaymentId';
  v_amount bigint := (p_event ->> 'amountMinor')::bigint;
  v_row public.payments%rowtype;
begin
  if p.status in ('captured', 'refunded') then
    if p.gateway_payment_id = v_gateway_id then return false; end if;
    raise exception 'PAYMENTS_DOUBLE_CAPTURE: % was captured by %, received %', p.id, p.gateway_payment_id, v_gateway_id;
  end if;
  if v_amount is distinct from p.amount_minor or (p_event ->> 'currency') is distinct from p.currency then
    raise exception 'PAYMENTS_AMOUNT_MISMATCH: expected % %, received % %', p.amount_minor, p.currency, v_amount, p_event ->> 'currency';
  end if;
  if app.payments_next_status(p.status, 'capture') is null then
    raise exception 'INVALID_STATE_TRANSITION: % -> capture', p.status;
  end if;
  update public.payments
     set status = 'captured', gateway_payment_id = v_gateway_id,
         fee_minor = (p_event ->> 'feeMinor')::bigint, tax_minor = (p_event ->> 'taxMinor')::bigint,
         method = coalesce(p_event ->> 'method', 'other'), captured_at = (p_event ->> 'at')::timestamptz,
         failure_reason = null
   where id = p.id
  returning * into v_row;
  update public.payment_links set status = 'paid', paid_at = v_row.captured_at
   where payment_id = p.id and status = 'created';
  perform app.append_event('PaymentCaptured', 1, v_row.organization_id, null,
    app.payments_captured_payload(v_row), p_correlation_id, null);
  return true;
end $$;

-- payment.authorized: stale or repeated authorizations are no-ops; no event.
create or replace function app.payments_on_authorized(p public.payments, p_event jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_gateway_id text := p_event ->> 'gatewayPaymentId';
begin
  if (p.status = 'authorized' and p.gateway_payment_id = v_gateway_id)
     or app.payments_next_status(p.status, 'authorize') is null then
    return false;
  end if;
  update public.payments
     set status = 'authorized', gateway_payment_id = v_gateway_id,
         method = coalesce(p_event ->> 'method', 'other'), authorized_at = (p_event ->> 'at')::timestamptz
   where id = p.id;
  return true;
end $$;

-- payment.failed: a repeated failure, a failure after capture, or another attempt failing while one is
-- authorized are no-ops; otherwise PaymentFailed (a dunning signal for platform billing).
create or replace function app.payments_on_failed(p public.payments, p_event jsonb, p_correlation_id text) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_gateway_id text := p_event ->> 'gatewayPaymentId';
  v_row public.payments%rowtype;
begin
  if (p.status = 'failed' and v_gateway_id is not null and v_gateway_id = p.gateway_payment_id)
     or (p.status = 'authorized' and v_gateway_id is not null and v_gateway_id is distinct from p.gateway_payment_id)
     or app.payments_next_status(p.status, 'fail') is null then
    return false;
  end if;
  update public.payments
     set status = 'failed', gateway_payment_id = coalesce(v_gateway_id, gateway_payment_id),
         failed_at = (p_event ->> 'at')::timestamptz,
         failure_reason = left(coalesce(p_event ->> 'reason', 'payment failed'), 500)
   where id = p.id
  returning * into v_row;
  perform app.append_event('PaymentFailed', 1, v_row.organization_id, null,
    app.payments_failed_payload(v_row), p_correlation_id, null);
  return true;
end $$;

-- Marks a refund processed, moves the payment to refunded once fully refunded and appends
-- PaymentRefunded (isPartial: something is still left to refund).
create or replace function app.payments_process_refund(
  p public.payments, p_refund_id uuid, p_gateway_refund_id text, p_at timestamptz, p_actor uuid, p_correlation_id text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_refund public.payment_refunds%rowtype;
  v_processed bigint;
  v_row public.payments%rowtype;
begin
  if p.status <> 'captured' then
    raise exception 'PAYMENTS_EVENT_OUT_OF_ORDER: payment % is %', p.id, p.status;
  end if;
  update public.payment_refunds
     set status = 'processed', gateway_refund_id = coalesce(p_gateway_refund_id, gateway_refund_id),
         processed_at = p_at, failure_reason = null
   where id = p_refund_id
  returning * into v_refund;
  select coalesce(sum(amount_minor), 0) into v_processed
    from public.payment_refunds where payment_id = p.id and status = 'processed';
  update public.payments
     set refunded_minor = v_processed,
         status = case when v_processed = amount_minor then 'refunded' else status end
   where id = p.id
  returning * into v_row;
  perform app.append_event('PaymentRefunded', 1, v_row.organization_id, p_actor,
    app.payments_refunded_payload(v_row, v_refund, v_processed < v_row.amount_minor), p_correlation_id, null);
end $$;

-- What the gateway said about a refund (create-refund answer or webhook); twin of settleRefund.
-- Returns {changed, refundId}; raises the domain codes for refusals.
create or replace function app.payments_settle_refund_core(
  p public.payments, p_refund_id uuid, p_gateway_refund_id text, p_amount_minor bigint, p_outcome text,
  p_failure_reason text, p_reason text, p_at timestamptz, p_new_refund_id uuid, p_actor uuid, p_correlation_id text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_refund public.payment_refunds%rowtype;
  v_reserved bigint;
begin
  if p_outcome not in ('pending', 'processed', 'failed') then
    raise exception 'VALIDATION_FAILED: refund outcome %', p_outcome;
  end if;
  select * into v_refund from public.payment_refunds
   where payment_id = p.id
     and (id = p_refund_id or (p_gateway_refund_id is not null and gateway_refund_id = p_gateway_refund_id))
   order by (id = p_refund_id) desc nulls last
   limit 1
   for update;
  if v_refund.id is not null then
    if v_refund.amount_minor <> p_amount_minor then
      raise exception 'PAYMENTS_AMOUNT_MISMATCH: refund % is % not %', v_refund.id, v_refund.amount_minor, p_amount_minor;
    end if;
    if p_outcome = 'pending' then
      if v_refund.status <> 'pending' or p_gateway_refund_id is null
         or v_refund.gateway_refund_id is not distinct from p_gateway_refund_id then
        return jsonb_build_object('changed', false, 'refundId', v_refund.id);
      end if;
      update public.payment_refunds set gateway_refund_id = p_gateway_refund_id where id = v_refund.id;
    elsif p_outcome = 'failed' then
      if v_refund.status <> 'pending' then return jsonb_build_object('changed', false, 'refundId', v_refund.id); end if;
      update public.payment_refunds
         set status = 'failed', gateway_refund_id = coalesce(p_gateway_refund_id, gateway_refund_id),
             failure_reason = left(coalesce(p_failure_reason, 'refund failed'), 500)
       where id = v_refund.id;
    else
      if v_refund.status = 'processed' then return jsonb_build_object('changed', false, 'refundId', v_refund.id); end if;
      if v_refund.status = 'failed' then
        select coalesce(sum(amount_minor), 0) into v_reserved
          from public.payment_refunds where payment_id = p.id and status <> 'failed';
        if v_reserved + v_refund.amount_minor > p.amount_minor then
          raise exception 'PAYMENTS_REFUND_EXCEEDS_AMOUNT: % left', p.amount_minor - v_reserved;
        end if;
      end if;
      perform app.payments_process_refund(p, v_refund.id, p_gateway_refund_id, p_at, p_actor, p_correlation_id);
    end if;
    if p_outcome <> 'processed' then
      -- refund bookkeeping changes the aggregate: bump its version once, like the TypeScript twin
      update public.payments set updated_by = coalesce(p_actor, updated_by) where id = p.id;
    end if;
    return jsonb_build_object('changed', true, 'refundId', v_refund.id);
  end if;
  -- A refund first heard of through the gateway (for example made on its dashboard).
  if p_gateway_refund_id is null then
    raise exception 'PAYMENTS_REFUND_NOT_FOUND: payment %', p.id;
  end if;
  if p.status = 'refunded' then raise exception 'PAYMENTS_REFUND_EXCEEDS_AMOUNT: payment % is fully refunded', p.id; end if;
  if p.status <> 'captured' then raise exception 'PAYMENTS_EVENT_OUT_OF_ORDER: payment % is %', p.id, p.status; end if;
  if p_amount_minor is null or p_amount_minor <= 0 then raise exception 'PAYMENTS_INVALID_AMOUNT: %', p_amount_minor; end if;
  if p_outcome <> 'failed' then
    select coalesce(sum(amount_minor), 0) into v_reserved
      from public.payment_refunds where payment_id = p.id and status <> 'failed';
    if v_reserved + p_amount_minor > p.amount_minor then
      raise exception 'PAYMENTS_REFUND_EXCEEDS_AMOUNT: % left', p.amount_minor - v_reserved;
    end if;
  end if;
  insert into public.payment_refunds (id, payment_id, organization_id, provider, gateway_refund_id, amount_minor,
                                      currency, status, reason, failure_reason, created_by, updated_by)
  values (p_new_refund_id, p.id, p.organization_id, p.provider, p_gateway_refund_id, p_amount_minor, p.currency,
          case when p_outcome = 'failed' then 'failed' else 'pending' end,
          left(coalesce(p_reason, 'refunded at the payment provider'), 500),
          case when p_outcome = 'failed' then left(coalesce(p_failure_reason, 'refund failed'), 500) end,
          p_actor, p_actor);
  if p_outcome = 'processed' then
    perform app.payments_process_refund(p, p_new_refund_id, p_gateway_refund_id, p_at, p_actor, p_correlation_id);
  else
    update public.payments set updated_by = coalesce(p_actor, updated_by) where id = p.id;
  end if;
  return jsonb_build_object('changed', true, 'refundId', p_new_refund_id);
end $$;

-- -----------------------------------------------------------------------------
-- Webhook dispatch (twin of processGatewayEvent in TypeScript). p_event is the provider payload
-- after the application's parser normalized it: amounts in minor units as strings, ISO instants.
-- Returns {status: processed | ignored, paymentId, organizationId}; refusals raise their code.
-- -----------------------------------------------------------------------------
create or replace function app.payments_apply_payment_event(p_provider text, p_event jsonb, p_correlation_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_kind text := p_event ->> 'kind';
  v_gateway_id text := p_event ->> 'gatewayPaymentId';
  v_order text := p_event ->> 'gatewayOrderId';
  v_ours uuid := app.payments_uuid_or_null(p_event -> 'notes' ->> 'pravah_payment_id');
  v_payment public.payments%rowtype;
begin
  select * into v_payment from public.payments where provider = p_provider and gateway_payment_id = v_gateway_id for update;
  if v_payment.id is null and v_order is not null then
    select * into v_payment from public.payments where provider = p_provider and gateway_order_id = v_order for update;
  end if;
  if v_payment.id is null and v_ours is not null then
    select * into v_payment from public.payments where id = v_ours and provider = p_provider for update;
  end if;
  if v_payment.id is null then
    raise exception 'PAYMENTS_PAYMENT_NOT_FOUND: no payment for % (order %)', v_gateway_id, v_order;
  end if;
  case v_kind
    when 'payment.authorized' then perform app.payments_on_authorized(v_payment, p_event);
    when 'payment.captured' then perform app.payments_on_captured(v_payment, p_event, p_correlation_id);
    when 'payment.failed' then perform app.payments_on_failed(v_payment, p_event, p_correlation_id);
    else
      perform app.payments_settle_refund_core(
        v_payment,
        app.payments_uuid_or_null(p_event -> 'notes' ->> 'pravah_refund_id'),
        p_event ->> 'gatewayRefundId',
        (p_event ->> 'amountMinor')::bigint,
        case v_kind when 'refund.processed' then 'processed' when 'refund.failed' then 'failed' else 'pending' end,
        case when v_kind = 'refund.failed' then p_event ->> 'reason' end,
        case when v_kind = 'refund.failed' then null else p_event ->> 'reason' end,
        (p_event ->> 'at')::timestamptz,
        gen_random_uuid(),
        null,
        p_correlation_id);
  end case;
  return jsonb_build_object('status', 'processed', 'paymentId', v_payment.id, 'organizationId', v_payment.organization_id);
end $$;

create or replace function app.payments_apply_link_event(p_provider text, p_event jsonb, p_correlation_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_kind text := p_event ->> 'kind';
  v_at timestamptz := (p_event ->> 'at')::timestamptz;
  v_link public.payment_links%rowtype;
  v_payment public.payments%rowtype;
begin
  select * into v_link from public.payment_links
   where provider = p_provider and gateway_link_id = p_event ->> 'gatewayLinkId' for update;
  if v_kind = 'payment_link.paid' then
    if v_link.id is null then raise exception 'PAYMENTS_LINK_NOT_FOUND: %', p_event ->> 'gatewayLinkId'; end if;
    select * into v_payment from public.payments where id = v_link.payment_id for update;
    perform app.payments_on_captured(v_payment, p_event, p_correlation_id);
    update public.payment_links set status = 'paid', paid_at = coalesce(paid_at, v_at)
     where id = v_link.id and status = 'created';
  else
    if v_link.id is null then
      return jsonb_build_object('status', 'ignored', 'paymentId', null, 'organizationId', null);
    end if;
    if v_link.status = 'created' then
      update public.payment_links
         set status = case v_kind when 'payment_link.cancelled' then 'cancelled' else 'expired' end,
             cancelled_at = case when v_kind = 'payment_link.cancelled' then v_at end
       where id = v_link.id;
      update public.payments set status = 'cancelled'
       where id = v_link.payment_id and status in ('created', 'failed');
    end if;
  end if;
  return jsonb_build_object('status', 'processed', 'paymentId', v_link.payment_id, 'organizationId', v_link.organization_id);
end $$;

create or replace function app.payments_apply_subscription_event(p_provider text, p_event jsonb, p_correlation_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_kind text := p_event ->> 'kind';
  v_at timestamptz := (p_event ->> 'at')::timestamptz;
  v_status text := p_event ->> 'status';
  v_gateway_id text := p_event ->> 'gatewayPaymentId';
  v_sub public.gateway_subscriptions%rowtype;
  v_payment public.payments%rowtype;
  v_key text;
begin
  select * into v_sub from public.gateway_subscriptions
   where provider = p_provider and gateway_subscription_id = p_event ->> 'gatewaySubscriptionId' for update;
  if v_kind = 'subscription.charged' then
    if v_sub.id is null then raise exception 'PAYMENTS_AUTOPAY_NOT_FOUND: %', p_event ->> 'gatewaySubscriptionId'; end if;
    select * into v_payment from public.payments where provider = p_provider and gateway_payment_id = v_gateway_id;
    if v_payment.id is null then
      insert into public.payments (organization_id, flow, reference_type, reference_id, provider, collection_mode,
                                   amount_minor, currency, idempotency_key, description)
      values (v_sub.organization_id, 'platform_billing', 'subscription', v_sub.billing_subscription_id, p_provider, null,
              (p_event ->> 'amountMinor')::bigint, p_event ->> 'currency', 'subscription-charge:' || v_gateway_id,
              'Plan subscription charge')
      returning * into v_payment;
      perform app.payments_on_captured(v_payment, p_event, p_correlation_id);
      update public.gateway_subscriptions set status = 'active' where id = v_sub.id;
    end if;
    return jsonb_build_object('status', 'processed', 'paymentId', v_payment.id, 'organizationId', v_sub.organization_id);
  end if;
  if v_sub.id is null then
    return jsonb_build_object('status', 'ignored', 'paymentId', null, 'organizationId', null);
  end if;
  update public.gateway_subscriptions
     set status = v_status,
         cancelled_at = case when v_status = 'cancelled' then coalesce(cancelled_at, v_at) else cancelled_at end
   where id = v_sub.id;
  if v_status in ('pending', 'halted') then
    -- A failed autopay charge is a dunning signal: one failed platform payment per status change.
    v_key := 'subscription-dunning:' || v_sub.gateway_subscription_id || ':' || v_status || ':' || floor(extract(epoch from v_at))::bigint;
    select * into v_payment from public.payments where organization_id = v_sub.organization_id and idempotency_key = v_key;
    if v_payment.id is null then
      insert into public.payments (organization_id, flow, reference_type, reference_id, provider, collection_mode, status,
                                   amount_minor, currency, idempotency_key, description, failed_at, failure_reason)
      values (v_sub.organization_id, 'platform_billing', 'subscription', v_sub.billing_subscription_id, p_provider, null,
              'failed', v_sub.amount_minor, v_sub.currency, v_key, 'Plan subscription charge', v_at, 'autopay ' || v_status)
      returning * into v_payment;
      perform app.append_event('PaymentFailed', 1, v_payment.organization_id, null,
        app.payments_failed_payload(v_payment), p_correlation_id, null);
    end if;
  end if;
  return jsonb_build_object('status', 'processed', 'paymentId', v_payment.id, 'organizationId', v_sub.organization_id);
end $$;

create or replace function app.payments_apply_transfer_event(p_provider text, p_event jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_kind text := p_event ->> 'kind';
  v_status text := case p_event ->> 'kind' when 'transfer.processed' then 'processed'
                                          when 'transfer.failed' then 'failed' else 'reversed' end;
  v_transfer public.payment_transfers%rowtype;
  v_ours uuid := app.payments_uuid_or_null(p_event -> 'notes' ->> 'pravah_transfer_id');
begin
  select * into v_transfer from public.payment_transfers
   where provider = p_provider and gateway_transfer_id = p_event ->> 'gatewayTransferId' for update;
  if v_transfer.id is null and v_ours is not null then
    select * into v_transfer from public.payment_transfers where id = v_ours and provider = p_provider for update;
  end if;
  if v_transfer.id is null then
    return jsonb_build_object('status', 'ignored', 'paymentId', null, 'organizationId', null);
  end if;
  update public.payment_transfers
     set status = v_status, gateway_transfer_id = p_event ->> 'gatewayTransferId',
         processed_at = case when v_kind = 'transfer.processed' then (p_event ->> 'at')::timestamptz else processed_at end,
         failure_reason = case when v_kind = 'transfer.failed' then coalesce(p_event ->> 'reason', 'transfer failed') end
   where id = v_transfer.id;
  return jsonb_build_object('status', 'processed', 'paymentId', v_transfer.payment_id, 'organizationId', v_transfer.organization_id);
end $$;

create or replace function app.payments_apply_event(p_provider text, p_event jsonb, p_correlation_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_kind text := p_event ->> 'kind';
begin
  if v_kind in ('payment.authorized', 'payment.captured', 'payment.failed', 'refund.created', 'refund.processed', 'refund.failed') then
    return app.payments_apply_payment_event(p_provider, p_event, p_correlation_id);
  elsif v_kind in ('payment_link.paid', 'payment_link.cancelled', 'payment_link.expired') then
    return app.payments_apply_link_event(p_provider, p_event, p_correlation_id);
  elsif v_kind in ('subscription.charged', 'subscription.updated') then
    return app.payments_apply_subscription_event(p_provider, p_event, p_correlation_id);
  elsif v_kind in ('transfer.processed', 'transfer.failed', 'transfer.reversed') then
    return app.payments_apply_transfer_event(p_provider, p_event);
  elsif v_kind = 'ignored' then
    return jsonb_build_object('status', 'ignored', 'paymentId', null, 'organizationId', null);
  end if;
  raise exception 'PAYMENTS_WEBHOOK_PAYLOAD_INVALID: unknown event kind %', v_kind;
end $$;

-- -----------------------------------------------------------------------------
-- Orders and refunds (members and the service role)
-- -----------------------------------------------------------------------------
-- Idempotent order creation: a repeated (organization, idempotency key) returns the stored payment.
-- The application read the amount from the owning module; platform invoices are re-checked here.
create or replace function public.payments_create_order(
  p_payment_id uuid,
  p_org uuid,
  p_flow text,
  p_reference_type text,
  p_reference_id uuid,
  p_customer_id uuid,
  p_provider text,
  p_collection_mode text,
  p_gateway_order_id text,
  p_amount_minor bigint,
  p_currency char(3),
  p_idempotency_key text,
  p_description text default null,
  p_metadata jsonb default '{}'
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if p_flow = 'platform_billing' then perform app.payments_require_billing(p_org);
  else perform app.payments_require(p_org, 'payment.record');
  end if;
  select id into v_id from public.payments where organization_id = p_org and idempotency_key = p_idempotency_key;
  if v_id is not null then
    return jsonb_build_object('created', false, 'payment', app.payments_payment_json(v_id));
  end if;
  if p_flow = 'platform_billing' and p_reference_type = 'invoice' and not exists (
      select 1 from public.billing_invoices
       where id = p_reference_id and organization_id = p_org and status = 'due'
         and total_minor = p_amount_minor and currency = p_currency) then
    raise exception 'PAYMENTS_REFERENCE_NOT_PAYABLE: platform invoice % is not due for this amount', p_reference_id;
  end if;
  if p_flow = 'business_collection' and not exists (
      select 1 from public.gateway_accounts where organization_id = p_org and status = 'active') then
    raise exception 'PAYMENTS_COLLECTIONS_NOT_ACTIVE: %', p_org;
  end if;
  insert into public.payments (id, organization_id, flow, reference_type, reference_id, customer_id, provider,
                               collection_mode, gateway_order_id, amount_minor, currency, idempotency_key,
                               description, metadata)
  values (p_payment_id, p_org, p_flow, p_reference_type, p_reference_id, p_customer_id, p_provider,
          p_collection_mode, p_gateway_order_id, p_amount_minor, p_currency, p_idempotency_key,
          p_description, coalesce(p_metadata, '{}'))
  on conflict (organization_id, idempotency_key) do nothing
  returning id into v_id;
  if v_id is null then
    -- a concurrent request with the same key won the insert
    select id into v_id from public.payments where organization_id = p_org and idempotency_key = p_idempotency_key;
    return jsonb_build_object('created', false, 'payment', app.payments_payment_json(v_id));
  end if;
  return jsonb_build_object('created', true, 'payment', app.payments_payment_json(v_id));
end $$;

-- Reserves a refund under the payment's row lock: captured payments only, never more than is left.
create or replace function public.payments_record_refund(
  p_payment_id uuid,
  p_refund_id uuid,
  p_amount_minor bigint,
  p_reason text,
  p_idempotency_key text default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_payment public.payments%rowtype;
  v_existing public.payment_refunds%rowtype;
  v_reserved bigint;
begin
  select * into v_payment from public.payments where id = p_payment_id for update;
  if v_payment.id is null then raise exception 'PAYMENTS_PAYMENT_NOT_FOUND: %', p_payment_id; end if;
  perform app.payments_require_payment_writer(v_payment);
  if v_payment.status <> 'captured' then
    raise exception 'PAYMENTS_NOT_REFUNDABLE: payment is %', v_payment.status;
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then raise exception 'PAYMENTS_INVALID_AMOUNT: %', p_amount_minor; end if;
  if p_idempotency_key is not null then
    select * into v_existing from public.payment_refunds
     where payment_id = p_payment_id and idempotency_key = p_idempotency_key;
    if v_existing.id is not null then
      if v_existing.amount_minor <> p_amount_minor then
        raise exception 'PAYMENTS_IDEMPOTENCY_KEY_REUSED: %', v_existing.id;
      end if;
      return jsonb_build_object('changed', false, 'refundId', v_existing.id, 'payment', app.payments_payment_json(p_payment_id));
    end if;
  end if;
  select coalesce(sum(amount_minor), 0) into v_reserved
    from public.payment_refunds where payment_id = p_payment_id and status <> 'failed';
  if v_reserved + p_amount_minor > v_payment.amount_minor then
    raise exception 'PAYMENTS_REFUND_EXCEEDS_AMOUNT: % left', v_payment.amount_minor - v_reserved;
  end if;
  insert into public.payment_refunds (id, payment_id, organization_id, provider, amount_minor, currency, status,
                                      reason, idempotency_key)
  values (p_refund_id, p_payment_id, v_payment.organization_id, v_payment.provider, p_amount_minor,
          v_payment.currency, 'pending', p_reason, p_idempotency_key);
  update public.payments set updated_by = auth.uid() where id = p_payment_id;
  return jsonb_build_object('changed', true, 'refundId', p_refund_id, 'payment', app.payments_payment_json(p_payment_id));
end $$;

-- Records the gateway's answer for a refund; a processed refund appends PaymentRefunded.
create or replace function public.payments_settle_refund(
  p_payment_id uuid,
  p_refund_id uuid,
  p_gateway_refund_id text,
  p_amount_minor bigint,
  p_outcome text,
  p_failure_reason text default null,
  p_at timestamptz default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_payment public.payments%rowtype;
  v_result jsonb;
begin
  select * into v_payment from public.payments where id = p_payment_id for update;
  if v_payment.id is null then raise exception 'PAYMENTS_PAYMENT_NOT_FOUND: %', p_payment_id; end if;
  perform app.payments_require_payment_writer(v_payment);
  v_result := app.payments_settle_refund_core(v_payment, p_refund_id, p_gateway_refund_id, p_amount_minor, p_outcome,
    p_failure_reason, null, coalesce(p_at, now()), coalesce(p_refund_id, gen_random_uuid()), auth.uid(), p_correlation_id);
  return v_result || jsonb_build_object('payment', app.payments_payment_json(p_payment_id));
end $$;

-- -----------------------------------------------------------------------------
-- Webhooks (service role): store the body, then apply it in a subtransaction. A refusal leaves no
-- partial change behind and parks the event; a processed provider event id is a duplicate no-op.
-- -----------------------------------------------------------------------------
create or replace function public.payments_apply_webhook(
  p_provider text,
  p_provider_event_id text,
  p_type text,
  p_payload jsonb,
  p_event jsonb default null,
  p_signature_valid boolean default true,
  p_received_at timestamptz default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_event public.payment_events%rowtype;
  v_result jsonb;
  v_status text;
  v_error text;
  v_payment uuid;
  v_org uuid;
begin
  perform app.payments_require_service();
  if not coalesce(p_signature_valid, false) then
    insert into public.payment_events (provider, provider_event_id, event_type, payload, signature_valid, status,
                                       attempts, processing_error, received_at)
    values (p_provider, left(p_provider_event_id, 200), left(p_type, 100), p_payload, false, 'rejected', 0,
            'PAYMENTS_WEBHOOK_SIGNATURE_INVALID', coalesce(p_received_at, now()))
    returning * into v_event;
    return jsonb_build_object('status', 'rejected', 'eventId', v_event.id, 'paymentId', null,
                              'errorCode', 'PAYMENTS_WEBHOOK_SIGNATURE_INVALID');
  end if;
  -- Claim the provider event id; the unique index serialises concurrent deliveries.
  insert into public.payment_events (provider, provider_event_id, event_type, payload, signature_valid, status,
                                     attempts, received_at)
  values (p_provider, p_provider_event_id, left(p_type, 100), p_payload, true, 'parked', 0,
          coalesce(p_received_at, now()))
  on conflict (provider, provider_event_id) where signature_valid do nothing
  returning * into v_event;
  if v_event.id is null then
    select * into v_event from public.payment_events
     where provider = p_provider and provider_event_id = p_provider_event_id and signature_valid
       for update;
    if v_event.status in ('processed', 'ignored') then
      return jsonb_build_object('status', 'duplicate', 'eventId', v_event.id, 'paymentId', v_event.payment_id, 'errorCode', null);
    end if;
  end if;
  begin
    if p_event is null then raise exception 'PAYMENTS_WEBHOOK_PAYLOAD_INVALID: unreadable body'; end if;
    v_result := app.payments_apply_event(p_provider, p_event, p_correlation_id);
    v_status := v_result ->> 'status';
    v_payment := (v_result ->> 'paymentId')::uuid;
    v_org := (v_result ->> 'organizationId')::uuid;
  exception when others then
    v_status := 'parked';
    v_error := case when sqlerrm ~ '^[A-Z][A-Z0-9_]+(:|$)' then split_part(sqlerrm, ':', 1) else 'UNEXPECTED' end;
    raise log 'payments_apply_webhook parked % %: %', p_provider, p_provider_event_id, sqlerrm;
  end;
  update public.payment_events
     set status = v_status, attempts = attempts + 1,
         processed_at = case when v_status = 'parked' then null else now() end,
         processing_error = v_error,
         payment_id = coalesce(v_payment, payment_id),
         organization_id = coalesce(v_org, organization_id)
   where id = v_event.id;
  return jsonb_build_object('status', v_status, 'eventId', v_event.id,
                            'paymentId', coalesce(v_payment, v_event.payment_id), 'errorCode', v_error);
end $$;

-- -----------------------------------------------------------------------------
-- Payment links (members and the service role)
-- -----------------------------------------------------------------------------
create or replace function public.payments_create_link(
  p_link_id uuid,
  p_payment_id uuid,
  p_org uuid,
  p_invoice_id uuid,
  p_customer_id uuid,
  p_provider text,
  p_collection_mode text,
  p_gateway_link_id text,
  p_short_url text,
  p_amount_minor bigint,
  p_currency char(3),
  p_idempotency_key text,
  p_description text default null,
  p_expires_at timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_existing uuid;
  v_link public.payment_links%rowtype;
begin
  perform app.payments_require(p_org, 'payment.record');
  select id into v_existing from public.payments where organization_id = p_org and idempotency_key = p_idempotency_key;
  if v_existing is not null then
    select * into v_link from public.payment_links where payment_id = v_existing;
    if v_link.id is null then raise exception 'PAYMENTS_IDEMPOTENCY_KEY_REUSED: %', v_existing; end if;
    return jsonb_build_object('created', false, 'link', to_jsonb(v_link), 'payment', app.payments_payment_json(v_existing));
  end if;
  if not exists (select 1 from public.gateway_accounts where organization_id = p_org and status = 'active') then
    raise exception 'PAYMENTS_COLLECTIONS_NOT_ACTIVE: %', p_org;
  end if;
  insert into public.payments (id, organization_id, flow, reference_type, reference_id, customer_id, provider,
                               collection_mode, amount_minor, currency, idempotency_key, description)
  values (p_payment_id, p_org, 'business_collection', 'invoice', p_invoice_id, p_customer_id, p_provider,
          p_collection_mode, p_amount_minor, p_currency, p_idempotency_key, p_description);
  insert into public.payment_links (id, organization_id, invoice_id, payment_id, provider, gateway_link_id, short_url,
                                    amount_minor, currency, expires_at)
  values (p_link_id, p_org, p_invoice_id, p_payment_id, p_provider, p_gateway_link_id, p_short_url,
          p_amount_minor, p_currency, p_expires_at)
  returning * into v_link;
  return jsonb_build_object('created', true, 'link', to_jsonb(v_link), 'payment', app.payments_payment_json(p_payment_id));
end $$;

-- Cancels an open link and abandons its open payment (the gateway was told first).
create or replace function public.payments_cancel_link(p_link_id uuid, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_link public.payment_links%rowtype;
begin
  select * into v_link from public.payment_links where id = p_link_id for update;
  if v_link.id is null then raise exception 'PAYMENTS_LINK_NOT_FOUND: %', p_link_id; end if;
  perform app.payments_require(v_link.organization_id, 'payment.record');
  if v_link.status <> 'created' then raise exception 'PAYMENTS_LINK_NOT_ACTIVE: link is %', v_link.status; end if;
  update public.payment_links set status = 'cancelled', cancelled_at = now() where id = p_link_id returning * into v_link;
  update public.payments set status = 'cancelled' where id = v_link.payment_id and status in ('created', 'failed');
  return to_jsonb(v_link);
end $$;

-- -----------------------------------------------------------------------------
-- Collection accounts
-- -----------------------------------------------------------------------------
-- Any member who views payments reads the account; the vault reference only billing managers see.
create or replace function public.payments_gateway_account(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_account public.gateway_accounts%rowtype;
begin
  if not (app.payments_is_service() or app.is_platform_admin()
          or app.has_permission(p_org, 'payment.record') or app.has_permission(p_org, 'invoice.view')
          or app.has_permission(p_org, 'billing.manage')) then
    if auth.uid() is null then raise exception 'UNAUTHENTICATED: sign in' using errcode = '28000'; end if;
    raise exception 'FORBIDDEN: invoice.view required' using errcode = '42501';
  end if;
  select * into v_account from public.gateway_accounts where organization_id = p_org;
  if v_account.organization_id is null then return null; end if;
  if not (app.payments_is_service() or app.is_platform_admin() or app.has_permission(p_org, 'billing.manage')) then
    v_account.credentials_ref := null;
  end if;
  return to_jsonb(v_account);
end $$;

-- Onboarding results (status, linked account, mode, vault reference) are server-held: only the
-- service role writes them, after the use case checked billing.manage. Optimistic version.
create or replace function public.payments_save_gateway_account(p_org uuid, p_account jsonb, p_expected_version integer default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_account public.gateway_accounts%rowtype;
begin
  perform app.payments_require_service();
  select * into v_account from public.gateway_accounts where organization_id = p_org for update;
  if (v_account.organization_id is null) <> (p_expected_version is null)
     or (v_account.organization_id is not null and v_account.version <> p_expected_version) then
    raise exception 'CONFLICT: gateway account of % changed', p_org;
  end if;
  if v_account.organization_id is null then
    insert into public.gateway_accounts (organization_id, provider, mode, status, linked_account_id, credentials_ref,
                                         bank_details_masked, upi_vpa, payee_name, rejection_reason, activated_at)
    values (p_org, p_account ->> 'provider', p_account ->> 'mode', p_account ->> 'status',
            p_account ->> 'linkedAccountId', p_account ->> 'credentialsRef', p_account -> 'bankDetailsMasked',
            p_account ->> 'upiVpa', p_account ->> 'payeeName', p_account ->> 'rejectionReason',
            (p_account ->> 'activatedAt')::timestamptz)
    returning * into v_account;
  else
    update public.gateway_accounts
       set provider = p_account ->> 'provider', mode = p_account ->> 'mode', status = p_account ->> 'status',
           linked_account_id = p_account ->> 'linkedAccountId', credentials_ref = p_account ->> 'credentialsRef',
           bank_details_masked = p_account -> 'bankDetailsMasked', upi_vpa = p_account ->> 'upiVpa',
           payee_name = p_account ->> 'payeeName', rejection_reason = p_account ->> 'rejectionReason',
           activated_at = (p_account ->> 'activatedAt')::timestamptz
     where organization_id = p_org
    returning * into v_account;
  end if;
  if jsonb_typeof(v_account.bank_details_masked) = 'null' then
    update public.gateway_accounts set bank_details_masked = null where organization_id = p_org returning * into v_account;
  end if;
  return to_jsonb(v_account);
end $$;

-- The UPI profile shown on QR codes and in checkout: billing managers change it themselves.
create or replace function public.payments_update_collection_profile(
  p_org uuid, p_upi_vpa text, p_payee_name text, p_expected_version integer
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_account public.gateway_accounts%rowtype;
begin
  perform app.payments_require_billing(p_org);
  select * into v_account from public.gateway_accounts where organization_id = p_org for update;
  if v_account.organization_id is null then raise exception 'NOT_FOUND: no collection account for %', p_org; end if;
  if v_account.version <> p_expected_version then raise exception 'CONFLICT: gateway account of % changed', p_org; end if;
  update public.gateway_accounts
     set upi_vpa = nullif(lower(btrim(p_upi_vpa)), ''), payee_name = nullif(btrim(p_payee_name), '')
   where organization_id = p_org
  returning * into v_account;
  return to_jsonb(v_account);
end $$;

-- -----------------------------------------------------------------------------
-- Route transfers (service role: the PaymentCaptured handler)
-- -----------------------------------------------------------------------------
create or replace function public.payments_reserve_transfer(
  p_transfer_id uuid, p_payment_id uuid, p_linked_account_id text, p_amount_minor bigint, p_platform_fee_minor bigint
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_payment public.payments%rowtype;
  v_transfer public.payment_transfers%rowtype;
begin
  perform app.payments_require_service();
  select * into v_payment from public.payments where id = p_payment_id for update;
  if v_payment.id is null then raise exception 'PAYMENTS_PAYMENT_NOT_FOUND: %', p_payment_id; end if;
  if v_payment.flow <> 'business_collection' or v_payment.collection_mode is distinct from 'route'
     or v_payment.status <> 'captured' then
    raise exception 'PAYMENTS_TRANSFER_NOT_APPLICABLE: payment % is % %', p_payment_id, v_payment.collection_mode, v_payment.status;
  end if;
  select * into v_transfer from public.payment_transfers where payment_id = p_payment_id;
  if v_transfer.id is not null then
    return jsonb_build_object('created', false, 'transfer', to_jsonb(v_transfer));
  end if;
  if p_amount_minor < 0 or p_platform_fee_minor < 0
     or p_amount_minor + p_platform_fee_minor > v_payment.amount_minor - v_payment.refunded_minor then
    raise exception 'VALIDATION_FAILED: transfer % + fee % exceeds what was kept', p_amount_minor, p_platform_fee_minor;
  end if;
  insert into public.payment_transfers (id, organization_id, payment_id, provider, linked_account_id, amount_minor,
                                        platform_fee_minor, currency)
  values (p_transfer_id, v_payment.organization_id, p_payment_id, v_payment.provider, p_linked_account_id,
          p_amount_minor, p_platform_fee_minor, v_payment.currency)
  returning * into v_transfer;
  return jsonb_build_object('created', true, 'transfer', to_jsonb(v_transfer));
end $$;

create or replace function public.payments_complete_transfer(
  p_transfer_id uuid, p_gateway_transfer_id text, p_status text, p_processed_at timestamptz, p_failure_reason text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_transfer public.payment_transfers%rowtype;
begin
  perform app.payments_require_service();
  update public.payment_transfers
     set gateway_transfer_id = coalesce(p_gateway_transfer_id, gateway_transfer_id), status = p_status,
         processed_at = coalesce(p_processed_at, processed_at), failure_reason = p_failure_reason
   where id = p_transfer_id
  returning * into v_transfer;
  if v_transfer.id is null then raise exception 'NOT_FOUND: transfer %', p_transfer_id; end if;
  return to_jsonb(v_transfer);
end $$;

-- -----------------------------------------------------------------------------
-- Platform billing autopay (billing managers and the service role)
-- -----------------------------------------------------------------------------
create or replace function public.payments_save_gateway_subscription(p_subscription jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := (p_subscription ->> 'organizationId')::uuid;
  v_billing uuid := (p_subscription ->> 'billingSubscriptionId')::uuid;
  v_row public.gateway_subscriptions%rowtype;
begin
  perform app.payments_require_billing(v_org);
  if not exists (select 1 from public.subscriptions where id = v_billing and organization_id = v_org) then
    raise exception 'NOT_FOUND: subscription % of %', v_billing, v_org;
  end if;
  insert into public.gateway_subscriptions (id, organization_id, billing_subscription_id, provider, gateway_subscription_id,
                                            gateway_plan_id, amount_minor, currency, status, short_url, current_start,
                                            current_end, cancelled_at)
  values ((p_subscription ->> 'id')::uuid, v_org, v_billing, p_subscription ->> 'provider',
          p_subscription ->> 'gatewaySubscriptionId', p_subscription ->> 'gatewayPlanId',
          (p_subscription ->> 'amountMinor')::bigint, coalesce(p_subscription ->> 'currency', 'INR'),
          p_subscription ->> 'status', p_subscription ->> 'shortUrl',
          (p_subscription ->> 'currentStart')::timestamptz, (p_subscription ->> 'currentEnd')::timestamptz,
          (p_subscription ->> 'cancelledAt')::timestamptz)
  on conflict (id) do update
     set status = excluded.status, short_url = excluded.short_url, current_start = excluded.current_start,
         current_end = excluded.current_end, cancelled_at = excluded.cancelled_at
   where public.gateway_subscriptions.organization_id = v_org
  returning * into v_row;
  if v_row.id is null then raise exception 'FORBIDDEN: autopay of another organization' using errcode = '42501'; end if;
  return to_jsonb(v_row);
end $$;

-- -----------------------------------------------------------------------------
-- Reconciliation and settlements (service role and platform admins)
-- -----------------------------------------------------------------------------
-- Upserts the run of (provider, day) and replaces its mismatches.
create or replace function public.payments_save_reconciliation(p_run jsonb, p_mismatches jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_run public.reconciliation_runs%rowtype;
begin
  perform app.payments_require_operator();
  insert into public.reconciliation_runs (id, run_date, provider, status, gateway_count, ledger_count, gateway_total_minor,
                                          ledger_total_minor, currency, mismatches, error, started_at, finished_at)
  values ((p_run ->> 'id')::uuid, (p_run ->> 'runDate')::date, p_run ->> 'provider', p_run ->> 'status',
          (p_run ->> 'gatewayCount')::integer, (p_run ->> 'ledgerCount')::integer,
          (p_run ->> 'gatewayTotalMinor')::bigint, (p_run ->> 'ledgerTotalMinor')::bigint,
          coalesce(p_run ->> 'currency', 'INR'), jsonb_array_length(coalesce(p_mismatches, '[]')),
          p_run ->> 'error', (p_run ->> 'startedAt')::timestamptz, (p_run ->> 'finishedAt')::timestamptz)
  on conflict (provider, run_date) do update
     set status = excluded.status, gateway_count = excluded.gateway_count, ledger_count = excluded.ledger_count,
         gateway_total_minor = excluded.gateway_total_minor, ledger_total_minor = excluded.ledger_total_minor,
         mismatches = excluded.mismatches, error = excluded.error, started_at = excluded.started_at,
         finished_at = excluded.finished_at
  returning * into v_run;
  delete from public.reconciliation_mismatches where run_id = v_run.id;
  insert into public.reconciliation_mismatches (run_id, organization_id, kind, gateway_payment_id, payment_id,
                                                gateway_amount_minor, ledger_amount_minor, currency, details)
  select v_run.id, (m ->> 'organizationId')::uuid, m ->> 'kind', m ->> 'gatewayPaymentId', (m ->> 'paymentId')::uuid,
         (m ->> 'gatewayAmountMinor')::bigint, (m ->> 'ledgerAmountMinor')::bigint, v_run.currency,
         coalesce(m -> 'details', '{}')
    from jsonb_array_elements(coalesce(p_mismatches, '[]')) as m;
  return to_jsonb(v_run);
end $$;

-- Our side of one reconciliation day: captured payments on the platform account (platform billing
-- and Route collections), with whether sales recorded each as a receipt. The sales ledger
-- (payment_records) is read only when present, so this module does not depend on its migration.
create or replace function public.payments_reconciliation_ledger(p_provider text, p_from timestamptz, p_to timestamptz)
returns table (payment_id uuid, organization_id uuid, gateway_payment_id text, amount_minor bigint, currency char(3),
               flow text, reference_type text, captured_at timestamptz, recorded_in_sales boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_sales boolean;
begin
  perform app.payments_require_operator();
  v_sales := to_regclass('public.payment_records') is not null and (
    select count(*) = 2 from information_schema.columns
     where table_schema = 'public' and table_name = 'payment_records'
       and column_name in ('gateway_payment_id', 'organization_id'));
  if v_sales then
    return query execute $q$
      select p.id, p.organization_id, p.gateway_payment_id, p.amount_minor, p.currency, p.flow, p.reference_type,
             p.captured_at,
             exists (select 1 from public.payment_records r
                      where r.gateway_payment_id = p.gateway_payment_id and r.organization_id = p.organization_id)
        from public.payments p
       where p.provider = $1 and p.captured_at >= $2 and p.captured_at < $3 and p.gateway_payment_id is not null
         and (p.collection_mode is null or p.collection_mode = 'route')
       order by p.captured_at, p.id $q$
      using p_provider, p_from, p_to;
  else
    return query
      select p.id, p.organization_id, p.gateway_payment_id, p.amount_minor, p.currency, p.flow, p.reference_type,
             p.captured_at, null::boolean
        from public.payments p
       where p.provider = p_provider and p.captured_at >= p_from and p.captured_at < p_to
         and p.gateway_payment_id is not null and (p.collection_mode is null or p.collection_mode = 'route')
       order by p.captured_at, p.id;
  end if;
end $$;

create or replace function public.payments_upsert_settlements(p_provider text, p_org uuid, p_settlements jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare v_count integer := 0; v_item jsonb; v_gateway_ids text[];
begin
  perform app.payments_require_operator();
  for v_item in select * from jsonb_array_elements(coalesce(p_settlements, '[]')) loop
    v_gateway_ids := array(select jsonb_array_elements_text(coalesce(v_item -> 'gatewayPaymentIds', '[]')));
    insert into public.settlements (organization_id, provider, provider_settlement_id, amount_minor, fees_minor, tax_minor,
                                    currency, status, utr, settled_at, payment_ids, gateway_payment_ids)
    values (p_org, p_provider, v_item ->> 'providerSettlementId', (v_item ->> 'amountMinor')::bigint,
            coalesce((v_item ->> 'feesMinor')::bigint, 0), coalesce((v_item ->> 'taxMinor')::bigint, 0),
            coalesce(v_item ->> 'currency', 'INR'), v_item ->> 'status', v_item ->> 'utr',
            (v_item ->> 'settledAt')::timestamptz,
            array(select id from public.payments where provider = p_provider and gateway_payment_id = any (v_gateway_ids)),
            v_gateway_ids)
    on conflict (provider, provider_settlement_id) do update
       set amount_minor = excluded.amount_minor, fees_minor = excluded.fees_minor, tax_minor = excluded.tax_minor,
           status = excluded.status, utr = excluded.utr, settled_at = excluded.settled_at,
           payment_ids = excluded.payment_ids, gateway_payment_ids = excluded.gateway_payment_ids;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- -----------------------------------------------------------------------------
-- CustomerMerged (ADR-0075): payments is not on customers_merge's repoint list, so its handler folds
-- the losers' payments into the survivor here. Idempotent; the composite key keeps it in-tenant.
-- -----------------------------------------------------------------------------
create or replace function public.payments_fold_customers(p_org uuid, p_survivor uuid, p_losers uuid[]) returns integer
language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  perform app.payments_require_service();
  update public.payments set customer_id = p_survivor
   where organization_id = p_org and customer_id = any (coalesce(p_losers, '{}')) and customer_id <> p_survivor;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- -----------------------------------------------------------------------------
-- Connected-mode credentials in Supabase Vault (service role only). Only the secret's name is kept in
-- gateway_accounts.credentials_ref; databases without the vault (tests) refuse explicitly.
-- -----------------------------------------------------------------------------
create or replace function public.payments_store_gateway_secret(p_org uuid, p_secret jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare v_name text := 'payments/' || p_org || '/gateway'; v_id uuid;
begin
  perform app.payments_require_service();
  if to_regclass('vault.secrets') is null then
    raise exception 'PAYMENTS_VAULT_UNAVAILABLE: supabase_vault is not installed';
  end if;
  if p_secret is null or not (p_secret ?& array['keyId', 'keySecret', 'webhookSecret']) then
    raise exception 'VALIDATION_FAILED: keyId, keySecret and webhookSecret are required';
  end if;
  execute 'select id from vault.secrets where name = $1' into v_id using v_name;
  if v_id is null then
    execute 'select vault.create_secret($1, $2, $3)' using p_secret::text, v_name, 'Connected payment gateway keys';
  else
    execute 'select vault.update_secret($1, $2, $3, $4)' using v_id, p_secret::text, v_name, 'Connected payment gateway keys';
  end if;
  return v_name;
end $$;

create or replace function public.payments_gateway_secret(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_ref text; v_secret text;
begin
  perform app.payments_require_service();
  select credentials_ref into v_ref from public.gateway_accounts where organization_id = p_org and mode = 'connected';
  if v_ref is null then return null; end if;
  if to_regclass('vault.decrypted_secrets') is null then
    raise exception 'PAYMENTS_VAULT_UNAVAILABLE: supabase_vault is not installed';
  end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1' into v_secret using v_ref;
  return v_secret::jsonb;
end $$;

-- -----------------------------------------------------------------------------
-- Reads under RLS (security invoker: the policies above decide which rows a caller sees)
-- -----------------------------------------------------------------------------
create or replace function public.payments_get(p_id uuid) returns jsonb
language sql stable set search_path = public as $$
  select to_jsonb(p) || jsonb_build_object('refunds', coalesce((
    select jsonb_agg(to_jsonb(r) order by r.created_at, r.id) from public.payment_refunds r where r.payment_id = p.id), '[]'::jsonb))
    from public.payments p where p.id = p_id
$$;

create or replace function public.payments_get_by_key(p_org uuid, p_key text) returns jsonb
language sql stable set search_path = public as $$
  select public.payments_get(p.id) from public.payments p where p.organization_id = p_org and p.idempotency_key = p_key
$$;

-- Newest first; keyset on (created_at, id) so equal timestamps never skip or repeat a row.
create or replace function public.payments_list(
  p_org uuid, p_status text default null, p_flow text default null, p_reference_type text default null,
  p_reference_id uuid default null, p_customer_id uuid default null,
  p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 25
) returns jsonb
language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(public.payments_get(x.id) order by x.created_at desc, x.id desc), '[]'::jsonb)
    from (
      select p.id, p.created_at from public.payments p
       where p.organization_id = p_org
         and (p_status is null or p.status = p_status)
         and (p_flow is null or p.flow = p_flow)
         and (p_reference_type is null or p.reference_type = p_reference_type)
         and (p_reference_id is null or p.reference_id = p_reference_id)
         and (p_customer_id is null or p.customer_id = p_customer_id)
         and (p_before_at is null or (p.created_at, p.id) < (p_before_at, p_before_id))
       order by p.created_at desc, p.id desc
       limit least(greatest(coalesce(p_limit, 25), 1), 101)) x
$$;

-- Customer side: payments naming a customer record linked to the signed-in user, in any business.
create or replace function public.payments_my_payments(
  p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 25
) returns jsonb
language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(public.payments_get(x.id) order by x.created_at desc, x.id desc), '[]'::jsonb)
    from (
      select p.id, p.created_at from public.payments p
        join public.customers c on c.id = p.customer_id and c.organization_id = p.organization_id
       where c.user_id = auth.uid()
         and (p_before_at is null or (p.created_at, p.id) < (p_before_at, p_before_id))
       order by p.created_at desc, p.id desc
       limit least(greatest(coalesce(p_limit, 25), 1), 101)) x
$$;

create or replace function public.payments_list_events(
  p_provider text default null, p_status text default null, p_event_type text default null,
  p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 25
) returns jsonb
language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(e) order by e.received_at desc, e.id desc), '[]'::jsonb)
    from (
      select * from public.payment_events e
       where (p_provider is null or e.provider = p_provider)
         and (p_status is null or e.status = p_status)
         and (p_event_type is null or e.event_type = p_event_type)
         and (p_before_at is null or (e.received_at, e.id) < (p_before_at, p_before_id))
       order by e.received_at desc, e.id desc
       limit least(greatest(coalesce(p_limit, 25), 1), 101)) e
$$;

create or replace function public.payments_parked_events(p_limit integer, p_max_attempts integer) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.payments_require_operator();
  return (select coalesce(jsonb_agg(to_jsonb(e) order by e.received_at, e.id), '[]'::jsonb)
            from (select * from public.payment_events
                   where status = 'parked' and attempts < p_max_attempts
                   order by received_at, id
                   limit least(greatest(coalesce(p_limit, 100), 1), 500)) e);
end $$;

create or replace function public.payments_list_runs(
  p_provider text default null, p_before_date date default null, p_before_id uuid default null, p_limit integer default 25
) returns jsonb
language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(r) order by r.run_date desc, r.id desc), '[]'::jsonb)
    from (
      select * from public.reconciliation_runs r
       where (p_provider is null or r.provider = p_provider)
         and (p_before_date is null or (r.run_date, r.id) < (p_before_date, p_before_id))
       order by r.run_date desc, r.id desc
       limit least(greatest(coalesce(p_limit, 25), 1), 101)) r
$$;

create or replace function public.payments_list_mismatches(
  p_run_id uuid default null, p_org uuid default null, p_kind text default null,
  p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 25
) returns jsonb
language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at desc, m.id desc), '[]'::jsonb)
    from (
      select * from public.reconciliation_mismatches m
       where (p_run_id is null or m.run_id = p_run_id)
         and (p_org is null or m.organization_id = p_org)
         and (p_kind is null or m.kind = p_kind)
         and (p_before_at is null or (m.created_at, m.id) < (p_before_at, p_before_id))
       order by m.created_at desc, m.id desc
       limit least(greatest(coalesce(p_limit, 25), 1), 101)) m
$$;

create or replace function public.payments_list_settlements(
  p_org uuid default null, p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 25
) returns jsonb
language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(s) order by s.settled_at desc, s.id desc), '[]'::jsonb)
    from (
      select * from public.settlements s
       where s.organization_id is not distinct from p_org
         and (p_before_at is null or (s.settled_at, s.id) < (p_before_at, p_before_id))
       order by s.settled_at desc, s.id desc
       limit least(greatest(coalesce(p_limit, 25), 1), 101)) s
$$;

-- -----------------------------------------------------------------------------
-- Grants. Supabase's default privileges grant EXECUTE on every new public function to anon and
-- authenticated directly, so each function is revoked from all three by name and granted back to
-- exactly its callers. No payments function is anonymous.
-- -----------------------------------------------------------------------------
revoke all on function
  public.payments_create_order(uuid, uuid, text, text, uuid, uuid, text, text, text, bigint, char, text, text, jsonb),
  public.payments_record_refund(uuid, uuid, bigint, text, text, text),
  public.payments_settle_refund(uuid, uuid, text, bigint, text, text, timestamptz, text),
  public.payments_apply_webhook(text, text, text, jsonb, jsonb, boolean, timestamptz, text),
  public.payments_create_link(uuid, uuid, uuid, uuid, uuid, text, text, text, text, bigint, char, text, text, timestamptz),
  public.payments_cancel_link(uuid, text),
  public.payments_gateway_account(uuid),
  public.payments_save_gateway_account(uuid, jsonb, integer),
  public.payments_update_collection_profile(uuid, text, text, integer),
  public.payments_reserve_transfer(uuid, uuid, text, bigint, bigint),
  public.payments_complete_transfer(uuid, text, text, timestamptz, text),
  public.payments_save_gateway_subscription(jsonb),
  public.payments_save_reconciliation(jsonb, jsonb),
  public.payments_reconciliation_ledger(text, timestamptz, timestamptz),
  public.payments_upsert_settlements(text, uuid, jsonb),
  public.payments_fold_customers(uuid, uuid, uuid[]),
  public.payments_store_gateway_secret(uuid, jsonb),
  public.payments_gateway_secret(uuid),
  public.payments_get(uuid),
  public.payments_get_by_key(uuid, text),
  public.payments_list(uuid, text, text, text, uuid, uuid, timestamptz, uuid, integer),
  public.payments_my_payments(timestamptz, uuid, integer),
  public.payments_list_events(text, text, text, timestamptz, uuid, integer),
  public.payments_parked_events(integer, integer),
  public.payments_list_runs(text, date, uuid, integer),
  public.payments_list_mismatches(uuid, uuid, text, timestamptz, uuid, integer),
  public.payments_list_settlements(uuid, timestamptz, uuid, integer)
from public, anon, authenticated;

-- members (permission checked inside, or RLS for the invoker reads) and the server/worker
grant execute on function
  public.payments_create_order(uuid, uuid, text, text, uuid, uuid, text, text, text, bigint, char, text, text, jsonb),
  public.payments_record_refund(uuid, uuid, bigint, text, text, text),
  public.payments_settle_refund(uuid, uuid, text, bigint, text, text, timestamptz, text),
  public.payments_create_link(uuid, uuid, uuid, uuid, uuid, text, text, text, text, bigint, char, text, text, timestamptz),
  public.payments_cancel_link(uuid, text),
  public.payments_gateway_account(uuid),
  public.payments_update_collection_profile(uuid, text, text, integer),
  public.payments_save_gateway_subscription(jsonb),
  public.payments_get(uuid),
  public.payments_get_by_key(uuid, text),
  public.payments_list(uuid, text, text, text, uuid, uuid, timestamptz, uuid, integer),
  public.payments_list_settlements(uuid, timestamptz, uuid, integer)
to authenticated, service_role;
-- the signed-in customer only (it reads auth.uid(); default privileges also hand it to service_role)
grant execute on function public.payments_my_payments(timestamptz, uuid, integer) to authenticated;
revoke execute on function public.payments_my_payments(timestamptz, uuid, integer) from service_role;
-- platform admins on the request client (checked inside or by RLS) and the jobs
grant execute on function
  public.payments_save_reconciliation(jsonb, jsonb),
  public.payments_reconciliation_ledger(text, timestamptz, timestamptz),
  public.payments_upsert_settlements(text, uuid, jsonb),
  public.payments_list_events(text, text, text, timestamptz, uuid, integer),
  public.payments_parked_events(integer, integer),
  public.payments_list_runs(text, date, uuid, integer),
  public.payments_list_mismatches(uuid, uuid, text, timestamptz, uuid, integer)
to authenticated, service_role;
-- server only: the webhook endpoint, the worker and the application server's onboarding writes
grant execute on function
  public.payments_apply_webhook(text, text, text, jsonb, jsonb, boolean, timestamptz, text),
  public.payments_save_gateway_account(uuid, jsonb, integer),
  public.payments_reserve_transfer(uuid, uuid, text, bigint, bigint),
  public.payments_complete_transfer(uuid, text, text, timestamptz, text),
  public.payments_fold_customers(uuid, uuid, uuid[]),
  public.payments_store_gateway_secret(uuid, jsonb),
  public.payments_gateway_secret(uuid)
to service_role;

revoke all on function
  app.payments_iso(timestamptz),
  app.payments_money(bigint, char),
  app.payments_is_service(),
  app.payments_require_service(),
  app.payments_require_operator(),
  app.payments_require(uuid, text),
  app.payments_require_billing(uuid),
  app.payments_require_payment_writer(public.payments),
  app.payments_next_status(text, text),
  app.payments_payment_json(uuid),
  app.payments_captured_payload(public.payments),
  app.payments_failed_payload(public.payments),
  app.payments_refunded_payload(public.payments, public.payment_refunds, boolean),
  app.payments_uuid_or_null(text),
  app.payments_on_captured(public.payments, jsonb, text),
  app.payments_on_authorized(public.payments, jsonb),
  app.payments_on_failed(public.payments, jsonb, text),
  app.payments_process_refund(public.payments, uuid, text, timestamptz, uuid, text),
  app.payments_settle_refund_core(public.payments, uuid, text, bigint, text, text, text, timestamptz, uuid, uuid, text),
  app.payments_apply_payment_event(text, jsonb, text),
  app.payments_apply_link_event(text, jsonb, text),
  app.payments_apply_subscription_event(text, jsonb, text),
  app.payments_apply_transfer_event(text, jsonb),
  app.payments_apply_event(text, jsonb, text),
  app.payments_check_refund_cap()
from public, anon, authenticated;
