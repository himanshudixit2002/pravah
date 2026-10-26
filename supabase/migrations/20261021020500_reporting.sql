-- =============================================================================
-- reporting: CQRS-lite read models projected from domain events, the report center (saved
-- filters, schedules, exports), dashboard layouts, platform analytics and dashboard search.
-- See docs/modules/reporting.md and ADR-0127.
--
-- Rules of this file:
--   * Read models store ids of other modules' records, never foreign keys (only tenancy:
--     organizations and auth.users). Search reads other modules' tables only through
--     to_regclass-guarded dynamic SQL.
--   * Every projection write is a service-role function deduped on (event id, aggregate) in
--     reporting_applied_events, atomic with its effect, and order-independent (facts are created
--     by whichever event arrives first; state-like rows follow event time).
--   * Functions raise 'CODE: message'; the TypeScript adapters map CODE to domain errors.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Dedupe ledger and read-model tables (written only by the service role)
-- -----------------------------------------------------------------------------
create table public.reporting_applied_events (
  event_id uuid not null,
  aggregate text not null check (aggregate ~ '^[a-z_]{2,40}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (event_id, aggregate)
);
comment on table public.reporting_applied_events is 'Which (event, aggregate) pairs the projections already applied: additive deltas are applied exactly once per event.';
select app.add_standard_triggers('public.reporting_applied_events');

create table public.rm_daily_sales (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  branch_id uuid,
  day date not null,
  currency char(3) not null,
  invoice_count integer not null default 0,
  subtotal_minor bigint not null default 0,
  discount_minor bigint not null default 0,
  tax_minor bigint not null default 0,
  total_minor bigint not null default 0,
  credit_notes_minor bigint not null default 0,
  credit_notes_taxable_minor bigint not null default 0,
  collected_minor bigint not null default 0,
  collected_by_method jsonb not null default '{}' check (jsonb_typeof(collected_by_method) = 'object'),
  refunds_minor bigint not null default 0,
  order_count integer not null default 0,
  order_value_minor bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint rm_daily_sales_key unique nulls not distinct (organization_id, branch_id, day)
);
comment on table public.rm_daily_sales is 'Sales per organization, branch (null: unassigned) and local day. Invoices count on their issue day; payments, credit notes and refunds on theirs.';
-- explain: KPI and trend scans read one organization over a date range
create index rm_daily_sales_organization_day_idx on public.rm_daily_sales (organization_id, day);
select app.add_standard_triggers('public.rm_daily_sales');

create table public.rm_product_sales (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  branch_id uuid,
  day date not null,
  product_id uuid not null,
  variant_id uuid,
  label text not null default '',
  unit text not null default 'pcs',
  currency char(3) not null,
  quantity_scaled bigint not null default 0,
  revenue_minor bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint rm_product_sales_key unique nulls not distinct (organization_id, branch_id, day, product_id, variant_id)
);
create index rm_product_sales_organization_day_idx on public.rm_product_sales (organization_id, day);
select app.add_standard_triggers('public.rm_product_sales');

create table public.rm_customer_sales (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  branch_id uuid,
  day date not null,
  customer_id uuid not null,
  currency char(3) not null,
  revenue_minor bigint not null default 0,
  invoice_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint rm_customer_sales_key unique nulls not distinct (organization_id, branch_id, day, customer_id)
);
create index rm_customer_sales_organization_day_idx on public.rm_customer_sales (organization_id, day);
select app.add_standard_triggers('public.rm_customer_sales');

create table public.rm_daily_expenses (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  day date not null,
  currency char(3) not null,
  expenses_minor bigint not null default 0,
  expense_tax_minor bigint not null default 0,
  bill_expenses_minor bigint not null default 0,
  purchases_minor bigint not null default 0,
  cogs_minor bigint not null default 0,
  promo_cost_minor bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (organization_id, day)
);
comment on table public.rm_daily_expenses is 'Organization-level costs per day (no branch in the events): expenses, expense bills, stock purchases, COGS, prize cost.';
select app.add_standard_triggers('public.rm_daily_expenses');

-- Facts: what the projections must remember to reverse or attribute later.
create table public.rm_invoice_facts (
  invoice_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  issued boolean not null default false,
  voided boolean not null default false,
  branch_id uuid,
  customer_id uuid,
  day date,
  due_day date,
  currency char(3),
  subtotal_minor bigint,
  discount_minor bigint,
  tax_minor bigint,
  total_minor bigint,
  lines jsonb not null default '[]' check (jsonb_typeof(lines) = 'array'),
  settled_minor bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (not issued or (day is not null and currency is not null and total_minor is not null))
);
comment on table public.rm_invoice_facts is 'One row per invoice, created by whichever event arrives first; counted while issued and not voided.';
-- explain: the ageing snapshot scans counted invoices only
create index rm_invoice_facts_counted_idx on public.rm_invoice_facts (organization_id) where issued and not voided;
select app.add_standard_triggers('public.rm_invoice_facts');

create table public.rm_sales_adjustments (
  event_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('payment', 'credit_note', 'refund')),
  document_type text check (document_type in ('invoice', 'order')),
  document_id uuid,
  day date not null,
  currency char(3) not null,
  amount_minor bigint not null,
  taxable_minor bigint not null default 0,
  method text,
  branch_id uuid,
  branch_resolved boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check ((document_type is null) = (document_id is null))
);
comment on table public.rm_sales_adjustments is 'Payments, credit notes and refunds; unresolved ones sit at branch null until their document''s branch is learnt.';
-- explain: re-homing looks up the pending adjustments of one document
create index rm_sales_adjustments_pending_idx on public.rm_sales_adjustments (document_type, document_id) where not branch_resolved;
select app.add_standard_triggers('public.rm_sales_adjustments');

create table public.rm_orders (
  order_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id uuid,
  placed boolean not null default false,
  branch_id uuid,
  placed_day date,
  total_minor bigint,
  currency char(3),
  status text check (status in ('placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled', 'returned')),
  status_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (not placed or (placed_day is not null and currency is not null))
);
-- explain: open-order counts for "tasks and alerts"
create index rm_orders_organization_status_idx on public.rm_orders (organization_id, status);
select app.add_standard_triggers('public.rm_orders');

create table public.rm_bill_facts (
  bill_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  recorded boolean not null default false,
  vendor_id uuid,
  day date,
  due_day date,
  total_minor bigint,
  currency char(3),
  paid_minor bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (not recorded or (day is not null and currency is not null and total_minor is not null))
);
create index rm_bill_facts_recorded_idx on public.rm_bill_facts (organization_id) where recorded;
select app.add_standard_triggers('public.rm_bill_facts');

create table public.rm_receivables (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('receivable', 'payable')),
  snapshot_date date not null,
  currency char(3) not null,
  total_minor bigint not null default 0,
  bucket_0_30_minor bigint not null default 0,
  bucket_31_60_minor bigint not null default 0,
  bucket_61_90_minor bigint not null default 0,
  bucket_90_plus_minor bigint not null default 0,
  document_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (organization_id, kind, snapshot_date, currency)
);
comment on table public.rm_receivables is 'Daily ageing snapshots of receivables and payables, computed by reporting_snapshot_aging from the invoice and bill facts.';
select app.add_standard_triggers('public.rm_receivables');

create table public.rm_low_stock (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null,
  product_id uuid not null,
  variant_id uuid,
  on_hand_scaled bigint not null,
  reorder_scaled bigint not null,
  unit text not null default 'pcs',
  alerted_at timestamptz not null,
  adjustment_scaled bigint not null default 0,
  estimated_scaled bigint generated always as (on_hand_scaled + adjustment_scaled) stored,
  is_low boolean generated always as (on_hand_scaled + adjustment_scaled <= reorder_scaled) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint rm_low_stock_key unique nulls not distinct (organization_id, location_id, product_id, variant_id)
);
comment on table public.rm_low_stock is 'Items inventory flagged with StockLow; the estimate adds adjustments and receipts made after the alert.';
-- explain: the dashboard lists still-low items, lowest estimate first
create index rm_low_stock_low_idx on public.rm_low_stock (organization_id, estimated_scaled) where is_low;
select app.add_standard_triggers('public.rm_low_stock');

create table public.rm_stock_deltas (
  event_id uuid not null,
  line_no integer not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null,
  product_id uuid not null,
  variant_id uuid,
  delta_scaled bigint not null,
  unit text not null,
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (event_id, line_no)
);
comment on table public.rm_stock_deltas is 'Stock changes kept so a StockLow that arrives late still counts the changes made after it.';
create index rm_stock_deltas_item_idx on public.rm_stock_deltas (organization_id, location_id, product_id, variant_id, occurred_at);
select app.add_standard_triggers('public.rm_stock_deltas');

create table public.rm_campaign_funnel (
  campaign_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text,
  template_key text,
  status text check (status in ('active', 'paused', 'ended')),
  status_at timestamptz,
  starts_at timestamptz,
  ends_at timestamptz,
  rewards_granted integer not null default 0,
  issued integer not null default 0,
  claims_submitted integer not null default 0,
  claimed integer not null default 0,
  claims_rejected integer not null default 0,
  redeemed integer not null default 0,
  coupon_redemptions integer not null default 0,
  expired integer not null default 0,
  revoked integer not null default 0,
  reward_cost_minor bigint not null default 0,
  currency char(3),
  by_branch jsonb not null default '{}' check (jsonb_typeof(by_branch) = 'object'),
  attributed_revenue_minor bigint not null default 0,
  new_customers integer not null default 0,
  returning_customers integer not null default 0,
  derived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.rm_campaign_funnel is 'Funnel counters per campaign (event-maintained) and derived attribution (recomputed by reporting_refresh).';
create index rm_campaign_funnel_organization_status_idx on public.rm_campaign_funnel (organization_id, status, status_at desc);
select app.add_standard_triggers('public.rm_campaign_funnel');

create table public.rm_campaign_invoices (
  campaign_id uuid not null,
  invoice_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (campaign_id, invoice_id)
);
comment on table public.rm_campaign_invoices is 'Invoices a campaign''s vouchers or coupons were redeemed on: their value is the attributed revenue.';
select app.add_standard_triggers('public.rm_campaign_invoices');

create table public.rm_participants (
  scope text not null check (scope in ('campaign', 'draw')),
  scope_id uuid not null,
  customer_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  first_at timestamptz,
  entries bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (scope, scope_id, customer_id)
);
comment on table public.rm_participants is 'Distinct customers per campaign (new versus returning) and per draw (participants, entries).';
select app.add_standard_triggers('public.rm_participants');

create table public.rm_claims (
  claim_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  campaign_id uuid,
  customer_id uuid,
  requires_review boolean not null default false,
  status text check (status in ('submitted', 'approved', 'rejected')),
  status_at timestamptz,
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
-- explain: the claims review queue count
create index rm_claims_review_idx on public.rm_claims (organization_id) where status = 'submitted' and requires_review;
select app.add_standard_triggers('public.rm_claims');

create table public.rm_draws (
  draw_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  campaign_id uuid,
  status text check (status in ('scheduled', 'completed')),
  scheduled_at timestamptz,
  schedule_event_at timestamptz,
  completed_at timestamptz,
  live_entries integer not null default 0,
  final_entries integer,
  participants integer not null default 0,
  winners integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
create index rm_draws_upcoming_idx on public.rm_draws (organization_id, scheduled_at) where status = 'scheduled';
select app.add_standard_triggers('public.rm_draws');

create table public.rm_customers (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id uuid not null,
  first_seen_at timestamptz not null,
  created_day date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (organization_id, customer_id)
);
comment on table public.rm_customers is 'When the business first recorded each customer (CustomerCreated): new-customer counts and campaign new versus returning.';
create index rm_customers_organization_day_idx on public.rm_customers (organization_id, created_day);
select app.add_standard_triggers('public.rm_customers');

-- Platform analytics (platform admins only).
create table public.rm_platform_daily (
  day date primary key,
  signups integer not null default 0,
  new_orgs integer not null default 0,
  active_orgs integer not null default 0,
  invoices integer not null default 0,
  gmv_minor bigint not null default 0,
  campaigns_active integer not null default 0,
  campaigns_activated integer not null default 0,
  vouchers_issued integer not null default 0,
  vouchers_redeemed integer not null default 0,
  online_payments_minor bigint not null default 0,
  billing_revenue_minor bigint not null default 0,
  mrr_minor bigint not null default 0,
  currency char(3) not null default 'INR',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.rm_platform_daily is 'Platform-wide counters per day in the platform currency; campaigns_active and mrr_minor are gauges recorded for the day.';
select app.add_standard_triggers('public.rm_platform_daily');

create table public.rm_platform_org_days (
  day date not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (day, organization_id)
);
select app.add_standard_triggers('public.rm_platform_org_days');

create table public.rm_subscriptions (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  plan_code text not null,
  status text not null check (status in ('trialing', 'active', 'past_due', 'cancelled', 'expired')),
  effective_at timestamptz not null,
  event_id uuid not null,
  mrr_minor bigint not null default 0,
  currency char(3) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
select app.add_standard_triggers('public.rm_subscriptions');

-- -----------------------------------------------------------------------------
-- Report center and dashboard (written by members under RLS)
-- -----------------------------------------------------------------------------
create table public.dashboard_layouts (
  user_id uuid not null references auth.users (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  layout jsonb not null check (jsonb_typeof(layout) = 'array' and jsonb_array_length(layout) between 1 and 16),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (user_id, organization_id)
);
comment on table public.dashboard_layouts is 'Each member''s widget arrangement per organization; validated by the domain, versioned.';
select app.add_standard_triggers('public.dashboard_layouts');

create table public.saved_report_filters (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  report_id text not null check (report_id ~ '^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$'),
  name text not null check (length(trim(name)) between 1 and 80),
  params jsonb not null default '{}' check (jsonb_typeof(params) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
create unique index saved_report_filters_name_key on public.saved_report_filters (organization_id, user_id, report_id, lower(name));
select app.add_standard_triggers('public.saved_report_filters');

create table public.report_schedules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  report_id text not null check (report_id ~ '^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$'),
  name text not null check (length(trim(name)) between 1 and 80),
  params jsonb not null default '{}' check (jsonb_typeof(params) = 'object'),
  format text not null check (format in ('csv', 'xlsx', 'pdf')),
  cadence text not null check (cadence in ('daily', 'weekly', 'monthly')),
  hour integer not null check (hour between 0 and 23),
  minute integer not null default 0 check (minute between 0 and 59),
  day_of_week integer check (day_of_week between 0 and 6),
  day_of_month integer check (day_of_month between 1 and 31),
  time_zone text not null default 'Asia/Kolkata',
  recipients text[] not null check (cardinality(recipients) between 1 and 20),
  next_run_at timestamptz not null,
  last_run_at timestamptz,
  last_status text check (last_status in ('succeeded', 'failed')),
  last_error text,
  is_active boolean not null default true,
  lease_until timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null,
  updated_by uuid,
  check (cadence <> 'weekly' or day_of_week is not null),
  check (cadence <> 'monthly' or day_of_month is not null)
);
comment on table public.report_schedules is 'Scheduled email delivery: leased by the scheduled_reports job, delivered through notifications.';
-- explain: the job claims due, active schedules in slot order
create index report_schedules_due_idx on public.report_schedules (next_run_at) where is_active;
create index report_schedules_organization_idx on public.report_schedules (organization_id);
select app.add_standard_triggers('public.report_schedules');

create table public.report_exports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  report_id text not null check (report_id ~ '^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$'),
  params jsonb not null default '{}' check (jsonb_typeof(params) = 'object'),
  format text not null check (format in ('csv', 'xlsx', 'pdf')),
  status text not null default 'pending' check (status in ('pending', 'running', 'completed', 'failed')),
  file_id uuid,
  row_count integer check (row_count >= 0),
  error text check (error is null or length(error) <= 500),
  requested_by uuid not null references auth.users (id),
  completed_at timestamptz,
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (status <> 'completed' or (file_id is not null and completed_at is not null))
);
-- explain: newest exports first per organization, id as the keyset tiebreaker
create index report_exports_organization_created_idx on public.report_exports (organization_id, created_at desc, id desc);
select app.add_standard_triggers('public.report_exports');

-- -----------------------------------------------------------------------------
-- Monthly view for long trends (refreshed concurrently by reporting_refresh)
-- -----------------------------------------------------------------------------
create materialized view public.mv_kpi_monthly as
  select organization_id,
         branch_id,
         date_trunc('month', day)::date as month,
         currency,
         sum(invoice_count)::bigint as invoice_count,
         sum(subtotal_minor)::bigint as subtotal_minor,
         sum(discount_minor)::bigint as discount_minor,
         sum(tax_minor)::bigint as tax_minor,
         sum(total_minor)::bigint as total_minor,
         sum(credit_notes_minor)::bigint as credit_notes_minor,
         sum(credit_notes_taxable_minor)::bigint as credit_notes_taxable_minor,
         sum(collected_minor)::bigint as collected_minor,
         sum(refunds_minor)::bigint as refunds_minor,
         sum(order_count)::bigint as order_count,
         sum(order_value_minor)::bigint as order_value_minor
  from public.rm_daily_sales
  group by organization_id, branch_id, date_trunc('month', day), currency;
create unique index mv_kpi_monthly_key on public.mv_kpi_monthly (organization_id, branch_id, month, currency) nulls not distinct;
comment on materialized view public.mv_kpi_monthly is 'Monthly sales per organization and branch; no RLS on views, so only security-definer functions read it.';

-- -----------------------------------------------------------------------------
-- Row Level Security. Read models: members with report.view (branch-scoped where rows carry a
-- branch); facts and ledgers: service role only (no policy); platform tables: platform admins;
-- layouts: their owner; filters: owner with report.view; schedules and exports: report.export.
-- -----------------------------------------------------------------------------
alter table public.reporting_applied_events enable row level security;
alter table public.rm_daily_sales enable row level security;
alter table public.rm_product_sales enable row level security;
alter table public.rm_customer_sales enable row level security;
alter table public.rm_daily_expenses enable row level security;
alter table public.rm_invoice_facts enable row level security;
alter table public.rm_sales_adjustments enable row level security;
alter table public.rm_orders enable row level security;
alter table public.rm_bill_facts enable row level security;
alter table public.rm_receivables enable row level security;
alter table public.rm_low_stock enable row level security;
alter table public.rm_stock_deltas enable row level security;
alter table public.rm_campaign_funnel enable row level security;
alter table public.rm_campaign_invoices enable row level security;
alter table public.rm_participants enable row level security;
alter table public.rm_claims enable row level security;
alter table public.rm_draws enable row level security;
alter table public.rm_customers enable row level security;
alter table public.rm_platform_daily enable row level security;
alter table public.rm_platform_org_days enable row level security;
alter table public.rm_subscriptions enable row level security;
alter table public.dashboard_layouts enable row level security;
alter table public.saved_report_filters enable row level security;
alter table public.report_schedules enable row level security;
alter table public.report_exports enable row level security;

create policy rm_daily_sales_select_viewers on public.rm_daily_sales for select to authenticated
  using (app.has_permission(organization_id, 'report.view') and app.has_branch_access(organization_id, branch_id));
create policy rm_product_sales_select_viewers on public.rm_product_sales for select to authenticated
  using (app.has_permission(organization_id, 'report.view') and app.has_branch_access(organization_id, branch_id));
create policy rm_customer_sales_select_viewers on public.rm_customer_sales for select to authenticated
  using (app.has_permission(organization_id, 'report.view') and app.has_branch_access(organization_id, branch_id));
create policy rm_daily_expenses_select_viewers on public.rm_daily_expenses for select to authenticated
  using (app.has_permission(organization_id, 'report.view'));
create policy rm_receivables_select_viewers on public.rm_receivables for select to authenticated
  using (app.has_permission(organization_id, 'report.view'));
create policy rm_orders_select_viewers on public.rm_orders for select to authenticated
  using (app.has_permission(organization_id, 'report.view') and app.has_branch_access(organization_id, branch_id));
create policy rm_low_stock_select_viewers on public.rm_low_stock for select to authenticated
  using (app.has_permission(organization_id, 'report.view') and app.has_branch_access(organization_id, location_id));
create policy rm_campaign_funnel_select_viewers on public.rm_campaign_funnel for select to authenticated
  using (app.has_permission(organization_id, 'report.view'));
create policy rm_claims_select_viewers on public.rm_claims for select to authenticated
  using (app.has_permission(organization_id, 'report.view'));
create policy rm_draws_select_viewers on public.rm_draws for select to authenticated
  using (app.has_permission(organization_id, 'report.view'));

create policy rm_platform_daily_select_admins on public.rm_platform_daily for select to authenticated
  using (app.is_platform_admin());
create policy rm_platform_org_days_select_admins on public.rm_platform_org_days for select to authenticated
  using (app.is_platform_admin());
create policy rm_subscriptions_select_admins on public.rm_subscriptions for select to authenticated
  using (app.is_platform_admin());

create policy dashboard_layouts_owner on public.dashboard_layouts for all to authenticated
  using (user_id = auth.uid() and app.is_member(organization_id))
  with check (user_id = auth.uid() and app.is_member(organization_id));

create policy saved_report_filters_select_owner on public.saved_report_filters for select to authenticated
  using (user_id = auth.uid() and app.has_permission(organization_id, 'report.view'));
create policy saved_report_filters_insert_owner on public.saved_report_filters for insert to authenticated
  with check (user_id = auth.uid() and app.has_permission(organization_id, 'report.view'));
create policy saved_report_filters_delete_owner on public.saved_report_filters for delete to authenticated
  using (user_id = auth.uid() and app.has_permission(organization_id, 'report.view'));

create policy report_schedules_exporters on public.report_schedules for all to authenticated
  using (app.has_permission(organization_id, 'report.export'))
  with check (app.has_permission(organization_id, 'report.export'));

create policy report_exports_select_exporters on public.report_exports for select to authenticated
  using (app.has_permission(organization_id, 'report.export'));
create policy report_exports_insert_requester on public.report_exports for insert to authenticated
  with check (requested_by = auth.uid() and app.has_permission(organization_id, 'report.export'));
create policy report_exports_update_requester on public.report_exports for update to authenticated
  using (requested_by = auth.uid() and app.has_permission(organization_id, 'report.export'))
  with check (requested_by = auth.uid() and app.has_permission(organization_id, 'report.export'));

revoke all on public.mv_kpi_monthly from public, anon, authenticated;
grant select on public.mv_kpi_monthly to service_role;
-- Nothing of this module is public: anonymous visitors read none of it.
revoke all on
  public.reporting_applied_events, public.rm_daily_sales, public.rm_product_sales,
  public.rm_customer_sales, public.rm_daily_expenses, public.rm_invoice_facts,
  public.rm_sales_adjustments, public.rm_orders, public.rm_bill_facts, public.rm_receivables,
  public.rm_low_stock, public.rm_stock_deltas, public.rm_campaign_funnel, public.rm_campaign_invoices,
  public.rm_participants, public.rm_claims, public.rm_draws, public.rm_customers,
  public.rm_platform_daily, public.rm_platform_org_days, public.rm_subscriptions,
  public.dashboard_layouts, public.saved_report_filters, public.report_schedules, public.report_exports
  from anon;
-- Supabase's default privileges also grant authenticated everything on new tables. Members keep
-- exactly the operations a policy covers: reading the projections, and their own report-center
-- rows. The facts and ledgers have no policy and no privilege. The service role (worker, jobs,
-- scheduled reports) keeps plain DML; its writes to projections go through the functions below.
revoke all on
  public.reporting_applied_events, public.rm_daily_sales, public.rm_product_sales,
  public.rm_customer_sales, public.rm_daily_expenses, public.rm_invoice_facts,
  public.rm_sales_adjustments, public.rm_orders, public.rm_bill_facts, public.rm_receivables,
  public.rm_low_stock, public.rm_stock_deltas, public.rm_campaign_funnel, public.rm_campaign_invoices,
  public.rm_participants, public.rm_claims, public.rm_draws, public.rm_customers,
  public.rm_platform_daily, public.rm_platform_org_days, public.rm_subscriptions,
  public.dashboard_layouts, public.saved_report_filters, public.report_schedules, public.report_exports
  from authenticated;
grant select on
  public.rm_daily_sales, public.rm_product_sales, public.rm_customer_sales, public.rm_daily_expenses,
  public.rm_receivables, public.rm_orders, public.rm_low_stock, public.rm_campaign_funnel,
  public.rm_claims, public.rm_draws, public.rm_platform_daily, public.rm_platform_org_days,
  public.rm_subscriptions
  to authenticated;
grant select, insert, update, delete on public.dashboard_layouts, public.report_schedules to authenticated;
grant select, insert, delete on public.saved_report_filters to authenticated;
grant select, insert, update on public.report_exports to authenticated;
grant select, insert, update, delete on
  public.reporting_applied_events, public.rm_daily_sales, public.rm_product_sales,
  public.rm_customer_sales, public.rm_daily_expenses, public.rm_invoice_facts,
  public.rm_sales_adjustments, public.rm_orders, public.rm_bill_facts, public.rm_receivables,
  public.rm_low_stock, public.rm_stock_deltas, public.rm_campaign_funnel, public.rm_campaign_invoices,
  public.rm_participants, public.rm_claims, public.rm_draws, public.rm_customers,
  public.rm_platform_daily, public.rm_platform_org_days, public.rm_subscriptions,
  public.dashboard_layouts, public.saved_report_filters, public.report_schedules, public.report_exports
  to service_role;

-- -----------------------------------------------------------------------------
-- Internal helpers (app schema; executed only inside the functions below)
-- -----------------------------------------------------------------------------

-- Marks (event, aggregate) as applied; false when it already was (the caller then does nothing).
create or replace function app.reporting_claim(p_event_id uuid, p_aggregate text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  insert into public.reporting_applied_events (event_id, aggregate) values (p_event_id, p_aggregate)
  on conflict (event_id, aggregate) do nothing;
  return found;
end $$;

-- Adds two {key: amount} objects (collections per payment method).
create or replace function app.reporting_merge_amounts(p_left jsonb, p_right jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb)
  from (
    select k, sum(v)::bigint as v
    from (
      select key as k, value::bigint as v from jsonb_each_text(coalesce(p_left, '{}'::jsonb))
      union all
      select key, value::bigint from jsonb_each_text(coalesce(p_right, '{}'::jsonb))
    ) amounts
    group by k
  ) merged
$$;

-- Multiplies every amount of a {key: amount} object by p_sign.
create or replace function app.reporting_scale_amounts(p_amounts jsonb, p_sign integer) returns jsonb
language sql immutable set search_path = public as $$
  select coalesce(jsonb_object_agg(key, value::bigint * p_sign), '{}'::jsonb)
  from jsonb_each_text(coalesce(p_amounts, '{}'::jsonb))
$$;

-- Adds signed measures to one daily-sales row; a row holds one currency.
create or replace function app.reporting_add_daily(
  p_org uuid, p_branch uuid, p_day date, p_currency char(3), p_measures jsonb, p_sign integer
) returns void
language plpgsql security definer set search_path = public as $$
declare
  m jsonb := coalesce(p_measures, '{}'::jsonb);
  s integer := p_sign;
begin
  insert into public.rm_daily_sales as d (
    organization_id, branch_id, day, currency, invoice_count, subtotal_minor, discount_minor, tax_minor,
    total_minor, credit_notes_minor, credit_notes_taxable_minor, collected_minor, collected_by_method,
    refunds_minor, order_count, order_value_minor)
  values (
    p_org, p_branch, p_day, p_currency,
    s * coalesce((m ->> 'invoice_count')::integer, 0),
    s * coalesce((m ->> 'subtotal_minor')::bigint, 0),
    s * coalesce((m ->> 'discount_minor')::bigint, 0),
    s * coalesce((m ->> 'tax_minor')::bigint, 0),
    s * coalesce((m ->> 'total_minor')::bigint, 0),
    s * coalesce((m ->> 'credit_notes_minor')::bigint, 0),
    s * coalesce((m ->> 'credit_notes_taxable_minor')::bigint, 0),
    s * coalesce((m ->> 'collected_minor')::bigint, 0),
    app.reporting_scale_amounts(m -> 'collected_by_method', s),
    s * coalesce((m ->> 'refunds_minor')::bigint, 0),
    s * coalesce((m ->> 'order_count')::integer, 0),
    s * coalesce((m ->> 'order_value_minor')::bigint, 0))
  on conflict (organization_id, branch_id, day) do update set
    invoice_count = d.invoice_count + excluded.invoice_count,
    subtotal_minor = d.subtotal_minor + excluded.subtotal_minor,
    discount_minor = d.discount_minor + excluded.discount_minor,
    tax_minor = d.tax_minor + excluded.tax_minor,
    total_minor = d.total_minor + excluded.total_minor,
    credit_notes_minor = d.credit_notes_minor + excluded.credit_notes_minor,
    credit_notes_taxable_minor = d.credit_notes_taxable_minor + excluded.credit_notes_taxable_minor,
    collected_minor = d.collected_minor + excluded.collected_minor,
    collected_by_method = app.reporting_merge_amounts(d.collected_by_method, excluded.collected_by_method),
    refunds_minor = d.refunds_minor + excluded.refunds_minor,
    order_count = d.order_count + excluded.order_count,
    order_value_minor = d.order_value_minor + excluded.order_value_minor
  where d.currency = excluded.currency;
  if not found then
    -- TODO(later-multi-currency): one row per currency instead of refusing the event.
    raise exception 'REPORTING_CURRENCY_MISMATCH: % on % already holds another currency', p_currency, p_day;
  end if;
end $$;

-- Adds (p_sign 1) or removes (-1) a counted invoice from every aggregate it feeds.
create or replace function app.reporting_add_invoice(p_fact public.rm_invoice_facts, p_sign integer) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_line jsonb;
begin
  perform app.reporting_add_daily(p_fact.organization_id, p_fact.branch_id, p_fact.day, p_fact.currency,
    jsonb_build_object('invoice_count', 1, 'subtotal_minor', p_fact.subtotal_minor,
      'discount_minor', p_fact.discount_minor, 'tax_minor', p_fact.tax_minor, 'total_minor', p_fact.total_minor),
    p_sign);
  for v_line in select value from jsonb_array_elements(p_fact.lines) loop
    insert into public.rm_product_sales as p (organization_id, branch_id, day, product_id, variant_id, label, unit,
      currency, quantity_scaled, revenue_minor)
    values (p_fact.organization_id, p_fact.branch_id, p_fact.day, (v_line ->> 'product_id')::uuid,
      (v_line ->> 'variant_id')::uuid, coalesce(v_line ->> 'label', ''), coalesce(v_line ->> 'unit', 'pcs'),
      p_fact.currency, p_sign * (v_line ->> 'quantity_scaled')::bigint, p_sign * (v_line ->> 'revenue_minor')::bigint)
    on conflict (organization_id, branch_id, day, product_id, variant_id) do update set
      quantity_scaled = p.quantity_scaled + excluded.quantity_scaled,
      revenue_minor = p.revenue_minor + excluded.revenue_minor,
      label = case when excluded.revenue_minor > 0 then excluded.label else p.label end
    where p.currency = excluded.currency;
    if not found then
      raise exception 'REPORTING_CURRENCY_MISMATCH: product sales of % hold another currency', p_fact.day;
    end if;
  end loop;
  if p_fact.customer_id is not null then
    insert into public.rm_customer_sales as c (organization_id, branch_id, day, customer_id, currency, revenue_minor, invoice_count)
    values (p_fact.organization_id, p_fact.branch_id, p_fact.day, p_fact.customer_id, p_fact.currency,
      p_sign * p_fact.total_minor, p_sign)
    on conflict (organization_id, branch_id, day, customer_id) do update set
      revenue_minor = c.revenue_minor + excluded.revenue_minor,
      invoice_count = c.invoice_count + excluded.invoice_count
    where c.currency = excluded.currency;
    if not found then
      raise exception 'REPORTING_CURRENCY_MISMATCH: customer sales of % hold another currency', p_fact.day;
    end if;
  end if;
  if p_fact.currency = 'INR' then
    insert into public.rm_platform_daily as pd (day, invoices, gmv_minor)
    values (p_fact.day, p_sign, p_sign * p_fact.total_minor)
    on conflict (day) do update set invoices = pd.invoices + excluded.invoices, gmv_minor = pd.gmv_minor + excluded.gmv_minor;
  end if;
end $$;

-- The daily-sales measures of a stored adjustment.
create or replace function app.reporting_adjustment_measures(p_row public.rm_sales_adjustments) returns jsonb
language sql immutable set search_path = public as $$
  select case p_row.kind
    when 'payment' then jsonb_build_object('collected_minor', p_row.amount_minor,
      'collected_by_method', jsonb_build_object(coalesce(p_row.method, 'other'), p_row.amount_minor))
    when 'credit_note' then jsonb_build_object('credit_notes_minor', p_row.amount_minor,
      'credit_notes_taxable_minor', p_row.taxable_minor)
    else jsonb_build_object('refunds_minor', p_row.amount_minor)
  end
$$;

-- Moves a document's pending adjustments from "unassigned" to the branch just learnt.
create or replace function app.reporting_rehome(p_org uuid, p_document_type text, p_document_id uuid, p_branch uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_row public.rm_sales_adjustments;
begin
  for v_row in
    select * from public.rm_sales_adjustments
    where document_type = p_document_type and document_id = p_document_id and not branch_resolved
      and organization_id = p_org
    order by event_id
    for update
  loop
    if p_branch is not null then
      perform app.reporting_add_daily(p_org, null, v_row.day, v_row.currency, app.reporting_adjustment_measures(v_row), -1);
      perform app.reporting_add_daily(p_org, p_branch, v_row.day, v_row.currency, app.reporting_adjustment_measures(v_row), 1);
    end if;
    update public.rm_sales_adjustments set branch_id = p_branch, branch_resolved = true where event_id = v_row.event_id;
  end loop;
end $$;

-- Records an organization's activity on a day once (distinct active organizations).
create or replace function app.reporting_record_activity(p_day date, p_org uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.rm_platform_org_days (day, organization_id) values (p_day, p_org) on conflict do nothing;
  if found then
    insert into public.rm_platform_daily as pd (day, active_orgs) values (p_day, 1)
    on conflict (day) do update set active_orgs = pd.active_orgs + 1;
  end if;
end $$;

create or replace function app.reporting_foreign(p_what text, p_id uuid) returns void
language plpgsql as $$
begin
  raise exception 'REPORTING_EVENT_INVALID: % % belongs to another organization', p_what, p_id;
end $$;

-- Tie-break ranks: the later lifecycle step wins when two facts carry the same time.
create or replace function app.reporting_order_rank(p_status text) returns integer
language sql immutable as $$
  select array_position(array['placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled', 'returned'], p_status)
$$;

create or replace function app.reporting_campaign_rank(p_status text) returns integer
language sql immutable as $$
  select array_position(array['active', 'paused', 'ended'], p_status)
$$;

-- -----------------------------------------------------------------------------
-- Projection writes (service role: the event worker). Each returns 'applied' or 'duplicate'.
-- -----------------------------------------------------------------------------

-- InvoiceIssued. p_fact: organization_id, invoice_id, branch_id, customer_id, day, due_day,
-- currency, subtotal_minor, discount_minor, tax_minor, total_minor, lines[{product_id, variant_id,
-- label, unit, quantity_scaled, revenue_minor}].
create or replace function public.reporting_apply_invoice_issued(p_event_id uuid, p_fact jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := (p_fact ->> 'organization_id')::uuid;
  v_invoice uuid := (p_fact ->> 'invoice_id')::uuid;
  v_fact public.rm_invoice_facts;
begin
  if not app.reporting_claim(p_event_id, 'invoice') then
    return 'duplicate';
  end if;
  insert into public.rm_invoice_facts (invoice_id, organization_id) values (v_invoice, v_org) on conflict (invoice_id) do nothing;
  select * into v_fact from public.rm_invoice_facts where invoice_id = v_invoice for update;
  if v_fact.organization_id <> v_org then
    perform app.reporting_foreign('invoice', v_invoice);
  end if;
  if v_fact.issued then
    return 'applied';
  end if;
  update public.rm_invoice_facts set
    issued = true,
    branch_id = (p_fact ->> 'branch_id')::uuid,
    customer_id = (p_fact ->> 'customer_id')::uuid,
    day = (p_fact ->> 'day')::date,
    due_day = (p_fact ->> 'due_day')::date,
    currency = p_fact ->> 'currency',
    subtotal_minor = (p_fact ->> 'subtotal_minor')::bigint,
    discount_minor = (p_fact ->> 'discount_minor')::bigint,
    tax_minor = (p_fact ->> 'tax_minor')::bigint,
    total_minor = (p_fact ->> 'total_minor')::bigint,
    lines = coalesce(p_fact -> 'lines', '[]'::jsonb)
  where invoice_id = v_invoice
  returning * into v_fact;
  perform app.reporting_record_activity(v_fact.day, v_org);
  if not v_fact.voided then
    perform app.reporting_add_invoice(v_fact, 1);
  end if;
  perform app.reporting_rehome(v_org, 'invoice', v_invoice, v_fact.branch_id);
  return 'applied';
end $$;

-- InvoiceVoided: reverses the invoice's contribution, or leaves a tombstone if it is not known yet.
create or replace function public.reporting_apply_invoice_voided(p_event_id uuid, p_organization_id uuid, p_invoice_id uuid)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_fact public.rm_invoice_facts;
begin
  if not app.reporting_claim(p_event_id, 'invoice') then
    return 'duplicate';
  end if;
  insert into public.rm_invoice_facts (invoice_id, organization_id) values (p_invoice_id, p_organization_id) on conflict (invoice_id) do nothing;
  select * into v_fact from public.rm_invoice_facts where invoice_id = p_invoice_id for update;
  if v_fact.organization_id <> p_organization_id then
    perform app.reporting_foreign('invoice', p_invoice_id);
  end if;
  if v_fact.voided then
    return 'applied';
  end if;
  if v_fact.issued then
    perform app.reporting_add_invoice(v_fact, -1);
  end if;
  update public.rm_invoice_facts set voided = true where invoice_id = p_invoice_id;
  return 'applied';
end $$;

-- Payments, credit notes and refunds ("upsert deltas" into rm_daily_sales). p_adjustment:
-- organization_id, kind, document_type, document_id, day, currency, amount_minor, taxable_minor, method.
-- The document row is created (or locked) first, so a concurrent InvoiceIssued / OrderPlaced either
-- sees this adjustment when it re-homes or is seen by it.
create or replace function public.reporting_apply_daily_sales(p_event_id uuid, p_adjustment jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := (p_adjustment ->> 'organization_id')::uuid;
  v_type text := p_adjustment ->> 'document_type';
  v_document uuid := (p_adjustment ->> 'document_id')::uuid;
  v_owner uuid;
  v_known boolean := true;
  v_branch uuid;
  v_row public.rm_sales_adjustments;
begin
  if not app.reporting_claim(p_event_id, 'sales_adjustment') then
    return 'duplicate';
  end if;
  if v_type = 'invoice' then
    insert into public.rm_invoice_facts (invoice_id, organization_id) values (v_document, v_org) on conflict (invoice_id) do nothing;
    select organization_id, issued, branch_id into v_owner, v_known, v_branch
      from public.rm_invoice_facts where invoice_id = v_document for update;
  elsif v_type = 'order' then
    insert into public.rm_orders (order_id, organization_id) values (v_document, v_org) on conflict (order_id) do nothing;
    select organization_id, placed, branch_id into v_owner, v_known, v_branch
      from public.rm_orders where order_id = v_document for update;
  end if;
  if v_owner is not null and v_owner <> v_org then
    perform app.reporting_foreign(v_type, v_document);
  end if;
  insert into public.rm_sales_adjustments (event_id, organization_id, kind, document_type, document_id, day, currency,
    amount_minor, taxable_minor, method, branch_id, branch_resolved)
  values (p_event_id, v_org, p_adjustment ->> 'kind', v_type, v_document, (p_adjustment ->> 'day')::date,
    p_adjustment ->> 'currency', (p_adjustment ->> 'amount_minor')::bigint,
    coalesce((p_adjustment ->> 'taxable_minor')::bigint, 0), p_adjustment ->> 'method',
    case when v_known then v_branch end, v_known)
  returning * into v_row;
  perform app.reporting_add_daily(v_org, v_row.branch_id, v_row.day, v_row.currency, app.reporting_adjustment_measures(v_row), 1);
  if v_type = 'invoice' and v_row.kind in ('payment', 'credit_note') then
    update public.rm_invoice_facts set settled_minor = settled_minor + v_row.amount_minor where invoice_id = v_document;
  end if;
  return 'applied';
end $$;

-- OrderPlaced / OrderStatusChanged. p_change: organization_id, order_id, customer_id, status, at,
-- placement {branch_id, day, total_minor, currency} or null.
create or replace function public.reporting_apply_order(p_event_id uuid, p_change jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := (p_change ->> 'organization_id')::uuid;
  v_order uuid := (p_change ->> 'order_id')::uuid;
  v_status text := p_change ->> 'status';
  v_at timestamptz := (p_change ->> 'at')::timestamptz;
  v_placement jsonb := nullif(p_change -> 'placement', 'null'::jsonb);
  v_row public.rm_orders;
  v_learnt boolean;
begin
  if not app.reporting_claim(p_event_id, 'order') then
    return 'duplicate';
  end if;
  insert into public.rm_orders (order_id, organization_id) values (v_order, v_org) on conflict (order_id) do nothing;
  select * into v_row from public.rm_orders where order_id = v_order for update;
  if v_row.organization_id <> v_org then
    perform app.reporting_foreign('order', v_order);
  end if;
  v_learnt := v_placement is not null and not v_row.placed;
  update public.rm_orders set
    customer_id = coalesce(customer_id, (p_change ->> 'customer_id')::uuid),
    status = case when status is null or v_at > status_at
      or (v_at = status_at and app.reporting_order_rank(v_status) > app.reporting_order_rank(status)) then v_status else status end,
    status_at = case when status is null or v_at > status_at
      or (v_at = status_at and app.reporting_order_rank(v_status) > app.reporting_order_rank(status)) then v_at else status_at end,
    placed = placed or v_learnt,
    branch_id = case when v_learnt then (v_placement ->> 'branch_id')::uuid else branch_id end,
    placed_day = case when v_learnt then (v_placement ->> 'day')::date else placed_day end,
    total_minor = case when v_learnt then (v_placement ->> 'total_minor')::bigint else total_minor end,
    currency = case when v_learnt then v_placement ->> 'currency' else currency end
  where order_id = v_order
  returning * into v_row;
  if v_learnt then
    perform app.reporting_add_daily(v_org, v_row.branch_id, v_row.placed_day, v_row.currency,
      jsonb_build_object('order_count', 1, 'order_value_minor', v_row.total_minor), 1);
    perform app.reporting_rehome(v_org, 'order', v_order, v_row.branch_id);
  end if;
  return 'applied';
end $$;

-- Expenses, bill expense lines, purchases, COGS and prize cost (organization level).
create or replace function public.reporting_apply_expense(p_event_id uuid, p_delta jsonb) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not app.reporting_claim(p_event_id, 'expense') then
    return 'duplicate';
  end if;
  insert into public.rm_daily_expenses as e (organization_id, day, currency, expenses_minor, expense_tax_minor,
    bill_expenses_minor, purchases_minor, cogs_minor, promo_cost_minor)
  values ((p_delta ->> 'organization_id')::uuid, (p_delta ->> 'day')::date, p_delta ->> 'currency',
    coalesce((p_delta ->> 'expenses_minor')::bigint, 0), coalesce((p_delta ->> 'expense_tax_minor')::bigint, 0),
    coalesce((p_delta ->> 'bill_expenses_minor')::bigint, 0), coalesce((p_delta ->> 'purchases_minor')::bigint, 0),
    coalesce((p_delta ->> 'cogs_minor')::bigint, 0), coalesce((p_delta ->> 'promo_cost_minor')::bigint, 0))
  on conflict (organization_id, day) do update set
    expenses_minor = e.expenses_minor + excluded.expenses_minor,
    expense_tax_minor = e.expense_tax_minor + excluded.expense_tax_minor,
    bill_expenses_minor = e.bill_expenses_minor + excluded.bill_expenses_minor,
    purchases_minor = e.purchases_minor + excluded.purchases_minor,
    cogs_minor = e.cogs_minor + excluded.cogs_minor,
    promo_cost_minor = e.promo_cost_minor + excluded.promo_cost_minor
  where e.currency = excluded.currency;
  if not found then
    raise exception 'REPORTING_CURRENCY_MISMATCH: costs of % hold another currency', p_delta ->> 'day';
  end if;
  return 'applied';
end $$;

-- VendorBillRecorded / VendorBillPaid. p_change: kind recorded|paid, organization_id, bill_id,
-- vendor_id, day, due_day, total_minor, currency (recorded) or amount_minor (paid).
create or replace function public.reporting_apply_bill(p_event_id uuid, p_change jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := (p_change ->> 'organization_id')::uuid;
  v_bill uuid := (p_change ->> 'bill_id')::uuid;
  v_owner uuid;
begin
  if not app.reporting_claim(p_event_id, 'bill') then
    return 'duplicate';
  end if;
  insert into public.rm_bill_facts (bill_id, organization_id) values (v_bill, v_org) on conflict (bill_id) do nothing;
  select organization_id into v_owner from public.rm_bill_facts where bill_id = v_bill for update;
  if v_owner <> v_org then
    perform app.reporting_foreign('bill', v_bill);
  end if;
  if p_change ->> 'kind' = 'recorded' then
    update public.rm_bill_facts set recorded = true, vendor_id = (p_change ->> 'vendor_id')::uuid,
      day = (p_change ->> 'day')::date, due_day = (p_change ->> 'due_day')::date,
      total_minor = (p_change ->> 'total_minor')::bigint, currency = p_change ->> 'currency'
    where bill_id = v_bill and not recorded;
  else
    update public.rm_bill_facts set paid_minor = paid_minor + (p_change ->> 'amount_minor')::bigint where bill_id = v_bill;
  end if;
  return 'applied';
end $$;

-- StockLow (kind snapshot) / StockAdjusted and GoodsReceived (kind deltas). Changes to one item
-- are serialised with an advisory lock, so a snapshot and a delta never miss each other.
create or replace function public.reporting_apply_stock(p_event_id uuid, p_change jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_item jsonb;
  v_line_no integer;
  v_at timestamptz;
  v_adjustment bigint;
begin
  if not app.reporting_claim(p_event_id, 'stock') then
    return 'duplicate';
  end if;
  if p_change ->> 'kind' = 'snapshot' then
    v_item := p_change -> 'item';
    v_at := (p_change ->> 'at')::timestamptz;
    perform pg_advisory_xact_lock(hashtextextended(concat_ws('|', v_item ->> 'organization_id', v_item ->> 'location_id',
      v_item ->> 'product_id', coalesce(v_item ->> 'variant_id', '')), 0));
    select coalesce(sum(delta_scaled), 0) into v_adjustment from public.rm_stock_deltas
      where organization_id = (v_item ->> 'organization_id')::uuid and location_id = (v_item ->> 'location_id')::uuid
        and product_id = (v_item ->> 'product_id')::uuid and variant_id is not distinct from (v_item ->> 'variant_id')::uuid
        and occurred_at > v_at;
    insert into public.rm_low_stock as s (organization_id, location_id, product_id, variant_id, on_hand_scaled,
      reorder_scaled, unit, alerted_at, adjustment_scaled)
    values ((v_item ->> 'organization_id')::uuid, (v_item ->> 'location_id')::uuid, (v_item ->> 'product_id')::uuid,
      (v_item ->> 'variant_id')::uuid, (p_change ->> 'on_hand_scaled')::bigint, (p_change ->> 'reorder_scaled')::bigint,
      p_change ->> 'unit', v_at, v_adjustment)
    on conflict (organization_id, location_id, product_id, variant_id) do update set
      on_hand_scaled = excluded.on_hand_scaled, reorder_scaled = excluded.reorder_scaled, unit = excluded.unit,
      alerted_at = excluded.alerted_at, adjustment_scaled = excluded.adjustment_scaled
    where excluded.alerted_at > s.alerted_at;
    return 'applied';
  end if;
  for v_item, v_line_no in select value, ordinality::integer from jsonb_array_elements(p_change -> 'deltas') with ordinality loop
    perform pg_advisory_xact_lock(hashtextextended(concat_ws('|', v_item ->> 'organization_id', v_item ->> 'location_id',
      v_item ->> 'product_id', coalesce(v_item ->> 'variant_id', '')), 0));
    insert into public.rm_stock_deltas (event_id, line_no, organization_id, location_id, product_id, variant_id,
      delta_scaled, unit, occurred_at)
    values (p_event_id, v_line_no, (v_item ->> 'organization_id')::uuid, (v_item ->> 'location_id')::uuid,
      (v_item ->> 'product_id')::uuid, (v_item ->> 'variant_id')::uuid, (v_item ->> 'delta_scaled')::bigint,
      v_item ->> 'unit', (v_item ->> 'at')::timestamptz);
    update public.rm_low_stock set adjustment_scaled = adjustment_scaled + (v_item ->> 'delta_scaled')::bigint
    where organization_id = (v_item ->> 'organization_id')::uuid and location_id = (v_item ->> 'location_id')::uuid
      and product_id = (v_item ->> 'product_id')::uuid and variant_id is not distinct from (v_item ->> 'variant_id')::uuid
      and alerted_at < (v_item ->> 'at')::timestamptz;
  end loop;
  return 'applied';
end $$;

-- Campaign events. p_change: organization_id, campaign_id, at, status {status, details} | null,
-- increments {rewards_granted, issued, ...}, reward_cost_minor, currency, branch {key, redeemed,
-- reward_cost_minor} | null, participant | null, invoice_id | null.
create or replace function app.reporting_campaign_change(p_change jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := (p_change ->> 'organization_id')::uuid;
  v_campaign uuid := (p_change ->> 'campaign_id')::uuid;
  v_at timestamptz := (p_change ->> 'at')::timestamptz;
  v_status jsonb := nullif(p_change -> 'status', 'null'::jsonb);
  v_details jsonb := nullif(v_status -> 'details', 'null'::jsonb);
  v_branch jsonb := nullif(p_change -> 'branch', 'null'::jsonb);
  i jsonb := coalesce(p_change -> 'increments', '{}'::jsonb);
  v_row public.rm_campaign_funnel;
  v_wins boolean;
begin
  insert into public.rm_campaign_funnel (campaign_id, organization_id) values (v_campaign, v_org) on conflict (campaign_id) do nothing;
  select * into v_row from public.rm_campaign_funnel where campaign_id = v_campaign for update;
  if v_row.organization_id <> v_org then
    perform app.reporting_foreign('campaign', v_campaign);
  end if;
  if v_row.currency is not null and p_change ->> 'currency' is not null and v_row.currency <> p_change ->> 'currency' then
    raise exception 'REPORTING_CURRENCY_MISMATCH: campaign % is in %', v_campaign, v_row.currency;
  end if;
  v_wins := v_status is not null and (v_row.status is null or v_at > v_row.status_at
    or (v_at = v_row.status_at and app.reporting_campaign_rank(v_status ->> 'status') > app.reporting_campaign_rank(v_row.status)));
  update public.rm_campaign_funnel set
    status = case when v_wins then v_status ->> 'status' else status end,
    status_at = case when v_wins then v_at else status_at end,
    name = case when v_details is not null and (v_wins or name is null) then v_details ->> 'name' else name end,
    template_key = case when v_details is not null and (v_wins or name is null) then v_details ->> 'template_key' else template_key end,
    starts_at = case when v_details is not null and (v_wins or name is null) then (v_details ->> 'starts_at')::timestamptz else starts_at end,
    ends_at = case when v_details is not null and (v_wins or name is null) then (v_details ->> 'ends_at')::timestamptz else ends_at end,
    rewards_granted = rewards_granted + coalesce((i ->> 'rewards_granted')::integer, 0),
    issued = issued + coalesce((i ->> 'issued')::integer, 0),
    claims_submitted = claims_submitted + coalesce((i ->> 'claims_submitted')::integer, 0),
    claimed = claimed + coalesce((i ->> 'claimed')::integer, 0),
    claims_rejected = claims_rejected + coalesce((i ->> 'claims_rejected')::integer, 0),
    redeemed = redeemed + coalesce((i ->> 'redeemed')::integer, 0),
    coupon_redemptions = coupon_redemptions + coalesce((i ->> 'coupon_redemptions')::integer, 0),
    expired = expired + coalesce((i ->> 'expired')::integer, 0),
    revoked = revoked + coalesce((i ->> 'revoked')::integer, 0),
    reward_cost_minor = reward_cost_minor + coalesce((p_change ->> 'reward_cost_minor')::bigint, 0),
    currency = coalesce(currency, p_change ->> 'currency'),
    by_branch = case when v_branch is null then by_branch else by_branch || jsonb_build_object(v_branch ->> 'key',
      jsonb_build_object(
        'redeemed', coalesce((by_branch -> (v_branch ->> 'key') ->> 'redeemed')::integer, 0) + (v_branch ->> 'redeemed')::integer,
        'reward_cost_minor', coalesce((by_branch -> (v_branch ->> 'key') ->> 'reward_cost_minor')::bigint, 0)
          + (v_branch ->> 'reward_cost_minor')::bigint)) end
  where campaign_id = v_campaign;
  if p_change ->> 'participant' is not null then
    insert into public.rm_participants as p (scope, scope_id, customer_id, organization_id, first_at)
    values ('campaign', v_campaign, (p_change ->> 'participant')::uuid, v_org, v_at)
    on conflict (scope, scope_id, customer_id) do update set first_at = least(p.first_at, excluded.first_at);
  end if;
  if p_change ->> 'invoice_id' is not null then
    insert into public.rm_campaign_invoices (campaign_id, invoice_id, organization_id)
    values (v_campaign, (p_change ->> 'invoice_id')::uuid, v_org) on conflict do nothing;
  end if;
end $$;

create or replace function public.reporting_apply_campaign(p_event_id uuid, p_change jsonb) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not app.reporting_claim(p_event_id, 'campaign') then
    return 'duplicate';
  end if;
  perform app.reporting_campaign_change(p_change);
  return 'applied';
end $$;

-- Claims. p_change: kind submitted|approved|rejected, organization_id, claim_id, campaign_id,
-- customer_id, requires_review | null, at. A decision outranks the submission; between decisions
-- the later wins. The campaign's claim counter moves in the same transaction.
create or replace function public.reporting_apply_claim(p_event_id uuid, p_change jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := (p_change ->> 'organization_id')::uuid;
  v_claim uuid := (p_change ->> 'claim_id')::uuid;
  v_kind text := p_change ->> 'kind';
  v_at timestamptz := (p_change ->> 'at')::timestamptz;
  v_row public.rm_claims;
  v_wins boolean;
begin
  if not app.reporting_claim(p_event_id, 'claim') then
    return 'duplicate';
  end if;
  insert into public.rm_claims (claim_id, organization_id) values (v_claim, v_org) on conflict (claim_id) do nothing;
  select * into v_row from public.rm_claims where claim_id = v_claim for update;
  if v_row.organization_id <> v_org then
    perform app.reporting_foreign('claim', v_claim);
  end if;
  v_wins := v_row.status is null or (v_kind <> 'submitted' and (v_row.status = 'submitted' or v_at > v_row.status_at));
  update public.rm_claims set
    campaign_id = coalesce(campaign_id, (p_change ->> 'campaign_id')::uuid),
    customer_id = coalesce(customer_id, (p_change ->> 'customer_id')::uuid),
    requires_review = coalesce((p_change ->> 'requires_review')::boolean, requires_review),
    submitted_at = case when v_kind = 'submitted' then v_at else submitted_at end,
    status = case when v_wins then v_kind else status end,
    status_at = case when v_wins then v_at else status_at end
  where claim_id = v_claim;
  if p_change ->> 'campaign_id' is not null then
    perform app.reporting_campaign_change(jsonb_build_object(
      'organization_id', v_org, 'campaign_id', p_change ->> 'campaign_id', 'at', v_at,
      'increments', jsonb_build_object(case v_kind when 'submitted' then 'claims_submitted'
        when 'approved' then 'claimed' else 'claims_rejected' end, 1)));
  end if;
  return 'applied';
end $$;

-- Draws. p_change: kind scheduled|completed|entries, organization_id, draw_id, campaign_id,
-- scheduled_at + at | completed_at + entry_count + winner_count | customer_id + entries.
create or replace function public.reporting_apply_draw(p_event_id uuid, p_change jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := (p_change ->> 'organization_id')::uuid;
  v_draw uuid := (p_change ->> 'draw_id')::uuid;
  v_kind text := p_change ->> 'kind';
  v_owner uuid;
  v_new boolean;
begin
  if not app.reporting_claim(p_event_id, 'draw') then
    return 'duplicate';
  end if;
  insert into public.rm_draws (draw_id, organization_id) values (v_draw, v_org) on conflict (draw_id) do nothing;
  select organization_id into v_owner from public.rm_draws where draw_id = v_draw for update;
  if v_owner <> v_org then
    perform app.reporting_foreign('draw', v_draw);
  end if;
  update public.rm_draws set campaign_id = coalesce(campaign_id, (p_change ->> 'campaign_id')::uuid) where draw_id = v_draw;
  if v_kind = 'scheduled' then
    update public.rm_draws set
      status = case when status = 'completed' then status else 'scheduled' end,
      scheduled_at = case when schedule_event_at is null or (p_change ->> 'at')::timestamptz > schedule_event_at
        then (p_change ->> 'scheduled_at')::timestamptz else scheduled_at end,
      schedule_event_at = case when schedule_event_at is null or (p_change ->> 'at')::timestamptz > schedule_event_at
        then (p_change ->> 'at')::timestamptz else schedule_event_at end
    where draw_id = v_draw;
  elsif v_kind = 'completed' then
    update public.rm_draws set status = 'completed', completed_at = (p_change ->> 'completed_at')::timestamptz,
      final_entries = (p_change ->> 'entry_count')::integer, winners = (p_change ->> 'winner_count')::integer
    where draw_id = v_draw;
  else
    insert into public.rm_participants as p (scope, scope_id, customer_id, organization_id, entries)
    values ('draw', v_draw, (p_change ->> 'customer_id')::uuid, v_org, (p_change ->> 'entries')::bigint)
    on conflict (scope, scope_id, customer_id) do update set entries = p.entries + excluded.entries
    returning (xmax = 0) into v_new;
    update public.rm_draws set live_entries = live_entries + (p_change ->> 'entries')::integer,
      participants = participants + case when v_new then 1 else 0 end
    where draw_id = v_draw;
  end if;
  return 'applied';
end $$;

-- CustomerCreated: the earliest creation time wins.
create or replace function public.reporting_apply_customer(
  p_event_id uuid, p_organization_id uuid, p_customer_id uuid, p_created_at timestamptz, p_created_day date
) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not app.reporting_claim(p_event_id, 'customer') then
    return 'duplicate';
  end if;
  insert into public.rm_customers as c (organization_id, customer_id, first_seen_at, created_day)
  values (p_organization_id, p_customer_id, p_created_at, p_created_day)
  on conflict (organization_id, customer_id) do update set first_seen_at = excluded.first_seen_at, created_day = excluded.created_day
  where excluded.first_seen_at < c.first_seen_at;
  return 'applied';
end $$;

-- Platform counters. p_delta: day, signups, new_orgs, campaigns_activated, vouchers_issued,
-- vouchers_redeemed, online_payments_minor, billing_revenue_minor.
create or replace function public.reporting_apply_platform(p_event_id uuid, p_delta jsonb) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not app.reporting_claim(p_event_id, 'platform') then
    return 'duplicate';
  end if;
  insert into public.rm_platform_daily as pd (day, signups, new_orgs, campaigns_activated, vouchers_issued,
    vouchers_redeemed, online_payments_minor, billing_revenue_minor)
  values ((p_delta ->> 'day')::date, coalesce((p_delta ->> 'signups')::integer, 0), coalesce((p_delta ->> 'new_orgs')::integer, 0),
    coalesce((p_delta ->> 'campaigns_activated')::integer, 0), coalesce((p_delta ->> 'vouchers_issued')::integer, 0),
    coalesce((p_delta ->> 'vouchers_redeemed')::integer, 0), coalesce((p_delta ->> 'online_payments_minor')::bigint, 0),
    coalesce((p_delta ->> 'billing_revenue_minor')::bigint, 0))
  on conflict (day) do update set
    signups = pd.signups + excluded.signups,
    new_orgs = pd.new_orgs + excluded.new_orgs,
    campaigns_activated = pd.campaigns_activated + excluded.campaigns_activated,
    vouchers_issued = pd.vouchers_issued + excluded.vouchers_issued,
    vouchers_redeemed = pd.vouchers_redeemed + excluded.vouchers_redeemed,
    online_payments_minor = pd.online_payments_minor + excluded.online_payments_minor,
    billing_revenue_minor = pd.billing_revenue_minor + excluded.billing_revenue_minor;
  return 'applied';
end $$;

-- SubscriptionChanged: the latest change (effective time, then event id) wins; records today's MRR.
create or replace function public.reporting_apply_subscription(p_event_id uuid, p_change jsonb, p_today date) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not app.reporting_claim(p_event_id, 'subscription') then
    return 'duplicate';
  end if;
  insert into public.rm_subscriptions as s (organization_id, plan_code, status, effective_at, event_id, mrr_minor, currency)
  values ((p_change ->> 'organization_id')::uuid, p_change ->> 'plan_code', p_change ->> 'status',
    (p_change ->> 'effective_at')::timestamptz, p_event_id, (p_change ->> 'mrr_minor')::bigint, p_change ->> 'currency')
  on conflict (organization_id) do update set plan_code = excluded.plan_code, status = excluded.status,
    effective_at = excluded.effective_at, event_id = excluded.event_id, mrr_minor = excluded.mrr_minor, currency = excluded.currency
  where (excluded.effective_at, excluded.event_id::text) > (s.effective_at, s.event_id::text);
  insert into public.rm_platform_daily as pd (day, mrr_minor)
  values (p_today, (select coalesce(sum(mrr_minor), 0) from public.rm_subscriptions where currency = 'INR'))
  on conflict (day) do update set mrr_minor = excluded.mrr_minor;
  return 'applied';
end $$;

-- -----------------------------------------------------------------------------
-- Maintenance (service role; pg_cron jobs `receivables_snapshot` and `report_refresh`)
-- -----------------------------------------------------------------------------

-- Receivables and payables ageing for p_day from the facts. Every organization with documents
-- gets a snapshot per currency, zero when everything is settled.
create or replace function public.reporting_snapshot_aging(p_day date) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_receivables integer;
  v_payables integer;
begin
  insert into public.rm_receivables as r (organization_id, kind, snapshot_date, currency, total_minor, bucket_0_30_minor,
    bucket_31_60_minor, bucket_61_90_minor, bucket_90_plus_minor, document_count)
  select organization_id, 'receivable', p_day, currency,
    coalesce(sum(outstanding), 0),
    coalesce(sum(outstanding) filter (where age <= 30), 0),
    coalesce(sum(outstanding) filter (where age between 31 and 60), 0),
    coalesce(sum(outstanding) filter (where age between 61 and 90), 0),
    coalesce(sum(outstanding) filter (where age > 90), 0),
    count(*) filter (where outstanding > 0)
  from (
    select organization_id, currency, greatest(total_minor - settled_minor, 0) as outstanding,
      p_day - coalesce(due_day, day) as age
    from public.rm_invoice_facts
    where issued and not voided and day <= p_day
  ) open_invoices
  group by organization_id, currency
  on conflict (organization_id, kind, snapshot_date, currency) do update set
    total_minor = excluded.total_minor, bucket_0_30_minor = excluded.bucket_0_30_minor,
    bucket_31_60_minor = excluded.bucket_31_60_minor, bucket_61_90_minor = excluded.bucket_61_90_minor,
    bucket_90_plus_minor = excluded.bucket_90_plus_minor, document_count = excluded.document_count;
  get diagnostics v_receivables = row_count;
  insert into public.rm_receivables as r (organization_id, kind, snapshot_date, currency, total_minor, bucket_0_30_minor,
    bucket_31_60_minor, bucket_61_90_minor, bucket_90_plus_minor, document_count)
  select organization_id, 'payable', p_day, currency,
    coalesce(sum(outstanding), 0),
    coalesce(sum(outstanding) filter (where age <= 30), 0),
    coalesce(sum(outstanding) filter (where age between 31 and 60), 0),
    coalesce(sum(outstanding) filter (where age between 61 and 90), 0),
    coalesce(sum(outstanding) filter (where age > 90), 0),
    count(*) filter (where outstanding > 0)
  from (
    select organization_id, currency, greatest(total_minor - paid_minor, 0) as outstanding,
      p_day - coalesce(due_day, day) as age
    from public.rm_bill_facts
    where recorded and day <= p_day
  ) open_bills
  group by organization_id, currency
  on conflict (organization_id, kind, snapshot_date, currency) do update set
    total_minor = excluded.total_minor, bucket_0_30_minor = excluded.bucket_0_30_minor,
    bucket_31_60_minor = excluded.bucket_31_60_minor, bucket_61_90_minor = excluded.bucket_61_90_minor,
    bucket_90_plus_minor = excluded.bucket_90_plus_minor, document_count = excluded.document_count;
  get diagnostics v_payables = row_count;
  return v_receivables + v_payables;
end $$;

-- Campaign attribution and new versus returning customers, from the link tables and facts.
create or replace function app.reporting_campaign_derived(p_campaign public.rm_campaign_funnel)
returns table (attributed_revenue_minor bigint, new_customers integer, returning_customers integer)
language sql stable security definer set search_path = public as $$
  select
    coalesce((select sum(f.total_minor) from public.rm_campaign_invoices ci
      join public.rm_invoice_facts f on f.invoice_id = ci.invoice_id
      where ci.campaign_id = p_campaign.campaign_id and f.organization_id = p_campaign.organization_id
        and f.issued and not f.voided), 0)::bigint,
    (select count(*) from public.rm_participants p
      join public.rm_customers c on c.organization_id = p_campaign.organization_id and c.customer_id = p.customer_id
      where p.scope = 'campaign' and p.scope_id = p_campaign.campaign_id
        and p_campaign.starts_at is not null and c.first_seen_at >= p_campaign.starts_at)::integer,
    ((select count(*) from public.rm_participants p where p.scope = 'campaign' and p.scope_id = p_campaign.campaign_id)
      - (select count(*) from public.rm_participants p
          join public.rm_customers c on c.organization_id = p_campaign.organization_id and c.customer_id = p.customer_id
          where p.scope = 'campaign' and p.scope_id = p_campaign.campaign_id
            and p_campaign.starts_at is not null and c.first_seen_at >= p_campaign.starts_at))::integer
$$;

-- Nightly and periodic refresh: the monthly view, ageing, campaign attribution (campaigns ended
-- more than 90 days ago are final), platform gauges, and stock deltas that can no longer matter.
create or replace function public.reporting_refresh(p_today date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_today date := coalesce(p_today, (now() at time zone 'Asia/Kolkata')::date);
  v_aging integer;
  v_campaigns integer;
  v_pruned integer;
  v_old integer;
begin
  refresh materialized view concurrently public.mv_kpi_monthly;
  v_aging := public.reporting_snapshot_aging(v_today);
  update public.rm_campaign_funnel c set
    attributed_revenue_minor = d.attributed_revenue_minor,
    new_customers = d.new_customers,
    returning_customers = d.returning_customers,
    derived_at = now()
  from public.rm_campaign_funnel src
  cross join lateral app.reporting_campaign_derived(src) d
  where src.campaign_id = c.campaign_id
    and not coalesce(c.status = 'ended' and (c.status_at at time zone 'UTC')::date < v_today - 90, false);
  get diagnostics v_campaigns = row_count;
  insert into public.rm_platform_daily as pd (day, campaigns_active, mrr_minor)
  values (v_today,
    (select count(*) from public.rm_campaign_funnel where status = 'active'),
    (select coalesce(sum(mrr_minor), 0) from public.rm_subscriptions where currency = 'INR'))
  on conflict (day) do update set campaigns_active = excluded.campaigns_active, mrr_minor = excluded.mrr_minor;
  delete from public.rm_stock_deltas d using public.rm_low_stock s
  where s.organization_id = d.organization_id and s.location_id = d.location_id and s.product_id = d.product_id
    and s.variant_id is not distinct from d.variant_id and d.occurred_at <= s.alerted_at;
  get diagnostics v_pruned = row_count;
  delete from public.rm_stock_deltas where (occurred_at at time zone 'UTC')::date < v_today - 90;
  get diagnostics v_old = row_count;
  return jsonb_build_object('day', v_today, 'aging_snapshots', v_aging, 'campaigns_refreshed', v_campaigns,
    'pruned_stock_deltas', v_pruned + v_old);
end $$;

-- A plan's price for an organization's billing cycle, read from billing-plans when it is installed.
create or replace function public.reporting_plan_price(p_organization_id uuid, p_plan_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_month bigint;
  v_year bigint;
  v_currency text;
  v_cycle text;
begin
  if to_regclass('public.plans') is null then
    return null;
  end if;
  execute 'select price_month_minor, price_year_minor, currency from public.plans where code = $1'
    into v_month, v_year, v_currency using p_plan_code;
  if v_currency is null then
    return null;
  end if;
  if to_regclass('public.subscriptions') is not null then
    execute 'select billing_cycle from public.subscriptions where organization_id = $1' into v_cycle using p_organization_id;
  end if;
  v_cycle := coalesce(v_cycle, 'month');
  return jsonb_build_object('plan_code', p_plan_code, 'cycle', v_cycle,
    'amount_minor', (case when v_cycle = 'year' then v_year else v_month end)::text, 'currency', v_currency);
end $$;

-- Leases due schedules for ten minutes (skip locked: concurrent workers never take the same one).
create or replace function public.reporting_claim_due_schedules(p_now timestamptz, p_limit integer) returns setof public.report_schedules
language plpgsql security definer set search_path = public as $$
begin
  return query
    update public.report_schedules s set lease_until = p_now + interval '10 minutes'
    where s.id in (
      select id from public.report_schedules
      where is_active and next_run_at <= p_now and (lease_until is null or lease_until <= p_now)
      order by next_run_at, id
      limit greatest(1, least(p_limit, 100))
      for update skip locked
    )
    returning s.*;
end $$;

-- -----------------------------------------------------------------------------
-- Reads (members with report.view; the service role for scheduled reports)
-- -----------------------------------------------------------------------------

-- The branches the caller may see in p_org (null: all), checking report.view and an explicit
-- branch filter. Raises UNAUTHENTICATED / FORBIDDEN.
create or replace function app.reporting_scope(p_org uuid, p_branch uuid) returns uuid[]
language plpgsql stable security definer set search_path = public as $$
declare
  v_branches uuid[];
begin
  if auth.role() = 'service_role' then
    return case when p_branch is null then null else array[p_branch] end;
  end if;
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not app.has_permission(p_org, 'report.view') then
    raise exception 'FORBIDDEN: report.view required' using errcode = '42501';
  end if;
  select branch_ids into v_branches from public.organization_members
  where organization_id = p_org and user_id = auth.uid() and status = 'active';
  if p_branch is not null then
    if v_branches is not null and not (p_branch = any (v_branches)) then
      raise exception 'FORBIDDEN: branch %', p_branch using errcode = '42501';
    end if;
    return array[p_branch];
  end if;
  return v_branches;
end $$;

-- Sales measures of rm_daily_sales rows as a JSON object (amounts as strings: bigint-safe).
create or replace function app.reporting_sales_json(
  p_org uuid, p_scope uuid[], p_include_unassigned boolean, p_from date, p_to date
) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'invoice_count', coalesce(sum(invoice_count), 0),
    'subtotal_minor', coalesce(sum(subtotal_minor), 0)::text,
    'discount_minor', coalesce(sum(discount_minor), 0)::text,
    'tax_minor', coalesce(sum(tax_minor), 0)::text,
    'total_minor', coalesce(sum(total_minor), 0)::text,
    'credit_notes_minor', coalesce(sum(credit_notes_minor), 0)::text,
    'credit_notes_taxable_minor', coalesce(sum(credit_notes_taxable_minor), 0)::text,
    'collected_minor', coalesce(sum(collected_minor), 0)::text,
    'refunds_minor', coalesce(sum(refunds_minor), 0)::text,
    'order_count', coalesce(sum(order_count), 0),
    'order_value_minor', coalesce(sum(order_value_minor), 0)::text)
  from public.rm_daily_sales
  where organization_id = p_org and day between p_from and p_to
    and (p_scope is null or branch_id = any (p_scope) or (branch_id is null and p_include_unassigned))
$$;

-- KPI totals of the current and previous ranges plus the daily series of the current one.
-- Costs and new customers are organization-level: null for branch scopes.
create or replace function public.reporting_kpis(
  p_org uuid, p_branch uuid, p_from date, p_to date, p_prev_from date, p_prev_to date
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_scope uuid[] := app.reporting_scope(p_org, p_branch);
  v_unassigned boolean := p_branch is null;
  v_org_level boolean := p_branch is null and v_scope is null;
  v_costs jsonb;
  v_prev_costs jsonb;
begin
  if v_org_level then
    select jsonb_build_object('expenses_minor', coalesce(sum(expenses_minor), 0)::text,
        'expense_tax_minor', coalesce(sum(expense_tax_minor), 0)::text,
        'bill_expenses_minor', coalesce(sum(bill_expenses_minor), 0)::text,
        'purchases_minor', coalesce(sum(purchases_minor), 0)::text,
        'cogs_minor', coalesce(sum(cogs_minor), 0)::text,
        'promo_cost_minor', coalesce(sum(promo_cost_minor), 0)::text)
      into v_costs from public.rm_daily_expenses where organization_id = p_org and day between p_from and p_to;
    select jsonb_build_object('expenses_minor', coalesce(sum(expenses_minor), 0)::text,
        'expense_tax_minor', coalesce(sum(expense_tax_minor), 0)::text,
        'bill_expenses_minor', coalesce(sum(bill_expenses_minor), 0)::text,
        'purchases_minor', coalesce(sum(purchases_minor), 0)::text,
        'cogs_minor', coalesce(sum(cogs_minor), 0)::text,
        'promo_cost_minor', coalesce(sum(promo_cost_minor), 0)::text)
      into v_prev_costs from public.rm_daily_expenses where organization_id = p_org and day between p_prev_from and p_prev_to;
  end if;
  return jsonb_build_object(
    'currency', (select currency from public.rm_daily_sales where organization_id = p_org order by day desc limit 1),
    'current', app.reporting_sales_json(p_org, v_scope, v_unassigned, p_from, p_to)
      || jsonb_build_object('costs', v_costs, 'new_customers', case when v_org_level then
        (select count(*) from public.rm_customers where organization_id = p_org and created_day between p_from and p_to) end),
    'previous', app.reporting_sales_json(p_org, v_scope, v_unassigned, p_prev_from, p_prev_to)
      || jsonb_build_object('costs', v_prev_costs, 'new_customers', case when v_org_level then
        (select count(*) from public.rm_customers where organization_id = p_org and created_day between p_prev_from and p_prev_to) end),
    'series', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'day', d.day::date,
          'net_sales_minor', (coalesce(s.total_minor, 0) - coalesce(s.credit_notes_minor, 0))::text,
          'collected_minor', coalesce(s.collected_minor, 0)::text,
          'invoice_count', coalesce(s.invoice_count, 0)) order by d.day), '[]'::jsonb)
      from generate_series(p_from, p_to, interval '1 day') as d (day)
      left join lateral (
        select sum(total_minor) as total_minor, sum(credit_notes_minor) as credit_notes_minor,
          sum(collected_minor) as collected_minor, sum(invoice_count) as invoice_count
        from public.rm_daily_sales
        where organization_id = p_org and day = d.day::date
          and (v_scope is null or branch_id = any (v_scope) or (branch_id is null and v_unassigned))
      ) s on true));
end $$;

-- Buckets of net sales, collections, refunds, invoices and orders. Months before the month of
-- p_to come from mv_kpi_monthly (as of the last refresh); the month of p_to from the daily rows.
create or replace function public.reporting_sales_series(
  p_org uuid, p_branch uuid, p_from date, p_to date, p_granularity text
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_scope uuid[] := app.reporting_scope(p_org, p_branch);
  v_unassigned boolean := p_branch is null;
  v_last_month date := date_trunc('month', p_to)::date;
begin
  if p_granularity not in ('day', 'week', 'month') then
    raise exception 'VALIDATION_FAILED: granularity %', p_granularity;
  end if;
  return (
    with buckets as (
      select distinct case p_granularity
          when 'day' then d::date
          when 'week' then greatest(date_trunc('week', d)::date, p_from)
          else date_trunc('month', d)::date end as start
      from generate_series(case when p_granularity = 'month' then date_trunc('month', p_from)::date else p_from end,
        p_to, interval '1 day') as d
    ),
    rows as (
      select case p_granularity
          when 'day' then day
          when 'week' then greatest(date_trunc('week', day)::date, p_from)
          else date_trunc('month', day)::date end as start,
        invoice_count, subtotal_minor, discount_minor, tax_minor, total_minor, credit_notes_minor,
        credit_notes_taxable_minor, collected_minor, refunds_minor, order_count, order_value_minor
      from public.rm_daily_sales
      where organization_id = p_org
        and (v_scope is null or branch_id = any (v_scope) or (branch_id is null and v_unassigned))
        and day <= p_to
        and (case when p_granularity = 'month' then day >= v_last_month else day >= p_from end)
      union all
      select month, invoice_count, subtotal_minor, discount_minor, tax_minor, total_minor, credit_notes_minor,
        credit_notes_taxable_minor, collected_minor, refunds_minor, order_count, order_value_minor
      from public.mv_kpi_monthly
      where p_granularity = 'month' and organization_id = p_org
        and (v_scope is null or branch_id = any (v_scope) or (branch_id is null and v_unassigned))
        and month >= date_trunc('month', p_from)::date and month < v_last_month
    )
    select coalesce(jsonb_agg(jsonb_build_object(
        'start', b.start,
        'invoice_count', coalesce(t.invoice_count, 0),
        'subtotal_minor', coalesce(t.subtotal_minor, 0)::text,
        'discount_minor', coalesce(t.discount_minor, 0)::text,
        'tax_minor', coalesce(t.tax_minor, 0)::text,
        'total_minor', coalesce(t.total_minor, 0)::text,
        'credit_notes_minor', coalesce(t.credit_notes_minor, 0)::text,
        'credit_notes_taxable_minor', coalesce(t.credit_notes_taxable_minor, 0)::text,
        'collected_minor', coalesce(t.collected_minor, 0)::text,
        'refunds_minor', coalesce(t.refunds_minor, 0)::text,
        'order_count', coalesce(t.order_count, 0),
        'order_value_minor', coalesce(t.order_value_minor, 0)::text) order by b.start), '[]'::jsonb)
    from buckets b
    left join (
      select start, sum(invoice_count) as invoice_count, sum(subtotal_minor) as subtotal_minor,
        sum(discount_minor) as discount_minor, sum(tax_minor) as tax_minor, sum(total_minor) as total_minor,
        sum(credit_notes_minor) as credit_notes_minor, sum(credit_notes_taxable_minor) as credit_notes_taxable_minor,
        sum(collected_minor) as collected_minor, sum(refunds_minor) as refunds_minor,
        sum(order_count) as order_count, sum(order_value_minor) as order_value_minor
      from rows group by start
    ) t on t.start = b.start);
end $$;

-- Products by revenue with the total over every product (share of product sales).
create or replace function public.reporting_top_products(
  p_org uuid, p_branch uuid, p_from date, p_to date, p_limit integer
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_scope uuid[] := app.reporting_scope(p_org, p_branch);
  v_unassigned boolean := p_branch is null;
begin
  return (
    with grouped as (
      select product_id, variant_id,
        (array_agg(label order by day desc, revenue_minor desc))[1] as label,
        (array_agg(unit order by day desc))[1] as unit,
        (array_agg(currency order by day desc))[1] as currency,
        sum(quantity_scaled) as quantity_scaled, sum(revenue_minor) as revenue_minor
      from public.rm_product_sales
      where organization_id = p_org and day between p_from and p_to
        and (v_scope is null or branch_id = any (v_scope) or (branch_id is null and v_unassigned))
      group by product_id, variant_id
      having sum(revenue_minor) <> 0 or sum(quantity_scaled) <> 0
    )
    select jsonb_build_object(
      'total', coalesce((select sum(revenue_minor) from grouped), 0)::text,
      'items', coalesce((select jsonb_agg(jsonb_build_object('product_id', product_id, 'variant_id', variant_id,
          'label', label, 'unit', unit, 'currency', currency, 'quantity_scaled', quantity_scaled::text,
          'revenue_minor', revenue_minor::text) order by revenue_minor desc, product_id::text, variant_id::text)
        from (select * from grouped order by revenue_minor desc, product_id::text, variant_id::text
          limit greatest(1, least(p_limit, 500))) top), '[]'::jsonb)));
end $$;

-- Customers by invoiced value with the total over every customer.
create or replace function public.reporting_top_customers(
  p_org uuid, p_branch uuid, p_from date, p_to date, p_limit integer
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_scope uuid[] := app.reporting_scope(p_org, p_branch);
  v_unassigned boolean := p_branch is null;
begin
  return (
    with grouped as (
      select customer_id, (array_agg(currency order by day desc))[1] as currency,
        sum(revenue_minor) as revenue_minor, sum(invoice_count) as invoice_count
      from public.rm_customer_sales
      where organization_id = p_org and day between p_from and p_to
        and (v_scope is null or branch_id = any (v_scope) or (branch_id is null and v_unassigned))
      group by customer_id
      having sum(revenue_minor) <> 0 or sum(invoice_count) <> 0
    )
    select jsonb_build_object(
      'total', coalesce((select sum(revenue_minor) from grouped), 0)::text,
      'items', coalesce((select jsonb_agg(jsonb_build_object('customer_id', customer_id, 'currency', currency,
          'revenue_minor', revenue_minor::text, 'invoice_count', invoice_count) order by revenue_minor desc, customer_id::text)
        from (select * from grouped order by revenue_minor desc, customer_id::text
          limit greatest(1, least(p_limit, 500))) top), '[]'::jsonb)));
end $$;

-- One campaign with its derived metrics computed now (not as of the last refresh).
create or replace function public.reporting_campaign_analytics(p_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_row public.rm_campaign_funnel;
  v_derived record;
begin
  select * into v_row from public.rm_campaign_funnel where campaign_id = p_campaign;
  if v_row.campaign_id is null then
    return null;
  end if;
  perform app.reporting_scope(v_row.organization_id, null);
  select * into v_derived from app.reporting_campaign_derived(v_row);
  return to_jsonb(v_row) || jsonb_build_object(
    'attributed_revenue_minor', v_derived.attributed_revenue_minor,
    'new_customers', v_derived.new_customers,
    'returning_customers', v_derived.returning_customers);
end $$;

-- Counts behind "tasks and alerts".
create or replace function public.reporting_task_counts(p_org uuid, p_branch uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_scope uuid[] := app.reporting_scope(p_org, p_branch);
  v_unassigned boolean := p_branch is null;
begin
  return jsonb_build_object(
    'orders_to_confirm', (select count(*) from public.rm_orders where organization_id = p_org and status = 'placed'
      and (v_scope is null or branch_id = any (v_scope) or (branch_id is null and v_unassigned))),
    'orders_to_fulfil', (select count(*) from public.rm_orders where organization_id = p_org and status in ('confirmed', 'packed')
      and (v_scope is null or branch_id = any (v_scope) or (branch_id is null and v_unassigned))),
    'claims_to_review', (select count(*) from public.rm_claims where organization_id = p_org
      and status = 'submitted' and requires_review),
    'low_stock_items', (select count(*) from public.rm_low_stock where organization_id = p_org and is_low
      and (v_scope is null or location_id = any (v_scope))),
    'stock_outs', (select count(*) from public.rm_low_stock where organization_id = p_org and is_low and estimated_scaled <= 0
      and (v_scope is null or location_id = any (v_scope))));
end $$;

-- Platform analytics for admins: one row per day, distinct active organizations, current MRR.
create or replace function public.reporting_platform_analytics(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.role() is distinct from 'service_role' and not app.is_platform_admin() then
    raise exception 'FORBIDDEN: platform admins only' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 366 then
    raise exception 'REPORTING_RANGE_INVALID: % to %', p_from, p_to;
  end if;
  return jsonb_build_object(
    'days', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day::date,
        'signups', coalesce(p.signups, 0), 'new_orgs', coalesce(p.new_orgs, 0), 'active_orgs', coalesce(p.active_orgs, 0),
        'invoices', coalesce(p.invoices, 0), 'gmv_minor', coalesce(p.gmv_minor, 0)::text,
        'campaigns_active', coalesce(p.campaigns_active, 0), 'campaigns_activated', coalesce(p.campaigns_activated, 0),
        'vouchers_issued', coalesce(p.vouchers_issued, 0), 'vouchers_redeemed', coalesce(p.vouchers_redeemed, 0),
        'online_payments_minor', coalesce(p.online_payments_minor, 0)::text,
        'billing_revenue_minor', coalesce(p.billing_revenue_minor, 0)::text,
        'mrr_minor', coalesce(p.mrr_minor, 0)::text) order by d.day), '[]'::jsonb)
      from generate_series(p_from, p_to, interval '1 day') as d (day)
      left join public.rm_platform_daily p on p.day = d.day::date),
    'active_organizations', (select count(distinct organization_id) from public.rm_platform_org_days where day between p_from and p_to),
    'current_mrr_minor', (select coalesce(sum(mrr_minor), 0) from public.rm_subscriptions where currency = 'INR')::text,
    'paying_subscriptions', (select count(*) from public.rm_subscriptions where status in ('active', 'past_due')));
end $$;

-- -----------------------------------------------------------------------------
-- Dashboard search (command palette) over other modules' tables, guarded with to_regclass so
-- this module never depends on them; each kind needs its own view permission.
-- -----------------------------------------------------------------------------
create or replace function app.reporting_has_columns(p_table text, p_columns text[]) returns boolean
language sql stable set search_path = public as $$
  select to_regclass(p_table) is not null
    and (select count(*) from pg_attribute
         where attrelid = to_regclass(p_table) and attname = any (p_columns) and attnum > 0 and not attisdropped)
        = cardinality(p_columns)
$$;

create or replace function app.reporting_can(p_org uuid, p_permission text) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.role() = 'service_role' or app.has_permission(p_org, p_permission)
$$;

create or replace function public.reporting_search(p_org uuid, p_q text, p_kinds text[] default null, p_limit integer default 20)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_q text := btrim(regexp_replace(coalesce(p_q, ''), '\s+', ' ', 'g'));
  v_pattern text;
  v_branches uuid[];
  v_parts text[] := '{}';
  v_result jsonb;
  v_wanted text[] := coalesce(p_kinds, array['invoice', 'customer', 'product', 'campaign']);
begin
  if auth.role() is distinct from 'service_role' then
    if auth.uid() is null then
      raise exception 'UNAUTHENTICATED' using errcode = '28000';
    end if;
    if not app.is_member(p_org) then
      raise exception 'FORBIDDEN: not a member' using errcode = '42501';
    end if;
    select branch_ids into v_branches from public.organization_members
    where organization_id = p_org and user_id = auth.uid() and status = 'active';
  end if;
  if length(v_q) < 2 or length(v_q) > 100 then
    raise exception 'REPORTING_SEARCH_QUERY_INVALID: % characters', length(v_q);
  end if;
  v_pattern := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  if 'invoice' = any (v_wanted) and app.reporting_can(p_org, 'invoice.view')
     and app.reporting_has_columns('public.invoices', array['id', 'organization_id', 'branch_id', 'number']) then
    v_parts := array_append(v_parts, format(
      $p$select 'invoice'::text as kind, i.id, i.number::text as title, %s as subtitle from public.invoices i
         where i.organization_id = $1 and i.number is not null
           and ($4::uuid[] is null or i.branch_id is null or i.branch_id = any ($4))$p$,
      case when app.reporting_has_columns('public.invoices', array['customer_snapshot'])
        then $s$(i.customer_snapshot ->> 'name')::text$s$ else 'null::text' end));
  end if;
  if 'customer' = any (v_wanted) and app.reporting_can(p_org, 'customer.view')
     and app.reporting_has_columns('public.customers', array['id', 'organization_id', 'display_name', 'phone', 'deleted_at']) then
    v_parts := array_append(v_parts, $p$select 'customer'::text, c.id, c.display_name::text, c.phone::text from public.customers c
         where c.organization_id = $1 and c.deleted_at is null$p$);
  end if;
  if 'product' = any (v_wanted) and app.reporting_can(p_org, 'product.view')
     and app.reporting_has_columns('public.products', array['id', 'organization_id', 'name', 'deleted_at']) then
    v_parts := array_append(v_parts, $p$select 'product'::text, p.id, p.name::text, null::text from public.products p
         where p.organization_id = $1 and p.deleted_at is null$p$);
  end if;
  if 'campaign' = any (v_wanted) and app.reporting_can(p_org, 'campaign.view')
     and app.reporting_has_columns('public.campaigns', array['id', 'organization_id', 'name']) then
    v_parts := array_append(v_parts, $p$select 'campaign'::text, k.id, k.name::text, null::text from public.campaigns k
         where k.organization_id = $1$p$);
  end if;
  if cardinality(v_parts) = 0 then
    return '[]'::jsonb;
  end if;
  execute format(
    $q$select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'id', id, 'title', title, 'subtitle', subtitle,
         'score', score) order by score desc, kind_rank, title, id::text), '[]'::jsonb)
       from (
         select kind, id, title, subtitle, score, kind_rank from (
           select kind, id, title, subtitle,
             round(greatest(similarity(coalesce(title, ''), $2), similarity(coalesce(subtitle, ''), $2),
               case when title ilike $3 or subtitle ilike $3 then 0.5 else 0 end)::numeric, 4)::float8 as score,
             array_position(array['invoice', 'customer', 'product', 'campaign'], kind) as kind_rank
           from (%s) as hits (kind, id, title, subtitle)
         ) scored
         where score >= 0.3
         order by score desc, kind_rank, title, id::text
         limit $5
       ) ranked$q$,
    array_to_string(v_parts, ' union all '))
  into v_result
  using p_org, v_q, v_pattern, v_branches, greatest(1, least(coalesce(p_limit, 20), 50));
  return v_result;
end $$;

-- -----------------------------------------------------------------------------
-- Grants. Supabase grants EXECUTE on new functions to anon and authenticated by default, so
-- every function is revoked first: helpers stay internal, projection writes and maintenance are
-- for the worker (service role), reads for members (they check report.view themselves).
-- -----------------------------------------------------------------------------
revoke all on function
  app.reporting_claim(uuid, text),
  app.reporting_merge_amounts(jsonb, jsonb),
  app.reporting_scale_amounts(jsonb, integer),
  app.reporting_add_daily(uuid, uuid, date, char, jsonb, integer),
  app.reporting_add_invoice(public.rm_invoice_facts, integer),
  app.reporting_adjustment_measures(public.rm_sales_adjustments),
  app.reporting_rehome(uuid, text, uuid, uuid),
  app.reporting_record_activity(date, uuid),
  app.reporting_foreign(text, uuid),
  app.reporting_order_rank(text),
  app.reporting_campaign_rank(text),
  app.reporting_campaign_change(jsonb),
  app.reporting_campaign_derived(public.rm_campaign_funnel),
  app.reporting_scope(uuid, uuid),
  app.reporting_sales_json(uuid, uuid[], boolean, date, date),
  app.reporting_has_columns(text, text[]),
  app.reporting_can(uuid, text)
from public, anon, authenticated;

revoke all on function
  public.reporting_apply_invoice_issued(uuid, jsonb),
  public.reporting_apply_invoice_voided(uuid, uuid, uuid),
  public.reporting_apply_daily_sales(uuid, jsonb),
  public.reporting_apply_order(uuid, jsonb),
  public.reporting_apply_expense(uuid, jsonb),
  public.reporting_apply_bill(uuid, jsonb),
  public.reporting_apply_stock(uuid, jsonb),
  public.reporting_apply_campaign(uuid, jsonb),
  public.reporting_apply_claim(uuid, jsonb),
  public.reporting_apply_draw(uuid, jsonb),
  public.reporting_apply_customer(uuid, uuid, uuid, timestamptz, date),
  public.reporting_apply_platform(uuid, jsonb),
  public.reporting_apply_subscription(uuid, jsonb, date),
  public.reporting_snapshot_aging(date),
  public.reporting_refresh(date),
  public.reporting_plan_price(uuid, text),
  public.reporting_claim_due_schedules(timestamptz, integer),
  public.reporting_kpis(uuid, uuid, date, date, date, date),
  public.reporting_sales_series(uuid, uuid, date, date, text),
  public.reporting_top_products(uuid, uuid, date, date, integer),
  public.reporting_top_customers(uuid, uuid, date, date, integer),
  public.reporting_campaign_analytics(uuid),
  public.reporting_task_counts(uuid, uuid),
  public.reporting_platform_analytics(date, date),
  public.reporting_search(uuid, text, text[], integer)
from public, anon, authenticated;

grant execute on function
  public.reporting_apply_invoice_issued(uuid, jsonb),
  public.reporting_apply_invoice_voided(uuid, uuid, uuid),
  public.reporting_apply_daily_sales(uuid, jsonb),
  public.reporting_apply_order(uuid, jsonb),
  public.reporting_apply_expense(uuid, jsonb),
  public.reporting_apply_bill(uuid, jsonb),
  public.reporting_apply_stock(uuid, jsonb),
  public.reporting_apply_campaign(uuid, jsonb),
  public.reporting_apply_claim(uuid, jsonb),
  public.reporting_apply_draw(uuid, jsonb),
  public.reporting_apply_customer(uuid, uuid, uuid, timestamptz, date),
  public.reporting_apply_platform(uuid, jsonb),
  public.reporting_apply_subscription(uuid, jsonb, date),
  public.reporting_snapshot_aging(date),
  public.reporting_refresh(date),
  public.reporting_plan_price(uuid, text),
  public.reporting_claim_due_schedules(timestamptz, integer)
to service_role;

grant execute on function
  public.reporting_kpis(uuid, uuid, date, date, date, date),
  public.reporting_sales_series(uuid, uuid, date, date, text),
  public.reporting_top_products(uuid, uuid, date, date, integer),
  public.reporting_top_customers(uuid, uuid, date, date, integer),
  public.reporting_campaign_analytics(uuid),
  public.reporting_task_counts(uuid, uuid),
  public.reporting_platform_analytics(date, date),
  public.reporting_search(uuid, text, text[], integer)
to authenticated, service_role;
