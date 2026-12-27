-- =============================================================================
-- orders-fulfillment: storefront orders (enquiry, pay at the store or on delivery, pay online), the
-- order lifecycle placed → confirmed → packed → shipped | out_for_delivery → delivered, plus
-- cancelled and returned, deliveries by own staff or courier with proof of delivery (photo or OTP),
-- returns, order settings (return window, delivery slots). See docs/modules/orders-fulfillment.md,
-- ADR-0076 (settings, storefront and sales/payments flows) and ADR-0077 (delivery OTPs).
-- Stock moves through the inventory functions inside these transactions (ADR-0064).
-- Permissions order.view / order.manage are registered by the foundation migration.
-- Convention: functions raise 'CODE: message'; the TypeScript adapters map CODE to domain errors.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.order_settings (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  return_window_days integer not null default 7 check (return_window_days between 0 and 90),
  default_delivery_method text not null default 'own_delivery' check (default_delivery_method in ('own_delivery', 'courier')),
  require_delivery_proof boolean not null default false,
  delivery_otp boolean not null default true,
  otp_ttl_minutes integer not null default 1440 check (otp_ttl_minutes between 5 and 10080),
  delivery_radius_km integer check (delivery_radius_km is null or delivery_radius_km between 1 and 100),
  auto_cancel_unpaid_minutes integer check (auto_cancel_unpaid_minutes is null or auto_cancel_unpaid_minutes between 5 and 10080),
  -- SlotSettings with the contracts' camelCase keys (enabled, required, slotMinutes, leadMinutes,
  -- daysAhead, capacity, weekly{mon..sun:[{from,to}]}); validated by orders_save_settings.
  slots jsonb not null default '{"enabled":false,"required":false,"slotMinutes":60,"leadMinutes":120,"daysAhead":7,"capacity":null,"weekly":{"mon":[],"tue":[],"wed":[],"thu":[],"fri":[],"sat":[],"sun":[]}}'
    check (jsonb_typeof(slots) = 'object'),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.order_settings is 'Order policy per organization (ADR-0076): return window, delivery method, proof/OTP, radius, slots. No row = defaults.';
select app.add_standard_triggers('public.order_settings');

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  branch_id uuid references public.branches (id),
  number text not null,
  customer_id uuid not null,
  -- the platform user who placed it: the customer-side RLS key
  user_id uuid not null references auth.users (id),
  status text not null default 'placed'
    check (status in ('placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled', 'returned')),
  payment_mode text not null check (payment_mode in ('enquiry', 'pay_at_store', 'pay_on_delivery', 'pay_online')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid', 'refunded', 'partially_refunded')),
  fulfilment_method text not null check (fulfilment_method in ('pickup', 'own_delivery', 'courier')),
  delivery_address jsonb check (delivery_address is null or jsonb_typeof(delivery_address) = 'object'),
  delivery_slot jsonb check (delivery_slot is null or jsonb_typeof(delivery_slot) = 'object'),
  currency char(3) not null default 'INR',
  subtotal_minor bigint not null check (subtotal_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  delivery_fee_minor bigint not null default 0 check (delivery_fee_minor >= 0),
  total_minor bigint not null check (total_minor >= 0),
  refunded_minor bigint not null default 0 check (refunded_minor >= 0),
  invoice_id uuid,
  payment_id uuid,
  -- who took the stock out: the delivery itself ('order') or the invoice raised for it ('invoice')
  stock_issued_by text check (stock_issued_by is null or stock_issued_by in ('order', 'invoice')),
  notes text check (notes is null or length(notes) <= 1000),
  placed_at timestamptz not null default now(),
  confirmed_at timestamptz,
  packed_at timestamptz,
  shipped_at timestamptz,
  out_for_delivery_at timestamptz,
  delivered_at timestamptz,
  cancelled_at timestamptz,
  returned_at timestamptz,
  cancel_reason text check (cancel_reason is null or length(cancel_reason) <= 500),
  cancelled_by text check (cancelled_by is null or cancelled_by in ('customer', 'business', 'system')),
  return_window_days integer not null check (return_window_days between 0 and 90),
  version integer not null default 1,
  -- Millisecond precision: list cursors travel through JavaScript dates (keyset on placed_at, id).
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint orders_organization_id_number_key unique (organization_id, number),
  constraint orders_organization_id_id_key unique (organization_id, id),
  -- the customer row always belongs to the same organization (customers_merge repoints it)
  constraint orders_customer_same_org_fkey foreign key (customer_id, organization_id)
    references public.customers (id, organization_id),
  constraint orders_delivery_has_address check (fulfilment_method = 'pickup' or delivery_address is not null),
  constraint orders_cancelled_consistent check ((status = 'cancelled') = (cancelled_at is not null)),
  constraint orders_refund_within_total check (refunded_minor <= total_minor),
  constraint orders_placed_at_ms check (placed_at = date_trunc('milliseconds', placed_at))
);
comment on table public.orders is 'Storefront orders. Writes only through the orders_* functions; customers read their own (user_id), members by order.view and branch.';
-- explain: the business list pages by (placed_at desc, id desc) within a tenant
create index orders_organization_id_placed_idx on public.orders (organization_id, placed_at desc, id desc);
create index orders_organization_id_status_idx on public.orders (organization_id, status, placed_at desc);
-- explain: the customer's purchases hub pages their own orders across tenants
create index orders_user_id_placed_idx on public.orders (user_id, placed_at desc, id desc);
create index orders_organization_id_customer_id_idx on public.orders (organization_id, customer_id);
create index orders_organization_id_branch_id_idx on public.orders (organization_id, branch_id);
create index orders_invoice_id_idx on public.orders (invoice_id) where invoice_id is not null;
-- explain: slot capacity counts live orders per slot under an advisory lock
create index orders_slot_idx on public.orders (organization_id, (delivery_slot ->> 'date'), (delivery_slot ->> 'start'))
  where delivery_slot is not null and status <> 'cancelled';
-- explain: the unpaid-order job scans placed online orders by age
create index orders_unpaid_online_idx on public.orders (placed_at)
  where status = 'placed' and payment_mode = 'pay_online' and payment_status = 'unpaid';
select app.add_standard_triggers('public.orders');

create table public.order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  line_no integer not null check (line_no between 1 and 100),
  product_id uuid not null,
  variant_id uuid not null references public.product_variants (id),
  -- frozen catalog facts (no cost price), the contracts' LineSnapshot keys
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  quantity_scaled bigint not null check (quantity_scaled > 0 and quantity_scaled <= 1000000000),
  unit text not null,
  currency char(3) not null,
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),
  taxable_minor bigint not null check (taxable_minor >= 0),
  tax_minor bigint not null check (tax_minor >= 0),
  total_minor bigint not null check (total_minor >= 0),
  tax_rate_bp integer not null check (tax_rate_bp between 0 and 10000),
  cess_bp integer not null check (cess_bp between 0 and 10000),
  is_tax_inclusive boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint order_lines_order_id_line_no_key unique (order_id, line_no),
  constraint order_lines_order_same_org_fkey foreign key (organization_id, order_id)
    references public.orders (organization_id, id) on delete cascade,
  constraint order_lines_product_same_org_fkey foreign key (organization_id, product_id)
    references public.products (organization_id, id),
  constraint order_lines_total_consistent check (total_minor = taxable_minor + tax_minor)
);
create index order_lines_order_id_idx on public.order_lines (order_id, line_no);
create index order_lines_organization_id_variant_id_idx on public.order_lines (organization_id, variant_id);
select app.add_standard_triggers('public.order_lines');

create table public.order_fulfilments (
  order_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  method text not null check (method in ('pickup', 'own_delivery', 'courier')),
  assignee_user_id uuid references auth.users (id),
  courier_name text check (courier_name is null or length(courier_name) between 1 and 80),
  tracking_number text check (tracking_number is null or tracking_number ~ '^[A-Za-z0-9-]{1,64}$'),
  tracking_url text check (tracking_url is null or (tracking_url ~ '^https://' and length(tracking_url) <= 500)),
  dispatched_at timestamptz,
  proof_type text check (proof_type is null or proof_type in ('photo', 'otp')),
  proof_file_id uuid,
  proof_captured_by uuid,
  proof_verified_at timestamptz,
  -- Never readable by API roles (column grants below): sha256 of the delivery OTP (ADR-0077).
  proof_otp_hash text,
  otp_issued_at timestamptz,
  otp_expires_at timestamptz,
  otp_attempts integer not null default 0 check (otp_attempts >= 0),
  otp_max_attempts integer not null default 5 check (otp_max_attempts between 1 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint order_fulfilments_order_same_org_fkey foreign key (organization_id, order_id)
    references public.orders (organization_id, id) on delete cascade,
  constraint order_fulfilments_proof_consistent check (
    (proof_type is null and proof_verified_at is null and proof_file_id is null)
    or (proof_type = 'photo' and proof_file_id is not null and proof_verified_at is not null)
    or (proof_type = 'otp' and proof_file_id is null and proof_verified_at is not null)),
  constraint order_fulfilments_otp_consistent check ((proof_otp_hash is null) = (otp_expires_at is null))
);
comment on table public.order_fulfilments is 'How an order reaches the customer: method, assignee or courier tracking, proof of delivery, OTP state.';
create index order_fulfilments_organization_id_idx on public.order_fulfilments (organization_id);
create index order_fulfilments_assignee_idx on public.order_fulfilments (assignee_user_id) where assignee_user_id is not null;
select app.add_standard_triggers('public.order_fulfilments');

create table public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('status', 'note', 'payment', 'proof', 'return', 'invoice', 'refund')),
  from_status text check (from_status is null or from_status in ('placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled', 'returned')),
  to_status text check (to_status is null or to_status in ('placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled', 'returned')),
  note text check (note is null or length(note) <= 1000),
  visibility text not null default 'customer' check (visibility in ('internal', 'customer')),
  actor_kind text not null check (actor_kind in ('customer', 'business', 'system')),
  actor_id uuid,
  occurred_at timestamptz not null default now(),
  meta jsonb not null default '{}' check (jsonb_typeof(meta) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint order_status_history_order_same_org_fkey foreign key (organization_id, order_id)
    references public.orders (organization_id, id) on delete cascade,
  constraint order_status_history_status_rows check (kind <> 'status' or to_status is not null)
);
comment on table public.order_status_history is 'The order timeline: status changes, notes, payments, proof, returns, invoices, refunds. Append-only.';
create index order_status_history_order_id_idx on public.order_status_history (order_id, occurred_at, id);
create index order_status_history_organization_id_idx on public.order_status_history (organization_id);
-- explain: a gateway refund is counted once per refund id
create unique index order_status_history_refund_once_idx on public.order_status_history (order_id, (meta ->> 'refundId'))
  where kind = 'refund' and meta ->> 'stage' = 'completed';
select app.add_standard_triggers('public.order_status_history');

create table public.order_returns (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  status text not null default 'requested' check (status in ('requested', 'approved', 'rejected', 'completed')),
  reason text not null check (length(reason) between 1 and 500),
  -- [{orderLineId, quantityScaled, amountMinor}]
  lines jsonb not null check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) between 1 and 100),
  refund_minor bigint not null check (refund_minor >= 0),
  currency char(3) not null,
  refund_route text check (refund_route is null or refund_route in ('gateway', 'offline', 'none')),
  credit_note_id uuid,
  refund_id uuid,
  decision_note text check (decision_note is null or length(decision_note) <= 1000),
  requested_by uuid not null references auth.users (id),
  decided_by uuid,
  requested_at timestamptz not null default date_trunc('milliseconds', now()),
  decided_at timestamptz,
  completed_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint order_returns_order_same_org_fkey foreign key (organization_id, order_id)
    references public.orders (organization_id, id) on delete cascade,
  constraint order_returns_decided_consistent check (status = 'requested' or decided_at is not null),
  constraint order_returns_completed_consistent check ((status = 'completed') = (completed_at is not null and refund_route is not null))
);
comment on table public.order_returns is 'Return requests of delivered orders: customer asks, business approves or rejects, completion refunds and restocks.';
-- explain: one open request per order
create unique index order_returns_one_open_idx on public.order_returns (order_id) where status in ('requested', 'approved');
-- explain: the review queue pages by (requested_at desc, id desc)
create index order_returns_organization_id_requested_idx on public.order_returns (organization_id, requested_at desc, id desc);
create index order_returns_order_id_idx on public.order_returns (order_id);
select app.add_standard_triggers('public.order_returns');

-- -----------------------------------------------------------------------------
-- Row Level Security. Every write goes through the functions below; clients only read.
-- -----------------------------------------------------------------------------
alter table public.order_settings enable row level security;
alter table public.orders enable row level security;
alter table public.order_lines enable row level security;
alter table public.order_fulfilments enable row level security;
alter table public.order_status_history enable row level security;
alter table public.order_returns enable row level security;

-- Nothing here is public: anonymous callers get no table privileges at all.
revoke all on public.order_settings, public.orders, public.order_lines, public.order_fulfilments,
  public.order_status_history, public.order_returns from anon;
revoke insert, update, delete on public.order_settings, public.orders, public.order_lines, public.order_fulfilments,
  public.order_status_history, public.order_returns from authenticated;
-- The OTP hash never leaves the database: authenticated reads every other column (ADR-0077).
revoke select on public.order_fulfilments from authenticated;
grant select (order_id, organization_id, method, assignee_user_id, courier_name, tracking_number, tracking_url,
  dispatched_at, proof_type, proof_file_id, proof_captured_by, proof_verified_at, otp_issued_at, otp_expires_at,
  otp_attempts, otp_max_attempts, created_at, updated_at, created_by, updated_by) on public.order_fulfilments to authenticated;

-- Members with order.view see their organization's orders in their branches; a customer sees the
-- orders they placed. Lines, fulfilment, timeline and returns follow the order.
create or replace function app.orders_visible(p_org uuid, p_branch uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_user = auth.uid()
    or (app.has_permission(p_org, 'order.view') and app.has_branch_access(p_org, p_branch))
    or app.is_platform_admin()
$$;

create or replace function app.orders_member_visible(p_order uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.orders o
    where o.id = p_order
      and ((app.has_permission(o.organization_id, 'order.view') and app.has_branch_access(o.organization_id, o.branch_id))
           or app.is_platform_admin()))
$$;

create or replace function app.orders_owned(p_order uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.orders o where o.id = p_order and o.user_id = auth.uid())
$$;

create policy order_settings_select_members on public.order_settings for select to authenticated
  using (app.is_member(organization_id) or app.is_platform_admin());

create policy orders_select_members_or_owner on public.orders for select to authenticated
  using (app.orders_visible(organization_id, branch_id, user_id));

create policy order_lines_select_visible on public.order_lines for select to authenticated
  using (app.orders_member_visible(order_id) or app.orders_owned(order_id));

create policy order_fulfilments_select_visible on public.order_fulfilments for select to authenticated
  using (app.orders_member_visible(order_id) or app.orders_owned(order_id));

-- Customers see the entries meant for them; internal notes stay with the business.
create policy order_status_history_select_visible on public.order_status_history for select to authenticated
  using (app.orders_member_visible(order_id) or (visibility = 'customer' and app.orders_owned(order_id)));

create policy order_returns_select_visible on public.order_returns for select to authenticated
  using (app.orders_member_visible(order_id) or app.orders_owned(order_id));

-- -----------------------------------------------------------------------------
-- Helpers (app schema; not reachable through PostgREST)
-- -----------------------------------------------------------------------------
-- True for anonymous callers: the anon JWT role, or the anon database role without any JWT.
create or replace function app.orders_is_anonymous() returns boolean
language sql stable as $$
  select auth.uid() is null
    and (coalesce(auth.role(), '') = 'anon' or coalesce(current_setting('role', true), '') = 'anon')
$$;

-- Members holding p_permission; returns the user.
create or replace function app.orders_require(p_org uuid, p_permission text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'UNAUTHENTICATED: sign in to continue' using errcode = '28000';
  end if;
  if not app.has_permission(p_org, p_permission) then
    raise exception 'FORBIDDEN: % required', p_permission using errcode = '42501';
  end if;
  return v_user;
end $$;

-- A signed-in user (customer side).
create or replace function app.orders_require_user() returns uuid
language plpgsql stable as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'UNAUTHENTICATED: sign in to continue' using errcode = '28000';
  end if;
  return v_user;
end $$;

-- The event worker / server (service role, no end-user JWT). Defense in depth on top of the grants.
create or replace function app.orders_require_worker() returns void
language plpgsql stable as $$
begin
  if auth.uid() is not null or app.orders_is_anonymous() then
    raise exception 'FORBIDDEN: only the server may do this' using errcode = '42501';
  end if;
end $$;

-- Who acts on an order: a member with order.manage in its branch ('business'), the customer who
-- placed it ('customer', when allowed), or the worker ('system'). Anyone else is told it does not exist.
create or replace function app.orders_actor(p_order public.orders, p_allow_customer boolean) returns text
language plpgsql stable security definer set search_path = public as $$
declare v_user uuid := auth.uid();
begin
  if app.orders_is_anonymous() then
    raise exception 'UNAUTHENTICATED: sign in to continue' using errcode = '28000';
  end if;
  if v_user is null then
    return 'system';
  end if;
  if app.has_permission(p_order.organization_id, 'order.manage') and app.has_branch_access(p_order.organization_id, p_order.branch_id) then
    return 'business';
  end if;
  if p_order.user_id = v_user then
    if p_allow_customer then
      return 'customer';
    end if;
    raise exception 'FORBIDDEN: the business does this' using errcode = '42501';
  end if;
  if app.has_permission(p_order.organization_id, 'order.view') and app.has_branch_access(p_order.organization_id, p_order.branch_id) then
    raise exception 'FORBIDDEN: order.manage required' using errcode = '42501';
  end if;
  raise exception 'ORDER_NOT_FOUND: %', p_order.id;
end $$;

-- Mirror of orderStatusMachine (src/domain/order-status.ts): every allowed (from, to) pair.
create or replace function app.orders_transition_allowed(p_from text, p_to text) returns boolean
language sql immutable as $$
  select (p_from, p_to) in (
    ('placed', 'confirmed'), ('placed', 'cancelled'),
    ('confirmed', 'packed'), ('confirmed', 'cancelled'),
    ('packed', 'shipped'), ('packed', 'out_for_delivery'), ('packed', 'delivered'), ('packed', 'cancelled'),
    ('shipped', 'out_for_delivery'), ('shipped', 'delivered'),
    ('out_for_delivery', 'delivered'),
    ('delivered', 'returned'))
$$;

-- Mirror of CANCELLABLE_BY: customers until packed, the business until shipped, the worker before confirmation.
create or replace function app.orders_cancellable(p_status text, p_actor text) returns boolean
language sql immutable as $$
  select case p_actor
    when 'customer' then p_status in ('placed', 'confirmed')
    when 'business' then p_status in ('placed', 'confirmed', 'packed')
    when 'system' then p_status = 'placed'
    else false
  end
$$;

create or replace function app.orders_iso(p_at timestamptz) returns text
language sql immutable as $$
  select to_char(p_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

-- Half away from zero, the kernel's HALF_UP (amounts here are never negative).
create or replace function app.orders_round(p_numerator numeric, p_denominator numeric) returns bigint
language sql immutable as $$ select round(p_numerator / p_denominator)::bigint $$;

-- A money value from a storefront document: minor units as a number or string, or {amount, currency}.
create or replace function app.orders_minor_of(p jsonb) returns bigint
language sql immutable as $$
  select case jsonb_typeof(p)
    when 'number' then (p #>> '{}')::numeric::bigint
    when 'string' then case when (p #>> '{}') ~ '^[0-9]{1,16}$' then (p #>> '{}')::bigint end
    when 'object' then case when (p ->> 'amount') ~ '^[0-9]{1,16}$' then (p ->> 'amount')::bigint end
  end
$$;

create or replace function app.orders_haversine_km(p_lat1 double precision, p_lng1 double precision,
  p_lat2 double precision, p_lng2 double precision) returns double precision
language sql immutable as $$
  select 2 * 6371.0088 * asin(least(1, sqrt(power(sin(radians(p_lat2 - p_lat1) / 2), 2)
    + cos(radians(p_lat1)) * cos(radians(p_lat2)) * power(sin(radians(p_lng2 - p_lng1) / 2), 2))))
$$;

-- -----------------------------------------------------------------------------
-- JSON shapes the TypeScript adapters parse (camelCase, minor units as strings). Invoker rights:
-- inside the definer write functions they see everything, inside the read functions RLS applies.
-- The OTP hash is never selected.
-- -----------------------------------------------------------------------------
create or replace function app.orders_fulfilment_json(p_order uuid) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'method', f.method,
    'assigneeUserId', f.assignee_user_id,
    'courierName', f.courier_name,
    'trackingNumber', f.tracking_number,
    'trackingUrl', f.tracking_url,
    'dispatchedAt', app.orders_iso(f.dispatched_at),
    'proof', case when f.proof_type is null then null else jsonb_build_object(
      'type', f.proof_type, 'fileId', f.proof_file_id, 'capturedAt', app.orders_iso(f.proof_verified_at),
      'capturedBy', f.proof_captured_by) end,
    'otp', case when f.otp_expires_at is null then null else jsonb_build_object(
      'issuedAt', app.orders_iso(f.otp_issued_at), 'expiresAt', app.orders_iso(f.otp_expires_at),
      'attempts', f.otp_attempts, 'maxAttempts', f.otp_max_attempts) end)
  from public.order_fulfilments f
  where f.order_id = p_order
$$;

create or replace function app.orders_json(p_order uuid) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'organizationId', o.organization_id, 'branchId', o.branch_id, 'number', o.number,
    'customerId', o.customer_id, 'userId', o.user_id, 'status', o.status, 'paymentMode', o.payment_mode,
    'paymentStatus', o.payment_status, 'deliveryAddress', o.delivery_address, 'deliverySlot', o.delivery_slot,
    'currency', o.currency, 'subtotalMinor', o.subtotal_minor::text, 'discountMinor', o.discount_minor::text,
    'taxMinor', o.tax_minor::text, 'deliveryFeeMinor', o.delivery_fee_minor::text, 'totalMinor', o.total_minor::text,
    'refundedMinor', o.refunded_minor::text, 'invoiceId', o.invoice_id, 'paymentId', o.payment_id,
    'stockIssuedBy', o.stock_issued_by, 'notes', o.notes, 'cancelReason', o.cancel_reason,
    'cancelledBy', o.cancelled_by, 'returnWindowDays', o.return_window_days,
    'placedAt', app.orders_iso(o.placed_at), 'confirmedAt', app.orders_iso(o.confirmed_at),
    'packedAt', app.orders_iso(o.packed_at), 'shippedAt', app.orders_iso(o.shipped_at),
    'outForDeliveryAt', app.orders_iso(o.out_for_delivery_at), 'deliveredAt', app.orders_iso(o.delivered_at),
    'cancelledAt', app.orders_iso(o.cancelled_at), 'returnedAt', app.orders_iso(o.returned_at),
    'version', o.version, 'createdAt', app.orders_iso(o.created_at), 'updatedAt', app.orders_iso(o.updated_at),
    'fulfilment', app.orders_fulfilment_json(o.id),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'lineNo', l.line_no, 'snapshot', l.snapshot, 'quantityScaled', l.quantity_scaled::text,
        'unit', l.unit, 'unitPriceMinor', l.unit_price_minor::text, 'discountMinor', l.discount_minor::text,
        'taxableMinor', l.taxable_minor::text, 'taxMinor', l.tax_minor::text, 'totalMinor', l.total_minor::text)
        order by l.line_no)
      from public.order_lines l where l.order_id = o.id), '[]'::jsonb))
  from public.orders o
  where o.id = p_order
$$;

create or replace function app.orders_history_json(h public.order_status_history) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'id', h.id, 'orderId', h.order_id, 'organizationId', h.organization_id, 'kind', h.kind,
    'fromStatus', h.from_status, 'toStatus', h.to_status, 'note', h.note, 'visibility', h.visibility,
    'actorKind', h.actor_kind, 'actorId', h.actor_id, 'at', app.orders_iso(h.occurred_at), 'meta', h.meta)
$$;

create or replace function app.orders_return_json(r public.order_returns) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'id', r.id, 'orderId', r.order_id, 'organizationId', r.organization_id, 'status', r.status,
    'customerId', (select o.customer_id from public.orders o where o.id = r.order_id),
    'reason', r.reason, 'lines', r.lines, 'refundMinor', r.refund_minor::text, 'currency', r.currency,
    'refundRoute', r.refund_route, 'creditNoteId', r.credit_note_id, 'refundId', r.refund_id,
    'decisionNote', r.decision_note, 'requestedBy', r.requested_by, 'decidedBy', r.decided_by,
    'requestedAt', app.orders_iso(r.requested_at), 'decidedAt', app.orders_iso(r.decided_at),
    'completedAt', app.orders_iso(r.completed_at), 'version', r.version)
$$;

-- -----------------------------------------------------------------------------
-- Timeline, events and stock (called only from the functions below)
-- -----------------------------------------------------------------------------
create or replace function app.orders_add_history(p_order public.orders, p_kind text, p_from text, p_to text,
  p_note text, p_visibility text, p_actor_kind text, p_meta jsonb) returns public.order_status_history
language plpgsql security definer set search_path = public as $$
declare v_row public.order_status_history%rowtype;
begin
  insert into public.order_status_history (order_id, organization_id, kind, from_status, to_status, note, visibility,
    actor_kind, actor_id, meta, created_by, updated_by)
  values (p_order.id, p_order.organization_id, p_kind, p_from, p_to, nullif(btrim(coalesce(p_note, '')), ''),
    coalesce(p_visibility, 'customer'), p_actor_kind, auth.uid(), coalesce(p_meta, '{}'::jsonb), auth.uid(), auth.uid())
  returning * into v_row;
  return v_row;
end $$;

-- The OrderStatusChanged payload (src/domain/order-events.ts statusChangedEvent builds the same).
create or replace function app.orders_status_payload(p_order public.orders, p_from text, p_note text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'organizationId', p_order.organization_id, 'orderId', p_order.id, 'customerId', p_order.customer_id,
    'fromStatus', p_from, 'toStatus', p_order.status, 'at', app.orders_iso(now()),
    'note', nullif(btrim(coalesce(p_note, '')), ''),
    'trackingNumber', (select f.tracking_number from public.order_fulfilments f where f.order_id = p_order.id),
    'trackingUrl', (select f.tracking_url from public.order_fulfilments f where f.order_id = p_order.id),
    'invoiceId', p_order.invoice_id)
$$;

-- A status row on the timeline plus OrderStatusChanged, in the caller's transaction.
create or replace function app.orders_record_status(p_order public.orders, p_from text, p_note text,
  p_actor_kind text, p_meta jsonb, p_correlation_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.orders_add_history(p_order, 'status', p_from, p_order.status, p_note, 'customer', p_actor_kind, p_meta);
  perform app.append_event('OrderStatusChanged', 1, p_order.organization_id, auth.uid(),
    app.orders_status_payload(p_order, p_from, p_note), p_correlation_id, null);
end $$;

-- Stock effects of a status change through inventory (ADR-0064), mirroring stockEffectOf.
create or replace function app.orders_apply_stock(p_order public.orders, p_effect text, p_correlation_id text) returns void
language plpgsql security definer set search_path = public as $$
declare v_lines jsonb;
begin
  if p_effect = 'reserve' then
    select jsonb_agg(jsonb_build_object('variantId', l.variant_id, 'quantityScaled', l.quantity_scaled::text) order by l.line_no)
      into v_lines from public.order_lines l where l.order_id = p_order.id;
    perform public.inventory_reserve(p_order.organization_id, p_order.branch_id, 'order', p_order.id, v_lines, null);
  elsif p_effect = 'release' then
    perform public.inventory_release(p_order.organization_id, 'order', p_order.id);
  elsif p_effect = 'issue' then
    perform public.inventory_issue(p_order.organization_id, p_order.branch_id, 'order', p_order.id, null, null, p_correlation_id);
  end if;
end $$;

-- The business's order settings, defaults when it never saved any.
create or replace function app.orders_settings(p_org uuid) returns public.order_settings
language plpgsql stable security definer set search_path = public as $$
declare v_row public.order_settings%rowtype;
begin
  select * into v_row from public.order_settings where organization_id = p_org;
  if v_row.organization_id is null then
    v_row.organization_id := p_org;
    v_row.return_window_days := 7;
    v_row.default_delivery_method := 'own_delivery';
    v_row.require_delivery_proof := false;
    v_row.delivery_otp := true;
    v_row.otp_ttl_minutes := 1440;
    v_row.slots := '{"enabled":false,"required":false,"slotMinutes":60,"leadMinutes":120,"daysAhead":7,"capacity":null,"weekly":{"mon":[],"tue":[],"wed":[],"thu":[],"fri":[],"sat":[],"sun":[]}}';
    v_row.version := 0;
  end if;
  return v_row;
end $$;

create or replace function app.orders_settings_json(s public.order_settings) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'organizationId', s.organization_id, 'returnWindowDays', s.return_window_days,
    'defaultDeliveryMethod', s.default_delivery_method, 'requireDeliveryProof', s.require_delivery_proof,
    'deliveryOtp', s.delivery_otp, 'otpTtlMinutes', s.otp_ttl_minutes, 'deliveryRadiusKm', s.delivery_radius_km,
    'autoCancelUnpaidMinutes', s.auto_cancel_unpaid_minutes, 'slots', s.slots, 'version', s.version)
$$;

-- What checkout needs from the marketplace storefront (null without one). The marketplace migration
-- comes first; the lookup is still guarded so this module never breaks when it is absent.
create or replace function app.orders_storefront_json(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_org public.organizations%rowtype;
  v_store jsonb;
  v_delivery jsonb;
  v_branch public.branches%rowtype;
begin
  select * into v_org from public.organizations where id = p_org and deleted_at is null;
  if v_org.id is null or to_regclass('public.storefronts') is null then
    return null;
  end if;
  execute 'select to_jsonb(s) from public.storefronts s where s.organization_id = $1' into v_store using p_org;
  if v_store is null then
    return null;
  end if;
  v_delivery := coalesce(v_store -> 'delivery', '{}'::jsonb);
  select * into v_branch from public.branches
   where organization_id = p_org and is_default and is_active and deleted_at is null limit 1;
  return jsonb_build_object(
    'organizationId', p_org,
    'organizationName', v_org.display_name,
    'acceptingOrders', v_org.status = 'active' and coalesce((v_store ->> 'is_published')::boolean, false),
    'orderingMode', coalesce(v_store ->> 'ordering_mode', 'enquiry'),
    'pickup', coalesce((v_delivery ->> 'pickup')::boolean, true),
    'homeDelivery', coalesce((v_delivery ->> 'homeDelivery')::boolean, false),
    'deliveryFeeMinor', coalesce(app.orders_minor_of(coalesce(v_delivery -> 'deliveryFee', v_delivery -> 'deliveryFeeMinor')), 0)::text,
    'minimumOrderMinor', coalesce(app.orders_minor_of(coalesce(v_delivery -> 'minimumOrder', v_delivery -> 'minimumOrderMinor')), 0)::text,
    'freeDeliveryAboveMinor', app.orders_minor_of(coalesce(v_delivery -> 'freeDeliveryAbove', v_delivery -> 'freeDeliveryAboveMinor'))::text,
    'serviceAreas', coalesce(v_store -> 'service_areas', '[]'::jsonb),
    'location', case when v_branch.latitude is null or v_branch.longitude is null then null
      else jsonb_build_object('latitude', v_branch.latitude, 'longitude', v_branch.longitude) end,
    'timezone', v_org.timezone,
    'currency', v_org.currency);
end $$;

-- The storefront-area rule (StorefrontServiceAreaChecker): no list and no radius = everywhere;
-- else a listed PIN code or city, or inside the radius around the default branch.
create or replace function app.orders_served(p_store jsonb, p_radius_km integer, p_address jsonb) returns boolean
language plpgsql stable as $$
declare
  v_areas jsonb := coalesce(p_store -> 'serviceAreas', '[]'::jsonb);
  v_city text := lower(regexp_replace(btrim(coalesce(p_address ->> 'city', '')), '\s+', ' ', 'g'));
  v_lat double precision := (p_address ->> 'latitude')::double precision;
  v_lng double precision := (p_address ->> 'longitude')::double precision;
begin
  if jsonb_array_length(v_areas) = 0 and p_radius_km is null then
    return true;
  end if;
  if exists (select 1 from jsonb_array_elements(v_areas) a
             where a ->> 'kind' = 'pincode' and btrim(a ->> 'value') = p_address ->> 'pincode') then
    return true;
  end if;
  if exists (select 1 from jsonb_array_elements(v_areas) a
             where a ->> 'kind' = 'city' and lower(regexp_replace(btrim(a ->> 'value'), '\s+', ' ', 'g')) = v_city) then
    return true;
  end if;
  return p_radius_km is not null and p_store -> 'location' is not null and jsonb_typeof(p_store -> 'location') = 'object'
    and v_lat is not null and v_lng is not null
    and app.orders_haversine_km((p_store #>> '{location,latitude}')::double precision,
      (p_store #>> '{location,longitude}')::double precision, v_lat, v_lng) <= p_radius_km;
end $$;

-- Mirror of checkSlot (src/domain/delivery-slot.ts) plus the capacity, under an advisory lock per
-- slot so two checkouts cannot both take the last place. Returns the normalised slot.
create or replace function app.orders_take_slot(p_org uuid, p_settings public.order_settings, p_slot jsonb, p_tz text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_slots jsonb := p_settings.slots;
  v_minutes integer := (v_slots ->> 'slotMinutes')::integer;
  v_date date;
  v_start time;
  v_end time;
  v_today date := (now() at time zone p_tz)::date;
  v_earliest timestamp;
  v_capacity integer := (v_slots ->> 'capacity')::integer;
  v_taken integer;
begin
  if p_slot is null or jsonb_typeof(p_slot) = 'null' then
    if coalesce((v_slots ->> 'enabled')::boolean, false) and coalesce((v_slots ->> 'required')::boolean, false) then
      raise exception 'ORDER_SLOT_REQUIRED: choose a delivery slot';
    end if;
    return null;
  end if;
  if not coalesce((v_slots ->> 'enabled')::boolean, false) then
    raise exception 'ORDER_SLOT_UNAVAILABLE: this business does not take slot bookings';
  end if;
  if coalesce(p_slot ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$'
     or coalesce(p_slot ->> 'start', '') !~ '^([01]\d|2[0-3]):[0-5]\d$'
     or coalesce(p_slot ->> 'end', '') !~ '^([01]\d|2[0-3]):[0-5]\d$' then
    raise exception 'ORDER_SLOT_UNAVAILABLE: malformed slot';
  end if;
  v_date := (p_slot ->> 'date')::date;
  v_start := (p_slot ->> 'start')::time;
  v_end := (p_slot ->> 'end')::time;
  if v_date < v_today or v_date >= v_today + (v_slots ->> 'daysAhead')::integer then
    raise exception 'ORDER_SLOT_UNAVAILABLE: outside the booking horizon';
  end if;
  if v_end - v_start <> make_interval(mins => v_minutes) then
    raise exception 'ORDER_SLOT_UNAVAILABLE: wrong slot length';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(coalesce(v_slots #> array['weekly', to_char(v_date, 'dy')], '[]'::jsonb)) w
    where v_start >= (w ->> 'from')::time
      and v_start + make_interval(mins => v_minutes) <= (w ->> 'to')::time
      and v_start + make_interval(mins => v_minutes) > v_start
      and (extract(epoch from (v_start - (w ->> 'from')::time)) / 60)::integer % v_minutes = 0) then
    raise exception 'ORDER_SLOT_UNAVAILABLE: not one of the delivery windows';
  end if;
  v_earliest := date_trunc('minute', (now() + make_interval(mins => (v_slots ->> 'leadMinutes')::integer)) at time zone p_tz);
  if v_date + v_start < v_earliest then
    raise exception 'ORDER_SLOT_UNAVAILABLE: too soon to prepare';
  end if;
  if v_capacity is not null then
    perform pg_advisory_xact_lock(hashtextextended('orders-slot:' || p_org::text || ':' || (p_slot ->> 'date') || ' ' || (p_slot ->> 'start'), 0));
    select count(*) into v_taken from public.orders
     where organization_id = p_org and status <> 'cancelled' and delivery_slot is not null
       and delivery_slot ->> 'date' = p_slot ->> 'date' and delivery_slot ->> 'start' = p_slot ->> 'start';
    if v_taken >= v_capacity then
      raise exception 'ORDER_SLOT_FULL: % %', p_slot ->> 'date', p_slot ->> 'start';
    end if;
  end if;
  return jsonb_build_object('date', p_slot ->> 'date', 'start', p_slot ->> 'start', 'end', p_slot ->> 'end');
end $$;

-- The ordering user's own customer row in the organization, created on a first order with source
-- storefront. Contacts come from the verified account and only when no live customer holds them,
-- so a storefront order never attaches to (or exposes) a row the business recorded (ADR-0076).
create or replace function app.orders_customer_for_user(p_org uuid, p_user uuid, p_name text, p_correlation_id text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_customer uuid;
  v_phone text;
  v_email text;
begin
  select c.id into v_customer from public.customers c
   where c.organization_id = p_org and c.user_id = p_user and c.status = 'active' and c.deleted_at is null
   order by c.linked_at nulls last, c.created_at, c.id
   limit 1;
  if v_customer is not null then
    return v_customer;
  end if;
  select case when u.phone ~ '^\+?[1-9][0-9]{6,14}$' then '+' || ltrim(u.phone, '+') end,
         nullif(lower(btrim(coalesce(u.email, ''))), '')
    into v_phone, v_email
    from auth.users u where u.id = p_user;
  if v_phone is not null and exists (select 1 from public.customers
      where organization_id = p_org and phone = v_phone and deleted_at is null) then
    v_phone := null;
  end if;
  if v_email is not null and exists (select 1 from public.customers
      where organization_id = p_org and email = v_email::citext and deleted_at is null) then
    v_email := null;
  end if;
  insert into public.customers (organization_id, display_name, phone, email, source, user_id, linked_at, created_by, updated_by)
  values (p_org, left(coalesce(nullif(btrim(p_name), ''), 'Storefront customer'), 120), v_phone, v_email::citext,
    'storefront', p_user, now(), p_user, p_user)
  returning id into v_customer;
  perform app.append_event('CustomerCreated', 1, p_org, p_user,
    jsonb_build_object('organizationId', p_org, 'customerId', v_customer, 'source', 'storefront'), p_correlation_id, null);
  return v_customer;
end $$;

-- -----------------------------------------------------------------------------
-- orders_place: a signed-in customer's checkout. Re-checks everything with the database's own rows
-- (storefront modes, service area, slot and capacity, published products, listed prices, stock),
-- prices the lines exactly as src/domain/pricing.ts does, numbers the order ORD/<fy>/<n>, and
-- appends OrderPlaced + OrderStatusChanged. Idempotent per (user, idempotency key). Reserves nothing.
-- p_payload: {organizationId, branchId?, fulfilment: pickup|delivery, paymentMode, lines:[{variantId,
-- quantityScaled, expectedUnitPriceMinor?}], deliveryAddress?, deliverySlot?, notes?, customerName,
-- idempotencyKey}. Returns {order, replayed}.
-- -----------------------------------------------------------------------------
create or replace function public.orders_place(p_payload jsonb, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := app.orders_require_user();
  v_org uuid;
  v_key text := btrim(coalesce(p_payload ->> 'idempotencyKey', ''));
  v_replay jsonb;
  v_store jsonb;
  v_settings public.order_settings;
  v_tz text;
  v_fy_start integer;
  v_choice text := p_payload ->> 'fulfilment';
  v_mode text := p_payload ->> 'paymentMode';
  v_allowed text[];
  v_address jsonb;
  v_slot jsonb;
  v_branch uuid;
  v_currency text;
  v_line jsonb;
  v_variant uuid;
  v_qty bigint;
  v_seen uuid[] := '{}';
  v_unavailable uuid[] := '{}';
  v_changed jsonb := '[]';
  v_priced jsonb := '[]';
  v_tracked uuid[] := '{}';
  v_snap jsonb;
  v_selling bigint;
  v_effective bigint;
  v_gross bigint;
  v_net bigint;
  v_rate integer;
  v_taxable bigint;
  v_tax bigint;
  v_subtotal bigint := 0;
  v_discount bigint := 0;
  v_tax_total bigint := 0;
  v_items bigint := 0;
  v_fee bigint := 0;
  v_free bigint;
  v_customer uuid;
  v_number text;
  v_order public.orders%rowtype;
  v_method text;
  v_index integer := 0;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'VALIDATION_FAILED: payload must be an object';
  end if;
  v_org := (p_payload ->> 'organizationId')::uuid;
  if length(v_key) < 8 or length(v_key) > 100 then
    raise exception 'VALIDATION_FAILED: idempotency key must be 8 to 100 characters';
  end if;
  -- A retried checkout waits for the first, then gets its order back.
  perform pg_advisory_xact_lock(hashtextextended('orders-place:' || v_user::text || ':' || v_key, 0));
  v_replay := app.idempotency_lookup(v_user::text, 'orders.place', v_key);
  if v_replay is not null then
    return jsonb_build_object('order', app.orders_json((v_replay ->> 'orderId')::uuid), 'replayed', true);
  end if;

  v_store := app.orders_storefront_json(v_org);
  if v_store is null or not (v_store ->> 'acceptingOrders')::boolean then
    raise exception 'ORDER_STOREFRONT_CLOSED: % is not taking orders', v_org;
  end if;
  select timezone, fiscal_year_start_month into v_tz, v_fy_start from public.organizations where id = v_org;
  v_settings := app.orders_settings(v_org);
  v_currency := v_store ->> 'currency';
  if v_choice is null or v_choice not in ('pickup', 'delivery') then
    raise exception 'VALIDATION_FAILED: fulfilment must be pickup or delivery';
  end if;
  if (v_choice = 'pickup' and not (v_store ->> 'pickup')::boolean)
     or (v_choice = 'delivery' and not (v_store ->> 'homeDelivery')::boolean) then
    raise exception 'ORDER_FULFILMENT_NOT_ALLOWED: %', v_choice;
  end if;
  v_allowed := case v_store ->> 'orderingMode'
    when 'enquiry' then array['enquiry']
    when 'pay_at_store_or_delivery' then case v_choice when 'pickup' then array['pay_at_store'] else array['pay_on_delivery'] end
    else array['pay_online'] end;
  if v_mode is null or not (v_mode = any (v_allowed)) then
    raise exception 'ORDER_PAYMENT_MODE_NOT_ALLOWED: %', coalesce(v_mode, '<none>');
  end if;

  if v_choice = 'delivery' then
    v_address := p_payload -> 'deliveryAddress';
    if v_address is null or jsonb_typeof(v_address) <> 'object' then
      raise exception 'ORDER_ADDRESS_REQUIRED: add a delivery address';
    end if;
    if coalesce(v_address ->> 'pincode', '') !~ '^[1-9][0-9]{5}$' or length(btrim(coalesce(v_address ->> 'city', ''))) = 0
       or length(btrim(coalesce(v_address ->> 'line1', ''))) = 0 or length(btrim(coalesce(v_address ->> 'name', ''))) = 0
       or coalesce(v_address ->> 'phone', '') !~ '^\+[1-9][0-9]{6,14}$' then
      raise exception 'ORDER_ADDRESS_INVALID: name, phone, line, city and PIN code are required';
    end if;
    if not app.orders_served(v_store, v_settings.delivery_radius_km, v_address) then
      raise exception 'ORDER_OUTSIDE_SERVICE_AREA: %', v_address ->> 'pincode';
    end if;
  end if;
  v_slot := app.orders_take_slot(v_org, v_settings, p_payload -> 'deliverySlot', v_tz);

  if jsonb_typeof(p_payload -> 'lines') is distinct from 'array' or jsonb_array_length(p_payload -> 'lines') = 0 then
    raise exception 'ORDER_EMPTY: add at least one item';
  end if;
  if jsonb_array_length(p_payload -> 'lines') > 100 then
    raise exception 'ORDER_TOO_MANY_LINES: at most 100 lines';
  end if;
  for v_line in select value from jsonb_array_elements(p_payload -> 'lines') loop
    v_variant := (v_line ->> 'variantId')::uuid;
    if coalesce(v_line ->> 'quantityScaled', '') !~ '^[0-9]{1,10}$' then
      raise exception 'ORDER_INVALID_QUANTITY: %', v_variant;
    end if;
    v_qty := (v_line ->> 'quantityScaled')::bigint;
    if v_qty <= 0 or v_qty > 1000000000 then
      raise exception 'ORDER_INVALID_QUANTITY: %', v_variant;
    end if;
    if v_variant = any (v_seen) then
      raise exception 'ORDER_DUPLICATE_LINE: %', v_variant;
    end if;
    v_seen := v_seen || v_variant;
    if not exists (
      select 1 from public.product_variants v
        join public.products p on p.id = v.product_id and p.organization_id = v.organization_id
       where v.id = v_variant and v.organization_id = v_org and v.is_active
         and p.status = 'active' and p.is_published and p.deleted_at is null) then
      v_unavailable := v_unavailable || v_variant;
      continue;
    end if;
    v_snap := app.catalog_snapshot_json(v_variant) - 'costMinor';
    if v_snap ->> 'currency' <> v_currency then
      raise exception 'ORDER_CURRENCY_MISMATCH: %', v_variant;
    end if;
    v_selling := (v_snap ->> 'sellingMinor')::bigint;
    if v_line ? 'expectedUnitPriceMinor' and jsonb_typeof(v_line -> 'expectedUnitPriceMinor') <> 'null'
       and (v_line ->> 'expectedUnitPriceMinor')::bigint <> v_selling then
      v_changed := v_changed || jsonb_build_object('variantId', v_variant,
        'expected', jsonb_build_object('amount', v_line ->> 'expectedUnitPriceMinor', 'currency', v_currency),
        'current', jsonb_build_object('amount', v_selling::text, 'currency', v_currency));
    end if;
    if exists (select 1 from public.product_variants v join public.products p on p.id = v.product_id
               where v.id = v_variant and v.track_inventory and p.type = 'product') then
      v_tracked := v_tracked || v_variant;
    end if;
    -- pricing (priceLine): wholesale tier as a discount, tax on top or carved out of the net
    select least(v_selling, coalesce(min((t ->> 'priceMinor')::bigint), v_selling)) into v_effective
      from jsonb_array_elements(coalesce(v_snap -> 'wholesaleTiers', '[]'::jsonb)) t
     where v_qty >= (t ->> 'minQty')::bigint * 1000;
    v_gross := app.orders_round(v_selling::numeric * v_qty, 1000);
    v_net := app.orders_round(v_effective::numeric * v_qty, 1000);
    v_rate := (v_snap ->> 'taxRateBasisPoints')::integer + (v_snap ->> 'cessBasisPoints')::integer;
    if (v_snap ->> 'isTaxInclusive')::boolean then
      v_taxable := app.orders_round(v_net::numeric * 10000, 10000 + v_rate);
      v_tax := v_net - v_taxable;
    else
      v_taxable := v_net;
      v_tax := app.orders_round(v_net::numeric * v_rate, 10000);
    end if;
    v_priced := v_priced || jsonb_build_object('variantId', v_variant, 'productId', v_snap ->> 'productId',
      'snapshot', v_snap, 'quantityScaled', v_qty, 'unit', v_snap ->> 'unit', 'unitPrice', v_selling,
      'discount', v_gross - v_net, 'taxable', v_taxable, 'tax', v_tax, 'total', v_taxable + v_tax,
      'rate', (v_snap ->> 'taxRateBasisPoints')::integer, 'cess', (v_snap ->> 'cessBasisPoints')::integer,
      'inclusive', (v_snap ->> 'isTaxInclusive')::boolean);
    v_subtotal := v_subtotal + v_gross;
    v_discount := v_discount + (v_gross - v_net);
    v_tax_total := v_tax_total + v_tax;
    v_items := v_items + v_taxable + v_tax;
  end loop;
  if cardinality(v_unavailable) > 0 then
    raise exception 'ORDER_PRODUCT_UNAVAILABLE: %', array_to_string(v_unavailable, ',');
  end if;
  if jsonb_array_length(v_changed) > 0 then
    raise exception 'ORDER_PRICE_CHANGED: %', v_changed::text;
  end if;
  if cardinality(v_tracked) > 0 and exists (
    select 1 from jsonb_array_elements(public.inventory_public_availability(v_org, v_tracked)) a
     where not (a ->> 'inStock')::boolean) then
    raise exception 'ORDER_OUT_OF_STOCK: some items are out of stock';
  end if;
  if v_choice = 'delivery' then
    if v_items < (v_store ->> 'minimumOrderMinor')::bigint then
      raise exception 'ORDER_BELOW_MINIMUM: % minimum', v_store ->> 'minimumOrderMinor';
    end if;
    v_free := (v_store ->> 'freeDeliveryAboveMinor')::bigint;
    v_fee := case when v_free is not null and v_items >= v_free then 0 else (v_store ->> 'deliveryFeeMinor')::bigint end;
  end if;

  if p_payload ->> 'branchId' is not null then
    select id into v_branch from public.branches
     where id = (p_payload ->> 'branchId')::uuid and organization_id = v_org and is_active and deleted_at is null;
    if v_branch is null then
      raise exception 'ORDER_BRANCH_NOT_FOUND: %', p_payload ->> 'branchId';
    end if;
  else
    select id into v_branch from public.branches
     where organization_id = v_org and is_default and is_active and deleted_at is null limit 1;
  end if;
  v_customer := app.orders_customer_for_user(v_org, v_user, p_payload ->> 'customerName', p_correlation_id);
  v_number := app.next_document_number(v_org, 'order', app.fiscal_year((now() at time zone v_tz)::date, v_fy_start), 'ORD', 4);
  v_method := case v_choice when 'pickup' then 'pickup' else v_settings.default_delivery_method end;
  insert into public.orders (organization_id, branch_id, number, customer_id, user_id, status, payment_mode, payment_status,
    fulfilment_method, delivery_address, delivery_slot, currency, subtotal_minor, discount_minor, tax_minor,
    delivery_fee_minor, total_minor, notes, placed_at, return_window_days, created_by, updated_by)
  values (v_org, v_branch, v_number, v_customer, v_user, 'placed', v_mode, 'unpaid', v_method,
    case when v_choice = 'delivery' then v_address end, v_slot, v_currency, v_subtotal, v_discount, v_tax_total,
    v_fee, v_items + v_fee, nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''),
    date_trunc('milliseconds', now()), v_settings.return_window_days, v_user, v_user)
  returning * into v_order;
  for v_line in select value from jsonb_array_elements(v_priced) loop
    v_index := v_index + 1;
    insert into public.order_lines (order_id, organization_id, line_no, product_id, variant_id, snapshot, quantity_scaled,
      unit, currency, unit_price_minor, discount_minor, taxable_minor, tax_minor, total_minor, tax_rate_bp, cess_bp,
      is_tax_inclusive, created_by, updated_by)
    values (v_order.id, v_org, v_index, (v_line ->> 'productId')::uuid, (v_line ->> 'variantId')::uuid, v_line -> 'snapshot',
      (v_line ->> 'quantityScaled')::bigint, v_line ->> 'unit', v_currency, (v_line ->> 'unitPrice')::bigint,
      (v_line ->> 'discount')::bigint, (v_line ->> 'taxable')::bigint, (v_line ->> 'tax')::bigint, (v_line ->> 'total')::bigint,
      (v_line ->> 'rate')::integer, (v_line ->> 'cess')::integer, (v_line ->> 'inclusive')::boolean, v_user, v_user);
  end loop;
  insert into public.order_fulfilments (order_id, organization_id, method, created_by, updated_by)
  values (v_order.id, v_org, v_method, v_user, v_user);
  perform app.orders_add_history(v_order, 'status', null, 'placed', v_order.notes, 'customer', 'customer', '{}');
  perform app.append_event('OrderPlaced', 1, v_org, v_user, jsonb_build_object(
    'organizationId', v_org, 'orderId', v_order.id, 'orderNumber', v_order.number, 'customerId', v_customer,
    'branchId', v_branch, 'fulfilmentMethod', v_method, 'paymentMode', v_mode,
    'total', jsonb_build_object('amount', v_order.total_minor::text, 'currency', v_currency),
    'lines', (select jsonb_agg(jsonb_build_object('productId', l.product_id, 'variantId', l.variant_id,
        'quantity', jsonb_build_object('scaled', l.quantity_scaled::text, 'unit', l.unit),
        'unitPrice', jsonb_build_object('amount', l.unit_price_minor::text, 'currency', l.currency)) order by l.line_no)
      from public.order_lines l where l.order_id = v_order.id),
    'placedAt', app.orders_iso(v_order.placed_at)), p_correlation_id, null);
  perform app.append_event('OrderStatusChanged', 1, v_org, v_user,
    app.orders_status_payload(v_order, null, null), p_correlation_id, null);
  perform app.idempotency_store(v_user::text, 'orders.place', v_key, jsonb_build_object('orderId', v_order.id));
  return jsonb_build_object('order', app.orders_json(v_order.id), 'replayed', false);
end $$;

-- -----------------------------------------------------------------------------
-- orders_transition: one status change with its rules, timeline row, stock effect and
-- OrderStatusChanged. The table is checked here too (app.orders_transition_allowed), so a client that
-- bypasses the use cases meets the same rules. p_meta: {courierName, trackingNumber, trackingUrl}
-- (shipped), {assigneeUserId} (out for delivery from packed), {cancelReason} (cancelled),
-- {paymentCollected} (delivered), {payment: {paymentId, amountMinor, currency}} (confirmed by the
-- worker for a captured online payment). Members act as the business, the customer who placed the
-- order may only cancel, the worker acts as the system.
-- -----------------------------------------------------------------------------
create or replace function public.orders_transition(
  p_order_id uuid,
  p_to text,
  p_note text default null,
  p_meta jsonb default '{}',
  p_expected_version integer default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_fulfilment public.order_fulfilments%rowtype;
  v_settings public.order_settings;
  v_actor text;
  v_from text;
  v_meta jsonb := coalesce(p_meta, '{}'::jsonb);
  v_history jsonb := '{}';
  v_effect text;
  v_reason text;
  v_assignee uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'ORDER_NOT_FOUND: %', p_order_id;
  end if;
  v_actor := app.orders_actor(v_order, p_to = 'cancelled');
  if v_actor = 'customer' and p_to <> 'cancelled' then
    raise exception 'FORBIDDEN: the business does this' using errcode = '42501';
  end if;
  if p_expected_version is not null and v_order.version <> p_expected_version then
    raise exception 'CONFLICT: order % is at version %, not %', p_order_id, v_order.version, p_expected_version;
  end if;
  v_from := v_order.status;
  if p_to = 'returned' then
    raise exception 'ORDER_RETURN_NOT_ALLOWED: complete a return request instead';
  end if;
  if not app.orders_transition_allowed(v_from, p_to) then
    raise exception 'INVALID_STATE_TRANSITION: % -> %', v_from, p_to;
  end if;
  select * into v_fulfilment from public.order_fulfilments where order_id = p_order_id for update;
  v_settings := app.orders_settings(v_order.organization_id);

  if p_to = 'confirmed' then
    if v_meta ? 'payment' then
      if v_actor <> 'system' then
        raise exception 'FORBIDDEN: only the payment worker records captures' using errcode = '42501';
      end if;
      if (v_meta #>> '{payment,amountMinor}')::bigint <> v_order.total_minor or v_meta #>> '{payment,currency}' <> v_order.currency then
        raise exception 'VALIDATION_FAILED: the payment does not match the order total';
      end if;
      if v_order.payment_status = 'unpaid' then
        v_order.payment_status := 'paid';
        v_order.payment_id := (v_meta #>> '{payment,paymentId}')::uuid;
        v_history := jsonb_build_object('paymentId', v_order.payment_id);
      end if;
    end if;
    if v_order.payment_mode = 'pay_online' and v_order.payment_status <> 'paid' then
      raise exception 'ORDER_AWAITING_PAYMENT: confirmed once the online payment arrives';
    end if;
    v_order.confirmed_at := now();
  elsif p_to = 'packed' then
    v_order.packed_at := now();
  elsif p_to = 'shipped' then
    if v_order.fulfilment_method = 'pickup' then
      raise exception 'ORDER_WRONG_FULFILMENT: pickups are handed over at the counter';
    end if;
    if length(btrim(coalesce(v_meta ->> 'courierName', ''))) = 0 or length(btrim(coalesce(v_meta ->> 'trackingNumber', ''))) = 0 then
      raise exception 'ORDER_COURIER_DETAILS_REQUIRED: courier name and tracking number';
    end if;
    v_order.fulfilment_method := 'courier';
    v_order.shipped_at := now();
    update public.order_fulfilments set method = 'courier', courier_name = btrim(v_meta ->> 'courierName'),
      tracking_number = btrim(v_meta ->> 'trackingNumber'), tracking_url = nullif(btrim(coalesce(v_meta ->> 'trackingUrl', '')), ''),
      dispatched_at = now(), updated_by = auth.uid()
    where order_id = p_order_id;
    v_history := jsonb_strip_nulls(jsonb_build_object('courierName', btrim(v_meta ->> 'courierName'),
      'trackingNumber', btrim(v_meta ->> 'trackingNumber'), 'trackingUrl', nullif(btrim(coalesce(v_meta ->> 'trackingUrl', '')), '')));
  elsif p_to = 'out_for_delivery' then
    if v_order.fulfilment_method = 'pickup' or (v_from = 'shipped' and v_order.fulfilment_method <> 'courier') then
      raise exception 'ORDER_WRONG_FULFILMENT: % orders do not go out for delivery from %', v_order.fulfilment_method, v_from;
    end if;
    if v_from = 'packed' then
      v_assignee := nullif(v_meta ->> 'assigneeUserId', '')::uuid;
      if v_assignee is null then
        raise exception 'ORDER_ASSIGNEE_REQUIRED: choose who delivers';
      end if;
      if not exists (select 1 from public.organization_members m
                     where m.organization_id = v_order.organization_id and m.user_id = v_assignee and m.status = 'active') then
        raise exception 'ORDER_ASSIGNEE_NOT_MEMBER: %', v_assignee;
      end if;
      v_order.fulfilment_method := 'own_delivery';
      update public.order_fulfilments set method = 'own_delivery', assignee_user_id = v_assignee, dispatched_at = now(),
        updated_by = auth.uid()
      where order_id = p_order_id;
      v_history := jsonb_build_object('assigned', true);
    end if;
    v_order.out_for_delivery_at := now();
  elsif p_to = 'delivered' then
    if v_from = 'packed' and v_order.fulfilment_method <> 'pickup' then
      raise exception 'ORDER_WRONG_FULFILMENT: a delivery goes out before it is delivered';
    end if;
    if v_settings.require_delivery_proof and v_order.fulfilment_method = 'own_delivery' and v_fulfilment.proof_type is null then
      raise exception 'ORDER_PROOF_REQUIRED: capture a photo or the customer''s OTP first';
    end if;
    if coalesce((v_meta ->> 'paymentCollected')::boolean, false) and v_order.payment_mode <> 'pay_online'
       and v_order.payment_status = 'unpaid' then
      v_order.payment_status := 'paid';
      v_history := jsonb_build_object('paymentCollected', true);
    end if;
    v_order.delivered_at := now();
  elsif p_to = 'cancelled' then
    if not app.orders_cancellable(v_from, v_actor) then
      raise exception 'ORDER_CANCEL_NOT_ALLOWED: % cannot cancel a % order', v_actor, v_from;
    end if;
    v_reason := nullif(btrim(coalesce(v_meta ->> 'cancelReason', p_note, '')), '');
    if v_reason is null then
      raise exception 'VALIDATION_FAILED: a reason is required to cancel';
    end if;
    v_order.cancelled_at := now();
    v_order.cancel_reason := left(v_reason, 500);
    v_order.cancelled_by := v_actor;
    v_note := coalesce(v_note, v_order.cancel_reason);
  end if;

  -- stockEffectOf; a customer cannot move stock (inventory checks order.manage), so inventory's own
  -- OrderStatusChanged handler releases a customer-cancelled reservation.
  v_effect := case
    when v_actor = 'customer' then null
    when p_to = 'confirmed' and v_order.stock_issued_by is null then 'reserve'
    when p_to = 'cancelled' then 'release'
    when p_to = 'delivered' and v_order.stock_issued_by is null then 'issue'
    when p_to = 'delivered' then 'release'
  end;
  if v_effect = 'issue' then
    v_order.stock_issued_by := 'order';
  end if;
  update public.orders set
    status = p_to, payment_status = v_order.payment_status, payment_id = v_order.payment_id,
    fulfilment_method = v_order.fulfilment_method, confirmed_at = v_order.confirmed_at, packed_at = v_order.packed_at,
    shipped_at = v_order.shipped_at, out_for_delivery_at = v_order.out_for_delivery_at, delivered_at = v_order.delivered_at,
    cancelled_at = v_order.cancelled_at, cancel_reason = v_order.cancel_reason, cancelled_by = v_order.cancelled_by,
    stock_issued_by = v_order.stock_issued_by, updated_by = auth.uid()
  where id = p_order_id
  returning * into v_order;
  if v_effect is not null then
    perform app.orders_apply_stock(v_order, v_effect, p_correlation_id);
  end if;
  perform app.orders_record_status(v_order, v_from, v_note, v_actor, v_history, p_correlation_id);
  if v_meta ? 'payment' and v_history ? 'paymentId' then
    perform app.orders_add_history(v_order, 'payment', null, null, 'Payment received', 'customer', v_actor,
      jsonb_build_object('paymentId', v_order.payment_id, 'amount', v_order.total_minor::text));
  end if;
  return app.orders_json(v_order.id);
end $$;

-- -----------------------------------------------------------------------------
-- Proof of delivery. Photo: a file id. OTP: the caller sends the hash of the code the customer
-- read out (sha256 of 'order-delivery:<order id>:<code>'); a wrong one is counted and committed, so
-- the function answers {verdict: invalid} instead of raising. Locked after max attempts, expired
-- after otp_expires_at. Appends DeliveryProofCaptured. Returns {verdict, attemptsLeft, order}.
-- -----------------------------------------------------------------------------
create or replace function public.orders_capture_proof(
  p_order_id uuid,
  p_method text,
  p_file_id uuid default null,
  p_otp_hash text default null,
  p_expected_version integer default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_f public.order_fulfilments%rowtype;
  v_actor text;
  v_verdict text := 'verified';
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'ORDER_NOT_FOUND: %', p_order_id;
  end if;
  v_actor := app.orders_actor(v_order, false);
  if p_expected_version is not null and v_order.version <> p_expected_version then
    raise exception 'CONFLICT: order % is at version %, not %', p_order_id, v_order.version, p_expected_version;
  end if;
  select * into v_f from public.order_fulfilments where order_id = p_order_id for update;
  if not ((v_f.method = 'pickup' and v_order.status = 'packed')
          or (v_f.method <> 'pickup' and v_order.status in ('shipped', 'out_for_delivery'))) then
    raise exception 'ORDER_PROOF_NOT_ALLOWED: the order is %', v_order.status;
  end if;
  if v_f.proof_type is not null then
    raise exception 'ORDER_PROOF_ALREADY_CAPTURED: %', v_f.proof_type;
  end if;
  if p_method = 'photo' then
    if p_file_id is null then
      raise exception 'VALIDATION_FAILED: a photo file id is required';
    end if;
    update public.order_fulfilments set proof_type = 'photo', proof_file_id = p_file_id, proof_captured_by = auth.uid(),
      proof_verified_at = now(), updated_by = auth.uid()
    where order_id = p_order_id;
  elsif p_method = 'otp' then
    if v_f.proof_otp_hash is null then
      raise exception 'ORDER_OTP_NOT_ISSUED: no delivery OTP was sent';
    end if;
    if v_f.otp_attempts >= v_f.otp_max_attempts then
      v_verdict := 'locked';
    elsif now() > v_f.otp_expires_at then
      v_verdict := 'expired';
    elsif p_otp_hash is distinct from v_f.proof_otp_hash then
      v_verdict := 'invalid';
      update public.order_fulfilments set otp_attempts = otp_attempts + 1, updated_by = auth.uid()
      where order_id = p_order_id
      returning * into v_f;
    else
      update public.order_fulfilments set proof_type = 'otp', proof_captured_by = auth.uid(), proof_verified_at = now(),
        updated_by = auth.uid()
      where order_id = p_order_id;
    end if;
    if v_verdict <> 'verified' then
      return jsonb_build_object('verdict', v_verdict,
        'attemptsLeft', greatest(v_f.otp_max_attempts - v_f.otp_attempts, 0), 'order', app.orders_json(p_order_id));
    end if;
  else
    raise exception 'VALIDATION_FAILED: proof is a photo or an OTP';
  end if;
  -- the proof belongs to the aggregate: bump the order's version
  update public.orders set updated_by = auth.uid() where id = p_order_id returning * into v_order;
  perform app.orders_add_history(v_order, 'proof', null, null,
    case p_method when 'photo' then 'Delivery photo captured' else 'Delivery OTP verified' end, 'customer', v_actor,
    jsonb_build_object('method', p_method));
  perform app.append_event('DeliveryProofCaptured', 1, v_order.organization_id, auth.uid(), jsonb_build_object(
    'organizationId', v_order.organization_id, 'orderId', v_order.id, 'method', p_method,
    'fileId', case when p_method = 'photo' then p_file_id end, 'at', app.orders_iso(now())), p_correlation_id, null);
  return jsonb_build_object('verdict', 'verified',
    'attemptsLeft', greatest(v_f.otp_max_attempts - v_f.otp_attempts, 0), 'order', app.orders_json(p_order_id));
end $$;

-- Server side only (ADR-0077): stores a new OTP hash for a parcel out for delivery, resetting the
-- attempts. The delivery person's own session can neither call this nor read the hash.
create or replace function public.orders_issue_delivery_otp(
  p_order_id uuid,
  p_otp_hash text,
  p_expires_at timestamptz,
  p_max_attempts integer default 5,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_f public.order_fulfilments%rowtype;
begin
  perform app.orders_require_worker();
  if p_otp_hash is null or p_otp_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'VALIDATION_FAILED: a sha256 hex hash is required';
  end if;
  if p_expires_at is null or p_expires_at <= now() then
    raise exception 'VALIDATION_FAILED: the OTP must expire in the future';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'ORDER_NOT_FOUND: %', p_order_id;
  end if;
  select * into v_f from public.order_fulfilments where order_id = p_order_id for update;
  if not ((v_f.method = 'pickup' and v_order.status = 'packed')
          or (v_f.method <> 'pickup' and v_order.status in ('shipped', 'out_for_delivery'))) then
    raise exception 'ORDER_PROOF_NOT_ALLOWED: the order is %', v_order.status;
  end if;
  if v_f.proof_type is not null then
    raise exception 'ORDER_PROOF_ALREADY_CAPTURED: %', v_f.proof_type;
  end if;
  update public.order_fulfilments set proof_otp_hash = p_otp_hash, otp_issued_at = now(), otp_expires_at = p_expires_at,
    otp_attempts = 0, otp_max_attempts = least(greatest(coalesce(p_max_attempts, 5), 1), 10)
  where order_id = p_order_id;
  perform app.orders_add_history(v_order, 'proof', null, null, 'Delivery OTP sent', 'customer', 'system',
    jsonb_build_object('expiresAt', app.orders_iso(p_expires_at)));
  return app.orders_json(p_order_id);
end $$;

-- A timeline entry. Members (order.manage) add notes (any visibility) and internal invoice notes;
-- the worker may add any kind. Returns the entry.
create or replace function public.orders_add_note(
  p_order_id uuid,
  p_kind text,
  p_note text,
  p_visibility text default 'internal',
  p_meta jsonb default '{}'
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_actor text;
  v_row public.order_status_history%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id;
  if v_order.id is null then
    raise exception 'ORDER_NOT_FOUND: %', p_order_id;
  end if;
  v_actor := app.orders_actor(v_order, false);
  if p_visibility is null or p_visibility not in ('internal', 'customer') then
    raise exception 'VALIDATION_FAILED: visibility is internal or customer';
  end if;
  if v_actor = 'business' and not (p_kind = 'note' or (p_kind = 'invoice' and p_visibility = 'internal')) then
    raise exception 'FORBIDDEN: members add notes' using errcode = '42501';
  end if;
  if p_kind is null or p_kind = 'status' then
    raise exception 'VALIDATION_FAILED: status rows come from transitions';
  end if;
  if p_kind = 'refund' and coalesce(p_meta ->> 'stage', '') = 'completed' then
    raise exception 'VALIDATION_FAILED: completed refunds are recorded by orders_record_refund';
  end if;
  if length(btrim(coalesce(p_note, ''))) = 0 and p_kind = 'note' then
    raise exception 'VALIDATION_FAILED: the note is empty';
  end if;
  v_row := app.orders_add_history(v_order, p_kind,
    case when p_kind = 'note' then v_order.status end, case when p_kind = 'note' then v_order.status end,
    left(p_note, 1000), p_visibility, v_actor, coalesce(p_meta, '{}'::jsonb));
  return app.orders_history_json(v_row);
end $$;

-- Worker: an online capture for an order that is no longer `placed` (no status change).
create or replace function public.orders_record_payment(
  p_order_id uuid,
  p_payment_id uuid,
  p_amount_minor bigint,
  p_currency text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_order public.orders%rowtype;
begin
  perform app.orders_require_worker();
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'ORDER_NOT_FOUND: %', p_order_id;
  end if;
  if v_order.payment_id = p_payment_id then
    return app.orders_json(p_order_id);
  end if;
  if v_order.payment_status <> 'unpaid' then
    raise exception 'ORDER_ALREADY_PAID: %', v_order.payment_id;
  end if;
  update public.orders set payment_status = 'paid', payment_id = p_payment_id where id = p_order_id returning * into v_order;
  perform app.orders_add_history(v_order, 'payment', null, null, 'Payment received', 'customer', 'system',
    jsonb_build_object('paymentId', p_payment_id, 'amount', p_amount_minor::text, 'currency', p_currency));
  return app.orders_json(p_order_id);
end $$;

-- Worker: a gateway refund (PaymentRefunded), counted once per refund id.
create or replace function public.orders_record_refund(
  p_order_id uuid,
  p_refund_id uuid,
  p_amount_minor bigint,
  p_currency text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_order public.orders%rowtype; v_refunded bigint;
begin
  perform app.orders_require_worker();
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'ORDER_NOT_FOUND: %', p_order_id;
  end if;
  if exists (select 1 from public.order_status_history where order_id = p_order_id and kind = 'refund'
             and meta ->> 'stage' = 'completed' and meta ->> 'refundId' = p_refund_id::text) then
    return jsonb_build_object('outcome', 'duplicate', 'order', app.orders_json(p_order_id));
  end if;
  if v_order.payment_status = 'unpaid' then
    raise exception 'ORDER_NOT_PAID: nothing was paid for %', p_order_id;
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_currency <> v_order.currency then
    raise exception 'VALIDATION_FAILED: refund amount';
  end if;
  v_refunded := least(v_order.refunded_minor + p_amount_minor, v_order.total_minor);
  update public.orders set refunded_minor = v_refunded,
    payment_status = case when v_refunded >= total_minor then 'refunded' else 'partially_refunded' end
  where id = p_order_id returning * into v_order;
  perform app.orders_add_history(v_order, 'refund', null, null, 'Refund completed', 'customer', 'system',
    jsonb_build_object('refundId', p_refund_id, 'amount', p_amount_minor::text, 'stage', 'completed'));
  return jsonb_build_object('outcome', 'recorded', 'order', app.orders_json(p_order_id));
end $$;

-- The order's invoice (raised by sales). Idempotent; another invoice is a mismatch. An invoice that
-- issued the stock before the delivery did releases the order's reservation (ADR-0064).
create or replace function public.orders_link_invoice(
  p_order_id uuid,
  p_invoice_id uuid,
  p_issued_stock boolean default true,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_actor text;
  v_takes boolean;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'ORDER_NOT_FOUND: %', p_order_id;
  end if;
  v_actor := app.orders_actor(v_order, false);
  if v_order.invoice_id = p_invoice_id then
    return app.orders_json(p_order_id);
  end if;
  if v_order.invoice_id is not null then
    raise exception 'ORDER_INVOICE_MISMATCH: already linked to %', v_order.invoice_id;
  end if;
  v_takes := coalesce(p_issued_stock, false) and v_order.stock_issued_by is null;
  update public.orders set invoice_id = p_invoice_id,
    stock_issued_by = case when v_takes then 'invoice' else stock_issued_by end, updated_by = auth.uid()
  where id = p_order_id returning * into v_order;
  if v_takes then
    perform public.inventory_release(v_order.organization_id, 'order', v_order.id);
  end if;
  perform app.orders_add_history(v_order, 'invoice', null, null, 'Invoice raised', 'customer', v_actor,
    jsonb_build_object('invoiceId', p_invoice_id));
  return app.orders_json(p_order_id);
end $$;

-- Worker (CustomerMerged, ADR-0075): the losers' orders follow the survivor. customers_merge already
-- repoints public.orders; this catches orders a concurrent checkout wrote in between. Returns how many.
create or replace function public.orders_merge_customers(p_org uuid, p_survivor uuid, p_losers uuid[]) returns integer
language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  perform app.orders_require_worker();
  if not exists (select 1 from public.customers where id = p_survivor and organization_id = p_org) then
    raise exception 'CUSTOMER_NOT_FOUND: %', p_survivor;
  end if;
  update public.orders set customer_id = p_survivor
   where organization_id = p_org and customer_id = any (coalesce(p_losers, '{}')) and customer_id <> p_survivor;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- Live orders per slot in a date range: capacity left for checkout (no customer data).
create or replace function public.orders_slot_usage(p_org uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.orders_require_user();
  if p_to < p_from or p_to - p_from > 31 then
    raise exception 'VALIDATION_FAILED: at most 31 days';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('date', d, 'start', s, 'count', n) order by d, s)
    from (select delivery_slot ->> 'date' as d, delivery_slot ->> 'start' as s, count(*) as n
            from public.orders
           where organization_id = p_org and status <> 'cancelled' and delivery_slot is not null
             and delivery_slot ->> 'date' between p_from::text and p_to::text
           group by 1, 2) u), '[]'::jsonb);
end $$;

-- Worker job input: online orders still placed and unpaid since before p_before, oldest first.
create or replace function public.orders_list_stale_unpaid(p_before timestamptz, p_limit integer default 200) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.orders_require_worker();
  return coalesce((
    select jsonb_agg(app.orders_json(o.id) order by o.placed_at, o.id)
    from (select id, placed_at from public.orders
           where status = 'placed' and payment_mode = 'pay_online' and payment_status = 'unpaid' and placed_at < p_before
           order by placed_at, id
           limit least(greatest(coalesce(p_limit, 200), 1), 500)) o), '[]'::jsonb);
end $$;

-- -----------------------------------------------------------------------------
-- Returns. The customer asks (delivered, inside the window copied onto the order, one open request);
-- the business approves or rejects; completion moves the order to returned, brings the goods back
-- against the order's own issue unless the invoice's credit note did, and records offline refunds.
-- p_lines: [{orderLineId, quantityScaled}]; the refund is each line's total pro rata (refundShare).
-- -----------------------------------------------------------------------------
create or replace function public.orders_request_return(
  p_order_id uuid,
  p_return_id uuid,
  p_reason text,
  p_lines jsonb,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := app.orders_require_user();
  v_order public.orders%rowtype;
  v_line jsonb;
  v_row public.order_lines%rowtype;
  v_qty bigint;
  v_amount bigint;
  v_lines jsonb := '[]';
  v_seen uuid[] := '{}';
  v_refund bigint := 0;
  v_return public.order_returns%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null or v_order.user_id <> v_user then
    raise exception 'ORDER_NOT_FOUND: %', p_order_id;
  end if;
  if v_order.status <> 'delivered' then
    raise exception 'ORDER_RETURN_NOT_ALLOWED: the order is %', v_order.status;
  end if;
  if v_order.return_window_days <= 0 or now() > v_order.delivered_at + make_interval(days => v_order.return_window_days) then
    raise exception 'ORDER_RETURN_WINDOW_CLOSED: %', v_order.number;
  end if;
  if exists (select 1 from public.order_returns where order_id = p_order_id and status in ('requested', 'approved')) then
    raise exception 'ORDER_RETURN_ALREADY_OPEN: %', v_order.number;
  end if;
  if length(v_reason) = 0 or length(v_reason) > 500 then
    raise exception 'ORDER_RETURN_LINES_INVALID: a reason of 1 to 500 characters';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'ORDER_RETURN_LINES_INVALID: choose items to return';
  end if;
  for v_line in select value from jsonb_array_elements(p_lines) loop
    select * into v_row from public.order_lines
     where id = (v_line ->> 'orderLineId')::uuid and order_id = p_order_id;
    if v_row.id is null or v_row.id = any (v_seen) or coalesce(v_line ->> 'quantityScaled', '') !~ '^[0-9]{1,10}$' then
      raise exception 'ORDER_RETURN_LINES_INVALID: %', v_line ->> 'orderLineId';
    end if;
    v_qty := (v_line ->> 'quantityScaled')::bigint;
    if v_qty <= 0 or v_qty > v_row.quantity_scaled then
      raise exception 'ORDER_RETURN_LINES_INVALID: quantity of %', v_row.id;
    end if;
    v_seen := v_seen || v_row.id;
    v_amount := case when v_qty = v_row.quantity_scaled then v_row.total_minor
      else app.orders_round(v_row.total_minor::numeric * v_qty, v_row.quantity_scaled) end;
    v_refund := v_refund + v_amount;
    v_lines := v_lines || jsonb_build_object('orderLineId', v_row.id, 'quantityScaled', v_qty::text,
      'unit', v_row.unit, 'amountMinor', v_amount::text);
  end loop;
  insert into public.order_returns (id, order_id, organization_id, status, reason, lines, refund_minor, currency,
    requested_by, requested_at, created_by, updated_by)
  values (coalesce(p_return_id, gen_random_uuid()), p_order_id, v_order.organization_id, 'requested', v_reason, v_lines,
    v_refund, v_order.currency, v_user, date_trunc('milliseconds', now()), v_user, v_user)
  returning * into v_return;
  perform app.orders_add_history(v_order, 'return', null, null, v_reason, 'customer', 'customer',
    jsonb_build_object('returnId', v_return.id, 'status', 'requested', 'refund', v_refund::text));
  perform app.append_event('OrderReturnRequested', 1, v_order.organization_id, v_user, jsonb_build_object(
    'organizationId', v_order.organization_id, 'orderId', v_order.id, 'returnId', v_return.id,
    'customerId', v_order.customer_id, 'reason', v_reason,
    'refundAmount', jsonb_build_object('amount', v_refund::text, 'currency', v_order.currency),
    'requestedAt', app.orders_iso(v_return.requested_at)), p_correlation_id, null);
  return app.orders_return_json(v_return);
end $$;

create or replace function public.orders_decide_return(
  p_return_id uuid,
  p_decision text,
  p_note text default null,
  p_expected_version integer default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_return public.order_returns%rowtype;
  v_order public.orders%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into v_return from public.order_returns where id = p_return_id for update;
  if v_return.id is null then
    raise exception 'ORDER_RETURN_NOT_FOUND: %', p_return_id;
  end if;
  select * into v_order from public.orders where id = v_return.order_id;
  if app.orders_actor(v_order, false) <> 'business' then
    raise exception 'FORBIDDEN: order.manage required' using errcode = '42501';
  end if;
  if p_expected_version is not null and v_return.version <> p_expected_version then
    raise exception 'CONFLICT: return % is at version %, not %', p_return_id, v_return.version, p_expected_version;
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'VALIDATION_FAILED: approved or rejected';
  end if;
  if v_return.status <> 'requested' then
    raise exception 'INVALID_STATE_TRANSITION: % -> %', v_return.status, p_decision;
  end if;
  update public.order_returns set status = p_decision, decision_note = v_note, decided_by = auth.uid(),
    decided_at = now(), updated_by = auth.uid()
  where id = p_return_id returning * into v_return;
  perform app.orders_add_history(v_order, 'return', null, null, v_note, 'customer', 'business',
    jsonb_build_object('returnId', v_return.id, 'status', p_decision));
  perform app.append_event('OrderReturnDecided', 1, v_order.organization_id, auth.uid(), jsonb_build_object(
    'organizationId', v_order.organization_id, 'orderId', v_order.id, 'returnId', v_return.id,
    'customerId', v_order.customer_id, 'decision', p_decision, 'note', v_note,
    'decidedAt', app.orders_iso(v_return.decided_at)), p_correlation_id, null);
  return app.orders_return_json(v_return);
end $$;

create or replace function public.orders_complete_return(
  p_return_id uuid,
  p_refund_route text,
  p_credit_note_id uuid default null,
  p_refund_id uuid default null,
  p_stock_returned_by_credit_note boolean default false,
  p_note text default null,
  p_expected_version integer default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_return public.order_returns%rowtype;
  v_order public.orders%rowtype;
  v_lines jsonb;
  v_refunded bigint;
begin
  select * into v_return from public.order_returns where id = p_return_id for update;
  if v_return.id is null then
    raise exception 'ORDER_RETURN_NOT_FOUND: %', p_return_id;
  end if;
  select * into v_order from public.orders where id = v_return.order_id for update;
  if app.orders_actor(v_order, false) <> 'business' then
    raise exception 'FORBIDDEN: order.manage required' using errcode = '42501';
  end if;
  if p_expected_version is not null and v_return.version <> p_expected_version then
    raise exception 'CONFLICT: return % is at version %, not %', p_return_id, v_return.version, p_expected_version;
  end if;
  if v_return.status <> 'approved' then
    raise exception 'INVALID_STATE_TRANSITION: % -> completed', v_return.status;
  end if;
  if not app.orders_transition_allowed(v_order.status, 'returned') then
    raise exception 'INVALID_STATE_TRANSITION: % -> returned', v_order.status;
  end if;
  if p_refund_route is null or p_refund_route not in ('gateway', 'offline', 'none') then
    raise exception 'VALIDATION_FAILED: refund route is gateway, offline or none';
  end if;
  if not coalesce(p_stock_returned_by_credit_note, false) and v_order.stock_issued_by = 'order' then
    select jsonb_agg(jsonb_build_object('variantId', l.variant_id, 'quantityScaled', r ->> 'quantityScaled'))
      into v_lines
      from jsonb_array_elements(v_return.lines) r
      join public.order_lines l on l.id = (r ->> 'orderLineId')::uuid;
    perform public.inventory_return(v_order.organization_id, null, 'order_return', v_return.id, 'order', v_order.id,
      v_lines, p_correlation_id);
  end if;
  update public.order_returns set status = 'completed', refund_route = p_refund_route, credit_note_id = p_credit_note_id,
    refund_id = p_refund_id, completed_at = now(), updated_by = auth.uid()
  where id = p_return_id returning * into v_return;
  v_refunded := case when p_refund_route = 'offline'
    then least(v_order.refunded_minor + v_return.refund_minor, v_order.total_minor) else v_order.refunded_minor end;
  update public.orders set status = 'returned', returned_at = now(), refunded_minor = v_refunded,
    payment_status = case when p_refund_route <> 'offline' or v_return.refund_minor = 0 then payment_status
      when v_refunded >= total_minor then 'refunded' else 'partially_refunded' end,
    updated_by = auth.uid()
  where id = v_order.id returning * into v_order;
  perform app.orders_add_history(v_order, 'return', null, null, null, 'customer', 'business',
    jsonb_strip_nulls(jsonb_build_object('returnId', v_return.id, 'status', 'completed', 'refundRoute', p_refund_route,
      'creditNoteId', p_credit_note_id)));
  perform app.orders_record_status(v_order, 'delivered', p_note, 'business', '{}'::jsonb, p_correlation_id);
  return jsonb_build_object('order', app.orders_json(v_order.id), 'request', app.orders_return_json(v_return));
end $$;

-- -----------------------------------------------------------------------------
-- Settings: anyone signed in reads them (checkout shows slots and the return window); members with
-- organization.manage save them under optimistic concurrency (version 0 = first save).
-- -----------------------------------------------------------------------------
create or replace function public.orders_get_settings(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if app.orders_is_anonymous() then
    raise exception 'UNAUTHENTICATED: sign in to continue' using errcode = '28000';
  end if;
  return app.orders_settings_json(app.orders_settings(p_org));
end $$;

create or replace function public.orders_save_settings(p_org uuid, p_settings jsonb, p_expected_version integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := app.orders_require(p_org, 'organization.manage');
  v_current public.order_settings;
  v_row public.order_settings%rowtype;
  v_slots jsonb := coalesce(p_settings -> 'slots', '{}'::jsonb);
begin
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'VALIDATION_FAILED: settings must be an object';
  end if;
  if (v_slots ->> 'slotMinutes')::integer not in (15, 30, 45, 60, 90, 120, 180, 240)
     or (v_slots ->> 'leadMinutes')::integer not between 0 and 10080
     or (v_slots ->> 'daysAhead')::integer not between 1 and 30
     or coalesce((v_slots ->> 'capacity')::integer, 1) not between 1 and 1000
     or jsonb_typeof(v_slots -> 'weekly') <> 'object' then
    raise exception 'ORDER_SETTINGS_INVALID: slots';
  end if;
  v_current := app.orders_settings(p_org);
  if v_current.version <> coalesce(p_expected_version, -1) then
    raise exception 'CONFLICT: order settings are at version %, not %', v_current.version, p_expected_version;
  end if;
  insert into public.order_settings (organization_id, return_window_days, default_delivery_method, require_delivery_proof,
    delivery_otp, otp_ttl_minutes, delivery_radius_km, auto_cancel_unpaid_minutes, slots, created_by, updated_by)
  values (p_org, (p_settings ->> 'returnWindowDays')::integer, p_settings ->> 'defaultDeliveryMethod',
    (p_settings ->> 'requireDeliveryProof')::boolean, (p_settings ->> 'deliveryOtp')::boolean,
    (p_settings ->> 'otpTtlMinutes')::integer, (p_settings ->> 'deliveryRadiusKm')::integer,
    (p_settings ->> 'autoCancelUnpaidMinutes')::integer, v_slots, v_user, v_user)
  on conflict (organization_id) do update set
    return_window_days = excluded.return_window_days, default_delivery_method = excluded.default_delivery_method,
    require_delivery_proof = excluded.require_delivery_proof, delivery_otp = excluded.delivery_otp,
    otp_ttl_minutes = excluded.otp_ttl_minutes, delivery_radius_km = excluded.delivery_radius_km,
    auto_cancel_unpaid_minutes = excluded.auto_cancel_unpaid_minutes, slots = excluded.slots, updated_by = v_user
  returning * into v_row;
  return app.orders_settings_json(v_row);
end $$;

-- -----------------------------------------------------------------------------
-- Checkout reads for signed-in customers: the storefront's ordering settings, and the catalog facts
-- of published, active variants only (never cost prices, never unpublished products).
-- -----------------------------------------------------------------------------
create or replace function public.orders_storefront(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.orders_require_user();
  return app.orders_storefront_json(p_org);
end $$;

create or replace function public.orders_storefront_items(p_org uuid, p_variant_ids uuid[]) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.orders_require_user();
  if p_variant_ids is null or cardinality(p_variant_ids) = 0 or cardinality(p_variant_ids) > 200 then
    raise exception 'VALIDATION_FAILED: give between 1 and 200 variant ids';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'snapshot', app.catalog_snapshot_json(v.id) - 'costMinor',
        'available', true,
        'tracked', v.track_inventory and p.type = 'product') order by v.id)
    from public.product_variants v
    join public.products p on p.id = v.product_id and p.organization_id = v.organization_id
    where v.id = any (p_variant_ids) and v.organization_id = p_org and v.is_active
      and p.status = 'active' and p.is_published and p.deleted_at is null), '[]'::jsonb);
end $$;

-- Worker: which order an invoice was raised for (sales stores source_type/source_id). Guarded so
-- this module never depends on the sales tables being present.
create or replace function public.orders_invoice_order(p_invoice_id uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_order uuid;
begin
  perform app.orders_require_worker();
  if to_regclass('public.invoices') is null or not exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'invoices' and column_name in ('source_type', 'source_id')
       group by table_name having count(*) = 2) then
    return null;
  end if;
  execute 'select source_id from public.invoices where id = $1 and source_type = ''order''' into v_order using p_invoice_id;
  if v_order is null or not exists (select 1 from public.orders where id = v_order) then
    return null;
  end if;
  return v_order;
end $$;

-- -----------------------------------------------------------------------------
-- Reads. Security invoker: RLS decides what the caller sees (members by order.view and branch,
-- customers their own orders and the timeline entries meant for them).
-- -----------------------------------------------------------------------------
create or replace function public.orders_get(p_order_id uuid) returns jsonb
language sql stable security invoker set search_path = public as $$
  select app.orders_json(o.id) from public.orders o where o.id = p_order_id
$$;

-- p_filter: {statuses?, paymentStatuses?, method?, branchIds?, customerId?, placedFrom?, placedTo?, search?};
-- keyset on (placed_at desc, id desc) with p_cursor {at, id}. Returns {items, nextCursor}.
create or replace function public.orders_list(p_org uuid, p_filter jsonb default '{}', p_limit integer default 25,
  p_cursor jsonb default null) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_rows jsonb;
  v_last jsonb;
  v_count integer;
begin
  select coalesce(jsonb_agg(jsonb_build_object('order', app.orders_json(x.id), 'at', app.orders_iso(x.placed_at), 'id', x.id)
           order by x.placed_at desc, x.id desc), '[]'::jsonb)
    into v_rows
    from (select o.id, o.placed_at from public.orders o
           where o.organization_id = p_org
             and (p_filter -> 'statuses' is null or o.status in (select jsonb_array_elements_text(p_filter -> 'statuses')))
             and (p_filter -> 'paymentStatuses' is null or o.payment_status in (select jsonb_array_elements_text(p_filter -> 'paymentStatuses')))
             and (p_filter ->> 'method' is null or o.fulfilment_method = p_filter ->> 'method')
             and (p_filter -> 'branchIds' is null or o.branch_id is null
                  or o.branch_id in (select jsonb_array_elements_text(p_filter -> 'branchIds')::uuid))
             and (p_filter ->> 'customerId' is null or o.customer_id = (p_filter ->> 'customerId')::uuid)
             and (p_filter ->> 'placedFrom' is null or o.placed_at >= (p_filter ->> 'placedFrom')::timestamptz)
             and (p_filter ->> 'placedTo' is null or o.placed_at <= (p_filter ->> 'placedTo')::timestamptz)
             and (p_filter ->> 'search' is null or o.number ilike '%' || (p_filter ->> 'search') || '%')
             and (p_cursor is null or (o.placed_at, o.id) < ((p_cursor ->> 'at')::timestamptz, (p_cursor ->> 'id')::uuid))
           order by o.placed_at desc, o.id desc
           limit v_limit + 1) x;
  v_count := jsonb_array_length(v_rows);
  if v_count > v_limit then
    v_rows := v_rows - v_limit;
    v_last := v_rows -> (v_limit - 1);
  end if;
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(r -> 'order') from jsonb_array_elements(v_rows) r), '[]'::jsonb),
    'nextCursor', case when v_last is null then null else jsonb_build_object('at', v_last ->> 'at', 'id', v_last ->> 'id') end);
end $$;

-- The signed-in customer's orders across businesses, with the business's public name and slug.
create or replace function public.orders_list_mine(p_filter jsonb default '{}', p_limit integer default 25,
  p_cursor jsonb default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_user uuid := app.orders_require_user();
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_rows jsonb;
  v_last jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('order', app.orders_json(x.id), 'businessName', x.display_name,
           'businessSlug', x.slug, 'at', app.orders_iso(x.placed_at), 'id', x.id) order by x.placed_at desc, x.id desc), '[]'::jsonb)
    into v_rows
    from (select o.id, o.placed_at, g.display_name, g.slug::text as slug
            from public.orders o join public.organizations g on g.id = o.organization_id
           where o.user_id = v_user
             and (p_filter ->> 'organizationId' is null or o.organization_id = (p_filter ->> 'organizationId')::uuid)
             and (p_filter -> 'statuses' is null or o.status in (select jsonb_array_elements_text(p_filter -> 'statuses')))
             and (p_cursor is null or (o.placed_at, o.id) < ((p_cursor ->> 'at')::timestamptz, (p_cursor ->> 'id')::uuid))
           order by o.placed_at desc, o.id desc
           limit v_limit + 1) x;
  if jsonb_array_length(v_rows) > v_limit then
    v_rows := v_rows - v_limit;
    v_last := v_rows -> (v_limit - 1);
  end if;
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(r - 'at' - 'id') from jsonb_array_elements(v_rows) r), '[]'::jsonb),
    'nextCursor', case when v_last is null then null else jsonb_build_object('at', v_last ->> 'at', 'id', v_last ->> 'id') end);
end $$;

-- The timeline the caller may see, oldest first.
create or replace function public.orders_history(p_order_id uuid) returns jsonb
language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_agg(app.orders_history_json(h) order by h.occurred_at, h.id), '[]'::jsonb)
  from public.order_status_history h where h.order_id = p_order_id
$$;

create or replace function public.orders_get_return(p_return_id uuid) returns jsonb
language sql stable security invoker set search_path = public as $$
  select app.orders_return_json(r) from public.order_returns r where r.id = p_return_id
$$;

-- Returns of an organization (p_org) or of one order (p_order_id), newest first; keyset on
-- (requested_at desc, id desc).
create or replace function public.orders_list_returns(p_org uuid default null, p_order_id uuid default null,
  p_statuses text[] default null, p_limit integer default 25, p_cursor jsonb default null) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_rows jsonb;
  v_last jsonb;
begin
  if p_org is null and p_order_id is null then
    raise exception 'VALIDATION_FAILED: an organization or an order is required';
  end if;
  select coalesce(jsonb_agg(app.orders_return_json(r) order by r.requested_at desc, r.id desc), '[]'::jsonb)
    into v_rows
    from (select * from public.order_returns x
           where (p_org is null or x.organization_id = p_org)
             and (p_order_id is null or x.order_id = p_order_id)
             and (p_statuses is null or x.status = any (p_statuses))
             and (p_cursor is null or (x.requested_at, x.id) < ((p_cursor ->> 'at')::timestamptz, (p_cursor ->> 'id')::uuid))
           order by x.requested_at desc, x.id desc
           limit v_limit + 1) r;
  if jsonb_array_length(v_rows) > v_limit then
    v_rows := v_rows - v_limit;
    v_last := v_rows -> (v_limit - 1);
  end if;
  return jsonb_build_object('items', v_rows,
    'nextCursor', case when v_last is null then null else jsonb_build_object('at', v_last ->> 'requestedAt', 'id', v_last ->> 'id') end);
end $$;

-- -----------------------------------------------------------------------------
-- Grants. Supabase's default privileges grant EXECUTE on every new public function to anon and
-- authenticated, so each function is revoked from all three and granted back by name.
-- -----------------------------------------------------------------------------
revoke all on function
  public.orders_place(jsonb, text),
  public.orders_transition(uuid, text, text, jsonb, integer, text),
  public.orders_capture_proof(uuid, text, uuid, text, integer, text),
  public.orders_issue_delivery_otp(uuid, text, timestamptz, integer, text),
  public.orders_add_note(uuid, text, text, text, jsonb),
  public.orders_record_payment(uuid, uuid, bigint, text),
  public.orders_record_refund(uuid, uuid, bigint, text),
  public.orders_link_invoice(uuid, uuid, boolean, text),
  public.orders_merge_customers(uuid, uuid, uuid[]),
  public.orders_slot_usage(uuid, date, date),
  public.orders_list_stale_unpaid(timestamptz, integer),
  public.orders_request_return(uuid, uuid, text, jsonb, text),
  public.orders_decide_return(uuid, text, text, integer, text),
  public.orders_complete_return(uuid, text, uuid, uuid, boolean, text, integer, text),
  public.orders_get_settings(uuid),
  public.orders_save_settings(uuid, jsonb, integer),
  public.orders_storefront(uuid),
  public.orders_storefront_items(uuid, uuid[]),
  public.orders_invoice_order(uuid),
  public.orders_get(uuid),
  public.orders_list(uuid, jsonb, integer, jsonb),
  public.orders_list_mine(jsonb, integer, jsonb),
  public.orders_history(uuid),
  public.orders_get_return(uuid),
  public.orders_list_returns(uuid, uuid, text[], integer, jsonb)
from public, anon, authenticated;

-- Customers and members (each function checks who the caller is inside).
grant execute on function
  public.orders_place(jsonb, text),
  public.orders_transition(uuid, text, text, jsonb, integer, text),
  public.orders_capture_proof(uuid, text, uuid, text, integer, text),
  public.orders_add_note(uuid, text, text, text, jsonb),
  public.orders_link_invoice(uuid, uuid, boolean, text),
  public.orders_slot_usage(uuid, date, date),
  public.orders_request_return(uuid, uuid, text, jsonb, text),
  public.orders_decide_return(uuid, text, text, integer, text),
  public.orders_complete_return(uuid, text, uuid, uuid, boolean, text, integer, text),
  public.orders_get_settings(uuid),
  public.orders_save_settings(uuid, jsonb, integer),
  public.orders_storefront(uuid),
  public.orders_storefront_items(uuid, uuid[]),
  public.orders_get(uuid),
  public.orders_list(uuid, jsonb, integer, jsonb),
  public.orders_list_mine(jsonb, integer, jsonb),
  public.orders_history(uuid),
  public.orders_get_return(uuid),
  public.orders_list_returns(uuid, uuid, text[], integer, jsonb)
to authenticated, service_role;

-- Server only: the event worker, jobs and the application server (delivery OTP issuance).
grant execute on function
  public.orders_issue_delivery_otp(uuid, text, timestamptz, integer, text),
  public.orders_record_payment(uuid, uuid, bigint, text),
  public.orders_record_refund(uuid, uuid, bigint, text),
  public.orders_merge_customers(uuid, uuid, uuid[]),
  public.orders_list_stale_unpaid(timestamptz, integer),
  public.orders_invoice_order(uuid)
to service_role;

-- Helpers that write, read across tenants or bypass RLS run only inside the functions above. The
-- RLS helpers stay executable by authenticated (policies call them); the JSON builders are invoker
-- rights and see only what the caller's RLS lets through.
revoke all on function
  app.orders_require(uuid, text),
  app.orders_actor(public.orders, boolean),
  app.orders_add_history(public.orders, text, text, text, text, text, text, jsonb),
  app.orders_status_payload(public.orders, text, text),
  app.orders_record_status(public.orders, text, text, text, jsonb, text),
  app.orders_apply_stock(public.orders, text, text),
  app.orders_settings(uuid),
  app.orders_storefront_json(uuid),
  app.orders_take_slot(uuid, public.order_settings, jsonb, text),
  app.orders_customer_for_user(uuid, uuid, text, text),
  app.orders_visible(uuid, uuid, uuid),
  app.orders_member_visible(uuid),
  app.orders_owned(uuid)
from public, anon, authenticated;
grant execute on function
  app.orders_visible(uuid, uuid, uuid),
  app.orders_member_visible(uuid),
  app.orders_owned(uuid)
to authenticated, service_role;
revoke all on function
  app.orders_json(uuid),
  app.orders_fulfilment_json(uuid),
  app.orders_history_json(public.order_status_history),
  app.orders_return_json(public.order_returns),
  app.orders_settings_json(public.order_settings)
from public, anon;
grant execute on function
  app.orders_json(uuid),
  app.orders_fulfilment_json(uuid),
  app.orders_history_json(public.order_status_history),
  app.orders_return_json(public.order_returns),
  app.orders_settings_json(public.order_settings)
to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Realtime: customers and the dashboard subscribe to order status changes (RLS still applies).
-- -----------------------------------------------------------------------------
do $$
begin
  if to_regclass('pg_catalog.pg_publication') is not null
     and exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'orders') then
    execute 'alter publication supabase_realtime add table public.orders';
  end if;
end $$;
