-- =============================================================================
-- inventory: stock per location (branch) with an immutable, signed movements ledger; FIFO cost
-- layers or a weighted-average pool (organization setting); batches with expiry (FEFO) and their
-- stock per location; serial numbers; reservations for orders; two-step transfers between
-- branches; low-stock alerts deduplicated until the position is replenished.
--
-- Every write is a SQL function (ADR-0005). Functions row-lock the stock positions they touch
-- (`select ... for update` on stock_levels), so two sessions issuing the last unit serialise and
-- the second sees the first's result. Sales, purchasing and orders call these functions from
-- inside their own SQL functions for atomicity (ADR-0064): inventory_issue, inventory_receive,
-- inventory_return, inventory_reserve, inventory_release. See docs/modules/inventory.md.
-- Convention: functions raise 'CODE: message'; the TypeScript adapters map CODE to domain errors.
-- Quantities are scaled integers (x 1000) in the product unit; money is integer minor units.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.inventory_settings (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  valuation_method text not null default 'weighted_average' check (valuation_method in ('fifo', 'weighted_average')),
  -- true by default: new variants track stock, and a shop must be able to bill before counting (ADR-0063)
  allow_negative_stock boolean not null default true,
  expiry_alert_days integer not null default 30 check (expiry_alert_days between 1 and 365),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.inventory_settings is 'Valuation method and negative-stock policy per organization; no row means the defaults.';
select app.add_standard_triggers('public.inventory_settings');

create table public.stock_levels (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.branches (id),
  variant_id uuid not null references public.product_variants (id),
  product_id uuid not null,
  unit text not null,
  on_hand_scaled bigint not null default 0,
  reserved_scaled bigint not null default 0 check (reserved_scaled >= 0),
  -- dispatched to this location by transfers and not yet received
  incoming_scaled bigint not null default 0 check (incoming_scaled >= 0),
  available_scaled bigint generated always as (on_hand_scaled - reserved_scaled) stored,
  -- value of the positive stock on hand (FIFO: the open layers; weighted average: the pool)
  value_minor bigint not null default 0 check (value_minor >= 0),
  avg_cost_minor bigint not null default 0 check (avg_cost_minor >= 0),
  last_unit_cost_minor bigint check (last_unit_cost_minor is null or last_unit_cost_minor >= 0),
  currency char(3) not null default 'INR',
  -- location override of product_variants.reorder_level_scaled
  reorder_level_scaled bigint check (reorder_level_scaled is null or reorder_level_scaled >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (variant_id, location_id),
  constraint stock_levels_product_same_org_fkey foreign key (organization_id, product_id)
    references public.products (organization_id, id),
  constraint stock_levels_value_only_when_positive check (on_hand_scaled > 0 or value_minor = 0)
);
comment on table public.stock_levels is 'One row per variant and location: on hand, reserved, incoming and the cost of the stock.';
create index stock_levels_organization_id_location_id_idx on public.stock_levels (organization_id, location_id);
create index stock_levels_product_id_idx on public.stock_levels (product_id);
select app.add_standard_triggers('public.stock_levels');

create table public.batches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  variant_id uuid not null references public.product_variants (id),
  batch_number text not null check (length(batch_number) between 1 and 64),
  expiry_date date,
  manufactured_date date,
  cost_minor bigint check (cost_minor is null or cost_minor >= 0),
  currency char(3) not null default 'INR',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint batches_organization_id_variant_id_batch_number_key unique (organization_id, variant_id, batch_number),
  constraint batches_organization_id_id_key unique (organization_id, id),
  constraint batches_dates_valid check (manufactured_date is null or expiry_date is null or manufactured_date <= expiry_date)
);
create index batches_variant_id_idx on public.batches (variant_id);
-- explain: the expiring-soon report scans batches of one organization by expiry date
create index batches_organization_id_expiry_date_idx on public.batches (organization_id, expiry_date) where expiry_date is not null;
select app.add_standard_triggers('public.batches');

create table public.batch_stock (
  batch_id uuid not null,
  location_id uuid not null references public.branches (id),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- a batch never goes negative: negative stock lives in the unbatched part of the position
  quantity_scaled bigint not null default 0 check (quantity_scaled >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (batch_id, location_id),
  constraint batch_stock_batch_same_org_fkey foreign key (organization_id, batch_id)
    references public.batches (organization_id, id) on delete cascade
);
create index batch_stock_organization_id_location_id_idx on public.batch_stock (organization_id, location_id);
select app.add_standard_triggers('public.batch_stock');

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  -- creation order inside one transaction (occurred_at is the transaction time)
  seq bigint generated always as identity,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.branches (id),
  variant_id uuid not null references public.product_variants (id),
  product_id uuid not null,
  type text not null check (type in ('opening', 'purchase', 'sale', 'adjustment', 'damage', 'transfer_out', 'transfer_in', 'return', 'prize')),
  quantity_scaled bigint not null check (quantity_scaled <> 0),
  unit text not null,
  unit_cost_minor bigint not null default 0 check (unit_cost_minor >= 0),
  total_cost_minor bigint not null default 0 check (total_cost_minor >= 0),
  currency char(3) not null default 'INR',
  reason text check (reason is null or length(reason) <= 500),
  reference_type text check (reference_type is null or reference_type in ('invoice', 'order', 'prize', 'goods_receipt', 'opening',
    'credit_note', 'invoice_void', 'order_return', 'adjustment', 'transfer', 'transfer_receipt', 'transfer_cancel')),
  reference_id uuid,
  related_type text check (related_type is null or related_type in ('invoice', 'order', 'prize', 'transfer')),
  related_id uuid,
  batch_id uuid,
  serial_numbers text[] not null default '{}',
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint stock_movements_product_same_org_fkey foreign key (organization_id, product_id)
    references public.products (organization_id, id),
  constraint stock_movements_batch_same_org_fkey foreign key (organization_id, batch_id)
    references public.batches (organization_id, id),
  constraint stock_movements_sign_matches_type check (
    (type in ('sale', 'prize', 'transfer_out', 'damage') and quantity_scaled < 0)
    or (type in ('opening', 'purchase', 'transfer_in', 'return') and quantity_scaled > 0)
    or type = 'adjustment'),
  constraint stock_movements_reference_complete check ((reference_type is null) = (reference_id is null)),
  constraint stock_movements_related_complete check ((related_type is null) = (related_id is null)),
  constraint stock_movements_reason_for_adjustments check (type not in ('adjustment', 'damage') or reason is not null)
);
comment on table public.stock_movements is 'The stock ledger: every change of on-hand stock, signed, with its cost and reason. Never updated or deleted.';
-- explain: idempotency by reference: one movement per (reference, variant, type, batch)
create unique index stock_movements_reference_idx on public.stock_movements
  (organization_id, reference_type, reference_id, variant_id, type, batch_id) nulls not distinct where reference_id is not null;
-- explain: the ledger pages by (occurred_at desc, id desc) per organization, variant or location
create index stock_movements_organization_id_occurred_idx on public.stock_movements (organization_id, occurred_at desc, id desc);
create index stock_movements_variant_id_location_id_occurred_idx on public.stock_movements (variant_id, location_id, occurred_at desc);
create index stock_movements_location_id_occurred_idx on public.stock_movements (location_id, occurred_at desc);
-- explain: returns find the issue they reverse and earlier returns against it
create index stock_movements_related_idx on public.stock_movements (organization_id, related_type, related_id) where related_id is not null;
create index stock_movements_batch_id_idx on public.stock_movements (batch_id) where batch_id is not null;
select app.add_standard_triggers('public.stock_movements');

create table public.cost_layers (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.branches (id),
  variant_id uuid not null references public.product_variants (id),
  received_at timestamptz not null,
  quantity_received_scaled bigint not null check (quantity_received_scaled > 0),
  quantity_remaining_scaled bigint not null check (quantity_remaining_scaled >= 0),
  unit_cost_minor bigint not null check (unit_cost_minor >= 0),
  value_remaining_minor bigint not null check (value_remaining_minor >= 0),
  currency char(3) not null default 'INR',
  movement_id uuid references public.stock_movements (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint cost_layers_remaining_within_received check (quantity_remaining_scaled <= quantity_received_scaled),
  constraint cost_layers_empty_has_no_value check (quantity_remaining_scaled > 0 or value_remaining_minor = 0)
);
comment on table public.cost_layers is 'FIFO: one layer per receipt; issues consume the oldest open layers. Unused under weighted average.';
-- explain: FIFO issues read the open layers of one position oldest first
create index cost_layers_open_idx on public.cost_layers (variant_id, location_id, received_at, seq) where quantity_remaining_scaled > 0;
create index cost_layers_organization_id_location_id_idx on public.cost_layers (organization_id, location_id);
select app.add_standard_triggers('public.cost_layers');

create table public.serial_numbers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  variant_id uuid not null references public.product_variants (id),
  serial text not null check (length(serial) between 1 and 100),
  status text not null default 'in_stock' check (status in ('in_stock', 'sold', 'returned', 'transferred', 'written_off')),
  location_id uuid references public.branches (id),
  batch_id uuid,
  movement_id uuid references public.stock_movements (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint serial_numbers_organization_id_serial_key unique (organization_id, serial),
  constraint serial_numbers_location_matches_status check ((status in ('in_stock', 'returned')) = (location_id is not null))
);
create index serial_numbers_variant_id_status_idx on public.serial_numbers (variant_id, status);
create index serial_numbers_location_id_idx on public.serial_numbers (location_id) where location_id is not null;
select app.add_standard_triggers('public.serial_numbers');

create table public.stock_transfers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  number text not null,
  from_location_id uuid not null references public.branches (id),
  to_location_id uuid not null references public.branches (id),
  status text not null default 'draft' check (status in ('draft', 'dispatched', 'received', 'cancelled')),
  notes text check (notes is null or length(notes) <= 1000),
  currency char(3) not null default 'INR',
  dispatched_at timestamptz,
  dispatched_by uuid,
  received_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text check (cancel_reason is null or length(cancel_reason) <= 500),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint stock_transfers_organization_id_number_key unique (organization_id, number),
  constraint stock_transfers_organization_id_id_key unique (organization_id, id),
  constraint stock_transfers_locations_differ check (from_location_id <> to_location_id),
  constraint stock_transfers_status_stamps check (
    (status = 'draft' and dispatched_at is null and received_at is null and cancelled_at is null)
    or (status = 'dispatched' and dispatched_at is not null and received_at is null and cancelled_at is null)
    or (status = 'received' and dispatched_at is not null and received_at is not null and cancelled_at is null)
    or (status = 'cancelled' and cancelled_at is not null and received_at is null))
);
-- explain: lists page by (created_at desc, id desc); location filters match either end
create index stock_transfers_organization_id_created_idx on public.stock_transfers (organization_id, created_at desc, id desc);
create index stock_transfers_from_location_id_idx on public.stock_transfers (from_location_id, status);
create index stock_transfers_to_location_id_idx on public.stock_transfers (to_location_id, status);
select app.add_standard_triggers('public.stock_transfers');

create table public.stock_transfer_lines (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  line_no integer not null check (line_no > 0),
  variant_id uuid not null references public.product_variants (id),
  product_id uuid not null,
  unit text not null,
  quantity_scaled bigint not null check (quantity_scaled > 0),
  received_scaled bigint not null default 0 check (received_scaled >= 0),
  -- a line moves one batch, or unbatched stock when null
  batch_id uuid,
  serial_numbers text[] not null default '{}',
  received_serials text[] not null default '{}',
  unit_cost_minor bigint check (unit_cost_minor is null or unit_cost_minor >= 0),
  value_minor bigint not null default 0 check (value_minor >= 0),
  value_received_minor bigint not null default 0 check (value_received_minor >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint stock_transfer_lines_transfer_same_org_fkey foreign key (organization_id, transfer_id)
    references public.stock_transfers (organization_id, id) on delete cascade,
  constraint stock_transfer_lines_product_same_org_fkey foreign key (organization_id, product_id)
    references public.products (organization_id, id),
  constraint stock_transfer_lines_batch_same_org_fkey foreign key (organization_id, batch_id)
    references public.batches (organization_id, id),
  constraint stock_transfer_lines_transfer_id_line_no_key unique (transfer_id, line_no),
  constraint stock_transfer_lines_received_within check (received_scaled <= quantity_scaled and value_received_minor <= value_minor)
);
create unique index stock_transfer_lines_variant_batch_idx on public.stock_transfer_lines (transfer_id, variant_id, batch_id) nulls not distinct;
create index stock_transfer_lines_organization_id_idx on public.stock_transfer_lines (organization_id);
select app.add_standard_triggers('public.stock_transfer_lines');

create table public.stock_reservations (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.branches (id),
  variant_id uuid not null references public.product_variants (id),
  product_id uuid not null,
  unit text not null,
  reference_type text not null check (reference_type in ('order', 'sales_order')),
  reference_id uuid not null,
  quantity_scaled bigint not null check (quantity_scaled > 0),
  -- pending: staged when the order was placed; active: held; released / consumed: done
  status text not null default 'active' check (status in ('pending', 'active', 'released', 'consumed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint stock_reservations_product_same_org_fkey foreign key (organization_id, product_id)
    references public.products (organization_id, id),
  constraint stock_reservations_reference_variant_location_key unique (organization_id, reference_type, reference_id, variant_id, location_id)
);
create index stock_reservations_variant_id_location_id_idx on public.stock_reservations (variant_id, location_id) where status = 'active';
select app.add_standard_triggers('public.stock_reservations');

create table public.low_stock_alerts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  variant_id uuid not null references public.product_variants (id),
  product_id uuid not null,
  location_id uuid not null references public.branches (id),
  unit text not null,
  on_hand_scaled bigint not null,
  reorder_level_scaled bigint not null check (reorder_level_scaled >= 0),
  alerted_at timestamptz not null default now(),
  cleared_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint low_stock_alerts_product_same_org_fkey foreign key (organization_id, product_id)
    references public.products (organization_id, id),
  constraint low_stock_alerts_cleared_after check (cleared_at is null or cleared_at >= alerted_at)
);
-- explain: the StockLow dedupe: at most one open alert per position
create unique index low_stock_alerts_open_idx on public.low_stock_alerts (variant_id, location_id) where cleared_at is null;
create index low_stock_alerts_organization_id_idx on public.low_stock_alerts (organization_id, alerted_at) where cleared_at is null;
select app.add_standard_triggers('public.low_stock_alerts');

-- -----------------------------------------------------------------------------
-- Database guards (they hold even for writes that bypass the functions)
-- -----------------------------------------------------------------------------
-- Non-negative stock where configured: a position may not drop below zero (or further below it)
-- while the organization disallows negative stock.
create or replace function app.inventory_guard_negative() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.on_hand_scaled < 0
     and not coalesce((select allow_negative_stock from public.inventory_settings where organization_id = new.organization_id), true) then
    if tg_op = 'INSERT' then
      raise exception 'INSUFFICIENT_STOCK: on hand of variant % at location % cannot be negative', new.variant_id, new.location_id using errcode = '23514';
    elsif new.on_hand_scaled < old.on_hand_scaled then
      raise exception 'INSUFFICIENT_STOCK: on hand of variant % at location % cannot go below zero', new.variant_id, new.location_id using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger stock_levels_guard_negative before insert or update on public.stock_levels
  for each row execute function app.inventory_guard_negative();

-- The ledger is append-only; rows go away only with their organization.
create or replace function app.inventory_ledger_immutable() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.organizations where id = old.organization_id) then
    return old;
  end if;
  raise exception 'INVENTORY_LEDGER_IMMUTABLE: stock movements are never changed or deleted' using errcode = '42501';
end $$;
create trigger stock_movements_immutable before update or delete on public.stock_movements
  for each row execute function app.inventory_ledger_immutable();

-- Transfer status follows the state machine (TRANSFER_TRANSITIONS in domain/transfer-state.ts).
create or replace function app.inventory_guard_transfer() returns trigger
language plpgsql as $$
begin
  if new.status is distinct from old.status and not (
       (old.status = 'draft' and new.status in ('dispatched', 'cancelled'))
       or (old.status = 'dispatched' and new.status in ('received', 'cancelled'))) then
    raise exception 'INVALID_STATE_TRANSITION: a transfer cannot go from % to %', old.status, new.status;
  end if;
  if (new.organization_id, new.from_location_id, new.to_location_id, new.number)
     is distinct from (old.organization_id, old.from_location_id, old.to_location_id, old.number) then
    raise exception 'FORBIDDEN: a transfer keeps its organization, locations and number' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger stock_transfers_guard_status before update on public.stock_transfers
  for each row execute function app.inventory_guard_transfer();

-- -----------------------------------------------------------------------------
-- Row Level Security: reads for inventory.view, scoped to the member's branches. No write
-- policies: every write goes through the functions below.
-- -----------------------------------------------------------------------------
alter table public.inventory_settings enable row level security;
alter table public.stock_levels enable row level security;
alter table public.batches enable row level security;
alter table public.batch_stock enable row level security;
alter table public.stock_movements enable row level security;
alter table public.cost_layers enable row level security;
alter table public.serial_numbers enable row level security;
alter table public.stock_transfers enable row level security;
alter table public.stock_transfer_lines enable row level security;
alter table public.stock_reservations enable row level security;
alter table public.low_stock_alerts enable row level security;

create policy inventory_settings_select_members on public.inventory_settings for select to authenticated
  using (app.is_member(organization_id));
create policy stock_levels_select_viewers on public.stock_levels for select to authenticated
  using (app.has_permission(organization_id, 'inventory.view') and app.has_branch_access(organization_id, location_id));
create policy batches_select_viewers on public.batches for select to authenticated
  using (app.has_permission(organization_id, 'inventory.view'));
create policy batch_stock_select_viewers on public.batch_stock for select to authenticated
  using (app.has_permission(organization_id, 'inventory.view') and app.has_branch_access(organization_id, location_id));
create policy stock_movements_select_viewers on public.stock_movements for select to authenticated
  using (app.has_permission(organization_id, 'inventory.view') and app.has_branch_access(organization_id, location_id));
create policy cost_layers_select_viewers on public.cost_layers for select to authenticated
  using (app.has_permission(organization_id, 'inventory.view') and app.has_branch_access(organization_id, location_id));
create policy serial_numbers_select_viewers on public.serial_numbers for select to authenticated
  using (app.has_permission(organization_id, 'inventory.view') and app.has_branch_access(organization_id, location_id));
create policy stock_transfers_select_viewers on public.stock_transfers for select to authenticated
  using (app.has_permission(organization_id, 'inventory.view')
    and (app.has_branch_access(organization_id, from_location_id) or app.has_branch_access(organization_id, to_location_id)));
create policy stock_transfer_lines_select_viewers on public.stock_transfer_lines for select to authenticated
  using (app.has_permission(organization_id, 'inventory.view')
    and exists (select 1 from public.stock_transfers t where t.id = transfer_id and t.organization_id = stock_transfer_lines.organization_id));
create policy stock_reservations_select_viewers on public.stock_reservations for select to authenticated
  using (app.has_permission(organization_id, 'inventory.view') and app.has_branch_access(organization_id, location_id));
create policy low_stock_alerts_select_viewers on public.low_stock_alerts for select to authenticated
  using (app.has_permission(organization_id, 'inventory.view') and app.has_branch_access(organization_id, location_id));

-- Table privileges. Nothing here is public (storefronts ask inventory_public_availability), so anon
-- holds none; members hold select only, the one operation their policies govern. Supabase's default
-- privileges would otherwise hand anon and authenticated every privilege on every table and sequence,
-- leaving RLS as the only barrier. The identity columns' sequences need no grant: inserts into an
-- identity column do not check sequence privileges, and only the definer functions insert.
revoke all on public.inventory_settings, public.stock_levels, public.batches, public.batch_stock, public.stock_movements,
  public.cost_layers, public.serial_numbers, public.stock_transfers, public.stock_transfer_lines,
  public.stock_reservations, public.low_stock_alerts
from anon, authenticated;
grant select on public.inventory_settings, public.stock_levels, public.batches, public.batch_stock, public.stock_movements,
  public.cost_layers, public.serial_numbers, public.stock_transfers, public.stock_transfer_lines,
  public.stock_reservations, public.low_stock_alerts
to authenticated;
do $$
declare v_seq text;
begin
  foreach v_seq in array array[
    pg_get_serial_sequence('public.stock_movements', 'seq'),
    pg_get_serial_sequence('public.cost_layers', 'seq'),
    pg_get_serial_sequence('public.stock_reservations', 'seq')]
  loop
    execute format('revoke all on sequence %s from anon, authenticated', v_seq);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- Helpers (app schema, executed only by the functions below)
-- -----------------------------------------------------------------------------
-- The variant facts every operation needs (the TypeScript `VariantFacts`).
create type app.inventory_item as (
  variant_id uuid,
  product_id uuid,
  unit text,
  tracked boolean,
  reorder_level_scaled bigint,
  cost_minor bigint
);

-- HALF_UP integer division, the formulas of domain/scaled.ts (valueOf, shareOf, unitCostOf).
create or replace function app.inventory_round_div(p_numerator numeric, p_denominator numeric) returns bigint
language sql immutable as $$
  select (sign(p_numerator) * div(abs(p_numerator) * 2 + p_denominator, p_denominator * 2))::bigint
$$;

create or replace function app.inventory_value_of(p_unit_cost bigint, p_quantity bigint) returns bigint
language sql immutable as $$ select app.inventory_round_div(p_unit_cost::numeric * p_quantity, 1000) $$;

create or replace function app.inventory_share(p_value bigint, p_part bigint, p_whole bigint) returns bigint
language sql immutable as $$
  select case when p_whole <= 0 or p_part <= 0 then 0::bigint
              when p_part >= p_whole then p_value
              else app.inventory_round_div(p_value::numeric * p_part, p_whole) end
$$;

create or replace function app.inventory_unit_cost(p_total bigint, p_quantity bigint) returns bigint
language sql immutable as $$
  select case when p_quantity <= 0 then 0::bigint else app.inventory_round_div(p_total::numeric * 1000, p_quantity) end
$$;

create or replace function app.inventory_iso(p_at timestamptz) returns text
language sql immutable as $$ select to_char(p_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') $$;

create or replace function app.inventory_money(p_minor bigint, p_currency text) returns jsonb
language sql immutable as $$ select jsonb_build_object('amount', p_minor::text, 'currency', p_currency) $$;

create or replace function app.inventory_quantity_json(p_scaled bigint, p_unit text) returns jsonb
language sql immutable as $$ select jsonb_build_object('scaled', p_scaled::text, 'unit', p_unit) $$;

create or replace function app.inventory_today() returns date
language sql stable as $$ select (now() at time zone 'utc')::date $$;

-- True for anonymous callers: the anon JWT role, or the anon database role without any JWT.
create or replace function app.inventory_is_anonymous() returns boolean
language sql stable as $$
  select auth.uid() is null
    and (coalesce(auth.role(), '') = 'anon' or coalesce(current_setting('role', true), '') = 'anon')
$$;

-- Permission gate. Anonymous callers are refused; no JWT and no anon role is the service (the
-- event worker); members need one of the permissions. Returns the actor (null for the service).
create or replace function app.inventory_require(p_org uuid, p_permissions text[]) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_user uuid := auth.uid();
begin
  if app.inventory_is_anonymous() then
    raise exception 'UNAUTHENTICATED: sign in to continue' using errcode = '28000';
  end if;
  if p_org is null then
    raise exception 'VALIDATION_FAILED: organization is required';
  end if;
  if v_user is null then
    return null;
  end if;
  if not exists (select 1 from unnest(p_permissions) p where app.has_permission(p_org, p)) then
    raise exception 'FORBIDDEN: % required', array_to_string(p_permissions, ' or ') using errcode = '42501';
  end if;
  return v_user;
end $$;

-- Rows a reader may see: the service sees all, members need inventory.view and branch access.
create or replace function app.inventory_visible(p_org uuid, p_location uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is null
    or (app.has_permission(p_org, 'inventory.view') and app.has_branch_access(p_org, p_location))
$$;

-- The named, active branch of the organization (or its default branch); members need access to it.
create or replace function app.inventory_location(p_org uuid, p_location uuid, p_check_access boolean default true) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_location uuid;
begin
  select b.id into v_location from public.branches b
  where b.organization_id = p_org and b.is_active and b.deleted_at is null
    and (case when p_location is null then b.is_default else b.id = p_location end);
  if v_location is null then
    raise exception 'INVENTORY_LOCATION_NOT_FOUND: location % not found', coalesce(p_location::text, 'default');
  end if;
  if p_check_access and auth.uid() is not null and not app.has_branch_access(p_org, v_location) then
    raise exception 'FORBIDDEN: no access to location %', v_location using errcode = '42501';
  end if;
  return v_location;
end $$;

create or replace function app.inventory_method(p_org uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select valuation_method from public.inventory_settings where organization_id = p_org), 'weighted_average')
$$;

create or replace function app.inventory_allows_negative(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select allow_negative_stock from public.inventory_settings where organization_id = p_org), true)
$$;

create or replace function app.inventory_currency(p_org uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select currency::text from public.organizations where id = p_org), 'INR')
$$;

-- Serialises retries of one document: the second call waits, then sees the first's movements.
create or replace function app.inventory_lock_reference(p_org uuid, p_type text, p_id uuid) returns void
language sql as $$
  select pg_advisory_xact_lock(hashtextextended('inventory:' || p_org::text || ':' || p_type || ':' || p_id::text, 0))
$$;

-- A scaled quantity from JSON (number or digit string), within +-10^12.
create or replace function app.inventory_scaled(p_value text, p_field text, p_allow_zero boolean default false, p_signed boolean default false) returns bigint
language plpgsql immutable as $$
declare v numeric;
begin
  if p_value is null or p_value !~ '^-?[0-9]{1,16}$' then
    raise exception 'INVENTORY_INVALID_QUANTITY: % must be a whole number of thousandths', p_field;
  end if;
  v := p_value::numeric;
  if abs(v) > 1000000000000 or (v < 0 and not p_signed) or (v = 0 and not p_allow_zero) then
    raise exception 'INVENTORY_INVALID_QUANTITY: % is out of range (%)', p_field, p_value;
  end if;
  return v::bigint;
end $$;

-- A line's unit cost in the organization's currency, or null when it has none.
create or replace function app.inventory_cost(p_line jsonb, p_currency text) returns bigint
language plpgsql immutable as $$
declare v_text text := p_line ->> 'unitCostMinor';
begin
  if v_text is null then
    return null;
  end if;
  if v_text !~ '^[0-9]{1,16}$' or v_text::numeric > 9007199254740991 then
    raise exception 'VALIDATION_FAILED: unitCostMinor must be a non-negative whole number of minor units';
  end if;
  if p_line ->> 'currency' is not null and p_line ->> 'currency' <> p_currency then
    raise exception 'VALIDATION_FAILED: unit cost currency % is not the organization currency %', p_line ->> 'currency', p_currency;
  end if;
  return v_text::bigint;
end $$;

-- Serial numbers are optional; when given: trimmed, 1-100 characters, unique, one per whole unit.
create or replace function app.inventory_serials(p_value jsonb, p_quantity bigint) returns text[]
language plpgsql immutable as $$
declare v text[];
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    return '{}';
  end if;
  if jsonb_typeof(p_value) <> 'array' then
    raise exception 'VALIDATION_FAILED: serialNumbers must be an array';
  end if;
  select coalesce(array_agg(btrim(e) order by o), '{}') into v from jsonb_array_elements_text(p_value) with ordinality t(e, o);
  if cardinality(v) = 0 then
    return '{}';
  end if;
  if exists (select 1 from unnest(v) s where length(s) = 0 or length(s) > 100) then
    raise exception 'VALIDATION_FAILED: serial numbers have 1 to 100 characters';
  end if;
  if (select count(distinct s) from unnest(v) s) <> cardinality(v) then
    raise exception 'VALIDATION_FAILED: duplicate serial numbers';
  end if;
  if p_quantity % 1000 <> 0 or cardinality(v)::bigint * 1000 <> p_quantity then
    raise exception 'INVENTORY_SERIAL_COUNT_MISMATCH: % serial numbers for a quantity of %', cardinality(v), p_quantity;
  end if;
  return v;
end $$;

create or replace function app.inventory_check_lines(p_lines jsonb) returns void
language plpgsql immutable as $$
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'VALIDATION_FAILED: lines must be an array';
  end if;
  if jsonb_array_length(p_lines) = 0 or jsonb_array_length(p_lines) > 200 then
    raise exception 'VALIDATION_FAILED: give between 1 and 200 lines';
  end if;
end $$;

-- A variant of the organization by id, or a product's active default variant.
create or replace function app.inventory_item_of(p_org uuid, p_variant uuid, p_product uuid) returns app.inventory_item
language plpgsql stable security definer set search_path = public as $$
declare v app.inventory_item;
begin
  if (p_variant is null) = (p_product is null) then
    raise exception 'VALIDATION_FAILED: give exactly one of variantId and productId';
  end if;
  if p_variant is not null then
    select pv.id, pv.product_id, p.unit, (pv.track_inventory and p.type = 'product'), pv.reorder_level_scaled, pv.cost_minor
    into v
    from public.product_variants pv
    join public.products p on p.id = pv.product_id and p.organization_id = pv.organization_id
    where pv.id = p_variant and pv.organization_id = p_org;
  else
    select pv.id, pv.product_id, p.unit, (pv.track_inventory and p.type = 'product'), pv.reorder_level_scaled, pv.cost_minor
    into v
    from public.product_variants pv
    join public.products p on p.id = pv.product_id and p.organization_id = pv.organization_id
    where pv.product_id = p_product and pv.organization_id = p_org and pv.is_active
    order by pv.is_default desc, pv.created_at, pv.id
    limit 1;
  end if;
  if v.variant_id is null then
    raise exception 'INVENTORY_VARIANT_NOT_FOUND: % not found', coalesce(p_variant, p_product);
  end if;
  return v;
end $$;

create or replace function app.inventory_item_of_line(p_org uuid, p_line jsonb) returns app.inventory_item
language sql stable as $$
  select app.inventory_item_of(p_org, nullif(p_line ->> 'variantId', '')::uuid, nullif(p_line ->> 'productId', '')::uuid)
$$;

create or replace function app.inventory_item_from_json(p jsonb) returns app.inventory_item
language sql immutable as $$
  select row((p ->> 'variantId')::uuid, (p ->> 'productId')::uuid, p ->> 'unit', (p ->> 'tracked')::boolean,
    (p ->> 'reorderLevel')::bigint, (p ->> 'costMinor')::bigint)::app.inventory_item
$$;

-- Ensures the position row exists and locks it for the rest of the transaction.
create or replace function app.inventory_lock_position(p_org uuid, p_location uuid, p_item app.inventory_item) returns public.stock_levels
language plpgsql security definer set search_path = public as $$
declare v public.stock_levels;
begin
  insert into public.stock_levels (organization_id, location_id, variant_id, product_id, unit, currency)
  values (p_org, p_location, p_item.variant_id, p_item.product_id, p_item.unit, app.inventory_currency(p_org))
  on conflict (variant_id, location_id) do nothing;
  select * into v from public.stock_levels where variant_id = p_item.variant_id and location_id = p_location for update;
  return v;
end $$;

-- Outflow lines merged per (variant, batch) with their facts, sorted by variant then batch (the
-- lock order). A variant may not mix a named batch with automatic picking in one operation.
create or replace function app.inventory_merge_outflows(p_org uuid, p_lines jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_line jsonb;
  v_item app.inventory_item;
  v_batch uuid;
  v_key text;
  v_prev jsonb;
  v_acc jsonb := '{}';
  v_out jsonb;
begin
  perform app.inventory_check_lines(p_lines);
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_item := app.inventory_item_of_line(p_org, v_line);
    v_batch := nullif(v_line ->> 'batchId', '')::uuid;
    v_key := v_item.variant_id::text || '|' || coalesce(v_batch::text, '');
    v_prev := v_acc -> v_key;
    v_acc := v_acc || jsonb_build_object(v_key, jsonb_build_object(
      'variantId', v_item.variant_id, 'productId', v_item.product_id, 'unit', v_item.unit, 'tracked', v_item.tracked,
      'reorderLevel', v_item.reorder_level_scaled, 'costMinor', v_item.cost_minor, 'batchId', v_batch,
      'quantity', coalesce((v_prev ->> 'quantity')::bigint, 0) + app.inventory_scaled(v_line ->> 'quantityScaled', 'quantityScaled'),
      'serials', coalesce(v_prev -> 'serials', '[]'::jsonb) || coalesce(nullif(v_line -> 'serialNumbers', 'null'::jsonb), '[]'::jsonb)));
  end loop;
  if exists (
    select 1 from jsonb_each(v_acc) a join jsonb_each(v_acc) b on a.value ->> 'variantId' = b.value ->> 'variantId'
    where a.value ->> 'batchId' is null and b.value ->> 'batchId' is not null and (a.value ->> 'tracked')::boolean) then
    raise exception 'VALIDATION_FAILED: a variant cannot mix a named batch with automatic picking';
  end if;
  select coalesce(jsonb_agg(value order by (value ->> 'variantId')::uuid, (value ->> 'batchId')::uuid nulls first), '[]'::jsonb)
  into v_out from jsonb_each(v_acc);
  return v_out;
end $$;

-- Serial numbers move through the status machine (SERIAL_RULES in domain/serial.ts).
create or replace function app.inventory_move_serials(
  p_org uuid, p_variant uuid, p_location uuid, p_serials text[], p_action text, p_movement uuid
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_serial text;
  v_row public.serial_numbers;
  v_from text[];
  v_to text;
  v_at_location boolean;
  v_keeps_location boolean;
begin
  select f, t, a, k into v_from, v_to, v_at_location, v_keeps_location
  from (values
    ('issue', array['in_stock', 'returned'], 'sold', true, false),
    ('return', array['sold'], 'returned', false, true),
    ('dispatch', array['in_stock', 'returned'], 'transferred', true, false),
    ('receive', array['transferred'], 'in_stock', false, true),
    ('write_off', array['in_stock', 'returned'], 'written_off', true, false)) r(action, f, t, a, k)
  where r.action = p_action;
  if v_to is null then
    raise exception 'VALIDATION_FAILED: unknown serial action %', p_action;
  end if;
  foreach v_serial in array coalesce(p_serials, '{}') loop
    select * into v_row from public.serial_numbers where organization_id = p_org and serial = v_serial for update;
    if v_row.id is null then
      raise exception 'INVENTORY_SERIAL_NOT_FOUND: %', v_serial;
    end if;
    if v_row.variant_id <> p_variant or not (v_row.status = any (v_from))
       or (v_at_location and v_row.location_id is distinct from p_location) then
      raise exception 'INVENTORY_SERIAL_UNAVAILABLE: % is % (cannot %)', v_serial, v_row.status, p_action;
    end if;
    update public.serial_numbers
    set status = v_to, location_id = case when v_keeps_location then p_location else null end,
        movement_id = coalesce(p_movement, movement_id)
    where id = v_row.id;
  end loop;
end $$;

create or replace function app.inventory_register_serials(
  p_org uuid, p_variant uuid, p_location uuid, p_serials text[], p_batch uuid, p_movement uuid
) returns void
language plpgsql security definer set search_path = public as $$
declare v_serial text;
begin
  foreach v_serial in array coalesce(p_serials, '{}') loop
    begin
      insert into public.serial_numbers (organization_id, variant_id, serial, status, location_id, batch_id, movement_id)
      values (p_org, p_variant, v_serial, 'in_stock', p_location, p_batch, p_movement);
    exception when unique_violation then
      raise exception 'INVENTORY_SERIAL_EXISTS: %', v_serial;
    end;
  end loop;
end $$;

-- An existing batch of the variant (by id), or the batch a receipt names (created on first use;
-- dates fill in, a different expiry is refused).
create or replace function app.inventory_resolve_batch(
  p_org uuid, p_variant uuid, p_batch_id uuid, p_batch jsonb, p_unit_cost bigint, p_create boolean default true
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_number text;
  v_expiry date;
  v_made date;
  v_row public.batches;
begin
  if p_batch_id is not null then
    perform 1 from public.batches where id = p_batch_id and organization_id = p_org and variant_id = p_variant;
    if not found then
      raise exception 'INVENTORY_BATCH_NOT_FOUND: batch %', p_batch_id;
    end if;
    return p_batch_id;
  end if;
  if p_batch is null or jsonb_typeof(p_batch) = 'null' then
    return null;
  end if;
  v_number := btrim(coalesce(p_batch ->> 'batchNumber', ''));
  if length(v_number) = 0 or length(v_number) > 64 then
    raise exception 'VALIDATION_FAILED: batch numbers have 1 to 64 characters';
  end if;
  begin
    if p_batch ->> 'expiryDate' is not null then
      if p_batch ->> 'expiryDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'bad date'; end if;
      v_expiry := (p_batch ->> 'expiryDate')::date;
    end if;
    if p_batch ->> 'manufacturedDate' is not null then
      if p_batch ->> 'manufacturedDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'bad date'; end if;
      v_made := (p_batch ->> 'manufacturedDate')::date;
    end if;
  exception when others then
    raise exception 'VALIDATION_FAILED: batch dates are calendar dates (YYYY-MM-DD)';
  end;
  if v_made is not null and v_expiry is not null and v_made > v_expiry then
    raise exception 'VALIDATION_FAILED: manufactured after expiry';
  end if;
  if p_create then
    insert into public.batches (organization_id, variant_id, batch_number, expiry_date, manufactured_date, cost_minor, currency)
    values (p_org, p_variant, v_number, v_expiry, v_made, p_unit_cost, app.inventory_currency(p_org))
    on conflict (organization_id, variant_id, batch_number) do nothing;
  end if;
  select * into v_row from public.batches
  where organization_id = p_org and variant_id = p_variant and batch_number = v_number for update;
  if v_row.id is null then
    raise exception 'INVENTORY_BATCH_NOT_FOUND: batch %', v_number;
  end if;
  if v_row.expiry_date is not null and v_expiry is not null and v_row.expiry_date <> v_expiry then
    raise exception 'INVENTORY_BATCH_MISMATCH: batch % expires on %', v_number, v_row.expiry_date;
  end if;
  if (v_row.expiry_date is null and v_expiry is not null) or (v_row.manufactured_date is null and v_made is not null) then
    update public.batches
    set expiry_date = coalesce(expiry_date, v_expiry), manufactured_date = coalesce(manufactured_date, v_made)
    where id = v_row.id;
  end if;
  return v_row.id;
end $$;

-- Takes units out of a locked position: the non-negative check, the physical pick (named batch,
-- FEFO over unexpired batches then unbatched stock, or unbatched only), the cost flow (FIFO layers
-- or the weighted-average pool, independent of the batch; units beyond positive stock cost the
-- fallback: average, last receipt cost, catalog cost, zero), one movement per pick. Mirrors
-- planOutflow (domain/outflow.ts).
create or replace function app.inventory_outflow(
  p_org uuid, p_location uuid, p_item app.inventory_item, p_quantity bigint, p_batch uuid,
  p_allow_negative boolean, p_method text, p_type text, p_reference_type text, p_reference_id uuid,
  p_related_type text, p_related_id uuid, p_reason text, p_serials text[], p_serial_action text,
  p_actor uuid, p_picking text default 'fefo',
  out o_cost bigint, out o_allocations jsonb
)
language plpgsql security definer set search_path = public as $$
declare
  v_level public.stock_levels;
  v_batch_total bigint;
  v_remaining bigint := p_quantity;
  v_take bigint;
  v_picks jsonb := '[]';
  v_b record;
  v_covered bigint;
  v_covered_cost bigint := 0;
  v_need bigint;
  v_layer record;
  v_layer_cost bigint;
  v_fallback bigint;
  v_pick jsonb;
  v_pick_qty bigint;
  v_pick_cost bigint;
  v_left_cost bigint;
  v_left_qty bigint;
  v_movement uuid;
  v_index integer := 0;
  v_out jsonb := '[]';
begin
  v_level := app.inventory_lock_position(p_org, p_location, p_item);
  if not p_allow_negative and v_level.on_hand_scaled - v_level.reserved_scaled < p_quantity then
    raise exception 'INSUFFICIENT_STOCK: % available of variant % at location %, % requested',
      greatest(v_level.on_hand_scaled - v_level.reserved_scaled, 0), p_item.variant_id, p_location, p_quantity;
  end if;
  select coalesce(sum(bs.quantity_scaled), 0) into v_batch_total
  from public.batch_stock bs join public.batches b on b.id = bs.batch_id
  where b.variant_id = p_item.variant_id and bs.location_id = p_location;
  if p_batch is not null then
    perform 1 from public.batches where id = p_batch and organization_id = p_org and variant_id = p_item.variant_id;
    if not found then
      raise exception 'INVENTORY_BATCH_NOT_FOUND: batch %', p_batch;
    end if;
    select coalesce((select quantity_scaled from public.batch_stock where batch_id = p_batch and location_id = p_location), 0) into v_take;
    if v_take < p_quantity then
      raise exception 'INVENTORY_BATCH_INSUFFICIENT: batch % has % at location %, % requested', p_batch, v_take, p_location, p_quantity;
    end if;
    v_picks := jsonb_build_array(jsonb_build_object('batchId', p_batch, 'quantity', p_quantity));
  else
    if p_picking = 'fefo' then
      for v_b in
        select bs.batch_id, bs.quantity_scaled
        from public.batch_stock bs join public.batches b on b.id = bs.batch_id
        where b.variant_id = p_item.variant_id and bs.location_id = p_location and bs.quantity_scaled > 0
          and (b.expiry_date is null or b.expiry_date >= app.inventory_today())
        order by b.expiry_date asc nulls last, b.batch_number collate "C", b.id
      loop
        exit when v_remaining = 0;
        v_take := least(v_remaining, v_b.quantity_scaled);
        v_picks := v_picks || jsonb_build_object('batchId', v_b.batch_id, 'quantity', v_take);
        v_remaining := v_remaining - v_take;
      end loop;
    end if;
    if v_remaining > 0 then
      if not p_allow_negative and v_remaining > greatest(v_level.on_hand_scaled - v_batch_total, 0) then
        raise exception 'INSUFFICIENT_STOCK: % of variant % at location % cannot be picked from unbatched stock', v_remaining, p_item.variant_id, p_location;
      end if;
      v_picks := v_picks || jsonb_build_object('batchId', null, 'quantity', v_remaining);
    end if;
  end if;
  v_covered := least(p_quantity, greatest(v_level.on_hand_scaled, 0));
  if p_method = 'fifo' then
    v_need := v_covered;
    for v_layer in
      select id, quantity_remaining_scaled, value_remaining_minor from public.cost_layers
      where variant_id = p_item.variant_id and location_id = p_location and quantity_remaining_scaled > 0
      order by received_at, seq
      for update
    loop
      exit when v_need = 0;
      v_take := least(v_need, v_layer.quantity_remaining_scaled);
      v_layer_cost := app.inventory_share(v_layer.value_remaining_minor, v_take, v_layer.quantity_remaining_scaled);
      update public.cost_layers
      set quantity_remaining_scaled = quantity_remaining_scaled - v_take, value_remaining_minor = value_remaining_minor - v_layer_cost
      where id = v_layer.id;
      v_need := v_need - v_take;
      v_covered_cost := v_covered_cost + v_layer_cost;
    end loop;
  else
    v_covered_cost := app.inventory_share(v_level.value_minor, v_covered, v_level.on_hand_scaled);
  end if;
  v_fallback := case when v_level.avg_cost_minor > 0 then v_level.avg_cost_minor
                     when v_level.last_unit_cost_minor is not null then v_level.last_unit_cost_minor
                     else coalesce(p_item.cost_minor, 0) end;
  o_cost := v_covered_cost + app.inventory_value_of(v_fallback, p_quantity - v_covered);
  update public.stock_levels
  set on_hand_scaled = on_hand_scaled - p_quantity,
      value_minor = value_minor - v_covered_cost,
      avg_cost_minor = case when on_hand_scaled - p_quantity > 0
                            then app.inventory_unit_cost(value_minor - v_covered_cost, on_hand_scaled - p_quantity)
                            else avg_cost_minor end,
      updated_by = coalesce(p_actor, updated_by)
  where variant_id = p_item.variant_id and location_id = p_location;
  v_left_cost := o_cost;
  v_left_qty := p_quantity;
  for v_pick in select value from jsonb_array_elements(v_picks) loop
    v_pick_qty := (v_pick ->> 'quantity')::bigint;
    v_pick_cost := app.inventory_share(v_left_cost, v_pick_qty, v_left_qty);
    v_left_cost := v_left_cost - v_pick_cost;
    v_left_qty := v_left_qty - v_pick_qty;
    insert into public.stock_movements (organization_id, location_id, variant_id, product_id, type, quantity_scaled, unit,
      unit_cost_minor, total_cost_minor, currency, reason, reference_type, reference_id, related_type, related_id, batch_id,
      serial_numbers, created_by, updated_by)
    values (p_org, p_location, p_item.variant_id, p_item.product_id, p_type, -v_pick_qty, p_item.unit,
      app.inventory_unit_cost(v_pick_cost, v_pick_qty), v_pick_cost, v_level.currency, p_reason, p_reference_type, p_reference_id,
      p_related_type, p_related_id, nullif(v_pick ->> 'batchId', '')::uuid,
      -- serial numbers cannot be told apart by batch: they ride on the line's first movement
      case when v_index = 0 then coalesce(p_serials, '{}') else '{}' end, p_actor, p_actor)
    returning id into v_movement;
    if v_pick ->> 'batchId' is not null then
      update public.batch_stock set quantity_scaled = quantity_scaled - v_pick_qty
      where batch_id = (v_pick ->> 'batchId')::uuid and location_id = p_location;
    end if;
    if v_index = 0 and cardinality(coalesce(p_serials, '{}')) > 0 then
      perform app.inventory_move_serials(p_org, p_item.variant_id, p_location, p_serials, p_serial_action, v_movement);
    end if;
    v_out := v_out || jsonb_build_object('batchId', v_pick -> 'batchId', 'quantityScaled', v_pick_qty::text,
      'totalCostMinor', v_pick_cost::text, 'movementId', v_movement);
    v_index := v_index + 1;
  end loop;
  o_allocations := v_out;
end $$;

-- Puts units in at p_value: units that refill negative stock carry no value forward (their cost
-- was expensed when they were oversold), the rest joins the pool or opens a FIFO layer.
create or replace function app.inventory_inflow(
  p_org uuid, p_location uuid, p_item app.inventory_item, p_quantity bigint, p_value bigint, p_unit_cost bigint,
  p_batch uuid, p_method text, p_type text, p_reference_type text, p_reference_id uuid, p_related_type text,
  p_related_id uuid, p_reason text, p_serials text[], p_serial_mode text, p_received_at timestamptz, p_actor uuid
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_level public.stock_levels;
  v_fill bigint;
  v_keep_qty bigint;
  v_keep_value bigint;
  v_movement uuid;
begin
  v_level := app.inventory_lock_position(p_org, p_location, p_item);
  v_fill := case when v_level.on_hand_scaled < 0 then least(p_quantity, -v_level.on_hand_scaled) else 0 end;
  v_keep_qty := p_quantity - v_fill;
  v_keep_value := p_value - app.inventory_share(p_value, v_fill, p_quantity);
  insert into public.stock_movements (organization_id, location_id, variant_id, product_id, type, quantity_scaled, unit,
    unit_cost_minor, total_cost_minor, currency, reason, reference_type, reference_id, related_type, related_id, batch_id,
    serial_numbers, created_by, updated_by)
  values (p_org, p_location, p_item.variant_id, p_item.product_id, p_type, p_quantity, p_item.unit,
    p_unit_cost, p_value, v_level.currency, p_reason, p_reference_type, p_reference_id, p_related_type, p_related_id, p_batch,
    coalesce(p_serials, '{}'), p_actor, p_actor)
  returning id into v_movement;
  update public.stock_levels
  set on_hand_scaled = on_hand_scaled + p_quantity,
      value_minor = value_minor + v_keep_value,
      avg_cost_minor = case when on_hand_scaled + p_quantity > 0
                            then app.inventory_unit_cost(value_minor + v_keep_value, on_hand_scaled + p_quantity)
                            else avg_cost_minor end,
      last_unit_cost_minor = p_unit_cost,
      updated_by = coalesce(p_actor, updated_by)
  where variant_id = p_item.variant_id and location_id = p_location;
  if p_method = 'fifo' and v_keep_qty > 0 then
    insert into public.cost_layers (organization_id, location_id, variant_id, received_at, quantity_received_scaled,
      quantity_remaining_scaled, unit_cost_minor, value_remaining_minor, currency, movement_id, created_by, updated_by)
    values (p_org, p_location, p_item.variant_id, coalesce(p_received_at, now()), v_keep_qty, v_keep_qty, p_unit_cost,
      v_keep_value, v_level.currency, v_movement, p_actor, p_actor);
  end if;
  if p_batch is not null then
    insert into public.batch_stock (batch_id, location_id, organization_id, quantity_scaled, created_by, updated_by)
    values (p_batch, p_location, p_org, p_quantity, p_actor, p_actor)
    on conflict (batch_id, location_id) do update set quantity_scaled = public.batch_stock.quantity_scaled + excluded.quantity_scaled;
  end if;
  if cardinality(coalesce(p_serials, '{}')) > 0 then
    if p_serial_mode = 'register' then
      perform app.inventory_register_serials(p_org, p_item.variant_id, p_location, p_serials, p_batch, v_movement);
    else
      perform app.inventory_move_serials(p_org, p_item.variant_id, p_location, p_serials, p_serial_mode, v_movement);
    end if;
  end if;
  return v_movement;
end $$;

create or replace function app.inventory_alert_json(a public.low_stock_alerts) returns jsonb
language sql stable as $$
  select jsonb_build_object('id', a.id, 'organizationId', a.organization_id, 'variantId', a.variant_id, 'productId', a.product_id,
    'locationId', a.location_id, 'unit', a.unit, 'onHandScaled', a.on_hand_scaled::text, 'reorderLevelScaled', a.reorder_level_scaled::text,
    'alertedAt', app.inventory_iso(a.alerted_at), 'clearedAt', case when a.cleared_at is null then null else app.inventory_iso(a.cleared_at) end)
$$;

create or replace function app.inventory_alert_view_json(a public.low_stock_alerts) returns jsonb
language sql stable security definer set search_path = public as $$
  select app.inventory_alert_json(a) || jsonb_build_object(
    'productName', p.name, 'variantName', v.name, 'sku', v.sku,
    'currentOnHandScaled', coalesce(s.on_hand_scaled, 0)::text,
    'currentReorderLevelScaled', coalesce(s.reorder_level_scaled, v.reorder_level_scaled)::text)
  from public.product_variants v
  join public.products p on p.id = v.product_id and p.organization_id = v.organization_id
  left join public.stock_levels s on s.variant_id = a.variant_id and s.location_id = a.location_id
  where v.id = a.variant_id
$$;

-- Opens an alert (and appends StockLow) when the position is at or below its reorder level and
-- none is open; clears the open alert once stock is above it. Inflows pass p_may_open = false.
create or replace function app.inventory_low_stock(
  p_org uuid, p_location uuid, p_variant uuid, p_may_open boolean, p_correlation_id text, p_actor uuid
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_level public.stock_levels;
  v_tracked boolean;
  v_default bigint;
  v_reorder bigint;
  v_open public.low_stock_alerts;
  v_alert public.low_stock_alerts;
begin
  select * into v_level from public.stock_levels where variant_id = p_variant and location_id = p_location;
  if v_level.variant_id is null then
    return jsonb_build_object('opened', null, 'cleared', false);
  end if;
  select (pv.track_inventory and p.type = 'product'), pv.reorder_level_scaled into v_tracked, v_default
  from public.product_variants pv join public.products p on p.id = pv.product_id and p.organization_id = pv.organization_id
  where pv.id = p_variant;
  v_reorder := case when v_tracked then coalesce(v_level.reorder_level_scaled, v_default) end;
  select * into v_open from public.low_stock_alerts
  where variant_id = p_variant and location_id = p_location and cleared_at is null for update;
  if v_reorder is not null and v_level.on_hand_scaled <= v_reorder then
    if v_open.id is not null or not p_may_open then
      return jsonb_build_object('opened', null, 'cleared', false);
    end if;
    insert into public.low_stock_alerts (organization_id, variant_id, product_id, location_id, unit, on_hand_scaled, reorder_level_scaled, created_by, updated_by)
    values (p_org, p_variant, v_level.product_id, p_location, v_level.unit, v_level.on_hand_scaled, v_reorder, p_actor, p_actor)
    returning * into v_alert;
    perform app.append_event('StockLow', 1, p_org, p_actor, jsonb_build_object(
      'organizationId', p_org, 'locationId', p_location, 'productId', v_level.product_id, 'variantId', p_variant,
      'quantityOnHand', app.inventory_quantity_json(v_level.on_hand_scaled, v_level.unit),
      'reorderLevel', app.inventory_quantity_json(v_reorder, v_level.unit)), p_correlation_id);
    return jsonb_build_object('opened', app.inventory_alert_json(v_alert), 'cleared', false);
  end if;
  if v_open.id is not null then
    update public.low_stock_alerts set cleared_at = now(), updated_by = coalesce(p_actor, updated_by) where id = v_open.id;
    return jsonb_build_object('opened', null, 'cleared', true);
  end if;
  return jsonb_build_object('opened', null, 'cleared', false);
end $$;

-- Evaluates every distinct variant of p_variants at the location; returns the opened alerts.
create or replace function app.inventory_low_stock_many(
  p_org uuid, p_location uuid, p_variants uuid[], p_may_open boolean, p_correlation_id text, p_actor uuid
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_variant uuid;
  v_result jsonb;
  v_opened jsonb := '[]';
begin
  for v_variant in select distinct v from unnest(coalesce(p_variants, '{}')) v order by v loop
    v_result := app.inventory_low_stock(p_org, p_location, v_variant, p_may_open, p_correlation_id, p_actor);
    if jsonb_typeof(v_result -> 'opened') = 'object' then
      v_opened := v_opened || jsonb_build_array(v_result -> 'opened');
    end if;
  end loop;
  return v_opened;
end $$;

create or replace function app.inventory_movement_json(m public.stock_movements) returns jsonb
language sql stable as $$
  select jsonb_build_object('id', m.id, 'organizationId', m.organization_id, 'locationId', m.location_id, 'variantId', m.variant_id,
    'productId', m.product_id, 'type', m.type, 'quantityScaled', m.quantity_scaled::text, 'unit', m.unit,
    'unitCostMinor', m.unit_cost_minor::text, 'totalCostMinor', m.total_cost_minor::text, 'currency', m.currency,
    'reason', m.reason, 'referenceType', m.reference_type, 'referenceId', m.reference_id, 'relatedType', m.related_type,
    'relatedId', m.related_id, 'batchId', m.batch_id, 'serialNumbers', to_jsonb(m.serial_numbers),
    'occurredAt', app.inventory_iso(m.occurred_at), 'createdBy', m.created_by)
$$;

-- A stock level with catalog names (definer: inventory.view is enough, product.view is not needed).
create or replace function app.inventory_level_json(s public.stock_levels) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('organizationId', s.organization_id, 'variantId', s.variant_id, 'productId', s.product_id,
    'locationId', s.location_id, 'productName', p.name, 'variantName', v.name, 'sku', v.sku, 'barcode', v.barcode,
    'unit', s.unit, 'currency', s.currency, 'onHandScaled', s.on_hand_scaled::text, 'reservedScaled', s.reserved_scaled::text,
    'availableScaled', (s.on_hand_scaled - s.reserved_scaled)::text, 'incomingScaled', s.incoming_scaled::text,
    'valueMinor', s.value_minor::text, 'averageCostMinor', s.avg_cost_minor::text,
    'reorderLevelScaled', coalesce(s.reorder_level_scaled, v.reorder_level_scaled)::text,
    'reorderLevelOverrideScaled', s.reorder_level_scaled::text,
    'isLow', coalesce(s.reorder_level_scaled, v.reorder_level_scaled) is not null
             and s.on_hand_scaled <= coalesce(s.reorder_level_scaled, v.reorder_level_scaled),
    'updatedAt', app.inventory_iso(s.updated_at))
  from public.product_variants v
  join public.products p on p.id = v.product_id and p.organization_id = v.organization_id
  where v.id = s.variant_id
$$;

create or replace function app.inventory_reservations_json(p_org uuid, p_type text, p_id uuid, p_replayed boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('organizationId', p_org, 'referenceType', p_type, 'referenceId', p_id, 'replayed', p_replayed,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('variantId', r.variant_id, 'productId', r.product_id,
      'locationId', r.location_id, 'unit', r.unit, 'quantityScaled', r.quantity_scaled::text, 'status', r.status) order by r.seq)
      from public.stock_reservations r
      where r.organization_id = p_org and r.reference_type = p_type and r.reference_id = p_id), '[]'::jsonb))
$$;

create or replace function app.inventory_transfer_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', t.id, 'organizationId', t.organization_id, 'number', t.number,
    'fromLocationId', t.from_location_id, 'toLocationId', t.to_location_id, 'status', t.status, 'notes', t.notes,
    'currency', t.currency, 'dispatchedAt', case when t.dispatched_at is null then null else app.inventory_iso(t.dispatched_at) end,
    'dispatchedBy', t.dispatched_by, 'receivedAt', case when t.received_at is null then null else app.inventory_iso(t.received_at) end,
    'cancelledAt', case when t.cancelled_at is null then null else app.inventory_iso(t.cancelled_at) end,
    'cancelReason', t.cancel_reason, 'version', t.version, 'createdAt', app.inventory_iso(t.created_at),
    'updatedAt', app.inventory_iso(t.updated_at), 'createdBy', t.created_by,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'lineNo', l.line_no, 'variantId', l.variant_id,
      'productId', l.product_id, 'unit', l.unit, 'quantityScaled', l.quantity_scaled::text, 'receivedScaled', l.received_scaled::text,
      'batchId', l.batch_id, 'serialNumbers', to_jsonb(l.serial_numbers), 'receivedSerials', to_jsonb(l.received_serials),
      'unitCostMinor', l.unit_cost_minor::text, 'valueMinor', l.value_minor::text, 'valueReceivedMinor', l.value_received_minor::text)
      order by l.line_no) from public.stock_transfer_lines l where l.transfer_id = t.id), '[]'::jsonb))
  from public.stock_transfers t where t.id = p_id
$$;

create or replace function app.inventory_settings_json(p_org uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('organizationId', p_org,
    'valuationMethod', coalesce(s.valuation_method, 'weighted_average'),
    'allowNegativeStock', coalesce(s.allow_negative_stock, true),
    'expiryAlertDays', coalesce(s.expiry_alert_days, 30),
    'version', coalesce(s.version, 0))
  from (select 1) one left join public.inventory_settings s on s.organization_id = p_org
$$;

-- Every outflow and inflow of one position happens while holding its row lock, so these
-- functions are the only writers of positions, layers, batch stock and serials.
revoke all on function
  app.inventory_guard_negative(), app.inventory_ledger_immutable(), app.inventory_guard_transfer(),
  app.inventory_round_div(numeric, numeric), app.inventory_value_of(bigint, bigint), app.inventory_share(bigint, bigint, bigint),
  app.inventory_unit_cost(bigint, bigint), app.inventory_iso(timestamptz), app.inventory_money(bigint, text),
  app.inventory_quantity_json(bigint, text), app.inventory_today(), app.inventory_is_anonymous(),
  app.inventory_require(uuid, text[]), app.inventory_visible(uuid, uuid), app.inventory_location(uuid, uuid, boolean),
  app.inventory_method(uuid), app.inventory_allows_negative(uuid), app.inventory_currency(uuid),
  app.inventory_lock_reference(uuid, text, uuid), app.inventory_scaled(text, text, boolean, boolean),
  app.inventory_cost(jsonb, text), app.inventory_serials(jsonb, bigint), app.inventory_check_lines(jsonb),
  app.inventory_item_of(uuid, uuid, uuid), app.inventory_item_of_line(uuid, jsonb), app.inventory_item_from_json(jsonb),
  app.inventory_lock_position(uuid, uuid, app.inventory_item), app.inventory_merge_outflows(uuid, jsonb),
  app.inventory_move_serials(uuid, uuid, uuid, text[], text, uuid), app.inventory_register_serials(uuid, uuid, uuid, text[], uuid, uuid),
  app.inventory_resolve_batch(uuid, uuid, uuid, jsonb, bigint, boolean),
  app.inventory_outflow(uuid, uuid, app.inventory_item, bigint, uuid, boolean, text, text, text, uuid, text, uuid, text, text[], text, uuid, text),
  app.inventory_inflow(uuid, uuid, app.inventory_item, bigint, bigint, bigint, uuid, text, text, text, uuid, text, uuid, text, text[], text, timestamptz, uuid),
  app.inventory_alert_json(public.low_stock_alerts), app.inventory_alert_view_json(public.low_stock_alerts),
  app.inventory_low_stock(uuid, uuid, uuid, boolean, text, uuid), app.inventory_low_stock_many(uuid, uuid, uuid[], boolean, text, uuid),
  app.inventory_movement_json(public.stock_movements), app.inventory_level_json(public.stock_levels),
  app.inventory_reservations_json(uuid, text, uuid, boolean), app.inventory_transfer_json(uuid), app.inventory_settings_json(uuid)
from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- inventory_issue: sale (invoice), storefront order or prize. Permission invoice.issue | pos.use,
-- order.manage or gift.manage; the service (worker, no JWT) passes. Idempotent by reference: a
-- repeated reference returns the first result with replayed = true and appends nothing. Lines:
-- [{variantId | productId, quantityScaled, batchId?, serialNumbers?}]; null lines (orders only)
-- issue what is reserved or staged for the order. p_location null: the reservations' branch, else
-- the default branch. p_allow_negative can only tighten the organization's policy.
-- -----------------------------------------------------------------------------
create or replace function app.inventory_issue_replay(p_org uuid, p_type text, p_id uuid, p_movement_type text) returns jsonb
language sql stable security definer set search_path = public as $$
  with lines as (
    select m.variant_id, min(m.product_id::text)::uuid as product_id, min(m.unit) as unit,
      sum(-m.quantity_scaled)::bigint as quantity, sum(m.total_cost_minor)::bigint as cost, min(m.seq) as first_seq,
      jsonb_agg(jsonb_build_object('batchId', m.batch_id, 'quantityScaled', (-m.quantity_scaled)::text,
        'totalCostMinor', m.total_cost_minor::text, 'movementId', m.id) order by m.seq) as allocations
    from public.stock_movements m
    where m.organization_id = p_org and m.reference_type = p_type and m.reference_id = p_id and m.type = p_movement_type
    group by m.variant_id)
  select jsonb_build_object('organizationId', p_org, 'referenceType', p_type, 'referenceId', p_id,
    'locationId', (select location_id from public.stock_movements where organization_id = p_org and reference_type = p_type
      and reference_id = p_id and type = p_movement_type order by seq limit 1),
    'replayed', true, 'currency', app.inventory_currency(p_org),
    'totalCostMinor', coalesce((select sum(cost) from lines), 0)::text,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('variantId', variant_id, 'productId', product_id, 'unit', unit,
      'quantityScaled', quantity::text, 'tracked', true, 'unitCostMinor', app.inventory_unit_cost(cost, quantity)::text,
      'totalCostMinor', cost::text, 'allocations', allocations) order by variant_id) from lines), '[]'::jsonb),
    'alerts', '[]'::jsonb)
$$;

create or replace function public.inventory_issue(
  p_org uuid,
  p_location uuid,
  p_reference_type text,
  p_reference_id uuid,
  p_lines jsonb,
  p_allow_negative boolean default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_type text;
  v_lines jsonb := p_lines;
  v_hold_location uuid;
  v_location uuid;
  v_currency text;
  v_merged jsonb;
  v_line jsonb;
  v_item app.inventory_item;
  v_qty bigint;
  v_serials text[];
  v_method text;
  v_allow boolean;
  v_out record;
  v_unit_cost bigint;
  v_result jsonb := '[]';
  v_event_lines jsonb := '[]';
  v_variants uuid[] := '{}';
  v_total bigint := 0;
  v_alerts jsonb := '[]';
begin
  if p_reference_type is null or p_reference_type not in ('invoice', 'order', 'prize') then
    raise exception 'INVENTORY_REFERENCE_INVALID: % cannot issue stock', coalesce(p_reference_type, '<null>');
  end if;
  if p_reference_id is null then
    raise exception 'VALIDATION_FAILED: reference id is required';
  end if;
  v_actor := app.inventory_require(p_org, case p_reference_type
    when 'invoice' then array['invoice.issue', 'pos.use'] when 'order' then array['order.manage'] else array['gift.manage'] end);
  perform app.inventory_lock_reference(p_org, p_reference_type, p_reference_id);
  v_type := case when p_reference_type = 'prize' then 'prize' else 'sale' end;
  if exists (select 1 from public.stock_movements where organization_id = p_org and reference_type = p_reference_type
             and reference_id = p_reference_id and type = v_type) then
    return app.inventory_issue_replay(p_org, p_reference_type, p_reference_id, v_type);
  end if;
  if v_lines is null or jsonb_typeof(v_lines) = 'null' then
    if p_reference_type <> 'order' then
      raise exception 'INVENTORY_REFERENCE_INVALID: lines are required for %', p_reference_type;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('variantId', variant_id, 'quantityScaled', quantity_scaled::text) order by seq), '[]'::jsonb),
           (array_agg(location_id order by seq))[1]
    into v_lines, v_hold_location
    from public.stock_reservations
    where organization_id = p_org and reference_type = 'order' and reference_id = p_reference_id and status in ('active', 'pending');
  end if;
  v_location := app.inventory_location(p_org, coalesce(p_location, v_hold_location));
  v_currency := app.inventory_currency(p_org);
  if jsonb_typeof(v_lines) = 'array' and jsonb_array_length(v_lines) = 0 then
    return jsonb_build_object('organizationId', p_org, 'referenceType', p_reference_type, 'referenceId', p_reference_id,
      'locationId', v_location, 'replayed', false, 'currency', v_currency, 'totalCostMinor', '0', 'lines', '[]'::jsonb, 'alerts', '[]'::jsonb);
  end if;
  v_merged := app.inventory_merge_outflows(p_org, v_lines);
  v_method := app.inventory_method(p_org);
  v_allow := app.inventory_allows_negative(p_org) and coalesce(p_allow_negative, true);
  for v_line in select value from jsonb_array_elements(v_merged) loop
    v_item := app.inventory_item_from_json(v_line);
    v_qty := app.inventory_scaled((v_line ->> 'quantity'), 'quantityScaled');
    if not v_item.tracked then
      v_result := v_result || jsonb_build_object('variantId', v_item.variant_id, 'productId', v_item.product_id, 'unit', v_item.unit,
        'quantityScaled', v_qty::text, 'tracked', false, 'unitCostMinor', '0', 'totalCostMinor', '0', 'allocations', '[]'::jsonb);
      continue;
    end if;
    v_serials := app.inventory_serials(v_line -> 'serials', v_qty);
    if p_reference_type = 'order' then
      -- the order's own reservation is used up first: the stock held for it is the stock it ships
      update public.stock_levels s
      set reserved_scaled = greatest(s.reserved_scaled - r.quantity, 0)
      from (select coalesce(sum(quantity_scaled), 0) as quantity from public.stock_reservations
            where organization_id = p_org and reference_type = 'order' and reference_id = p_reference_id
              and variant_id = v_item.variant_id and location_id = v_location and status = 'active') r
      where s.variant_id = v_item.variant_id and s.location_id = v_location and r.quantity > 0;
      update public.stock_reservations set status = 'consumed', updated_by = coalesce(v_actor, updated_by)
      where organization_id = p_org and reference_type = 'order' and reference_id = p_reference_id
        and variant_id = v_item.variant_id and location_id = v_location and status in ('active', 'pending');
    end if;
    select * into v_out from app.inventory_outflow(p_org, v_location, v_item, v_qty, nullif(v_line ->> 'batchId', '')::uuid,
      v_allow, v_method, v_type, p_reference_type, p_reference_id, null, null, null, v_serials, 'issue', v_actor, 'fefo');
    v_unit_cost := app.inventory_unit_cost(v_out.o_cost, v_qty);
    v_result := v_result || jsonb_build_object('variantId', v_item.variant_id, 'productId', v_item.product_id, 'unit', v_item.unit,
      'quantityScaled', v_qty::text, 'tracked', true, 'unitCostMinor', v_unit_cost::text, 'totalCostMinor', v_out.o_cost::text,
      'allocations', v_out.o_allocations);
    v_event_lines := v_event_lines || jsonb_build_object('productId', v_item.product_id, 'variantId', v_item.variant_id,
      'quantity', app.inventory_quantity_json(v_qty, v_item.unit), 'unitCost', app.inventory_money(v_unit_cost, v_currency),
      'totalCost', app.inventory_money(v_out.o_cost, v_currency));
    v_total := v_total + v_out.o_cost;
    v_variants := v_variants || v_item.variant_id;
  end loop;
  if jsonb_array_length(v_event_lines) > 0 then
    perform app.append_event('InventoryIssued', 1, p_org, v_actor, jsonb_build_object('organizationId', p_org,
      'sourceType', p_reference_type, 'sourceId', p_reference_id, 'lines', v_event_lines,
      'totalCost', app.inventory_money(v_total, v_currency)), p_correlation_id);
  end if;
  v_alerts := app.inventory_low_stock_many(p_org, v_location, v_variants, true, p_correlation_id, v_actor);
  return jsonb_build_object('organizationId', p_org, 'referenceType', p_reference_type, 'referenceId', p_reference_id,
    'locationId', v_location, 'replayed', false, 'currency', v_currency, 'totalCostMinor', v_total::text,
    'lines', v_result, 'alerts', v_alerts);
end $$;

-- -----------------------------------------------------------------------------
-- inventory_receive: purchase receipt (purchase.manage) or opening stock (inventory.adjust).
-- Idempotent by reference. Lines: [{variantId | productId, quantityScaled, unitCostMinor?,
-- currency?, batchId? | batch?: {batchNumber, expiryDate?, manufacturedDate?}, serialNumbers?}].
-- A missing unit cost takes the catalog cost price, else zero. Untracked items are skipped.
-- -----------------------------------------------------------------------------
create or replace function public.inventory_receive(
  p_org uuid,
  p_location uuid,
  p_reference_type text,
  p_reference_id uuid,
  p_lines jsonb,
  p_received_at timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_type text;
  v_location uuid;
  v_currency text;
  v_method text;
  v_line jsonb;
  v_item app.inventory_item;
  v_qty bigint;
  v_cost bigint;
  v_batch uuid;
  v_key text;
  v_prev jsonb;
  v_acc jsonb := '{}';
  v_untracked jsonb := '[]';
  v_merged jsonb;
  v_unit_cost bigint;
  v_movement uuid;
  v_result jsonb := '[]';
  v_variants uuid[] := '{}';
  v_total bigint := 0;
begin
  if p_reference_type is null or p_reference_type not in ('goods_receipt', 'opening') then
    raise exception 'INVENTORY_REFERENCE_INVALID: % cannot receive stock', coalesce(p_reference_type, '<null>');
  end if;
  if p_reference_id is null then
    raise exception 'VALIDATION_FAILED: reference id is required';
  end if;
  v_actor := app.inventory_require(p_org, case when p_reference_type = 'goods_receipt' then array['purchase.manage'] else array['inventory.adjust'] end);
  perform app.inventory_lock_reference(p_org, p_reference_type, p_reference_id);
  v_type := case when p_reference_type = 'opening' then 'opening' else 'purchase' end;
  v_currency := app.inventory_currency(p_org);
  if exists (select 1 from public.stock_movements where organization_id = p_org and reference_type = p_reference_type
             and reference_id = p_reference_id and type = v_type) then
    return (select jsonb_build_object('organizationId', p_org, 'referenceType', p_reference_type, 'referenceId', p_reference_id,
      'locationId', (array_agg(m.location_id order by m.seq))[1], 'replayed', true, 'currency', v_currency,
      'totalCostMinor', sum(m.total_cost_minor)::text,
      'lines', jsonb_agg(jsonb_build_object('variantId', m.variant_id, 'productId', m.product_id, 'unit', m.unit,
        'quantityScaled', m.quantity_scaled::text, 'tracked', true, 'unitCostMinor', m.unit_cost_minor::text,
        'totalCostMinor', m.total_cost_minor::text, 'batchId', m.batch_id, 'movementId', m.id) order by m.seq))
      from public.stock_movements m
      where m.organization_id = p_org and m.reference_type = p_reference_type and m.reference_id = p_reference_id and m.type = v_type);
  end if;
  v_location := app.inventory_location(p_org, p_location);
  perform app.inventory_check_lines(p_lines);
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_item := app.inventory_item_of_line(p_org, v_line);
    v_qty := app.inventory_scaled(v_line ->> 'quantityScaled', 'quantityScaled');
    if not v_item.tracked then
      v_untracked := v_untracked || jsonb_build_object('variantId', v_item.variant_id, 'productId', v_item.product_id,
        'unit', v_item.unit, 'quantityScaled', v_qty::text, 'tracked', false, 'unitCostMinor', '0', 'totalCostMinor', '0',
        'batchId', null, 'movementId', null);
      continue;
    end if;
    v_cost := coalesce(app.inventory_cost(v_line, v_currency), v_item.cost_minor, 0);
    v_batch := app.inventory_resolve_batch(p_org, v_item.variant_id, nullif(v_line ->> 'batchId', '')::uuid, v_line -> 'batch', v_cost);
    v_key := v_item.variant_id::text || '|' || coalesce(v_batch::text, '');
    v_prev := v_acc -> v_key;
    v_acc := v_acc || jsonb_build_object(v_key, jsonb_build_object(
      'variantId', v_item.variant_id, 'productId', v_item.product_id, 'unit', v_item.unit, 'tracked', true,
      'reorderLevel', v_item.reorder_level_scaled, 'costMinor', v_item.cost_minor, 'batchId', v_batch,
      'quantity', coalesce((v_prev ->> 'quantity')::bigint, 0) + v_qty,
      'value', coalesce((v_prev ->> 'value')::bigint, 0) + app.inventory_value_of(v_cost, v_qty),
      'unitCost', coalesce((v_prev ->> 'unitCost')::bigint, v_cost),
      'count', coalesce((v_prev ->> 'count')::integer, 0) + 1,
      'serials', coalesce(v_prev -> 'serials', '[]'::jsonb) || coalesce(nullif(v_line -> 'serialNumbers', 'null'::jsonb), '[]'::jsonb)));
  end loop;
  select coalesce(jsonb_agg(value order by (value ->> 'variantId')::uuid, (value ->> 'batchId')::uuid nulls first), '[]'::jsonb)
  into v_merged from jsonb_each(v_acc);
  v_method := app.inventory_method(p_org);
  for v_line in select value from jsonb_array_elements(v_merged) loop
    v_item := app.inventory_item_from_json(v_line);
    v_qty := app.inventory_scaled(v_line ->> 'quantity', 'quantityScaled');
    v_unit_cost := case when (v_line ->> 'count')::integer = 1 then (v_line ->> 'unitCost')::bigint
                        else app.inventory_unit_cost((v_line ->> 'value')::bigint, v_qty) end;
    v_movement := app.inventory_inflow(p_org, v_location, v_item, v_qty, (v_line ->> 'value')::bigint, v_unit_cost,
      nullif(v_line ->> 'batchId', '')::uuid, v_method, v_type, p_reference_type, p_reference_id, null, null, null,
      app.inventory_serials(v_line -> 'serials', v_qty), 'register', coalesce(p_received_at, now()), v_actor);
    v_result := v_result || jsonb_build_object('variantId', v_item.variant_id, 'productId', v_item.product_id, 'unit', v_item.unit,
      'quantityScaled', v_qty::text, 'tracked', true, 'unitCostMinor', v_unit_cost::text, 'totalCostMinor', v_line ->> 'value',
      'batchId', v_line -> 'batchId', 'movementId', v_movement);
    v_total := v_total + (v_line ->> 'value')::bigint;
    v_variants := v_variants || v_item.variant_id;
  end loop;
  perform app.inventory_low_stock_many(p_org, v_location, v_variants, false, null, v_actor);
  return jsonb_build_object('organizationId', p_org, 'referenceType', p_reference_type, 'referenceId', p_reference_id,
    'locationId', v_location, 'replayed', false, 'currency', v_currency, 'totalCostMinor', v_total::text,
    'lines', v_result || v_untracked);
end $$;

-- -----------------------------------------------------------------------------
-- inventory_adjust: inventory.adjust; a reason is required. Lines: [{variantId | productId,
-- kind?: adjustment | damage, deltaScaled (signed) | countedScaled (stock take), unitCostMinor?,
-- currency?, batchId? | batch?, serialNumbers?}], one per variant. Removals follow the
-- organization's negative-stock policy; additions without a cost take the current average.
-- Appends StockAdjusted per movement and StockLow per opened alert. Optional idempotency key.
-- -----------------------------------------------------------------------------
create or replace function public.inventory_adjust(
  p_org uuid,
  p_location uuid,
  p_lines jsonb,
  p_reason text,
  p_idempotency_key text default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_stored jsonb;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_location uuid;
  v_adjustment uuid := gen_random_uuid();
  v_method text;
  v_allow boolean;
  v_currency text;
  v_line jsonb;
  v_item app.inventory_item;
  v_level public.stock_levels;
  v_kind text;
  v_delta bigint;
  v_qty bigint;
  v_serials text[];
  v_batch uuid;
  v_cost bigint;
  v_out record;
  v_movement uuid;
  v_seen uuid[] := '{}';
  v_variants uuid[] := '{}';
  v_movements jsonb := '[]';
  v_m public.stock_movements;
  v_result jsonb;
begin
  v_actor := app.inventory_require(p_org, array['inventory.adjust']);
  if p_idempotency_key is not null then
    perform pg_advisory_xact_lock(hashtextextended('inventory.adjust:' || p_org::text || ':' || p_idempotency_key, 0));
    v_stored := app.idempotency_lookup(p_org::text, 'inventory.adjust', p_idempotency_key);
    if v_stored is not null then
      return v_stored || jsonb_build_object('replayed', true);
    end if;
  end if;
  if length(v_reason) = 0 then
    raise exception 'INVENTORY_REASON_REQUIRED: give a reason for this adjustment';
  end if;
  if length(v_reason) > 500 then
    raise exception 'VALIDATION_FAILED: reasons have at most 500 characters';
  end if;
  perform app.inventory_check_lines(p_lines);
  v_location := app.inventory_location(p_org, p_location);
  v_method := app.inventory_method(p_org);
  v_allow := app.inventory_allows_negative(p_org);
  v_currency := app.inventory_currency(p_org);
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_item := app.inventory_item_of_line(p_org, v_line);
    if not v_item.tracked then
      raise exception 'INVENTORY_NOT_TRACKED: stock is not tracked for variant %', v_item.variant_id;
    end if;
    if v_item.variant_id = any (v_seen) then
      raise exception 'VALIDATION_FAILED: one line per variant (variant % repeats)', v_item.variant_id;
    end if;
    v_seen := v_seen || v_item.variant_id;
    v_kind := coalesce(v_line ->> 'kind', 'adjustment');
    if v_kind not in ('adjustment', 'damage') then
      raise exception 'VALIDATION_FAILED: kind is adjustment or damage';
    end if;
    v_level := app.inventory_lock_position(p_org, v_location, v_item);
    if (v_line ->> 'deltaScaled' is null) = (v_line ->> 'countedScaled' is null) then
      raise exception 'VALIDATION_FAILED: give deltaScaled or countedScaled';
    end if;
    if v_line ->> 'deltaScaled' is not null then
      v_delta := app.inventory_scaled(v_line ->> 'deltaScaled', 'deltaScaled', false, true);
    else
      v_delta := app.inventory_scaled(v_line ->> 'countedScaled', 'countedScaled', true, false) - v_level.on_hand_scaled;
    end if;
    if v_kind = 'damage' and v_delta >= 0 then
      raise exception 'VALIDATION_FAILED: damage removes stock';
    end if;
    continue when v_delta = 0;
    v_qty := abs(v_delta);
    v_serials := app.inventory_serials(v_line -> 'serialNumbers', v_qty);
    if v_delta < 0 then
      v_batch := app.inventory_resolve_batch(p_org, v_item.variant_id, nullif(v_line ->> 'batchId', '')::uuid, v_line -> 'batch', 0, false);
      select * into v_out from app.inventory_outflow(p_org, v_location, v_item, v_qty, v_batch, v_allow, v_method, v_kind,
        'adjustment', v_adjustment, null, null, v_reason, v_serials, 'write_off', v_actor, 'fefo');
      for v_m in
        select m.* from public.stock_movements m
        where m.id in (select (a ->> 'movementId')::uuid from jsonb_array_elements(v_out.o_allocations) a)
        order by m.seq
      loop
        v_movements := v_movements || app.inventory_movement_json(v_m);
      end loop;
    else
      v_cost := app.inventory_cost(v_line, v_currency);
      if v_cost is null then
        v_cost := case when v_level.avg_cost_minor > 0 then v_level.avg_cost_minor
                       when v_level.last_unit_cost_minor is not null then v_level.last_unit_cost_minor
                       else coalesce(v_item.cost_minor, 0) end;
      end if;
      v_batch := app.inventory_resolve_batch(p_org, v_item.variant_id, nullif(v_line ->> 'batchId', '')::uuid, v_line -> 'batch', v_cost);
      v_movement := app.inventory_inflow(p_org, v_location, v_item, v_qty, app.inventory_value_of(v_cost, v_qty), v_cost, v_batch,
        v_method, 'adjustment', 'adjustment', v_adjustment, null, null, v_reason, v_serials, 'register', now(), v_actor);
      select * into v_m from public.stock_movements where id = v_movement;
      v_movements := v_movements || app.inventory_movement_json(v_m);
    end if;
    v_variants := v_variants || v_item.variant_id;
  end loop;
  for v_line in select value from jsonb_array_elements(v_movements) loop
    perform app.append_event('StockAdjusted', 1, p_org, v_actor, jsonb_build_object('organizationId', p_org,
      'locationId', v_line ->> 'locationId', 'productId', v_line ->> 'productId', 'variantId', v_line ->> 'variantId',
      'movementId', v_line ->> 'id', 'delta', jsonb_build_object('scaled', v_line ->> 'quantityScaled', 'unit', v_line ->> 'unit'),
      'reason', v_reason), p_correlation_id);
  end loop;
  v_result := jsonb_build_object('organizationId', p_org, 'adjustmentId', v_adjustment, 'locationId', v_location,
    'replayed', false, 'reason', v_reason, 'movements', v_movements,
    'alerts', app.inventory_low_stock_many(p_org, v_location, v_variants, true, p_correlation_id, v_actor));
  if p_idempotency_key is not null then
    perform app.idempotency_store(p_org::text, 'inventory.adjust', p_idempotency_key, v_result);
  end if;
  return v_result;
end $$;

-- -----------------------------------------------------------------------------
-- Reservations (orders: order.manage; sales orders: quotation.manage). available = on hand -
-- reserved. inventory_reserve holds lines (or, without lines, activates the lines staged when the
-- order was placed); inventory_stage_reservation (worker only) stages lines without holding
-- stock; inventory_release frees pending and active lines. All idempotent by reference.
-- -----------------------------------------------------------------------------
create or replace function public.inventory_reserve(
  p_org uuid,
  p_location uuid,
  p_reference_type text,
  p_reference_id uuid,
  p_lines jsonb default null,
  p_allow_negative boolean default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_allow boolean;
  v_row public.stock_reservations;
  v_level public.stock_levels;
  v_location uuid;
  v_line jsonb;
  v_item app.inventory_item;
  v_acc jsonb := '{}';
  v_prev jsonb;
  v_qty bigint;
begin
  if p_reference_type is null or p_reference_type not in ('order', 'sales_order') or p_reference_id is null then
    raise exception 'INVENTORY_REFERENCE_INVALID: % cannot reserve stock', coalesce(p_reference_type, '<null>');
  end if;
  v_actor := app.inventory_require(p_org, case when p_reference_type = 'order' then array['order.manage'] else array['quotation.manage'] end);
  perform app.inventory_lock_reference(p_org, p_reference_type, p_reference_id);
  v_allow := app.inventory_allows_negative(p_org) and coalesce(p_allow_negative, true);
  if p_lines is null or jsonb_typeof(p_lines) = 'null' then
    if not exists (select 1 from public.stock_reservations where organization_id = p_org and reference_type = p_reference_type
                   and reference_id = p_reference_id and status = 'pending') then
      return app.inventory_reservations_json(p_org, p_reference_type, p_reference_id, exists (
        select 1 from public.stock_reservations where organization_id = p_org and reference_type = p_reference_type and reference_id = p_reference_id));
    end if;
    for v_row in
      select * from public.stock_reservations
      where organization_id = p_org and reference_type = p_reference_type and reference_id = p_reference_id and status = 'pending'
      order by variant_id, seq
      for update
    loop
      perform app.inventory_location(p_org, v_row.location_id);
      v_item := app.inventory_item_of(p_org, v_row.variant_id, null);
      v_level := app.inventory_lock_position(p_org, v_row.location_id, v_item);
      if not v_allow and v_level.on_hand_scaled - v_level.reserved_scaled < v_row.quantity_scaled then
        raise exception 'INSUFFICIENT_STOCK: % available of variant % at location %, % to reserve',
          greatest(v_level.on_hand_scaled - v_level.reserved_scaled, 0), v_row.variant_id, v_row.location_id, v_row.quantity_scaled;
      end if;
      update public.stock_levels set reserved_scaled = reserved_scaled + v_row.quantity_scaled, updated_by = coalesce(v_actor, updated_by)
      where variant_id = v_row.variant_id and location_id = v_row.location_id;
      update public.stock_reservations set status = 'active', updated_by = coalesce(v_actor, updated_by) where id = v_row.id;
    end loop;
    return app.inventory_reservations_json(p_org, p_reference_type, p_reference_id, false);
  end if;
  if exists (select 1 from public.stock_reservations where organization_id = p_org and reference_type = p_reference_type
             and reference_id = p_reference_id and status <> 'pending') then
    return app.inventory_reservations_json(p_org, p_reference_type, p_reference_id, true);
  end if;
  v_location := app.inventory_location(p_org, p_location);
  perform app.inventory_check_lines(p_lines);
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_item := app.inventory_item_of_line(p_org, v_line);
    v_qty := app.inventory_scaled(v_line ->> 'quantityScaled', 'quantityScaled');
    continue when not v_item.tracked;
    v_prev := v_acc -> v_item.variant_id::text;
    v_acc := v_acc || jsonb_build_object(v_item.variant_id::text, jsonb_build_object('variantId', v_item.variant_id,
      'productId', v_item.product_id, 'unit', v_item.unit, 'tracked', true, 'reorderLevel', v_item.reorder_level_scaled,
      'costMinor', v_item.cost_minor, 'quantity', coalesce((v_prev ->> 'quantity')::bigint, 0) + v_qty));
  end loop;
  for v_line in select value from jsonb_each(v_acc) order by (value ->> 'variantId')::uuid loop
    v_item := app.inventory_item_from_json(v_line);
    v_qty := app.inventory_scaled(v_line ->> 'quantity', 'quantityScaled');
    v_level := app.inventory_lock_position(p_org, v_location, v_item);
    if not v_allow and v_level.on_hand_scaled - v_level.reserved_scaled < v_qty then
      raise exception 'INSUFFICIENT_STOCK: % available of variant % at location %, % to reserve',
        greatest(v_level.on_hand_scaled - v_level.reserved_scaled, 0), v_item.variant_id, v_location, v_qty;
    end if;
    update public.stock_levels set reserved_scaled = reserved_scaled + v_qty, updated_by = coalesce(v_actor, updated_by)
    where variant_id = v_item.variant_id and location_id = v_location;
    insert into public.stock_reservations (organization_id, location_id, variant_id, product_id, unit, reference_type, reference_id,
      quantity_scaled, status, created_by, updated_by)
    values (p_org, v_location, v_item.variant_id, v_item.product_id, v_item.unit, p_reference_type, p_reference_id, v_qty, 'active', v_actor, v_actor)
    on conflict (organization_id, reference_type, reference_id, variant_id, location_id)
      do update set quantity_scaled = excluded.quantity_scaled, status = 'active', updated_by = excluded.updated_by;
  end loop;
  return app.inventory_reservations_json(p_org, p_reference_type, p_reference_id, false);
end $$;

create or replace function public.inventory_stage_reservation(
  p_org uuid,
  p_location uuid,
  p_reference_type text,
  p_reference_id uuid,
  p_lines jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_location uuid;
  v_line jsonb;
  v_item app.inventory_item;
  v_acc jsonb := '{}';
  v_prev jsonb;
  v_created integer := 0;
  v_count integer;
begin
  if auth.uid() is not null or app.inventory_is_anonymous() then
    raise exception 'FORBIDDEN: reservations are staged by the event worker' using errcode = '42501';
  end if;
  if p_reference_type is null or p_reference_type not in ('order', 'sales_order') or p_reference_id is null then
    raise exception 'INVENTORY_REFERENCE_INVALID: % cannot reserve stock', coalesce(p_reference_type, '<null>');
  end if;
  perform app.inventory_lock_reference(p_org, p_reference_type, p_reference_id);
  v_location := app.inventory_location(p_org, p_location);
  perform app.inventory_check_lines(p_lines);
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_item := app.inventory_item_of_line(p_org, v_line);
    continue when not v_item.tracked;
    v_prev := v_acc -> v_item.variant_id::text;
    v_acc := v_acc || jsonb_build_object(v_item.variant_id::text, jsonb_build_object('variantId', v_item.variant_id,
      'productId', v_item.product_id, 'unit', v_item.unit,
      'quantity', coalesce((v_prev ->> 'quantity')::bigint, 0) + app.inventory_scaled(v_line ->> 'quantityScaled', 'quantityScaled')));
  end loop;
  for v_line in select value from jsonb_each(v_acc) order by (value ->> 'variantId')::uuid loop
    insert into public.stock_reservations (organization_id, location_id, variant_id, product_id, unit, reference_type, reference_id,
      quantity_scaled, status)
    values (p_org, v_location, (v_line ->> 'variantId')::uuid, (v_line ->> 'productId')::uuid, v_line ->> 'unit', p_reference_type,
      p_reference_id, app.inventory_scaled(v_line ->> 'quantity', 'quantityScaled'), 'pending')
    on conflict (organization_id, reference_type, reference_id, variant_id, location_id) do nothing;
    get diagnostics v_count = row_count;
    v_created := v_created + v_count;
  end loop;
  return app.inventory_reservations_json(p_org, p_reference_type, p_reference_id, v_created = 0);
end $$;

create or replace function public.inventory_release(
  p_org uuid,
  p_reference_type text,
  p_reference_id uuid
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_row public.stock_reservations;
  v_changed integer := 0;
begin
  if p_reference_type is null or p_reference_type not in ('order', 'sales_order') or p_reference_id is null then
    raise exception 'INVENTORY_REFERENCE_INVALID: % cannot release stock', coalesce(p_reference_type, '<null>');
  end if;
  v_actor := app.inventory_require(p_org, case when p_reference_type = 'order' then array['order.manage'] else array['quotation.manage'] end);
  perform app.inventory_lock_reference(p_org, p_reference_type, p_reference_id);
  for v_row in
    select * from public.stock_reservations
    where organization_id = p_org and reference_type = p_reference_type and reference_id = p_reference_id and status in ('pending', 'active')
    order by variant_id, seq
    for update
  loop
    if v_row.status = 'active' then
      perform 1 from public.stock_levels where variant_id = v_row.variant_id and location_id = v_row.location_id for update;
      update public.stock_levels set reserved_scaled = greatest(reserved_scaled - v_row.quantity_scaled, 0), updated_by = coalesce(v_actor, updated_by)
      where variant_id = v_row.variant_id and location_id = v_row.location_id;
    end if;
    update public.stock_reservations set status = 'released', updated_by = coalesce(v_actor, updated_by) where id = v_row.id;
    v_changed := v_changed + 1;
  end loop;
  return app.inventory_reservations_json(p_org, p_reference_type, p_reference_id, v_changed = 0);
end $$;

-- -----------------------------------------------------------------------------
-- inventory_return: brings issued stock back at the cost it left with. credit_note and
-- invoice_void reverse an invoice (invoice.void), order_return reverses an order (order.manage).
-- Never more than the issue sent out across all returns of it (returns of one issue serialise on
-- an advisory lock). Null lines return everything still out; null location returns each unit to
-- the branch it left from. Idempotent by the return's own reference. Appends InventoryReturned.
-- -----------------------------------------------------------------------------
create or replace function public.inventory_return(
  p_org uuid,
  p_location uuid,
  p_reference_type text,
  p_reference_id uuid,
  p_original_type text,
  p_original_id uuid,
  p_lines jsonb default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_target uuid;
  v_currency text;
  v_method text;
  v_line jsonb;
  v_item app.inventory_item;
  v_wanted jsonb := '{}';
  v_prev jsonb;
  v_variant uuid;
  v_quantity bigint;
  v_outstanding bigint;
  v_left bigint;
  v_take bigint;
  v_cost bigint;
  v_slice record;
  v_location uuid;
  v_movement uuid;
  v_index integer;
  v_serials text[];
  v_allocations jsonb;
  v_line_qty bigint;
  v_line_cost bigint;
  v_lines jsonb := '[]';
  v_event_lines jsonb := '[]';
  v_total bigint := 0;
  v_touched jsonb := '[]';
begin
  if p_reference_type is null or p_reference_type not in ('credit_note', 'invoice_void', 'order_return') or p_reference_id is null
     or p_original_id is null
     or p_original_type is distinct from (case p_reference_type when 'order_return' then 'order' else 'invoice' end) then
    raise exception 'INVENTORY_REFERENCE_INVALID: % cannot reverse %', coalesce(p_reference_type, '<null>'), coalesce(p_original_type, '<null>');
  end if;
  v_actor := app.inventory_require(p_org, case when p_reference_type = 'order_return' then array['order.manage'] else array['invoice.void'] end);
  perform app.inventory_lock_reference(p_org, 'return-of:' || p_original_type, p_original_id);
  perform app.inventory_lock_reference(p_org, p_reference_type, p_reference_id);
  v_currency := app.inventory_currency(p_org);
  if exists (select 1 from public.stock_movements where organization_id = p_org and type = 'return'
             and reference_type = p_reference_type and reference_id = p_reference_id) then
    return (with lines as (
        select m.variant_id, min(m.product_id::text)::uuid as product_id, min(m.unit) as unit,
          (array_agg(m.location_id order by m.seq desc))[1] as location_id, sum(m.quantity_scaled)::bigint as quantity,
          sum(m.total_cost_minor)::bigint as cost,
          jsonb_agg(jsonb_build_object('batchId', m.batch_id, 'quantityScaled', m.quantity_scaled::text,
            'totalCostMinor', m.total_cost_minor::text, 'movementId', m.id) order by m.seq) as allocations
        from public.stock_movements m
        where m.organization_id = p_org and m.type = 'return' and m.reference_type = p_reference_type and m.reference_id = p_reference_id
        group by m.variant_id)
      select jsonb_build_object('organizationId', p_org, 'referenceType', p_reference_type, 'referenceId', p_reference_id,
        'originalType', p_original_type, 'originalId', p_original_id, 'replayed', true, 'currency', v_currency,
        'totalCostMinor', coalesce(sum(cost), 0)::text,
        'lines', coalesce(jsonb_agg(jsonb_build_object('variantId', variant_id, 'productId', product_id, 'unit', unit,
          'locationId', location_id, 'quantityScaled', quantity::text, 'unitCostMinor', app.inventory_unit_cost(cost, quantity)::text,
          'totalCostMinor', cost::text, 'allocations', allocations) order by variant_id), '[]'::jsonb))
      from lines);
  end if;
  if p_location is not null then
    v_target := app.inventory_location(p_org, p_location);
  end if;
  if p_lines is null or jsonb_typeof(p_lines) = 'null' then
    for v_variant in
      select distinct variant_id from public.stock_movements
      where organization_id = p_org and type in ('sale', 'prize') and reference_type = p_original_type and reference_id = p_original_id
    loop
      v_wanted := v_wanted || jsonb_build_object(v_variant::text, jsonb_build_object('variantId', v_variant, 'quantity', null, 'serials', '[]'::jsonb));
    end loop;
  else
    perform app.inventory_check_lines(p_lines);
    for v_line in select value from jsonb_array_elements(p_lines) loop
      v_item := app.inventory_item_of_line(p_org, v_line);
      v_prev := v_wanted -> v_item.variant_id::text;
      v_wanted := v_wanted || jsonb_build_object(v_item.variant_id::text, jsonb_build_object('variantId', v_item.variant_id,
        'quantity', coalesce((v_prev ->> 'quantity')::bigint, 0) + app.inventory_scaled(v_line ->> 'quantityScaled', 'quantityScaled'),
        'serials', coalesce(v_prev -> 'serials', '[]'::jsonb) || coalesce(nullif(v_line -> 'serialNumbers', 'null'::jsonb), '[]'::jsonb)));
    end loop;
  end if;
  v_method := app.inventory_method(p_org);
  for v_line in select value from jsonb_each(v_wanted) order by (value ->> 'variantId')::uuid loop
    v_variant := (v_line ->> 'variantId')::uuid;
    v_quantity := (v_line ->> 'quantity')::bigint;
    if v_quantity is not null then
      v_quantity := app.inventory_scaled(v_quantity::text, 'quantityScaled');
    end if;
    select coalesce(sum(i.quantity - coalesce(r.quantity, 0)), 0) into v_outstanding
    from (select batch_id, sum(-quantity_scaled) as quantity from public.stock_movements
          where organization_id = p_org and type in ('sale', 'prize') and reference_type = p_original_type
            and reference_id = p_original_id and variant_id = v_variant group by batch_id) i
    left join (select batch_id, sum(quantity_scaled) as quantity from public.stock_movements
               where organization_id = p_org and type = 'return' and related_type = p_original_type
                 and related_id = p_original_id and variant_id = v_variant group by batch_id) r
      on r.batch_id is not distinct from i.batch_id
    where i.quantity - coalesce(r.quantity, 0) > 0;
    v_quantity := coalesce(v_quantity, v_outstanding);
    if v_quantity > v_outstanding then
      raise exception 'INVENTORY_RETURN_EXCEEDS_ISSUE: % of variant % can still be returned, % requested', v_outstanding, v_variant, v_quantity;
    end if;
    continue when v_quantity = 0;
    v_item := app.inventory_item_of(p_org, v_variant, null);
    v_serials := app.inventory_serials(v_line -> 'serials', v_quantity);
    v_left := v_quantity;
    v_index := 0;
    v_allocations := '[]';
    v_line_qty := 0;
    v_line_cost := 0;
    for v_slice in
      select i.batch_id, i.location_id, (i.quantity - coalesce(r.quantity, 0))::bigint as quantity, (i.cost - coalesce(r.cost, 0))::bigint as cost
      from (select batch_id, (array_agg(location_id order by seq desc))[1] as location_id, sum(-quantity_scaled) as quantity,
                   sum(total_cost_minor) as cost
            from public.stock_movements
            where organization_id = p_org and type in ('sale', 'prize') and reference_type = p_original_type
              and reference_id = p_original_id and variant_id = v_variant group by batch_id) i
      left join (select batch_id, sum(quantity_scaled) as quantity, sum(total_cost_minor) as cost from public.stock_movements
                 where organization_id = p_org and type = 'return' and related_type = p_original_type
                   and related_id = p_original_id and variant_id = v_variant group by batch_id) r
        on r.batch_id is not distinct from i.batch_id
      where i.quantity - coalesce(r.quantity, 0) > 0
      order by i.batch_id nulls last
    loop
      exit when v_left = 0;
      v_take := least(v_left, v_slice.quantity);
      v_cost := app.inventory_share(v_slice.cost, v_take, v_slice.quantity);
      v_location := coalesce(v_target, app.inventory_location(p_org, v_slice.location_id));
      v_movement := app.inventory_inflow(p_org, v_location, v_item, v_take, v_cost, app.inventory_unit_cost(v_cost, v_take),
        v_slice.batch_id, v_method, 'return', p_reference_type, p_reference_id, p_original_type, p_original_id, null,
        case when v_index = 0 then v_serials else '{}'::text[] end, 'return', now(), v_actor);
      v_allocations := v_allocations || jsonb_build_object('batchId', v_slice.batch_id, 'quantityScaled', v_take::text,
        'totalCostMinor', v_cost::text, 'movementId', v_movement);
      v_touched := v_touched || jsonb_build_object('variantId', v_variant, 'locationId', v_location);
      v_left := v_left - v_take;
      v_line_qty := v_line_qty + v_take;
      v_line_cost := v_line_cost + v_cost;
      v_index := v_index + 1;
    end loop;
    v_lines := v_lines || jsonb_build_object('variantId', v_variant, 'productId', v_item.product_id, 'unit', v_item.unit,
      'locationId', v_location, 'quantityScaled', v_line_qty::text, 'unitCostMinor', app.inventory_unit_cost(v_line_cost, v_line_qty)::text,
      'totalCostMinor', v_line_cost::text, 'allocations', v_allocations);
    v_event_lines := v_event_lines || jsonb_build_object('productId', v_item.product_id, 'variantId', v_variant, 'locationId', v_location,
      'quantity', app.inventory_quantity_json(v_line_qty, v_item.unit),
      'unitCost', app.inventory_money(app.inventory_unit_cost(v_line_cost, v_line_qty), v_currency),
      'totalCost', app.inventory_money(v_line_cost, v_currency));
    v_total := v_total + v_line_cost;
  end loop;
  for v_line in select distinct value from jsonb_array_elements(v_touched) loop
    perform app.inventory_low_stock(p_org, (v_line ->> 'locationId')::uuid, (v_line ->> 'variantId')::uuid, false, p_correlation_id, v_actor);
  end loop;
  if jsonb_array_length(v_lines) > 0 then
    perform app.append_event('InventoryReturned', 1, p_org, v_actor, jsonb_build_object('organizationId', p_org,
      'sourceType', p_reference_type, 'sourceId', p_reference_id, 'originalSourceType', p_original_type,
      'originalSourceId', p_original_id, 'lines', v_event_lines, 'totalCost', app.inventory_money(v_total, v_currency)), p_correlation_id);
  end if;
  return jsonb_build_object('organizationId', p_org, 'referenceType', p_reference_type, 'referenceId', p_reference_id,
    'originalType', p_original_type, 'originalId', p_original_id, 'replayed', false, 'currency', v_currency,
    'totalCostMinor', v_total::text, 'lines', v_lines);
end $$;

-- -----------------------------------------------------------------------------
-- Transfers (inventory.transfer): create a numbered draft (series TRF, gapless), dispatch (stock
-- leaves the source at its cost and becomes incoming at the destination), receive in parts (the
-- receipt id is the idempotency key), cancel (a dispatched transfer's in-transit units go back).
-- -----------------------------------------------------------------------------
create or replace function public.inventory_transfer_create(
  p_org uuid,
  p_id uuid,
  p_from_location uuid,
  p_to_location uuid,
  p_lines jsonb,
  p_notes text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_existing public.stock_transfers;
  v_from uuid;
  v_to uuid;
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_line jsonb;
  v_item app.inventory_item;
  v_batch uuid;
  v_key text;
  v_prev jsonb;
  v_acc jsonb := '{}';
  v_order integer := 0;
  v_qty bigint;
  v_no integer := 0;
  v_number text;
  v_org public.organizations;
begin
  v_actor := app.inventory_require(p_org, array['inventory.transfer']);
  if p_id is null then
    raise exception 'VALIDATION_FAILED: transfer id is required';
  end if;
  select * into v_existing from public.stock_transfers where id = p_id;
  if v_existing.id is not null then
    if v_existing.organization_id <> p_org then
      raise exception 'CONFLICT: transfer % already exists', p_id;
    end if;
    return jsonb_build_object('transfer', app.inventory_transfer_json(p_id), 'replayed', true, 'alerts', '[]'::jsonb);
  end if;
  if p_from_location is null or p_to_location is null then
    raise exception 'VALIDATION_FAILED: both locations are required';
  end if;
  v_from := app.inventory_location(p_org, p_from_location);
  v_to := app.inventory_location(p_org, p_to_location, false);
  if v_from = v_to then
    raise exception 'INVENTORY_TRANSFER_SAME_LOCATION: choose two different locations';
  end if;
  if length(coalesce(v_notes, '')) > 1000 then
    raise exception 'VALIDATION_FAILED: notes have at most 1000 characters';
  end if;
  perform app.inventory_check_lines(p_lines);
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_item := app.inventory_item_of_line(p_org, v_line);
    if not v_item.tracked then
      raise exception 'INVENTORY_NOT_TRACKED: stock is not tracked for variant %', v_item.variant_id;
    end if;
    v_batch := app.inventory_resolve_batch(p_org, v_item.variant_id, nullif(v_line ->> 'batchId', '')::uuid, null, 0, false);
    v_key := v_item.variant_id::text || '|' || coalesce(v_batch::text, '');
    v_prev := v_acc -> v_key;
    if v_prev is null then
      v_order := v_order + 1;
    end if;
    v_acc := v_acc || jsonb_build_object(v_key, jsonb_build_object('variantId', v_item.variant_id, 'productId', v_item.product_id,
      'unit', v_item.unit, 'batchId', v_batch, 'order', coalesce((v_prev ->> 'order')::integer, v_order),
      'quantity', coalesce((v_prev ->> 'quantity')::bigint, 0) + app.inventory_scaled(v_line ->> 'quantityScaled', 'quantityScaled'),
      'serials', coalesce(v_prev -> 'serials', '[]'::jsonb) || coalesce(nullif(v_line -> 'serialNumbers', 'null'::jsonb), '[]'::jsonb)));
  end loop;
  select * into v_org from public.organizations where id = p_org;
  v_number := app.next_document_number(p_org, 'transfer',
    app.fiscal_year((now() at time zone v_org.timezone)::date, v_org.fiscal_year_start_month), 'TRF', 4);
  insert into public.stock_transfers (id, organization_id, number, from_location_id, to_location_id, notes, currency, created_by, updated_by)
  values (p_id, p_org, v_number, v_from, v_to, v_notes, app.inventory_currency(p_org), v_actor, v_actor);
  for v_line in select value from jsonb_each(v_acc) order by (value ->> 'order')::integer loop
    v_qty := app.inventory_scaled(v_line ->> 'quantity', 'quantityScaled');
    v_no := v_no + 1;
    insert into public.stock_transfer_lines (transfer_id, organization_id, line_no, variant_id, product_id, unit, quantity_scaled,
      batch_id, serial_numbers, created_by, updated_by)
    values (p_id, p_org, v_no, (v_line ->> 'variantId')::uuid, (v_line ->> 'productId')::uuid, v_line ->> 'unit', v_qty,
      nullif(v_line ->> 'batchId', '')::uuid, app.inventory_serials(v_line -> 'serials', v_qty), v_actor, v_actor);
  end loop;
  return jsonb_build_object('transfer', app.inventory_transfer_json(p_id), 'replayed', false, 'alerts', '[]'::jsonb);
end $$;

-- Loads a transfer for a write: not found (or another tenant's) is reported alike; members need
-- access to the side the action happens at; optional optimistic version check.
create or replace function app.inventory_load_transfer(p_org uuid, p_id uuid, p_side text, p_expected_version integer) returns public.stock_transfers
language plpgsql security definer set search_path = public as $$
declare v public.stock_transfers;
begin
  select * into v from public.stock_transfers where id = p_id and organization_id = p_org for update;
  if v.id is null then
    raise exception 'INVENTORY_TRANSFER_NOT_FOUND: transfer % not found', p_id;
  end if;
  if auth.uid() is not null and not app.has_branch_access(p_org, case when p_side = 'from' then v.from_location_id else v.to_location_id end) then
    raise exception 'FORBIDDEN: no access to the % location of transfer %', p_side, p_id using errcode = '42501';
  end if;
  if p_expected_version is not null and v.version <> p_expected_version then
    raise exception 'CONFLICT: transfer version % does not match expected %', v.version, p_expected_version;
  end if;
  return v;
end $$;
revoke all on function app.inventory_load_transfer(uuid, uuid, text, integer) from public, anon, authenticated;

create or replace function public.inventory_transfer_dispatch(
  p_org uuid,
  p_transfer_id uuid,
  p_expected_version integer default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_transfer public.stock_transfers;
  v_line public.stock_transfer_lines;
  v_item app.inventory_item;
  v_method text;
  v_allow boolean;
  v_out record;
  v_variants uuid[] := '{}';
begin
  v_actor := app.inventory_require(p_org, array['inventory.transfer']);
  v_transfer := app.inventory_load_transfer(p_org, p_transfer_id, 'from', p_expected_version);
  if v_transfer.status <> 'draft' then
    raise exception 'INVALID_STATE_TRANSITION: a % transfer cannot be dispatched', v_transfer.status;
  end if;
  perform app.inventory_location(p_org, v_transfer.from_location_id);
  perform app.inventory_location(p_org, v_transfer.to_location_id, false);
  v_method := app.inventory_method(p_org);
  v_allow := app.inventory_allows_negative(p_org);
  for v_line in select * from public.stock_transfer_lines where transfer_id = p_transfer_id order by variant_id, line_no loop
    v_item := app.inventory_item_of(p_org, v_line.variant_id, null);
    select * into v_out from app.inventory_outflow(p_org, v_transfer.from_location_id, v_item, v_line.quantity_scaled, v_line.batch_id,
      v_allow, v_method, 'transfer_out', 'transfer', p_transfer_id, 'transfer', p_transfer_id, null, v_line.serial_numbers,
      'dispatch', v_actor, 'unbatched');
    update public.stock_transfer_lines
    set value_minor = v_out.o_cost, unit_cost_minor = app.inventory_unit_cost(v_out.o_cost, v_line.quantity_scaled), updated_by = v_actor
    where id = v_line.id;
    perform app.inventory_lock_position(p_org, v_transfer.to_location_id, v_item);
    update public.stock_levels set incoming_scaled = incoming_scaled + v_line.quantity_scaled, updated_by = coalesce(v_actor, updated_by)
    where variant_id = v_line.variant_id and location_id = v_transfer.to_location_id;
    v_variants := v_variants || v_line.variant_id;
  end loop;
  update public.stock_transfers set status = 'dispatched', dispatched_at = now(), dispatched_by = v_actor, updated_by = v_actor
  where id = p_transfer_id;
  return jsonb_build_object('transfer', app.inventory_transfer_json(p_transfer_id), 'replayed', false,
    'alerts', app.inventory_low_stock_many(p_org, v_transfer.from_location_id, v_variants, true, p_correlation_id, v_actor));
end $$;

create or replace function public.inventory_transfer_receive(
  p_org uuid,
  p_transfer_id uuid,
  p_receipt_id uuid,
  p_lines jsonb default null,
  p_expected_version integer default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_transfer public.stock_transfers;
  v_plan jsonb := '{}';
  v_request jsonb;
  v_line public.stock_transfer_lines;
  v_item app.inventory_item;
  v_prev jsonb;
  v_qty bigint;
  v_outstanding bigint;
  v_given text[];
  v_remaining text[];
  v_serials text[];
  v_value bigint;
  v_method text;
  v_variants uuid[] := '{}';
begin
  v_actor := app.inventory_require(p_org, array['inventory.transfer']);
  if p_receipt_id is null then
    raise exception 'VALIDATION_FAILED: receipt id is required';
  end if;
  perform app.inventory_lock_reference(p_org, 'transfer_receipt', p_receipt_id);
  if exists (select 1 from public.stock_movements where organization_id = p_org and reference_type = 'transfer_receipt'
             and reference_id = p_receipt_id) then
    return jsonb_build_object('transfer', app.inventory_transfer_json(p_transfer_id), 'replayed', true, 'alerts', '[]'::jsonb);
  end if;
  v_transfer := app.inventory_load_transfer(p_org, p_transfer_id, 'to', p_expected_version);
  if v_transfer.status <> 'dispatched' then
    raise exception 'INVALID_STATE_TRANSITION: a % transfer cannot be received', v_transfer.status;
  end if;
  perform app.inventory_location(p_org, v_transfer.to_location_id);
  if p_lines is null or jsonb_typeof(p_lines) = 'null' then
    for v_line in select * from public.stock_transfer_lines where transfer_id = p_transfer_id and quantity_scaled > received_scaled loop
      v_plan := v_plan || jsonb_build_object(v_line.id::text, jsonb_build_object('quantity', v_line.quantity_scaled - v_line.received_scaled, 'serials', '[]'::jsonb));
    end loop;
  else
    perform app.inventory_check_lines(p_lines);
    for v_request in select value from jsonb_array_elements(p_lines) loop
      select * into v_line from public.stock_transfer_lines
      where transfer_id = p_transfer_id and id = nullif(v_request ->> 'lineId', '')::uuid;
      if v_line.id is null then
        raise exception 'INVENTORY_TRANSFER_LINE_NOT_FOUND: line % is not part of transfer %', v_request ->> 'lineId', p_transfer_id;
      end if;
      v_prev := v_plan -> v_line.id::text;
      v_qty := coalesce((v_prev ->> 'quantity')::bigint, 0) + app.inventory_scaled(v_request ->> 'quantityScaled', 'quantityScaled');
      if v_qty > v_line.quantity_scaled - v_line.received_scaled then
        raise exception 'INVENTORY_TRANSFER_OVER_RECEIPT: % still in transit on line %, % requested', v_line.quantity_scaled - v_line.received_scaled, v_line.id, v_qty;
      end if;
      v_plan := v_plan || jsonb_build_object(v_line.id::text, jsonb_build_object('quantity', v_qty,
        'serials', coalesce(v_prev -> 'serials', '[]'::jsonb) || coalesce(nullif(v_request -> 'serialNumbers', 'null'::jsonb), '[]'::jsonb)));
    end loop;
  end if;
  v_method := app.inventory_method(p_org);
  for v_line in
    select l.* from public.stock_transfer_lines l
    where l.transfer_id = p_transfer_id and v_plan ? l.id::text order by l.line_no
    for update
  loop
    v_qty := (v_plan -> v_line.id::text ->> 'quantity')::bigint;
    v_outstanding := v_line.quantity_scaled - v_line.received_scaled;
    select coalesce(array_agg(btrim(e)), '{}') into v_given from jsonb_array_elements_text(v_plan -> v_line.id::text -> 'serials') e;
    if cardinality(v_line.serial_numbers) = 0 then
      if cardinality(v_given) > 0 then
        raise exception 'INVENTORY_SERIAL_UNAVAILABLE: line % travelled without serial numbers', v_line.id;
      end if;
      v_serials := '{}';
    else
      select coalesce(array_agg(s order by o), '{}') into v_remaining
      from unnest(v_line.serial_numbers) with ordinality t(s, o) where not (s = any (v_line.received_serials));
      v_serials := case when cardinality(v_given) = 0 and v_qty = v_outstanding then v_remaining else v_given end;
      if cardinality(v_serials) = 0 then
        raise exception 'INVENTORY_SERIAL_COUNT_MISMATCH: say which serial numbers of line % arrived', v_line.id;
      end if;
      v_serials := app.inventory_serials(to_jsonb(v_serials), v_qty);
      if exists (select 1 from unnest(v_serials) s where not (s = any (v_remaining))) then
        raise exception 'INVENTORY_SERIAL_UNAVAILABLE: a serial number is not in transit on line %', v_line.id;
      end if;
    end if;
    v_value := app.inventory_share(v_line.value_minor - v_line.value_received_minor, v_qty, v_outstanding);
    v_item := app.inventory_item_of(p_org, v_line.variant_id, null);
    perform app.inventory_inflow(p_org, v_transfer.to_location_id, v_item, v_qty, v_value, app.inventory_unit_cost(v_value, v_qty),
      v_line.batch_id, v_method, 'transfer_in', 'transfer_receipt', p_receipt_id, 'transfer', p_transfer_id, null, v_serials,
      'receive', now(), v_actor);
    update public.stock_levels set incoming_scaled = greatest(incoming_scaled - v_qty, 0), updated_by = coalesce(v_actor, updated_by)
    where variant_id = v_line.variant_id and location_id = v_transfer.to_location_id;
    update public.stock_transfer_lines
    set received_scaled = received_scaled + v_qty, value_received_minor = value_received_minor + v_value,
        received_serials = received_serials || v_serials, updated_by = v_actor
    where id = v_line.id;
    v_variants := v_variants || v_line.variant_id;
  end loop;
  if not exists (select 1 from public.stock_transfer_lines where transfer_id = p_transfer_id and received_scaled < quantity_scaled) then
    update public.stock_transfers set status = 'received', received_at = now(), updated_by = v_actor where id = p_transfer_id;
  else
    update public.stock_transfers set updated_by = v_actor where id = p_transfer_id;
  end if;
  perform app.inventory_low_stock_many(p_org, v_transfer.to_location_id, v_variants, false, null, v_actor);
  return jsonb_build_object('transfer', app.inventory_transfer_json(p_transfer_id), 'replayed', false, 'alerts', '[]'::jsonb);
end $$;

create or replace function public.inventory_transfer_cancel(
  p_org uuid,
  p_transfer_id uuid,
  p_reason text default null,
  p_expected_version integer default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_transfer public.stock_transfers;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_line public.stock_transfer_lines;
  v_item app.inventory_item;
  v_qty bigint;
  v_value bigint;
  v_serials text[];
  v_method text;
  v_variants uuid[] := '{}';
begin
  v_actor := app.inventory_require(p_org, array['inventory.transfer']);
  v_transfer := app.inventory_load_transfer(p_org, p_transfer_id, 'from', p_expected_version);
  if v_transfer.status not in ('draft', 'dispatched') then
    raise exception 'INVALID_STATE_TRANSITION: a % transfer cannot be cancelled', v_transfer.status;
  end if;
  if length(coalesce(v_reason, '')) > 500 then
    raise exception 'VALIDATION_FAILED: reasons have at most 500 characters';
  end if;
  if v_transfer.status = 'dispatched' then
    perform app.inventory_location(p_org, v_transfer.from_location_id);
    v_method := app.inventory_method(p_org);
    for v_line in
      select * from public.stock_transfer_lines where transfer_id = p_transfer_id and quantity_scaled > received_scaled order by line_no
    loop
      v_qty := v_line.quantity_scaled - v_line.received_scaled;
      v_value := v_line.value_minor - v_line.value_received_minor;
      select coalesce(array_agg(s order by o), '{}') into v_serials
      from unnest(v_line.serial_numbers) with ordinality t(s, o) where not (s = any (v_line.received_serials));
      v_item := app.inventory_item_of(p_org, v_line.variant_id, null);
      perform app.inventory_inflow(p_org, v_transfer.from_location_id, v_item, v_qty, v_value, app.inventory_unit_cost(v_value, v_qty),
        v_line.batch_id, v_method, 'transfer_in', 'transfer_cancel', p_transfer_id, 'transfer', p_transfer_id, 'Transfer cancelled',
        v_serials, 'receive', now(), v_actor);
      update public.stock_levels set incoming_scaled = greatest(incoming_scaled - v_qty, 0), updated_by = coalesce(v_actor, updated_by)
      where variant_id = v_line.variant_id and location_id = v_transfer.to_location_id;
      v_variants := v_variants || v_line.variant_id;
    end loop;
  end if;
  update public.stock_transfers set status = 'cancelled', cancelled_at = now(), cancel_reason = v_reason, updated_by = v_actor
  where id = p_transfer_id;
  perform app.inventory_low_stock_many(p_org, v_transfer.from_location_id, v_variants, false, null, v_actor);
  return jsonb_build_object('transfer', app.inventory_transfer_json(p_transfer_id), 'replayed', false, 'alerts', '[]'::jsonb);
end $$;

create or replace function public.inventory_get_transfer(p_org uuid, p_transfer_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v public.stock_transfers;
begin
  perform app.inventory_require(p_org, array['inventory.view']);
  select * into v from public.stock_transfers where id = p_transfer_id and organization_id = p_org;
  if v.id is null or not (app.inventory_visible(p_org, v.from_location_id) or app.inventory_visible(p_org, v.to_location_id)) then
    return null;
  end if;
  return app.inventory_transfer_json(v.id);
end $$;

create or replace function public.inventory_list_transfers(
  p_org uuid,
  p_status text default null,
  p_location uuid default null,
  p_limit integer default 25,
  p_cursor jsonb default null
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_rows jsonb;
  v_last jsonb;
begin
  perform app.inventory_require(p_org, array['inventory.view']);
  select coalesce(jsonb_agg(r.row_json order by r.created_at desc, r.id desc), '[]'::jsonb) into v_rows
  from (
    select t.id, t.created_at, jsonb_build_object('transfer', app.inventory_transfer_json(t.id),
      'cursor', jsonb_build_object('createdAt', app.inventory_iso(t.created_at), 'id', t.id)) as row_json
    from public.stock_transfers t
    where t.organization_id = p_org
      and (p_status is null or t.status = p_status)
      and (p_location is null or t.from_location_id = p_location or t.to_location_id = p_location)
      and (app.inventory_visible(p_org, t.from_location_id) or app.inventory_visible(p_org, t.to_location_id))
      and (p_cursor is null or (t.created_at, t.id) < ((p_cursor ->> 'createdAt')::timestamptz, (p_cursor ->> 'id')::uuid))
    order by t.created_at desc, t.id desc
    limit v_limit + 1) r;
  v_last := case when jsonb_array_length(v_rows) > v_limit then v_rows -> (v_limit - 1) -> 'cursor' end;
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(e -> 'transfer' order by o) from jsonb_array_elements(v_rows) with ordinality t(e, o) where o <= v_limit), '[]'::jsonb),
    'nextCursor', v_last);
end $$;

-- -----------------------------------------------------------------------------
-- Reorder levels, the low-stock job and settings
-- -----------------------------------------------------------------------------
create or replace function public.inventory_set_reorder_level(
  p_org uuid,
  p_variant_id uuid,
  p_location uuid,
  p_reorder_level_scaled bigint,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_location uuid;
  v_item app.inventory_item;
  v_level public.stock_levels;
  v_result jsonb;
  v_alert public.low_stock_alerts;
begin
  v_actor := app.inventory_require(p_org, array['inventory.adjust']);
  if p_location is null then
    raise exception 'VALIDATION_FAILED: location is required';
  end if;
  v_location := app.inventory_location(p_org, p_location);
  v_item := app.inventory_item_of(p_org, p_variant_id, null);
  if not v_item.tracked then
    raise exception 'INVENTORY_NOT_TRACKED: stock is not tracked for variant %', p_variant_id;
  end if;
  if p_reorder_level_scaled is not null and (p_reorder_level_scaled < 0 or p_reorder_level_scaled > 1000000000000) then
    raise exception 'INVENTORY_INVALID_QUANTITY: reorder level % is out of range', p_reorder_level_scaled;
  end if;
  perform app.inventory_lock_position(p_org, v_location, v_item);
  update public.stock_levels set reorder_level_scaled = p_reorder_level_scaled, updated_by = coalesce(v_actor, updated_by)
  where variant_id = p_variant_id and location_id = v_location;
  v_result := app.inventory_low_stock(p_org, v_location, p_variant_id, true, p_correlation_id, v_actor);
  select * into v_level from public.stock_levels where variant_id = p_variant_id and location_id = v_location;
  if jsonb_typeof(v_result -> 'opened') = 'object' then
    select * into v_alert from public.low_stock_alerts where id = (v_result -> 'opened' ->> 'id')::uuid;
  end if;
  return jsonb_build_object('level', app.inventory_level_json(v_level),
    'alerts', case when v_alert.id is null then '[]'::jsonb else jsonb_build_array(app.inventory_alert_view_json(v_alert)) end);
end $$;

create or replace function public.inventory_check_low_stock(p_org uuid default null, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_level record;
  v_result jsonb;
  v_opened jsonb := '[]';
  v_cleared integer := 0;
begin
  if app.inventory_is_anonymous() then
    raise exception 'UNAUTHENTICATED: sign in to continue' using errcode = '28000';
  end if;
  if auth.uid() is not null then
    if p_org is null then
      raise exception 'FORBIDDEN: members check one organization' using errcode = '42501';
    end if;
    v_actor := app.inventory_require(p_org, array['inventory.adjust']);
  end if;
  for v_level in
    select organization_id, location_id, variant_id from public.stock_levels
    where p_org is null or organization_id = p_org
    order by organization_id, variant_id, location_id
  loop
    perform 1 from public.stock_levels where variant_id = v_level.variant_id and location_id = v_level.location_id for update;
    v_result := app.inventory_low_stock(v_level.organization_id, v_level.location_id, v_level.variant_id, true, p_correlation_id, v_actor);
    if jsonb_typeof(v_result -> 'opened') = 'object' then
      v_opened := v_opened || jsonb_build_array(v_result -> 'opened');
    end if;
    if (v_result ->> 'cleared')::boolean then
      v_cleared := v_cleared + 1;
    end if;
  end loop;
  return jsonb_build_object('opened', v_opened, 'cleared', v_cleared);
end $$;

create or replace function public.inventory_get_settings(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if app.inventory_is_anonymous() then
    raise exception 'UNAUTHENTICATED: sign in to continue' using errcode = '28000';
  end if;
  if auth.uid() is not null and not app.is_member(p_org) then
    raise exception 'FORBIDDEN: not a member of organization %', p_org using errcode = '42501';
  end if;
  return app.inventory_settings_json(p_org);
end $$;

-- Switching the method re-expresses every position of the organization in the same transaction:
-- to FIFO, one layer per position holding its stock at its current value; to weighted average,
-- the layers go (the value already is the pool). ADR-0063.
create or replace function public.inventory_update_settings(
  p_org uuid,
  p_valuation_method text,
  p_allow_negative_stock boolean,
  p_expiry_alert_days integer,
  p_expected_version integer
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_row public.inventory_settings;
  v_previous text;
begin
  v_actor := app.inventory_require(p_org, array['organization.manage']);
  if p_valuation_method is null or p_valuation_method not in ('fifo', 'weighted_average') then
    raise exception 'VALIDATION_FAILED: valuation method is fifo or weighted_average';
  end if;
  if p_allow_negative_stock is null then
    raise exception 'VALIDATION_FAILED: allowNegativeStock is required';
  end if;
  if p_expiry_alert_days is null or p_expiry_alert_days not between 1 and 365 then
    raise exception 'VALIDATION_FAILED: expiry alert days are between 1 and 365';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('inventory.settings:' || p_org::text, 0));
  select * into v_row from public.inventory_settings where organization_id = p_org for update;
  if coalesce(v_row.version, 0) <> coalesce(p_expected_version, -1) then
    raise exception 'CONFLICT: settings version % does not match expected %', coalesce(v_row.version, 0), p_expected_version;
  end if;
  v_previous := coalesce(v_row.valuation_method, 'weighted_average');
  if v_row.organization_id is null then
    insert into public.inventory_settings (organization_id, valuation_method, allow_negative_stock, expiry_alert_days, created_by, updated_by)
    values (p_org, p_valuation_method, p_allow_negative_stock, p_expiry_alert_days, v_actor, v_actor);
  else
    update public.inventory_settings
    set valuation_method = p_valuation_method, allow_negative_stock = p_allow_negative_stock,
        expiry_alert_days = p_expiry_alert_days, updated_by = coalesce(v_actor, updated_by)
    where organization_id = p_org;
  end if;
  if v_previous <> p_valuation_method then
    perform 1 from public.stock_levels where organization_id = p_org for update;
    delete from public.cost_layers where organization_id = p_org;
    if p_valuation_method = 'fifo' then
      insert into public.cost_layers (organization_id, location_id, variant_id, received_at, quantity_received_scaled,
        quantity_remaining_scaled, unit_cost_minor, value_remaining_minor, currency, created_by, updated_by)
      select organization_id, location_id, variant_id, now(), on_hand_scaled, on_hand_scaled,
             app.inventory_unit_cost(value_minor, on_hand_scaled), value_minor, currency, v_actor, v_actor
      from public.stock_levels where organization_id = p_org and on_hand_scaled > 0;
    end if;
  end if;
  return app.inventory_settings_json(p_org);
end $$;

-- -----------------------------------------------------------------------------
-- Read models (security definer with explicit checks: inventory.view and branch scope, without
-- needing product.view for the catalog names)
-- -----------------------------------------------------------------------------
create or replace function public.inventory_list_stock(
  p_org uuid,
  p_location uuid default null,
  p_search text default null,
  p_low_only boolean default false,
  p_variant_ids uuid[] default null,
  p_limit integer default 25,
  p_cursor jsonb default null
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_pattern text;
  v_rows jsonb;
begin
  perform app.inventory_require(p_org, array['inventory.view']);
  if p_location is not null then
    perform app.inventory_location(p_org, p_location);
  end if;
  if p_variant_ids is not null and cardinality(p_variant_ids) > 200 then
    raise exception 'VALIDATION_FAILED: at most 200 variant ids';
  end if;
  v_pattern := case when nullif(btrim(coalesce(p_search, '')), '') is null then null
                    else '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  select coalesce(jsonb_agg(r.row_json order by r.k1, r.k2, r.variant_id, r.location_id), '[]'::jsonb) into v_rows
  from (
    select s.variant_id, s.location_id, lower(p.name) collate "C" as k1, lower(coalesce(v.name, '')) collate "C" as k2,
      jsonb_build_object('level', app.inventory_level_json(s), 'cursor', jsonb_build_object('name', lower(p.name),
        'variantName', lower(coalesce(v.name, '')), 'variantId', s.variant_id, 'locationId', s.location_id)) as row_json
    from public.stock_levels s
    join public.product_variants v on v.id = s.variant_id
    join public.products p on p.id = v.product_id and p.organization_id = v.organization_id
    where s.organization_id = p_org
      and (p_location is null or s.location_id = p_location)
      and (p_variant_ids is null or s.variant_id = any (p_variant_ids))
      and app.inventory_visible(p_org, s.location_id)
      and (v_pattern is null or p.name ilike v_pattern or v.name ilike v_pattern or v.sku ilike v_pattern or v.barcode ilike v_pattern)
      and (not coalesce(p_low_only, false)
           or (coalesce(s.reorder_level_scaled, v.reorder_level_scaled) is not null
               and s.on_hand_scaled <= coalesce(s.reorder_level_scaled, v.reorder_level_scaled)))
      and (p_cursor is null or (lower(p.name) collate "C", lower(coalesce(v.name, '')) collate "C", s.variant_id, s.location_id)
           > ((p_cursor ->> 'name') collate "C", (p_cursor ->> 'variantName') collate "C", (p_cursor ->> 'variantId')::uuid, (p_cursor ->> 'locationId')::uuid))
    order by 3, 4, s.variant_id, s.location_id
    limit v_limit + 1) r;
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(e -> 'level' order by o) from jsonb_array_elements(v_rows) with ordinality t(e, o) where o <= v_limit), '[]'::jsonb),
    'nextCursor', case when jsonb_array_length(v_rows) > v_limit then v_rows -> (v_limit - 1) -> 'cursor' end);
end $$;

create or replace function public.inventory_list_movements(
  p_org uuid,
  p_filters jsonb default '{}',
  p_limit integer default 25,
  p_cursor jsonb default null
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_filters jsonb := coalesce(p_filters, '{}'::jsonb);
  v_location uuid := nullif(v_filters ->> 'locationId', '')::uuid;
  v_rows jsonb;
begin
  perform app.inventory_require(p_org, array['inventory.view']);
  if v_location is not null then
    perform app.inventory_location(p_org, v_location);
  end if;
  select coalesce(jsonb_agg(r.row_json order by r.occurred_at desc, r.id desc), '[]'::jsonb) into v_rows
  from (
    select m.id, m.occurred_at, jsonb_build_object('movement', app.inventory_movement_json(m),
      'cursor', jsonb_build_object('occurredAt', app.inventory_iso(m.occurred_at), 'id', m.id)) as row_json
    from public.stock_movements m
    where m.organization_id = p_org
      and app.inventory_visible(p_org, m.location_id)
      and (v_location is null or m.location_id = v_location)
      and (v_filters ->> 'variantId' is null or m.variant_id = (v_filters ->> 'variantId')::uuid)
      and (v_filters ->> 'type' is null or m.type = v_filters ->> 'type')
      and (v_filters ->> 'referenceType' is null or (m.reference_type = v_filters ->> 'referenceType' and m.reference_id = (v_filters ->> 'referenceId')::uuid))
      and (v_filters ->> 'batchId' is null or m.batch_id = (v_filters ->> 'batchId')::uuid)
      and (v_filters ->> 'from' is null or m.occurred_at >= (v_filters ->> 'from')::timestamptz)
      and (v_filters ->> 'to' is null or m.occurred_at <= (v_filters ->> 'to')::timestamptz)
      and (p_cursor is null or (m.occurred_at, m.id) < ((p_cursor ->> 'occurredAt')::timestamptz, (p_cursor ->> 'id')::uuid))
    order by m.occurred_at desc, m.id desc
    limit v_limit + 1) r;
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(e -> 'movement' order by o) from jsonb_array_elements(v_rows) with ordinality t(e, o) where o <= v_limit), '[]'::jsonb),
    'nextCursor', case when jsonb_array_length(v_rows) > v_limit then v_rows -> (v_limit - 1) -> 'cursor' end);
end $$;

create or replace function public.inventory_valuation(p_org uuid, p_location uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_rows jsonb;
begin
  perform app.inventory_require(p_org, array['inventory.view']);
  if p_location is not null then
    perform app.inventory_location(p_org, p_location);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('variantId', s.variant_id, 'productId', s.product_id, 'locationId', s.location_id,
      'productName', p.name, 'variantName', v.name, 'sku', v.sku, 'unit', s.unit, 'onHandScaled', s.on_hand_scaled::text,
      'valueMinor', s.value_minor::text, 'averageCostMinor', s.avg_cost_minor::text)
    order by lower(p.name) collate "C", s.variant_id, s.location_id), '[]'::jsonb)
  into v_rows
  from public.stock_levels s
  join public.product_variants v on v.id = s.variant_id
  join public.products p on p.id = v.product_id and p.organization_id = v.organization_id
  where s.organization_id = p_org and s.on_hand_scaled <> 0
    and (p_location is null or s.location_id = p_location)
    and app.inventory_visible(p_org, s.location_id);
  return jsonb_build_object('organizationId', p_org, 'method', app.inventory_method(p_org), 'currency', app.inventory_currency(p_org),
    'locationId', p_location, 'rows', v_rows,
    'totalValueMinor', coalesce((select sum((r ->> 'valueMinor')::bigint) from jsonb_array_elements(v_rows) r), 0)::text);
end $$;

create or replace function public.inventory_expiring_batches(p_org uuid, p_days integer, p_location uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.inventory_require(p_org, array['inventory.view']);
  if p_days is null or p_days not between 0 and 3650 then
    raise exception 'VALIDATION_FAILED: days are between 0 and 3650';
  end if;
  if p_location is not null then
    perform app.inventory_location(p_org, p_location);
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('batchId', b.id, 'batchNumber', b.batch_number, 'variantId', b.variant_id,
        'productId', v.product_id, 'productName', p.name, 'variantName', v.name, 'locationId', bs.location_id, 'unit', p.unit,
        'quantityScaled', bs.quantity_scaled::text, 'expiryDate', to_char(b.expiry_date, 'YYYY-MM-DD'),
        'daysToExpiry', b.expiry_date - app.inventory_today())
      order by b.expiry_date, b.batch_number collate "C", bs.location_id)
    from public.batch_stock bs
    join public.batches b on b.id = bs.batch_id
    join public.product_variants v on v.id = b.variant_id
    join public.products p on p.id = v.product_id and p.organization_id = v.organization_id
    where bs.organization_id = p_org and bs.quantity_scaled > 0 and b.expiry_date is not null
      and b.expiry_date <= app.inventory_today() + p_days
      and (p_location is null or bs.location_id = p_location)
      and app.inventory_visible(p_org, bs.location_id)), '[]'::jsonb);
end $$;

create or replace function public.inventory_list_low_stock(p_org uuid, p_location uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.inventory_require(p_org, array['inventory.view']);
  if p_location is not null then
    perform app.inventory_location(p_org, p_location);
  end if;
  return coalesce((
    select jsonb_agg(app.inventory_alert_view_json(a) order by a.alerted_at, a.id)
    from public.low_stock_alerts a
    where a.organization_id = p_org and a.cleared_at is null
      and (p_location is null or a.location_id = p_location)
      and app.inventory_visible(p_org, a.location_id)), '[]'::jsonb);
end $$;

create or replace function public.inventory_lookup_serial(p_org uuid, p_serial text default null, p_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_result jsonb;
begin
  perform app.inventory_require(p_org, array['inventory.view']);
  select jsonb_build_object('id', s.id, 'organizationId', s.organization_id, 'variantId', s.variant_id, 'productId', v.product_id,
      'productName', p.name, 'variantName', v.name, 'serial', s.serial, 'status', s.status, 'locationId', s.location_id,
      'batchId', s.batch_id, 'movementId', s.movement_id, 'updatedAt', app.inventory_iso(s.updated_at))
  into v_result
  from public.serial_numbers s
  join public.product_variants v on v.id = s.variant_id
  join public.products p on p.id = v.product_id and p.organization_id = v.organization_id
  where s.organization_id = p_org
    and ((p_id is not null and s.id = p_id) or (p_id is null and s.serial = btrim(coalesce(p_serial, ''))))
    and app.inventory_visible(p_org, s.location_id);
  return v_result;
end $$;

-- For anyone (marketplace storefronts): whether each listed variant of an active business can be
-- bought. Never quantities; unlisted products and other tenants' variants are simply absent.
create or replace function public.inventory_public_availability(p_org uuid, p_variant_ids uuid[]) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if p_variant_ids is null or cardinality(p_variant_ids) = 0 or cardinality(p_variant_ids) > 200 then
    raise exception 'VALIDATION_FAILED: give between 1 and 200 variant ids';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('variantId', v.id,
        'inStock', not (v.track_inventory and p.type = 'product')
          or coalesce((select sum(s.on_hand_scaled - s.reserved_scaled) from public.stock_levels s
                       join public.branches b on b.id = s.location_id and b.is_active and b.deleted_at is null
                       where s.variant_id = v.id), 0) > 0)
      order by ids.ord)
    from unnest(p_variant_ids) with ordinality ids(id, ord)
    join public.product_variants v on v.id = ids.id and v.organization_id = p_org and v.is_active
    join public.products p on p.id = v.product_id and p.organization_id = v.organization_id
      and p.is_published and p.status = 'active' and p.deleted_at is null
    join public.organizations o on o.id = p_org and o.status = 'active' and o.deleted_at is null), '[]'::jsonb);
end $$;

-- -----------------------------------------------------------------------------
-- Grants: members call the functions (each checks permissions and branch access inside), the
-- worker stages reservations, anyone may ask for public availability.
-- -----------------------------------------------------------------------------
revoke all on function
  app.inventory_issue_replay(uuid, text, uuid, text),
  public.inventory_issue(uuid, uuid, text, uuid, jsonb, boolean, text),
  public.inventory_receive(uuid, uuid, text, uuid, jsonb, timestamptz),
  public.inventory_adjust(uuid, uuid, jsonb, text, text, text),
  public.inventory_reserve(uuid, uuid, text, uuid, jsonb, boolean),
  public.inventory_stage_reservation(uuid, uuid, text, uuid, jsonb),
  public.inventory_release(uuid, text, uuid),
  public.inventory_return(uuid, uuid, text, uuid, text, uuid, jsonb, text),
  public.inventory_transfer_create(uuid, uuid, uuid, uuid, jsonb, text),
  public.inventory_transfer_dispatch(uuid, uuid, integer, text),
  public.inventory_transfer_receive(uuid, uuid, uuid, jsonb, integer),
  public.inventory_transfer_cancel(uuid, uuid, text, integer),
  public.inventory_get_transfer(uuid, uuid),
  public.inventory_list_transfers(uuid, text, uuid, integer, jsonb),
  public.inventory_set_reorder_level(uuid, uuid, uuid, bigint, text),
  public.inventory_check_low_stock(uuid, text),
  public.inventory_get_settings(uuid),
  public.inventory_update_settings(uuid, text, boolean, integer, integer),
  public.inventory_list_stock(uuid, uuid, text, boolean, uuid[], integer, jsonb),
  public.inventory_list_movements(uuid, jsonb, integer, jsonb),
  public.inventory_valuation(uuid, uuid),
  public.inventory_expiring_batches(uuid, integer, uuid),
  public.inventory_list_low_stock(uuid, uuid),
  public.inventory_lookup_serial(uuid, text, uuid),
  public.inventory_public_availability(uuid, uuid[])
from public, anon, authenticated;

grant execute on function
  public.inventory_issue(uuid, uuid, text, uuid, jsonb, boolean, text),
  public.inventory_receive(uuid, uuid, text, uuid, jsonb, timestamptz),
  public.inventory_adjust(uuid, uuid, jsonb, text, text, text),
  public.inventory_reserve(uuid, uuid, text, uuid, jsonb, boolean),
  public.inventory_release(uuid, text, uuid),
  public.inventory_return(uuid, uuid, text, uuid, text, uuid, jsonb, text),
  public.inventory_transfer_create(uuid, uuid, uuid, uuid, jsonb, text),
  public.inventory_transfer_dispatch(uuid, uuid, integer, text),
  public.inventory_transfer_receive(uuid, uuid, uuid, jsonb, integer),
  public.inventory_transfer_cancel(uuid, uuid, text, integer),
  public.inventory_get_transfer(uuid, uuid),
  public.inventory_list_transfers(uuid, text, uuid, integer, jsonb),
  public.inventory_set_reorder_level(uuid, uuid, uuid, bigint, text),
  public.inventory_check_low_stock(uuid, text),
  public.inventory_get_settings(uuid),
  public.inventory_update_settings(uuid, text, boolean, integer, integer),
  public.inventory_list_stock(uuid, uuid, text, boolean, uuid[], integer, jsonb),
  public.inventory_list_movements(uuid, jsonb, integer, jsonb),
  public.inventory_valuation(uuid, uuid),
  public.inventory_expiring_batches(uuid, integer, uuid),
  public.inventory_list_low_stock(uuid, uuid),
  public.inventory_lookup_serial(uuid, text, uuid)
to authenticated, service_role;

grant execute on function public.inventory_stage_reservation(uuid, uuid, text, uuid, jsonb) to service_role;
grant execute on function public.inventory_public_availability(uuid, uuid[]) to anon, authenticated, service_role;
