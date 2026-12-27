-- =============================================================================
-- sales: GST invoices (draft → issued → partially paid → paid | overdue → void), proformas,
-- payments and advances, write-offs, credit notes, quotations, sales orders, delivery challans,
-- recurring invoices, POS checkout with split tenders and cash sessions, reminders.
-- Every multi-table or event-producing write is a security-definer function (ADR-0005). Issuing
-- calls inventory_issue, crediting and voiding call inventory_return inside the same transaction
-- (ADR-0064). Invoices are never deleted: void + reversal. See docs/modules/sales.md.
-- =============================================================================

-- Money columns: bigint minor units that stay exact as JSON numbers (|value| < 2^53).
create domain public.sales_amount as bigint
  check (value between -9007199254740991 and 9007199254740991);

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.invoices (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  branch_id uuid references public.branches (id),
  number text check (number is null or length(number) between 1 and 60),
  -- the printed number without separators or case: what rewards matches a typed number against
  number_key text generated always as (upper(regexp_replace(number, '[^A-Za-z0-9]', '', 'g'))) stored,
  series_key text not null default 'invoice' check (series_key in ('invoice', 'proforma')),
  fiscal_year text,
  status text not null default 'draft'
    check (status in ('draft', 'issued', 'partially_paid', 'paid', 'overdue', 'void')),
  is_proforma boolean not null default false,
  customer_id uuid,
  customer_snapshot jsonb check (customer_snapshot is null or jsonb_typeof(customer_snapshot) = 'object'),
  place_of_supply_state_code text not null check (place_of_supply_state_code ~ '^[0-9]{2}$'),
  supplier_state_code text not null check (supplier_state_code ~ '^[0-9]{2}$'),
  reverse_charge boolean not null default false,
  rounding_policy text not null default 'invoice' check (rounding_policy in ('line', 'invoice')),
  document_kind text not null default 'tax_invoice' check (document_kind in ('tax_invoice', 'bill_of_supply')),
  is_inter_state boolean not null default false,
  currency char(3) not null default 'INR',
  subtotal_minor public.sales_amount not null default 0,
  discount_minor public.sales_amount not null default 0 check (discount_minor >= 0),
  taxable_minor public.sales_amount not null default 0 check (taxable_minor >= 0),
  tax_minor public.sales_amount not null default 0 check (tax_minor >= 0),
  round_off_minor public.sales_amount not null default 0 check (round_off_minor between -99 and 99),
  grand_total_minor public.sales_amount not null default 0 check (grand_total_minor >= 0),
  paid_minor public.sales_amount not null default 0 check (paid_minor >= 0),
  credited_minor public.sales_amount not null default 0 check (credited_minor >= 0),
  written_off_minor public.sales_amount not null default 0 check (written_off_minor >= 0),
  bill_discount jsonb,
  -- [{taxType, rateBasisPoints, ratePercent, taxableMinor, taxMinor}]
  tax_breakup jsonb not null default '[]' check (jsonb_typeof(tax_breakup) = 'array'),
  amount_in_words text not null default '',
  notes text check (notes is null or length(notes) <= 2000),
  terms text check (terms is null or length(terms) <= 4000),
  payment_terms_days integer check (payment_terms_days is null or payment_terms_days between 0 and 365),
  issued_at timestamptz,
  issue_date date,
  due_at timestamptz,
  fingerprint text check (fingerprint is null or fingerprint ~ '^[0-9a-f]{64}$'),
  qr_signature text check (qr_signature is null or qr_signature ~ '^[0-9a-f]{64}$'),
  source_type text not null default 'manual'
    check (source_type in ('manual', 'quotation', 'sales_order', 'order', 'pos', 'recurring', 'proforma', 'late_fee')),
  source_id uuid,
  source_period text check (source_period is null or length(source_period) <= 20),
  -- reserved coupon/voucher redemptions; rewards finalises them on InvoiceIssued
  applied_rewards jsonb not null default '[]' check (jsonb_typeof(applied_rewards) = 'array'),
  voided_at timestamptz,
  void_reason text check (void_reason is null or length(void_reason) <= 500),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint invoices_organization_id_id_key unique (organization_id, id),
  constraint invoices_customer_fk foreign key (customer_id, organization_id)
    references public.customers (id, organization_id),
  constraint invoices_issued_facts check (status in ('draft', 'void')
    or (number is not null and issued_at is not null and issue_date is not null and fingerprint is not null)),
  constraint invoices_proforma_never_issued check (not is_proforma or status in ('draft', 'void')),
  constraint invoices_void_consistent check ((status = 'void') = (voided_at is not null))
);
comment on table public.invoices is 'GST invoices and proformas. Issued rows are immutable except status, money settled and void; never deleted.';
create unique index invoices_number_idx on public.invoices (organization_id, number) where number is not null;
-- explain: rewards looks invoices up by a typed number (any separators or case)
create index invoices_number_key_idx on public.invoices (organization_id, number_key) where number_key is not null;
create index invoices_organization_status_issued_idx on public.invoices (organization_id, status, issued_at desc);
-- explain: lists page by (created_at desc, id desc)
create index invoices_organization_created_idx on public.invoices (organization_id, created_at desc, id desc);
create index invoices_customer_id_idx on public.invoices (customer_id) where customer_id is not null;
create index invoices_fingerprint_idx on public.invoices (organization_id, fingerprint) where fingerprint is not null;
-- explain: the overdue sweep and the reminder job scan collectible invoices by due date
create index invoices_collectible_due_idx on public.invoices (due_at) where status in ('issued', 'partially_paid', 'overdue');
-- one live invoice per source document and period (conversions, orders, recurring runs, late fees)
create unique index invoices_one_per_source_idx on public.invoices (organization_id, source_type, source_id, coalesce(source_period, ''))
  where source_id is not null and status <> 'void';
select app.add_standard_triggers('public.invoices');

create table public.invoice_lines (
  id uuid primary key,
  invoice_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  line_no integer not null check (line_no between 1 and 200),
  product_id uuid,
  variant_id uuid references public.product_variants (id),
  category_id uuid,
  description text not null check (length(description) between 1 and 500),
  hsn_sac text check (hsn_sac is null or hsn_sac ~ '^[0-9]{4,8}$'),
  quantity_scaled bigint not null check (quantity_scaled > 0 and quantity_scaled <= 1000000000000),
  unit text not null check (length(unit) between 1 and 10),
  unit_price_minor public.sales_amount not null check (unit_price_minor >= 0),
  price_includes_tax boolean not null default false,
  discount jsonb,
  gross_minor public.sales_amount not null check (gross_minor >= 0),
  discount_minor public.sales_amount not null default 0 check (discount_minor >= 0),
  taxable_minor public.sales_amount not null check (taxable_minor >= 0),
  tax_rate_bp integer not null check (tax_rate_bp between 0 and 10000),
  cess_bp integer not null default 0 check (cess_bp between 0 and 10000),
  supply_type text not null default 'taxable' check (supply_type in ('taxable', 'exempt', 'nil_rated', 'non_gst')),
  tax_minor public.sales_amount not null check (tax_minor >= 0),
  total_minor public.sales_amount not null,
  -- [{taxType, rateBasisPoints, ratePercent, amountMinor}]
  taxes jsonb not null default '[]' check (jsonb_typeof(taxes) = 'array'),
  snapshot jsonb,
  batch_id uuid,
  currency char(3) not null default 'INR',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (invoice_id, line_no),
  constraint invoice_lines_total check (total_minor = taxable_minor + tax_minor),
  constraint invoice_lines_invoice_fk foreign key (organization_id, invoice_id)
    references public.invoices (organization_id, id) on delete cascade,
  constraint invoice_lines_product_fk foreign key (organization_id, product_id) references public.products (organization_id, id),
  constraint invoice_lines_category_fk foreign key (organization_id, category_id)
    references public.product_categories (organization_id, id)
);
create index invoice_lines_invoice_id_idx on public.invoice_lines (invoice_id, line_no);
create index invoice_lines_variant_id_idx on public.invoice_lines (variant_id) where variant_id is not null;
select app.add_standard_triggers('public.invoice_lines');

create table public.quotations (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  branch_id uuid references public.branches (id),
  number text check (number is null or length(number) between 1 and 60),
  fiscal_year text,
  status text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'rejected', 'expired', 'converted')),
  customer_id uuid,
  customer_snapshot jsonb,
  place_of_supply_state_code text not null check (place_of_supply_state_code ~ '^[0-9]{2}$'),
  supplier_state_code text not null check (supplier_state_code ~ '^[0-9]{2}$'),
  reverse_charge boolean not null default false,
  rounding_policy text not null default 'invoice' check (rounding_policy in ('line', 'invoice')),
  document_kind text not null default 'tax_invoice' check (document_kind in ('tax_invoice', 'bill_of_supply')),
  is_inter_state boolean not null default false,
  currency char(3) not null default 'INR',
  subtotal_minor public.sales_amount not null default 0,
  discount_minor public.sales_amount not null default 0,
  taxable_minor public.sales_amount not null default 0,
  tax_minor public.sales_amount not null default 0,
  round_off_minor public.sales_amount not null default 0 check (round_off_minor between -99 and 99),
  grand_total_minor public.sales_amount not null default 0 check (grand_total_minor >= 0),
  bill_discount jsonb,
  tax_breakup jsonb not null default '[]' check (jsonb_typeof(tax_breakup) = 'array'),
  amount_in_words text not null default '',
  notes text check (notes is null or length(notes) <= 2000),
  terms text check (terms is null or length(terms) <= 4000),
  valid_until date,
  sent_at timestamptz,
  decided_at timestamptz,
  rejection_reason text check (rejection_reason is null or length(rejection_reason) <= 500),
  converted_type text check (converted_type is null or converted_type in ('sales_order', 'invoice')),
  converted_id uuid,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint quotations_organization_id_id_key unique (organization_id, id),
  constraint quotations_customer_fk foreign key (customer_id, organization_id) references public.customers (id, organization_id),
  constraint quotations_converted check ((status = 'converted') = (converted_id is not null))
);
create unique index quotations_number_idx on public.quotations (organization_id, number) where number is not null;
create index quotations_organization_created_idx on public.quotations (organization_id, created_at desc, id desc);
-- explain: the expiry job scans sent quotations by validity
create index quotations_sent_valid_until_idx on public.quotations (valid_until) where status = 'sent';
select app.add_standard_triggers('public.quotations');

create table public.quotation_lines (like public.invoice_lines including defaults including constraints);
alter table public.quotation_lines rename column invoice_id to quotation_id;
alter table public.quotation_lines add primary key (id),
  add constraint quotation_lines_quotation_line_no_key unique (quotation_id, line_no),
  add constraint quotation_lines_quotation_fk foreign key (organization_id, quotation_id)
    references public.quotations (organization_id, id) on delete cascade,
  add constraint quotation_lines_organization_fk foreign key (organization_id) references public.organizations (id) on delete cascade,
  add constraint quotation_lines_product_fk foreign key (organization_id, product_id) references public.products (organization_id, id),
  add constraint quotation_lines_variant_fk foreign key (variant_id) references public.product_variants (id);
create index quotation_lines_quotation_id_idx on public.quotation_lines (quotation_id, line_no);
select app.add_standard_triggers('public.quotation_lines');

create table public.sales_orders (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  branch_id uuid references public.branches (id),
  number text check (number is null or length(number) between 1 and 60),
  fiscal_year text,
  status text not null default 'draft' check (status in ('draft', 'confirmed', 'fulfilled', 'cancelled')),
  customer_id uuid,
  customer_snapshot jsonb,
  place_of_supply_state_code text not null check (place_of_supply_state_code ~ '^[0-9]{2}$'),
  supplier_state_code text not null check (supplier_state_code ~ '^[0-9]{2}$'),
  reverse_charge boolean not null default false,
  rounding_policy text not null default 'invoice' check (rounding_policy in ('line', 'invoice')),
  document_kind text not null default 'tax_invoice' check (document_kind in ('tax_invoice', 'bill_of_supply')),
  is_inter_state boolean not null default false,
  currency char(3) not null default 'INR',
  subtotal_minor public.sales_amount not null default 0,
  discount_minor public.sales_amount not null default 0,
  taxable_minor public.sales_amount not null default 0,
  tax_minor public.sales_amount not null default 0,
  round_off_minor public.sales_amount not null default 0 check (round_off_minor between -99 and 99),
  grand_total_minor public.sales_amount not null default 0 check (grand_total_minor >= 0),
  bill_discount jsonb,
  tax_breakup jsonb not null default '[]' check (jsonb_typeof(tax_breakup) = 'array'),
  amount_in_words text not null default '',
  notes text check (notes is null or length(notes) <= 2000),
  terms text check (terms is null or length(terms) <= 4000),
  quotation_id uuid,
  invoice_id uuid,
  confirmed_at timestamptz,
  fulfilled_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text check (cancel_reason is null or length(cancel_reason) <= 500),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint sales_orders_organization_id_id_key unique (organization_id, id),
  constraint sales_orders_customer_fk foreign key (customer_id, organization_id) references public.customers (id, organization_id),
  constraint sales_orders_quotation_fk foreign key (organization_id, quotation_id) references public.quotations (organization_id, id)
);
create unique index sales_orders_number_idx on public.sales_orders (organization_id, number) where number is not null;
create index sales_orders_organization_created_idx on public.sales_orders (organization_id, created_at desc, id desc);
select app.add_standard_triggers('public.sales_orders');

create table public.sales_order_lines (like public.invoice_lines including defaults including constraints);
alter table public.sales_order_lines rename column invoice_id to sales_order_id;
alter table public.sales_order_lines add primary key (id),
  add constraint sales_order_lines_order_line_no_key unique (sales_order_id, line_no),
  add constraint sales_order_lines_order_fk foreign key (organization_id, sales_order_id)
    references public.sales_orders (organization_id, id) on delete cascade,
  add constraint sales_order_lines_organization_fk foreign key (organization_id) references public.organizations (id) on delete cascade,
  add constraint sales_order_lines_product_fk foreign key (organization_id, product_id) references public.products (organization_id, id),
  add constraint sales_order_lines_variant_fk foreign key (variant_id) references public.product_variants (id);
create index sales_order_lines_order_id_idx on public.sales_order_lines (sales_order_id, line_no);
select app.add_standard_triggers('public.sales_order_lines');

create table public.credit_notes (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  invoice_id uuid not null,
  number text not null check (length(number) between 1 and 60),
  fiscal_year text not null,
  branch_id uuid references public.branches (id),
  customer_id uuid,
  reason text not null check (length(reason) between 3 and 500),
  reverse_charge boolean not null default false,
  currency char(3) not null default 'INR',
  subtotal_minor public.sales_amount not null check (subtotal_minor >= 0),
  tax_minor public.sales_amount not null check (tax_minor >= 0),
  total_minor public.sales_amount not null check (total_minor > 0),
  tax_breakup jsonb not null default '[]' check (jsonb_typeof(tax_breakup) = 'array'),
  issued_at timestamptz not null default now(),
  issue_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint credit_notes_organization_id_id_key unique (organization_id, id),
  constraint credit_notes_invoice_fk foreign key (organization_id, invoice_id) references public.invoices (organization_id, id),
  constraint credit_notes_customer_fk foreign key (customer_id, organization_id) references public.customers (id, organization_id)
);
create unique index credit_notes_number_idx on public.credit_notes (organization_id, number);
create index credit_notes_invoice_id_idx on public.credit_notes (invoice_id, created_at);
select app.add_standard_triggers('public.credit_notes');

create table public.credit_note_lines (
  id uuid primary key,
  credit_note_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  line_no integer not null check (line_no between 1 and 201),
  kind text not null check (kind in ('return', 'adjustment', 'rounding')),
  invoice_line_id uuid references public.invoice_lines (id),
  product_id uuid,
  variant_id uuid references public.product_variants (id),
  description text not null check (length(description) between 1 and 500),
  hsn_sac text,
  quantity_scaled bigint check (quantity_scaled is null or quantity_scaled > 0),
  unit text,
  supply_type text not null default 'taxable' check (supply_type in ('taxable', 'exempt', 'nil_rated', 'non_gst')),
  taxable_minor public.sales_amount not null check (taxable_minor >= 0),
  tax_minor public.sales_amount not null check (tax_minor >= 0),
  total_minor public.sales_amount not null,
  taxes jsonb not null default '[]' check (jsonb_typeof(taxes) = 'array'),
  restock boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (credit_note_id, line_no),
  constraint credit_note_lines_total check (total_minor = taxable_minor + tax_minor),
  constraint credit_note_lines_note_fk foreign key (organization_id, credit_note_id)
    references public.credit_notes (organization_id, id) on delete cascade,
  constraint credit_note_lines_return_has_quantity check ((kind = 'return') = (quantity_scaled is not null))
);
create index credit_note_lines_invoice_line_idx on public.credit_note_lines (invoice_line_id) where invoice_line_id is not null;
select app.add_standard_triggers('public.credit_note_lines');

create table public.delivery_challans (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  branch_id uuid references public.branches (id),
  number text not null check (length(number) between 1 and 60),
  fiscal_year text not null,
  status text not null default 'issued' check (status in ('issued', 'delivered', 'cancelled')),
  purpose text not null check (purpose in ('supply_on_approval', 'job_work', 'delivery', 'sales_return', 'other')),
  customer_id uuid,
  customer_snapshot jsonb,
  source_type text check (source_type is null or source_type in ('sales_order', 'invoice')),
  source_id uuid,
  notes text check (notes is null or length(notes) <= 2000),
  issue_date date not null,
  delivered_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text check (cancel_reason is null or length(cancel_reason) <= 500),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint delivery_challans_organization_id_id_key unique (organization_id, id),
  constraint delivery_challans_customer_fk foreign key (customer_id, organization_id) references public.customers (id, organization_id)
);
create unique index delivery_challans_number_idx on public.delivery_challans (organization_id, number);
create index delivery_challans_organization_created_idx on public.delivery_challans (organization_id, created_at desc, id desc);
select app.add_standard_triggers('public.delivery_challans');

create table public.delivery_challan_lines (
  id uuid primary key,
  challan_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  line_no integer not null check (line_no between 1 and 200),
  product_id uuid,
  variant_id uuid references public.product_variants (id),
  description text not null check (length(description) between 1 and 500),
  hsn_sac text check (hsn_sac is null or hsn_sac ~ '^[0-9]{4,8}$'),
  quantity_scaled bigint not null check (quantity_scaled > 0 and quantity_scaled <= 1000000000000),
  unit text not null,
  value_minor public.sales_amount check (value_minor is null or value_minor >= 0),
  currency char(3) not null default 'INR',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (challan_id, line_no),
  constraint delivery_challan_lines_challan_fk foreign key (organization_id, challan_id)
    references public.delivery_challans (organization_id, id) on delete cascade,
  constraint delivery_challan_lines_product_fk foreign key (organization_id, product_id) references public.products (organization_id, id)
);
select app.add_standard_triggers('public.delivery_challan_lines');

create table public.recurring_invoices (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  customer_id uuid not null,
  branch_id uuid references public.branches (id),
  -- the invoice each run raises (lines re-priced at every run); owned by the TypeScript contracts
  template jsonb not null check (jsonb_typeof(template) = 'object'),
  frequency text not null check (frequency in ('weekly', 'monthly', 'quarterly', 'yearly')),
  interval_count integer not null default 1 check (interval_count between 1 and 12),
  start_on date not null,
  end_on date,
  max_runs integer check (max_runs is null or max_runs >= 1),
  status text not null default 'active' check (status in ('active', 'paused', 'ended')),
  auto_issue boolean not null default false,
  next_run_on date,
  run_count integer not null default 0 check (run_count >= 0),
  last_run_on date,
  last_invoice_id uuid,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint recurring_invoices_customer_fk foreign key (customer_id, organization_id) references public.customers (id, organization_id),
  constraint recurring_invoices_end_after_start check (end_on is null or end_on >= start_on)
);
-- explain: the recurring job takes active schedules due today
create index recurring_invoices_due_idx on public.recurring_invoices (next_run_on) where status = 'active';
create index recurring_invoices_organization_created_idx on public.recurring_invoices (organization_id, created_at desc, id desc);
select app.add_standard_triggers('public.recurring_invoices');

create table public.cash_sessions (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  branch_id uuid not null references public.branches (id),
  status text not null default 'open' check (status in ('open', 'closed')),
  currency char(3) not null default 'INR',
  opening_float_minor public.sales_amount not null default 0 check (opening_float_minor >= 0),
  opened_by uuid,
  opened_at timestamptz not null default now(),
  closed_by uuid,
  closed_at timestamptz,
  -- {method: minor units as text}
  expected jsonb,
  counted jsonb,
  variance jsonb,
  variance_minor public.sales_amount,
  notes text check (notes is null or length(notes) <= 500),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint cash_sessions_organization_id_id_key unique (organization_id, id),
  constraint cash_sessions_closed_consistent check ((status = 'closed') = (closed_at is not null))
);
create unique index cash_sessions_one_open_idx on public.cash_sessions (organization_id, branch_id) where status = 'open';
create index cash_sessions_organization_opened_idx on public.cash_sessions (organization_id, opened_at desc, id desc);
select app.add_standard_triggers('public.cash_sessions');

create table public.payment_records (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- null for advances (money received before any invoice)
  invoice_id uuid,
  customer_id uuid,
  branch_id uuid references public.branches (id),
  kind text not null check (kind in ('payment', 'advance', 'allocation', 'voucher')),
  method text not null check (method in ('cash', 'upi', 'card', 'netbanking', 'wallet', 'bank_transfer', 'cheque', 'credit', 'other')),
  amount_minor public.sales_amount not null check (amount_minor > 0),
  currency char(3) not null default 'INR',
  tendered_minor public.sales_amount,
  reference text check (reference is null or length(reference) <= 100),
  bank_account_id uuid,
  received_at timestamptz not null default now(),
  -- the payments module's payment id: one record per gateway payment
  gateway_payment_id text,
  status text not null default 'recorded' check (status in ('recorded', 'partially_refunded', 'refunded')),
  refunded_minor public.sales_amount not null default 0,
  refunds jsonb not null default '[]' check (jsonb_typeof(refunds) = 'array'),
  allocated_minor public.sales_amount not null default 0,
  source_payment_id uuid references public.payment_records (id),
  cash_session_id uuid references public.cash_sessions (id),
  idempotency_key text,
  notes text check (notes is null or length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint payment_records_invoice_fk foreign key (organization_id, invoice_id) references public.invoices (organization_id, id),
  constraint payment_records_customer_fk foreign key (customer_id, organization_id) references public.customers (id, organization_id),
  constraint payment_records_kind_invoice check ((kind = 'advance') = (invoice_id is null)),
  constraint payment_records_refunds_within check (refunded_minor between 0 and amount_minor),
  constraint payment_records_allocated_within check (allocated_minor >= 0 and allocated_minor + refunded_minor <= amount_minor),
  constraint payment_records_tendered check (tendered_minor is null or (method = 'cash' and tendered_minor >= amount_minor))
);
create unique index payment_records_gateway_idx on public.payment_records (organization_id, gateway_payment_id) where gateway_payment_id is not null;
create unique index payment_records_idempotency_idx on public.payment_records (organization_id, kind, idempotency_key) where idempotency_key is not null;
create index payment_records_invoice_id_idx on public.payment_records (invoice_id, received_at) where invoice_id is not null;
create index payment_records_advances_idx on public.payment_records (organization_id, customer_id) where kind = 'advance';
-- explain: closing a till sums its session's tenders
create index payment_records_cash_session_idx on public.payment_records (cash_session_id) where cash_session_id is not null;
select app.add_standard_triggers('public.payment_records');

create table public.invoice_reminders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  invoice_id uuid not null,
  kind text not null check (kind in ('due_soon', 'overdue', 'final')),
  sent_on date not null,
  channel text check (channel is null or channel in ('email', 'sms', 'whatsapp')),
  sent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (invoice_id, kind, sent_on),
  constraint invoice_reminders_invoice_fk foreign key (organization_id, invoice_id) references public.invoices (organization_id, id)
);
select app.add_standard_triggers('public.invoice_reminders');

-- Storefront order lines from OrderPlaced, kept until the order is delivered and invoiced (worker only).
create table public.sales_pending_orders (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  order_id uuid not null,
  order_number text not null,
  customer_id uuid not null,
  branch_id uuid,
  lines jsonb not null check (jsonb_typeof(lines) = 'array'),
  total_minor public.sales_amount not null,
  currency char(3) not null default 'INR',
  placed_at timestamptz not null,
  invoice_id uuid,
  payments jsonb not null default '[]' check (jsonb_typeof(payments) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (organization_id, order_id)
);
select app.add_standard_triggers('public.sales_pending_orders');

-- -----------------------------------------------------------------------------
-- Helpers (app schema; called by the definer functions below)
-- -----------------------------------------------------------------------------
create or replace function app.sales_money(p_minor bigint, p_currency text) returns jsonb
language sql immutable as $$ select jsonb_build_object('amount', p_minor::text, 'currency', p_currency) $$;

create or replace function app.sales_iso(p_at timestamptz) returns text
language sql stable as $$ select to_char(p_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;

-- No JWT and no anon role: the event worker or a scheduled job (service role).
create or replace function app.sales_is_worker() returns boolean
language sql stable as $$
  select auth.uid() is null
    and coalesce(auth.role(), '') not in ('anon', 'authenticated')
    and coalesce(current_setting('role', true), '') not in ('anon', 'authenticated')
$$;

-- Permission gate: members need one of the permissions; the worker passes; anonymous callers fail.
create or replace function app.sales_require(p_org uuid, p_permissions text[]) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_user uuid := auth.uid();
begin
  if p_org is null then
    raise exception 'VALIDATION_FAILED: organization is required';
  end if;
  if v_user is null then
    if not app.sales_is_worker() then
      raise exception 'UNAUTHENTICATED: sign in to continue' using errcode = '28000';
    end if;
    return null;
  end if;
  if not exists (select 1 from unnest(p_permissions) p where app.has_permission(p_org, p)) then
    raise exception 'FORBIDDEN: % required', array_to_string(p_permissions, ' or ') using errcode = '42501';
  end if;
  return v_user;
end $$;

create or replace function app.sales_require_worker() returns void
language plpgsql stable as $$
begin
  if not app.sales_is_worker() then
    raise exception 'FORBIDDEN: worker only' using errcode = '42501';
  end if;
end $$;

-- A branch of the organization that a branch-scoped member may act on.
create or replace function app.sales_require_branch(p_org uuid, p_branch uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_branch is null then return; end if;
  if not exists (select 1 from public.branches b where b.id = p_branch and b.organization_id = p_org and b.deleted_at is null) then
    raise exception 'VALIDATION_FAILED: branch % is not a branch of this organization', p_branch;
  end if;
  if auth.uid() is not null and not app.has_branch_access(p_org, p_branch) then
    raise exception 'FORBIDDEN: no access to branch %', p_branch using errcode = '42501';
  end if;
end $$;

-- RLS helper: the customer row is linked to the signed-in platform user.
create or replace function app.sales_customer_of_user(p_customer uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_customer is not null and exists (
    select 1 from public.customers c where c.id = p_customer and c.user_id = auth.uid() and auth.uid() is not null)
$$;

create or replace function app.sales_local_date(p_org uuid) returns date
language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce((select timezone from public.organizations where id = p_org), 'Asia/Kolkata'))::date
$$;

-- The organization settings sales reads (organizations owns them).
create or replace function app.sales_settings_json(p_org uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'currency', o.currency,
    'timezone', o.timezone,
    'fiscalStartMonth', coalesce((s.fiscal ->> 'startMonth')::int, o.fiscal_year_start_month, 4),
    'supplierStateCode', coalesce(s.tax ->> 'stateCode', o.state_code::text),
    'gstin', coalesce(s.tax ->> 'gstin', o.gstin),
    'isComposition', coalesce((s.tax ->> 'compositionScheme')::boolean, false),
    'roundingPolicy', coalesce(s.tax ->> 'roundingMode', 'invoice'),
    'defaultDueDays', coalesce((s.payment_terms ->> 'defaultDueDays')::int, 30),
    'lateFeeBasisPoints', (s.payment_terms ->> 'lateFeeBasisPoints')::int,
    'terms', s.templates ->> 'termsAndConditions',
    'series', coalesce(s.document_series, '{}'::jsonb))
  from public.organizations o
  left join public.organization_settings s on s.organization_id = o.id
  where o.id = p_org
$$;

-- Gapless number of a series for the fiscal year of p_date (row-locked counter, app.next_document_number).
create or replace function app.sales_next_number(p_org uuid, p_series text, p_date date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_settings jsonb := app.sales_settings_json(p_org);
  v_fy text := app.fiscal_year(p_date, coalesce((v_settings ->> 'fiscalStartMonth')::int, 4));
  v_prefix text := coalesce(nullif(v_settings -> 'series' -> p_series ->> 'prefix', ''),
    case p_series when 'invoice' then 'INV' when 'proforma' then 'PI' when 'quotation' then 'QTN'
      when 'sales_order' then 'SO' when 'credit_note' then 'CN' else 'DC' end);
  v_padding integer := coalesce((v_settings -> 'series' -> p_series ->> 'padding')::int, 4);
begin
  return jsonb_build_object('number', app.next_document_number(p_org, p_series, v_fy, v_prefix, v_padding), 'fiscalYear', v_fy);
end $$;

-- Mirrors settledStatus (domain/invoice-status.ts).
create or replace function app.sales_settled_status(p_total bigint, p_paid bigint, p_credited bigint, p_written bigint, p_due timestamptz)
returns text language sql stable as $$
  select case
    when greatest(p_total - p_paid - p_credited - p_written, 0) = 0 then 'paid'
    when p_due is not null and p_due < now() then 'overdue'
    when p_paid + p_credited + p_written > 0 then 'partially_paid'
    else 'issued' end
$$;

create or replace function app.sales_outstanding(i public.invoices) returns bigint
language sql immutable as $$
  select greatest(i.grand_total_minor - i.paid_minor - i.credited_minor - i.written_off_minor, 0)
$$;

-- Mirrors INVOICE_TRANSITIONS (domain/invoice-status.ts).
create or replace function app.sales_invoice_can_move(p_from text, p_to text) returns boolean
language sql immutable as $$
  select (p_from = p_to and p_from <> 'void') or (p_from, p_to) in (
    ('draft', 'issued'), ('draft', 'void'),
    ('issued', 'partially_paid'), ('issued', 'paid'), ('issued', 'overdue'), ('issued', 'void'),
    ('partially_paid', 'paid'), ('partially_paid', 'overdue'), ('partially_paid', 'issued'),
    ('overdue', 'paid'), ('overdue', 'void'),
    ('paid', 'partially_paid'), ('paid', 'issued'), ('paid', 'overdue'))
$$;

-- Issued invoices are immutable except status, settled money, QR cache, merged customer and void.
create or replace function app.sales_guard_invoice() returns trigger
language plpgsql as $$
begin
  if old.status <> 'draft' and (
       new.number is distinct from old.number or new.issue_date is distinct from old.issue_date
    or new.fingerprint is distinct from old.fingerprint or new.grand_total_minor <> old.grand_total_minor
    or new.taxable_minor <> old.taxable_minor or new.tax_minor <> old.tax_minor
    or new.subtotal_minor <> old.subtotal_minor or new.discount_minor <> old.discount_minor
    or new.round_off_minor <> old.round_off_minor or new.tax_breakup is distinct from old.tax_breakup
    or new.customer_snapshot is distinct from old.customer_snapshot
    or new.place_of_supply_state_code <> old.place_of_supply_state_code
    or new.reverse_charge <> old.reverse_charge or new.issued_at is distinct from old.issued_at
    or new.organization_id <> old.organization_id or new.is_proforma <> old.is_proforma) then
    raise exception 'SALES_INVOICE_NOT_DRAFT: issued invoices are immutable';
  end if;
  -- an unchanged status is no transition (a merged customer is folded into void invoices too)
  if new.status is distinct from old.status and not app.sales_invoice_can_move(old.status, new.status) then
    raise exception 'INVALID_STATE_TRANSITION: invoice % to %', old.status, new.status;
  end if;
  return new;
end $$;
create trigger invoices_guard before update on public.invoices for each row execute function app.sales_guard_invoice();

-- Lines change only while their invoice is a draft.
create or replace function app.sales_guard_invoice_lines() returns trigger
language plpgsql as $$
declare v_status text;
begin
  select status into v_status from public.invoices where id = coalesce(new.invoice_id, old.invoice_id);
  if v_status is not null and v_status <> 'draft' then
    raise exception 'SALES_INVOICE_NOT_DRAFT: lines of an issued invoice are immutable';
  end if;
  return coalesce(new, old);
end $$;
create trigger invoice_lines_guard before insert or update or delete on public.invoice_lines
  for each row execute function app.sales_guard_invoice_lines();

-- Checks a priced document (header + lines jsonb as the TypeScript adapters send it): line totals,
-- tax components, header sums, breakup and grand total = Σ payable + round-off (domain/pricing.ts).
create or replace function app.sales_check_document(p_doc jsonb) returns void
language plpgsql immutable as $$
declare
  v_lines jsonb := p_doc -> 'lines';
  v_line jsonb;
  v_rc boolean := coalesce((p_doc ->> 'reverse_charge')::boolean, false);
  v_taxable bigint := 0; v_tax bigint := 0; v_gross bigint := 0; v_discount bigint := 0; v_payable bigint := 0;
  v_components bigint;
  v_count integer;
begin
  if v_lines is null or jsonb_typeof(v_lines) <> 'array' then
    raise exception 'SALES_INVOICE_EMPTY: add at least one line';
  end if;
  v_count := jsonb_array_length(v_lines);
  if v_count = 0 then raise exception 'SALES_INVOICE_EMPTY: add at least one line'; end if;
  if v_count > 200 then raise exception 'SALES_LINE_INVALID: at most 200 lines'; end if;
  for v_line in select value from jsonb_array_elements(v_lines) loop
    if (v_line ->> 'taxable_minor')::bigint + (v_line ->> 'tax_minor')::bigint <> (v_line ->> 'total_minor')::bigint then
      raise exception 'SALES_TOTALS_INVALID: line % total', v_line ->> 'line_no';
    end if;
    select coalesce(sum((t ->> 'amountMinor')::bigint), 0) into v_components from jsonb_array_elements(coalesce(v_line -> 'taxes', '[]')) t;
    if v_components <> (v_line ->> 'tax_minor')::bigint then
      raise exception 'SALES_TOTALS_INVALID: line % tax components', v_line ->> 'line_no';
    end if;
    v_taxable := v_taxable + (v_line ->> 'taxable_minor')::bigint;
    v_tax := v_tax + (v_line ->> 'tax_minor')::bigint;
    v_gross := v_gross + (v_line ->> 'gross_minor')::bigint;
    v_discount := v_discount + coalesce((v_line ->> 'discount_minor')::bigint, 0);
    v_payable := v_payable + case when v_rc then (v_line ->> 'taxable_minor')::bigint else (v_line ->> 'total_minor')::bigint end;
  end loop;
  if v_taxable <> (p_doc ->> 'taxable_minor')::bigint or v_tax <> (p_doc ->> 'tax_minor')::bigint
     or v_gross <> (p_doc ->> 'subtotal_minor')::bigint or v_discount <> (p_doc ->> 'discount_minor')::bigint then
    raise exception 'SALES_TOTALS_INVALID: header sums';
  end if;
  if (select coalesce(sum((b ->> 'taxMinor')::bigint), 0) from jsonb_array_elements(coalesce(p_doc -> 'tax_breakup', '[]')) b) <> v_tax then
    raise exception 'SALES_TOTALS_INVALID: breakup';
  end if;
  if v_payable + (p_doc ->> 'round_off_minor')::bigint <> (p_doc ->> 'grand_total_minor')::bigint then
    raise exception 'SALES_TOTALS_INVALID: grand total';
  end if;
end $$;

-- Invoice row + lines as jsonb (snake_case columns): what every invoice function returns.
create or replace function app.sales_invoice_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(i) || jsonb_build_object('lines', coalesce((
    select jsonb_agg(to_jsonb(l) order by l.line_no) from public.invoice_lines l where l.invoice_id = i.id), '[]'::jsonb))
  from public.invoices i where i.id = p_id
$$;

create or replace function app.sales_breakup_json(p_breakup jsonb, p_currency text, p_zero_tax boolean default false) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'taxType', b ->> 'taxType', 'rateBasisPoints', b ->> 'rateBasisPoints',
    'taxableAmount', app.sales_money((b ->> 'taxableMinor')::bigint, p_currency),
    'taxAmount', app.sales_money(case when p_zero_tax then 0 else (b ->> 'taxMinor')::bigint end, p_currency))), '[]'::jsonb)
  from jsonb_array_elements(coalesce(p_breakup, '[]')) b
$$;

-- InvoiceIssued payload (domain/events.ts invoiceIssuedEvent).
create or replace function app.sales_invoice_issued_payload(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'organizationId', i.organization_id, 'branchId', i.branch_id, 'invoiceId', i.id, 'invoiceNumber', i.number,
    'customerId', i.customer_id, 'issuedAt', app.sales_iso(i.issued_at), 'dueAt', app.sales_iso(i.due_at),
    'placeOfSupplyStateCode', i.place_of_supply_state_code, 'reverseCharge', i.reverse_charge, 'currency', i.currency,
    'subtotal', app.sales_money(i.subtotal_minor, i.currency), 'discountTotal', app.sales_money(i.discount_minor, i.currency),
    'taxTotal', app.sales_money(i.tax_minor, i.currency), 'roundOff', app.sales_money(i.round_off_minor, i.currency),
    'grandTotal', app.sales_money(i.grand_total_minor, i.currency),
    'taxBreakup', app.sales_breakup_json(i.tax_breakup, i.currency),
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
      'lineId', l.id, 'productId', l.product_id, 'variantId', l.variant_id, 'categoryId', l.category_id,
      'description', l.description, 'hsnSac', l.hsn_sac,
      'quantity', jsonb_build_object('scaled', l.quantity_scaled::text, 'unit', l.unit),
      'unitPrice', app.sales_money(l.unit_price_minor, l.currency), 'discount', app.sales_money(l.discount_minor, l.currency),
      'taxableAmount', app.sales_money(l.taxable_minor, l.currency), 'taxAmount', app.sales_money(l.tax_minor, l.currency),
      'total', app.sales_money(l.total_minor, l.currency)) order by l.line_no)
      from public.invoice_lines l where l.invoice_id = i.id), '[]'::jsonb),
    'fingerprint', i.fingerprint)
  from public.invoices i where i.id = p_id
$$;

-- InvoicePaymentRecorded (+ InvoicePaid when settled) after a payment row was written.
create or replace function app.sales_payment_events(p_invoice uuid, p_payment uuid, p_was text, p_actor uuid, p_correlation text) returns void
language plpgsql security definer set search_path = public as $$
declare i public.invoices; p public.payment_records;
begin
  select * into i from public.invoices where id = p_invoice;
  select * into p from public.payment_records where id = p_payment;
  if p.kind <> 'voucher' then
    perform app.append_event('InvoicePaymentRecorded', 1, i.organization_id, p_actor, jsonb_build_object(
      'organizationId', i.organization_id, 'invoiceId', i.id, 'paymentId', p.id, 'customerId', i.customer_id,
      'amount', app.sales_money(p.amount_minor, p.currency), 'method', p.method, 'bankAccountId', p.bank_account_id,
      'remaining', app.sales_money(i.grand_total_minor - i.paid_minor, i.currency), 'at', app.sales_iso(p.received_at)), p_correlation);
  end if;
  perform app.sales_paid_event(p_invoice, p_was, p_actor, p_correlation);
end $$;

create or replace function app.sales_paid_event(p_invoice uuid, p_was text, p_actor uuid, p_correlation text) returns void
language plpgsql security definer set search_path = public as $$
declare i public.invoices;
begin
  select * into i from public.invoices where id = p_invoice;
  if i.status = 'paid' and p_was <> 'paid' then
    perform app.append_event('InvoicePaid', 1, i.organization_id, p_actor, jsonb_build_object(
      'organizationId', i.organization_id, 'invoiceId', i.id, 'customerId', i.customer_id, 'paidAt', app.sales_iso(now()),
      'totalPaid', app.sales_money(i.paid_minor, i.currency),
      'methods', coalesce((select jsonb_agg(distinct p.method order by p.method) from public.payment_records p
        where p.invoice_id = i.id and p.kind <> 'advance'), '[]'::jsonb)), p_correlation);
  end if;
end $$;

-- Writes a draft invoice (insert, or replace a draft at the expected version) from jsonb.
create or replace function app.sales_write_invoice_draft(p_doc jsonb, p_expected_version integer, p_actor uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  n public.invoices := jsonb_populate_record(null::public.invoices, p_doc);
  v_existing public.invoices;
  v_number jsonb;
begin
  if n.id is null or n.organization_id is null then
    raise exception 'VALIDATION_FAILED: id and organization are required';
  end if;
  perform app.sales_require_branch(n.organization_id, n.branch_id);
  perform app.sales_check_document(p_doc);
  if n.customer_id is not null and not exists (
    select 1 from public.customers c where c.id = n.customer_id and c.organization_id = n.organization_id and c.status = 'active') then
    raise exception 'SALES_CUSTOMER_NOT_FOUND: %', n.customer_id;
  end if;
  if p_expected_version is null then
    if exists (select 1 from public.invoices where id = n.id) then
      raise exception 'CONFLICT: invoice % exists', n.id;
    end if;
    if coalesce(n.is_proforma, false) then
      v_number := app.sales_next_number(n.organization_id, 'proforma', app.sales_local_date(n.organization_id));
    end if;
    insert into public.invoices (id, organization_id, branch_id, number, series_key, fiscal_year, status, is_proforma, customer_id,
      customer_snapshot, place_of_supply_state_code, supplier_state_code, reverse_charge, rounding_policy, document_kind,
      is_inter_state, currency, subtotal_minor, discount_minor, taxable_minor, tax_minor, round_off_minor, grand_total_minor,
      bill_discount, tax_breakup, amount_in_words, notes, terms, payment_terms_days, source_type, source_id, source_period,
      applied_rewards, created_by, updated_by)
    values (n.id, n.organization_id, n.branch_id, v_number ->> 'number', case when coalesce(n.is_proforma, false) then 'proforma' else 'invoice' end,
      v_number ->> 'fiscalYear', 'draft', coalesce(n.is_proforma, false), n.customer_id, n.customer_snapshot,
      n.place_of_supply_state_code, n.supplier_state_code, coalesce(n.reverse_charge, false), coalesce(n.rounding_policy, 'invoice'),
      coalesce(n.document_kind, 'tax_invoice'), coalesce(n.is_inter_state, false), coalesce(n.currency, 'INR'), n.subtotal_minor,
      n.discount_minor, n.taxable_minor, n.tax_minor, n.round_off_minor, n.grand_total_minor, n.bill_discount,
      coalesce(n.tax_breakup, '[]'), coalesce(n.amount_in_words, ''), n.notes, n.terms, n.payment_terms_days,
      coalesce(n.source_type, 'manual'), n.source_id, n.source_period, coalesce(n.applied_rewards, '[]'), p_actor, p_actor);
  else
    select * into v_existing from public.invoices where id = n.id and organization_id = n.organization_id for update;
    if v_existing.id is null then raise exception 'SALES_INVOICE_NOT_FOUND: %', n.id; end if;
    if v_existing.status <> 'draft' then raise exception 'SALES_INVOICE_NOT_DRAFT: %', n.id; end if;
    if v_existing.version <> p_expected_version then
      raise exception 'CONFLICT: invoice changed (version %, expected %)', v_existing.version, p_expected_version;
    end if;
    update public.invoices set branch_id = n.branch_id, customer_id = n.customer_id, customer_snapshot = n.customer_snapshot,
      place_of_supply_state_code = n.place_of_supply_state_code, supplier_state_code = n.supplier_state_code,
      reverse_charge = coalesce(n.reverse_charge, false), rounding_policy = coalesce(n.rounding_policy, 'invoice'),
      document_kind = coalesce(n.document_kind, 'tax_invoice'), is_inter_state = coalesce(n.is_inter_state, false),
      subtotal_minor = n.subtotal_minor, discount_minor = n.discount_minor, taxable_minor = n.taxable_minor,
      tax_minor = n.tax_minor, round_off_minor = n.round_off_minor, grand_total_minor = n.grand_total_minor,
      bill_discount = n.bill_discount, tax_breakup = coalesce(n.tax_breakup, '[]'), amount_in_words = coalesce(n.amount_in_words, ''),
      notes = n.notes, terms = n.terms, payment_terms_days = n.payment_terms_days, applied_rewards = coalesce(n.applied_rewards, '[]'),
      updated_by = coalesce(p_actor, updated_by)
    where id = n.id;
    delete from public.invoice_lines where invoice_id = n.id;
  end if;
  insert into public.invoice_lines (id, invoice_id, organization_id, line_no, product_id, variant_id, category_id, description, hsn_sac,
    quantity_scaled, unit, unit_price_minor, price_includes_tax, discount, gross_minor, discount_minor, taxable_minor, tax_rate_bp,
    cess_bp, supply_type, tax_minor, total_minor, taxes, snapshot, batch_id, currency, created_by, updated_by)
  select l.id, n.id, n.organization_id, l.line_no, l.product_id, l.variant_id, l.category_id, l.description, l.hsn_sac,
    l.quantity_scaled, l.unit, l.unit_price_minor, coalesce(l.price_includes_tax, false), l.discount, l.gross_minor,
    coalesce(l.discount_minor, 0), l.taxable_minor, l.tax_rate_bp, coalesce(l.cess_bp, 0), coalesce(l.supply_type, 'taxable'),
    l.tax_minor, l.total_minor, coalesce(l.taxes, '[]'), l.snapshot, l.batch_id, coalesce(n.currency, 'INR'), p_actor, p_actor
  from jsonb_populate_recordset(null::public.invoice_lines, p_doc -> 'lines') l;
  if exists (select 1 from public.invoice_lines l where l.invoice_id = n.id and l.variant_id is not null
             and not exists (select 1 from public.product_variants v where v.id = l.variant_id and v.organization_id = n.organization_id)) then
    raise exception 'SALES_PRODUCT_NOT_FOUND: a variant is not in this organization';
  end if;
  return n.id;
end $$;

-- The issue unit of work: stock first (inventory may refuse), then the gapless number, the plan
-- limit (counted after the counter lock so concurrent issues see each other), fingerprint, event.
create or replace function app.sales_issue_core(p_id uuid, p_actor uuid, p_correlation text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v public.invoices;
  v_lines jsonb;
  v_date date;
  v_number jsonb;
  v_tz text;
  v_max integer;
  v_used integer;
  v_order_issued boolean := false;
begin
  select * into v from public.invoices where id = p_id for update;
  if v.id is null then raise exception 'SALES_INVOICE_NOT_FOUND: %', p_id; end if;
  if v.is_proforma then raise exception 'SALES_PROFORMA_NOT_ISSUABLE: convert the proforma into an invoice'; end if;
  if v.status <> 'draft' then raise exception 'SALES_INVOICE_NOT_DRAFT: invoice is %', v.status; end if;
  perform app.sales_check_document(app.sales_invoice_json(p_id));
  select coalesce(jsonb_agg(case when l.variant_id is not null
      then jsonb_build_object('variantId', l.variant_id, 'quantityScaled', l.quantity_scaled::text)
      else jsonb_build_object('productId', l.product_id, 'quantityScaled', l.quantity_scaled::text) end order by l.line_no), '[]'::jsonb)
  into v_lines
  from public.invoice_lines l where l.invoice_id = p_id and (l.variant_id is not null or l.product_id is not null);
  -- ADR-0076: an order's delivery may already have issued the stock (orders.stock_issued_by = 'order');
  -- the orders migration comes later, so the table is looked up by name
  if v.source_type = 'order' and v.source_id is not null and to_regclass('public.orders') is not null
     and exists (select 1 from pg_attribute where attrelid = to_regclass('public.orders') and attname = 'stock_issued_by' and not attisdropped) then
    execute 'select coalesce(bool_or(stock_issued_by = ''order''), false) from public.orders where id = $1 and organization_id = $2'
      into v_order_issued using v.source_id, v.organization_id;
  end if;
  if jsonb_array_length(v_lines) > 0 and not v_order_issued then
    perform public.inventory_issue(v.organization_id, v.branch_id, 'invoice', v.id, v_lines, null, p_correlation);
  end if;
  select timezone into v_tz from public.organizations where id = v.organization_id;
  v_tz := coalesce(v_tz, 'Asia/Kolkata');
  v_date := (now() at time zone v_tz)::date;
  v_number := app.sales_next_number(v.organization_id, 'invoice', v_date);
  v_max := (public.billing_entitlements(v.organization_id) -> 'limits' ->> 'invoices_per_month')::int;
  if v_max is not null then
    select count(*) into v_used from public.invoices
    where organization_id = v.organization_id and status not in ('draft', 'void') and not is_proforma
      and issued_at >= (date_trunc('month', now() at time zone v_tz) at time zone v_tz);
    if v_used >= v_max then
      raise exception 'LIMIT_EXCEEDED: invoices_per_month (% of %)', v_used, v_max;
    end if;
  end if;
  update public.invoices set
    status = 'issued', number = v_number ->> 'number', fiscal_year = v_number ->> 'fiscalYear',
    issued_at = now(), issue_date = v_date,
    due_at = case when payment_terms_days is null then null else now() + make_interval(days => payment_terms_days) end,
    fingerprint = encode(digest(lower(organization_id::text) || '|'
      || upper(regexp_replace(v_number ->> 'number', '[^A-Za-z0-9]', '', 'g')) || '|'
      || grand_total_minor::text || '|' || to_char(v_date, 'YYYY-MM-DD'), 'sha256'), 'hex'),
    updated_by = coalesce(p_actor, updated_by)
  where id = p_id;
  perform app.append_event('InvoiceIssued', 1, v.organization_id, p_actor, app.sales_invoice_issued_payload(p_id), p_correlation);
end $$;

-- -----------------------------------------------------------------------------
-- Invoices: drafts, issue, QR cache, void, write-off
-- -----------------------------------------------------------------------------
create or replace function public.sales_save_invoice_draft(p_invoice jsonb, p_expected_version integer default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_actor uuid; v_id uuid;
begin
  v_actor := app.sales_require((p_invoice ->> 'organization_id')::uuid, array['invoice.create']);
  v_id := app.sales_write_invoice_draft(p_invoice, p_expected_version, v_actor);
  -- a separate statement: the stable reader takes a snapshot that includes the write
  return app.sales_invoice_json(v_id);
end $$;

create or replace function public.sales_issue_invoice(p_invoice_id uuid, p_idempotency_key text, p_correlation_id text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.invoices;
  v_actor uuid;
  v_seen jsonb;
begin
  select * into v from public.invoices where id = p_invoice_id;
  if v.id is null then raise exception 'SALES_INVOICE_NOT_FOUND: %', p_invoice_id; end if;
  v_actor := app.sales_require(v.organization_id, array['invoice.issue']);
  perform app.sales_require_branch(v.organization_id, v.branch_id);
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100 then
    raise exception 'VALIDATION_FAILED: idempotency key of 8-100 characters required';
  end if;
  -- the row lock serialises retries; a retry then finds the stored response
  perform 1 from public.invoices where id = p_invoice_id for update;
  v_seen := app.idempotency_lookup(v.organization_id::text, 'sales.issue_invoice', p_idempotency_key);
  if v_seen is not null then
    if (v_seen ->> 'invoiceId')::uuid <> p_invoice_id then
      raise exception 'SALES_IDEMPOTENCY_KEY_REUSED: key used for another invoice';
    end if;
    return jsonb_build_object('invoice', app.sales_invoice_json(p_invoice_id), 'replayed', true);
  end if;
  perform app.sales_issue_core(p_invoice_id, v_actor, p_correlation_id);
  perform app.idempotency_store(v.organization_id::text, 'sales.issue_invoice', p_idempotency_key,
    jsonb_build_object('invoiceId', p_invoice_id));
  return jsonb_build_object('invoice', app.sales_invoice_json(p_invoice_id), 'replayed', false);
end $$;

create or replace function public.sales_attach_qr_signature(p_invoice_id uuid, p_signature text)
returns void language plpgsql security definer set search_path = public as $$
declare v public.invoices;
begin
  select * into v from public.invoices where id = p_invoice_id;
  if v.id is null then raise exception 'SALES_INVOICE_NOT_FOUND: %', p_invoice_id; end if;
  perform app.sales_require(v.organization_id, array['invoice.issue', 'pos.use']);
  if v.status = 'draft' then raise exception 'SALES_INVOICE_NOT_OPEN: drafts carry no QR code'; end if;
  update public.invoices set qr_signature = p_signature where id = p_invoice_id;
end $$;

create or replace function public.sales_void_invoice(p_invoice_id uuid, p_reason text, p_expected_version integer, p_correlation_id text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.invoices; v_actor uuid;
begin
  select * into v from public.invoices where id = p_invoice_id for update;
  if v.id is null then raise exception 'SALES_INVOICE_NOT_FOUND: %', p_invoice_id; end if;
  v_actor := app.sales_require(v.organization_id, array['invoice.void']);
  perform app.sales_require_branch(v.organization_id, v.branch_id);
  if v.version <> p_expected_version then raise exception 'CONFLICT: invoice changed'; end if;
  if p_reason is null or length(btrim(p_reason)) not between 3 and 500 then
    raise exception 'VALIDATION_FAILED: give a reason of 3-500 characters';
  end if;
  if v.paid_minor > 0 then raise exception 'SALES_INVOICE_HAS_PAYMENTS: refund and credit the payments first'; end if;
  if v.credited_minor > 0 or v.written_off_minor > 0 then raise exception 'SALES_INVOICE_HAS_CREDITS: credited or written off'; end if;
  if v.status not in ('draft', 'issued', 'overdue') then raise exception 'INVALID_STATE_TRANSITION: invoice % to void', v.status; end if;
  if v.status <> 'draft' then
    perform public.inventory_return(v.organization_id, null, 'invoice_void', v.id, 'invoice', v.id, null, p_correlation_id);
  end if;
  update public.invoices set status = 'void', voided_at = now(), void_reason = btrim(p_reason), updated_by = coalesce(v_actor, updated_by)
  where id = p_invoice_id;
  if v.status <> 'draft' then
    perform app.append_event('InvoiceVoided', 1, v.organization_id, v_actor, jsonb_build_object(
      'organizationId', v.organization_id, 'invoiceId', v.id, 'customerId', v.customer_id, 'reason', btrim(p_reason),
      'voidedAt', app.sales_iso(now()), 'grandTotal', app.sales_money(v.grand_total_minor, v.currency)), p_correlation_id);
  end if;
  return app.sales_invoice_json(p_invoice_id);
end $$;

create or replace function public.sales_write_off(p_invoice_id uuid, p_reason text, p_expected_version integer, p_correlation_id text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.invoices; v_actor uuid; v_amount bigint;
begin
  select * into v from public.invoices where id = p_invoice_id for update;
  if v.id is null then raise exception 'SALES_INVOICE_NOT_FOUND: %', p_invoice_id; end if;
  v_actor := app.sales_require(v.organization_id, array['invoice.void']);
  perform app.sales_require_branch(v.organization_id, v.branch_id);
  if v.version <> p_expected_version then raise exception 'CONFLICT: invoice changed'; end if;
  if v.status not in ('issued', 'partially_paid', 'overdue') then raise exception 'SALES_INVOICE_NOT_OPEN: invoice is %', v.status; end if;
  v_amount := app.sales_outstanding(v);
  if v_amount <= 0 then raise exception 'SALES_NOTHING_OUTSTANDING'; end if;
  update public.invoices set written_off_minor = written_off_minor + v_amount, status = 'paid', updated_by = coalesce(v_actor, updated_by)
  where id = p_invoice_id;
  perform app.append_event('InvoiceWrittenOff', 1, v.organization_id, v_actor, jsonb_build_object(
    'organizationId', v.organization_id, 'invoiceId', v.id, 'customerId', v.customer_id,
    'amount', app.sales_money(v_amount, v.currency), 'reason', coalesce(btrim(p_reason), ''), 'writtenOffAt', app.sales_iso(now())), p_correlation_id);
  perform app.sales_paid_event(p_invoice_id, v.status, v_actor, p_correlation_id);
  return app.sales_invoice_json(p_invoice_id);
end $$;

-- -----------------------------------------------------------------------------
-- Payments, advances, gateway refunds
-- -----------------------------------------------------------------------------
create or replace function public.sales_record_payment(p_payment jsonb, p_correlation_id text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  n public.payment_records := jsonb_populate_record(null::public.payment_records, p_payment);
  v public.invoices;
  v_actor uuid;
  v_existing public.payment_records;
  v_status text;
begin
  v_actor := app.sales_require(n.organization_id, array['payment.record']);
  select * into v_existing from public.payment_records p where p.organization_id = n.organization_id and p.kind = 'payment'
    and ((n.idempotency_key is not null and p.idempotency_key = n.idempotency_key)
      or (n.gateway_payment_id is not null and p.gateway_payment_id = n.gateway_payment_id))
  limit 1;
  if v_existing.id is not null then
    return jsonb_build_object('payment', to_jsonb(v_existing), 'invoice', app.sales_invoice_json(v_existing.invoice_id), 'replayed', true);
  end if;
  select * into v from public.invoices where id = n.invoice_id and organization_id = n.organization_id for update;
  if v.id is null then raise exception 'SALES_INVOICE_NOT_FOUND: %', n.invoice_id; end if;
  perform app.sales_require_branch(v.organization_id, v.branch_id);
  if v.status = 'paid' then raise exception 'SALES_PAYMENT_EXCEEDS_OUTSTANDING: nothing is outstanding'; end if;
  if v.status not in ('issued', 'partially_paid', 'overdue') then raise exception 'SALES_INVOICE_NOT_OPEN: invoice is %', v.status; end if;
  if n.amount_minor is null or n.amount_minor <= 0 then raise exception 'SALES_AMOUNT_INVALID'; end if;
  if coalesce(n.currency, v.currency) <> v.currency then raise exception 'SALES_CURRENCY_MISMATCH: %', n.currency; end if;
  if n.amount_minor > app.sales_outstanding(v) then
    raise exception 'SALES_PAYMENT_EXCEEDS_OUTSTANDING: % outstanding', app.sales_outstanding(v);
  end if;
  insert into public.payment_records (id, organization_id, invoice_id, customer_id, branch_id, kind, method, amount_minor, currency,
    reference, bank_account_id, received_at, gateway_payment_id, idempotency_key, notes, created_by, updated_by)
  values (n.id, v.organization_id, v.id, v.customer_id, v.branch_id, 'payment', n.method, n.amount_minor, v.currency,
    n.reference, n.bank_account_id, coalesce(n.received_at, now()), n.gateway_payment_id, n.idempotency_key, n.notes, v_actor, v_actor);
  v_status := app.sales_settled_status(v.grand_total_minor, v.paid_minor + n.amount_minor, v.credited_minor, v.written_off_minor, v.due_at);
  update public.invoices set paid_minor = paid_minor + n.amount_minor, status = v_status, updated_by = coalesce(v_actor, updated_by)
  where id = v.id;
  perform app.sales_payment_events(v.id, n.id, v.status, v_actor, p_correlation_id);
  return jsonb_build_object('payment', (select to_jsonb(p) from public.payment_records p where p.id = n.id),
    'invoice', app.sales_invoice_json(v.id), 'replayed', false);
end $$;

create or replace function public.sales_record_advance(p_payment jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  n public.payment_records := jsonb_populate_record(null::public.payment_records, p_payment);
  v_actor uuid;
  v_existing public.payment_records;
begin
  v_actor := app.sales_require(n.organization_id, array['payment.record']);
  perform app.sales_require_branch(n.organization_id, n.branch_id);
  if n.idempotency_key is not null then
    select * into v_existing from public.payment_records p
    where p.organization_id = n.organization_id and p.kind = 'advance' and p.idempotency_key = n.idempotency_key;
    if v_existing.id is not null then
      return jsonb_build_object('payment', to_jsonb(v_existing), 'replayed', true);
    end if;
  end if;
  if n.customer_id is null or not exists (select 1 from public.customers c where c.id = n.customer_id and c.organization_id = n.organization_id and c.status = 'active') then
    raise exception 'SALES_CUSTOMER_NOT_FOUND: an advance needs a customer';
  end if;
  if n.amount_minor is null or n.amount_minor <= 0 then raise exception 'SALES_AMOUNT_INVALID'; end if;
  insert into public.payment_records (id, organization_id, invoice_id, customer_id, branch_id, kind, method, amount_minor, currency,
    reference, bank_account_id, received_at, idempotency_key, notes, created_by, updated_by)
  values (n.id, n.organization_id, null, n.customer_id, n.branch_id, 'advance', n.method, n.amount_minor, coalesce(n.currency, 'INR'),
    n.reference, n.bank_account_id, coalesce(n.received_at, now()), n.idempotency_key, n.notes, v_actor, v_actor);
  return jsonb_build_object('payment', (select to_jsonb(p) from public.payment_records p where p.id = n.id), 'replayed', false);
end $$;

create or replace function public.sales_allocate_advance(p_allocation_id uuid, p_org uuid, p_advance_id uuid, p_invoice_id uuid,
  p_amount bigint, p_idempotency_key text default null, p_correlation_id text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  a public.payment_records;
  v public.invoices;
  v_existing public.payment_records;
  v_status text;
begin
  v_actor := app.sales_require(p_org, array['payment.record']);
  if p_idempotency_key is not null then
    select * into v_existing from public.payment_records p
    where p.organization_id = p_org and p.kind = 'allocation' and p.idempotency_key = p_idempotency_key;
    if v_existing.id is not null then
      return jsonb_build_object('payment', to_jsonb(v_existing), 'invoice', app.sales_invoice_json(v_existing.invoice_id), 'replayed', true);
    end if;
  end if;
  select * into a from public.payment_records where id = p_advance_id and organization_id = p_org and kind = 'advance' for update;
  if a.id is null then raise exception 'SALES_PAYMENT_NOT_FOUND: advance %', p_advance_id; end if;
  select * into v from public.invoices where id = p_invoice_id and organization_id = p_org for update;
  if v.id is null then raise exception 'SALES_INVOICE_NOT_FOUND: %', p_invoice_id; end if;
  perform app.sales_require_branch(p_org, v.branch_id);
  if v.customer_id is distinct from a.customer_id then raise exception 'SALES_ADVANCE_CUSTOMER_MISMATCH'; end if;
  if v.status not in ('issued', 'partially_paid', 'overdue') then raise exception 'SALES_INVOICE_NOT_OPEN: invoice is %', v.status; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'SALES_AMOUNT_INVALID'; end if;
  if p_amount > a.amount_minor - a.refunded_minor - a.allocated_minor then
    raise exception 'SALES_ADVANCE_EXCEEDED: % left', a.amount_minor - a.refunded_minor - a.allocated_minor;
  end if;
  if p_amount > app.sales_outstanding(v) then raise exception 'SALES_PAYMENT_EXCEEDS_OUTSTANDING: % outstanding', app.sales_outstanding(v); end if;
  update public.payment_records set allocated_minor = allocated_minor + p_amount, updated_by = coalesce(v_actor, updated_by) where id = a.id;
  insert into public.payment_records (id, organization_id, invoice_id, customer_id, branch_id, kind, method, amount_minor, currency,
    reference, bank_account_id, received_at, source_payment_id, idempotency_key, created_by, updated_by)
  values (p_allocation_id, p_org, v.id, v.customer_id, v.branch_id, 'allocation', a.method, p_amount, v.currency,
    a.reference, a.bank_account_id, now(), a.id, p_idempotency_key, v_actor, v_actor);
  v_status := app.sales_settled_status(v.grand_total_minor, v.paid_minor + p_amount, v.credited_minor, v.written_off_minor, v.due_at);
  update public.invoices set paid_minor = paid_minor + p_amount, status = v_status, updated_by = coalesce(v_actor, updated_by) where id = v.id;
  perform app.sales_payment_events(v.id, p_allocation_id, v.status, v_actor, p_correlation_id);
  return jsonb_build_object('payment', (select to_jsonb(p) from public.payment_records p where p.id = p_allocation_id),
    'invoice', app.sales_invoice_json(v.id), 'replayed', false);
end $$;

-- Worker: a gateway refund lowers the matching payment and the invoice's paid amount, once per refund id.
create or replace function public.sales_record_refund(p_org uuid, p_gateway_payment_id text, p_refund_id text, p_amount bigint,
  p_reason text, p_at timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.payment_records; v public.invoices; v_status text;
begin
  perform app.sales_require_worker();
  select * into p from public.payment_records where organization_id = p_org and gateway_payment_id = p_gateway_payment_id for update;
  if p.id is null or p.invoice_id is null then return null; end if;
  if p.refunds @> jsonb_build_array(jsonb_build_object('refundId', p_refund_id)) then
    return jsonb_build_object('payment', to_jsonb(p), 'invoice', app.sales_invoice_json(p.invoice_id), 'applied', false);
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > p.amount_minor - p.refunded_minor then
    raise exception 'SALES_REFUND_EXCEEDS_PAYMENT: % left', p.amount_minor - p.refunded_minor;
  end if;
  update public.payment_records set refunded_minor = refunded_minor + p_amount,
    refunds = refunds || jsonb_build_array(jsonb_build_object('refundId', p_refund_id, 'amountMinor', p_amount::text,
      'reason', coalesce(p_reason, ''), 'at', app.sales_iso(p_at))),
    status = case when refunded_minor + p_amount = amount_minor then 'refunded' else 'partially_refunded' end
  where id = p.id;
  select * into v from public.invoices where id = p.invoice_id for update;
  if v.status in ('issued', 'partially_paid', 'paid', 'overdue') then
    v_status := app.sales_settled_status(v.grand_total_minor, greatest(v.paid_minor - p_amount, 0), v.credited_minor, v.written_off_minor, v.due_at);
    update public.invoices set paid_minor = greatest(paid_minor - p_amount, 0), status = v_status where id = v.id;
  end if;
  return jsonb_build_object('payment', (select to_jsonb(x) from public.payment_records x where x.id = p.id),
    'invoice', app.sales_invoice_json(p.invoice_id), 'applied', true);
end $$;

-- -----------------------------------------------------------------------------
-- Credit notes
-- -----------------------------------------------------------------------------
create or replace function public.sales_issue_credit_note(p_credit_note jsonb, p_idempotency_key text, p_correlation_id text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  n public.credit_notes := jsonb_populate_record(null::public.credit_notes, p_credit_note);
  v public.invoices;
  v_actor uuid;
  v_seen jsonb;
  v_line public.credit_note_lines;
  v_source public.invoice_lines;
  v_taxable bigint := 0; v_tax bigint := 0; v_total bigint := 0;
  v_number jsonb;
  v_date date;
  v_restock jsonb;
  v_status text;
begin
  v_actor := app.sales_require(n.organization_id, array['invoice.void']);
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100 then
    raise exception 'VALIDATION_FAILED: idempotency key of 8-100 characters required';
  end if;
  select * into v from public.invoices where id = n.invoice_id and organization_id = n.organization_id for update;
  if v.id is null then raise exception 'SALES_INVOICE_NOT_FOUND: %', n.invoice_id; end if;
  perform app.sales_require_branch(v.organization_id, v.branch_id);
  v_seen := app.idempotency_lookup(v.organization_id::text, 'sales.issue_credit_note', p_idempotency_key);
  if v_seen is not null then
    return jsonb_build_object('creditNote', app.sales_credit_note_json((v_seen ->> 'creditNoteId')::uuid),
      'invoice', app.sales_invoice_json(v.id), 'replayed', true);
  end if;
  if v.status not in ('issued', 'partially_paid', 'paid', 'overdue') then raise exception 'SALES_INVOICE_NOT_OPEN: invoice is %', v.status; end if;
  if n.reason is null or length(btrim(n.reason)) not between 3 and 500 then raise exception 'VALIDATION_FAILED: reason'; end if;
  if jsonb_array_length(coalesce(p_credit_note -> 'lines', '[]')) = 0 then raise exception 'SALES_INVOICE_EMPTY: credit at least one line'; end if;
  for v_line in select * from jsonb_populate_recordset(null::public.credit_note_lines, p_credit_note -> 'lines') loop
    if v_line.taxable_minor + v_line.tax_minor <> v_line.total_minor then raise exception 'SALES_TOTALS_INVALID: credit line total'; end if;
    if v_line.invoice_line_id is not null then
      select * into v_source from public.invoice_lines where id = v_line.invoice_line_id and invoice_id = v.id;
      if v_source.id is null then raise exception 'SALES_CREDIT_NOTE_LINE_INVALID: not a line of this invoice'; end if;
      if coalesce(v_line.quantity_scaled, 0) + coalesce((select sum(cl.quantity_scaled) from public.credit_note_lines cl
           where cl.invoice_line_id = v_source.id), 0) > v_source.quantity_scaled
         or v_line.taxable_minor + coalesce((select sum(cl.taxable_minor) from public.credit_note_lines cl
           where cl.invoice_line_id = v_source.id), 0) > v_source.taxable_minor then
        raise exception 'SALES_CREDIT_NOTE_LINE_INVALID: more than is left to credit on line %', v_source.line_no;
      end if;
    elsif v_line.kind <> 'rounding' then
      raise exception 'SALES_CREDIT_NOTE_LINE_INVALID: returns and adjustments name an invoice line';
    end if;
    v_taxable := v_taxable + v_line.taxable_minor;
    v_tax := v_tax + v_line.tax_minor;
    v_total := v_total + case when v.reverse_charge then v_line.taxable_minor else v_line.total_minor end;
  end loop;
  if v_taxable <> n.subtotal_minor or v_tax <> n.tax_minor or v_total <> n.total_minor then
    raise exception 'SALES_TOTALS_INVALID: credit note header';
  end if;
  if v_total > greatest(v.grand_total_minor, v.grand_total_minor - v.round_off_minor) - v.credited_minor - v.written_off_minor then
    raise exception 'SALES_CREDIT_NOTE_EXCEEDS_INVOICE: % left to credit',
      greatest(v.grand_total_minor, v.grand_total_minor - v.round_off_minor) - v.credited_minor - v.written_off_minor;
  end if;
  v_date := app.sales_local_date(v.organization_id);
  v_number := app.sales_next_number(v.organization_id, 'credit_note', v_date);
  insert into public.credit_notes (id, organization_id, invoice_id, number, fiscal_year, branch_id, customer_id, reason, reverse_charge,
    currency, subtotal_minor, tax_minor, total_minor, tax_breakup, issued_at, issue_date, created_by, updated_by)
  values (n.id, v.organization_id, v.id, v_number ->> 'number', v_number ->> 'fiscalYear', v.branch_id, v.customer_id, btrim(n.reason),
    v.reverse_charge, v.currency, v_taxable, v_tax, v_total, coalesce(n.tax_breakup, '[]'), now(), v_date, v_actor, v_actor);
  insert into public.credit_note_lines (id, credit_note_id, organization_id, line_no, kind, invoice_line_id, product_id, variant_id,
    description, hsn_sac, quantity_scaled, unit, supply_type, taxable_minor, tax_minor, total_minor, taxes, restock, created_by, updated_by)
  select l.id, n.id, v.organization_id, l.line_no, l.kind, l.invoice_line_id, l.product_id, l.variant_id, l.description, l.hsn_sac,
    l.quantity_scaled, l.unit, coalesce(l.supply_type, 'taxable'), l.taxable_minor, l.tax_minor, l.total_minor, coalesce(l.taxes, '[]'),
    coalesce(l.restock, false), v_actor, v_actor
  from jsonb_populate_recordset(null::public.credit_note_lines, p_credit_note -> 'lines') l;
  -- goods that come back go to stock at their issue cost; only what inventory actually issued
  select coalesce(jsonb_agg(case when l.variant_id is not null
      then jsonb_build_object('variantId', l.variant_id, 'quantityScaled', l.quantity_scaled::text)
      else jsonb_build_object('productId', l.product_id, 'quantityScaled', l.quantity_scaled::text) end order by l.line_no), '[]'::jsonb)
  into v_restock
  from public.credit_note_lines l
  where l.credit_note_id = n.id and l.restock and l.quantity_scaled is not null
    and exists (select 1 from public.stock_movements m where m.organization_id = v.organization_id and m.type = 'sale'
      and m.reference_type = 'invoice' and m.reference_id = v.id
      and ((l.variant_id is not null and m.variant_id = l.variant_id) or (l.variant_id is null and m.product_id = l.product_id)));
  if jsonb_array_length(v_restock) > 0 then
    perform public.inventory_return(v.organization_id, null, 'credit_note', n.id, 'invoice', v.id, v_restock, p_correlation_id);
  end if;
  v_status := app.sales_settled_status(v.grand_total_minor, v.paid_minor, v.credited_minor + v_total, v.written_off_minor, v.due_at);
  update public.invoices set credited_minor = credited_minor + v_total, status = v_status, updated_by = coalesce(v_actor, updated_by)
  where id = v.id;
  perform app.append_event('CreditNoteIssued', 1, v.organization_id, v_actor, jsonb_build_object(
    'organizationId', v.organization_id, 'creditNoteId', n.id, 'creditNoteNumber', v_number ->> 'number', 'invoiceId', v.id,
    'customerId', v.customer_id, 'reason', btrim(n.reason), 'subtotal', app.sales_money(v_taxable, v.currency),
    'taxTotal', app.sales_money(case when v.reverse_charge then 0 else v_tax end, v.currency),
    'total', app.sales_money(v_total, v.currency),
    'taxBreakup', app.sales_breakup_json(n.tax_breakup, v.currency, v.reverse_charge),
    'issuedAt', app.sales_iso(now())), p_correlation_id);
  perform app.sales_paid_event(v.id, v.status, v_actor, p_correlation_id);
  perform app.idempotency_store(v.organization_id::text, 'sales.issue_credit_note', p_idempotency_key, jsonb_build_object('creditNoteId', n.id));
  return jsonb_build_object('creditNote', app.sales_credit_note_json(n.id), 'invoice', app.sales_invoice_json(v.id), 'replayed', false);
end $$;

create or replace function app.sales_credit_note_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(c) || jsonb_build_object('lines', coalesce((
    select jsonb_agg(to_jsonb(l) order by l.line_no) from public.credit_note_lines l where l.credit_note_id = c.id), '[]'::jsonb))
  from public.credit_notes c where c.id = p_id
$$;

-- -----------------------------------------------------------------------------
-- POS checkout and cash sessions
-- -----------------------------------------------------------------------------
create or replace function app.sales_require_pos(p_org uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from jsonb_array_elements_text(public.billing_entitlements(p_org) -> 'features') f where f = 'pos') then
    raise exception 'FEATURE_NOT_IN_PLAN: pos';
  end if;
end $$;

create or replace function public.sales_pos_checkout(p_payload jsonb, p_correlation_id text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_doc jsonb := p_payload -> 'invoice';
  v_org uuid := (v_doc ->> 'organization_id')::uuid;
  v_id uuid := (v_doc ->> 'id')::uuid;
  v_key text := p_payload ->> 'idempotency_key';
  v_actor uuid;
  v_seen jsonb;
  s public.cash_sessions;
  v public.invoices;
  t jsonb;
  r jsonb;
  v_paid bigint := 0;
  v_pay uuid;
  v_status text;
  v_was text;
begin
  v_actor := app.sales_require(v_org, array['pos.use']);
  perform app.sales_require_pos(v_org);
  if v_key is null or length(v_key) not between 8 and 100 then raise exception 'VALIDATION_FAILED: idempotency key required'; end if;
  v_seen := app.idempotency_lookup(v_org::text, 'sales.pos_checkout', v_key);
  if v_seen is not null then
    if (v_seen ->> 'invoiceId')::uuid <> v_id then raise exception 'SALES_IDEMPOTENCY_KEY_REUSED: key used for another sale'; end if;
    return jsonb_build_object('invoice', app.sales_invoice_json(v_id), 'payments', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at, p.id)
      from public.payment_records p where p.invoice_id = v_id), '[]'::jsonb), 'replayed', true);
  end if;
  select * into s from public.cash_sessions where id = (p_payload ->> 'cash_session_id')::uuid and organization_id = v_org for update;
  if s.id is null or s.status <> 'open' or s.branch_id is distinct from (v_doc ->> 'branch_id')::uuid then
    raise exception 'SALES_CASH_SESSION_NOT_OPEN: open the register for this branch';
  end if;
  perform app.sales_write_invoice_draft(v_doc || jsonb_build_object('source_type', 'pos', 'is_proforma', false), null, v_actor);
  perform app.sales_issue_core(v_id, v_actor, p_correlation_id);
  select * into v from public.invoices where id = v_id;
  v_was := v.status;
  for t in select value from jsonb_array_elements(coalesce(p_payload -> 'tenders', '[]')) loop
    if (t ->> 'method') is null or (t ->> 'method') = 'credit' or coalesce((t ->> 'amount_minor')::bigint, 0) <= 0 then
      raise exception 'SALES_TENDER_INVALID: every tender needs a method and a positive amount';
    end if;
    if (t ->> 'tendered_minor') is not null and ((t ->> 'method') <> 'cash' or (t ->> 'tendered_minor')::bigint < (t ->> 'amount_minor')::bigint) then
      raise exception 'SALES_TENDER_INVALID: cash tendered below the amount';
    end if;
    v_paid := v_paid + (t ->> 'amount_minor')::bigint;
    if v_paid > v.grand_total_minor then raise exception 'SALES_TENDER_INVALID: payments exceed the bill'; end if;
    v_pay := coalesce((t ->> 'id')::uuid, gen_random_uuid());
    insert into public.payment_records (id, organization_id, invoice_id, customer_id, branch_id, kind, method, amount_minor, currency,
      tendered_minor, reference, received_at, cash_session_id, created_by, updated_by)
    values (v_pay, v_org, v_id, v.customer_id, v.branch_id, 'payment', t ->> 'method', (t ->> 'amount_minor')::bigint, v.currency,
      (t ->> 'tendered_minor')::bigint, t ->> 'reference', now(), s.id, v_actor, v_actor);
    update public.invoices set paid_minor = v_paid where id = v_id;
    perform app.sales_payment_events(v_id, v_pay, v_was, v_actor, p_correlation_id);
  end loop;
  -- payment-type vouchers (ADR-0012 promotional expense) settle as `voucher` records: no payment event
  for r in select value from jsonb_array_elements(v.applied_rewards) where value ->> 'treatment' = 'promotional_expense' loop
    v_paid := v_paid + (r ->> 'amountMinor')::bigint;
    if v_paid > v.grand_total_minor then raise exception 'SALES_TENDER_INVALID: payments exceed the bill'; end if;
    insert into public.payment_records (id, organization_id, invoice_id, customer_id, branch_id, kind, method, amount_minor, currency,
      reference, received_at, cash_session_id, created_by, updated_by)
    values (gen_random_uuid(), v_org, v_id, v.customer_id, v.branch_id, 'voucher', 'other', (r ->> 'amountMinor')::bigint, v.currency,
      r ->> 'code', now(), s.id, v_actor, v_actor);
  end loop;
  if v_paid < v.grand_total_minor and v.customer_id is null then
    raise exception 'SALES_CREDIT_REQUIRES_CUSTOMER: select a customer to leave part of the bill unpaid';
  end if;
  v_status := app.sales_settled_status(v.grand_total_minor, v_paid, 0, 0, v.due_at);
  update public.invoices set paid_minor = v_paid, status = v_status where id = v_id;
  perform app.sales_paid_event(v_id, v_was, v_actor, p_correlation_id);
  perform app.idempotency_store(v_org::text, 'sales.pos_checkout', v_key, jsonb_build_object('invoiceId', v_id));
  return jsonb_build_object('invoice', app.sales_invoice_json(v_id), 'payments', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at, p.id)
    from public.payment_records p where p.invoice_id = v_id), '[]'::jsonb), 'replayed', false);
end $$;

create or replace function public.sales_open_cash_session(p_session jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n public.cash_sessions := jsonb_populate_record(null::public.cash_sessions, p_session); v_actor uuid;
begin
  v_actor := app.sales_require(n.organization_id, array['pos.use']);
  perform app.sales_require_pos(n.organization_id);
  if n.branch_id is null then raise exception 'VALIDATION_FAILED: branch is required'; end if;
  perform app.sales_require_branch(n.organization_id, n.branch_id);
  if coalesce(n.opening_float_minor, 0) < 0 then raise exception 'VALIDATION_FAILED: opening float cannot be negative'; end if;
  insert into public.cash_sessions (id, organization_id, branch_id, status, currency, opening_float_minor, opened_by, opened_at, notes, created_by, updated_by)
  values (n.id, n.organization_id, n.branch_id, 'open', coalesce(n.currency, 'INR'), coalesce(n.opening_float_minor, 0), v_actor, now(), n.notes, v_actor, v_actor);
  return (select to_jsonb(c) from public.cash_sessions c where c.id = n.id);
end $$;

create or replace function public.sales_close_cash_session(p_session_id uuid, p_counted jsonb, p_notes text, p_expected_version integer,
  p_correlation_id text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.cash_sessions;
  v_actor uuid;
  v_expected jsonb;
  v_variance jsonb := '{}';
  v_total bigint := 0;
  v_method text;
  v_diff bigint;
begin
  select * into s from public.cash_sessions where id = p_session_id for update;
  if s.id is null then raise exception 'SALES_CASH_SESSION_NOT_FOUND: %', p_session_id; end if;
  v_actor := app.sales_require(s.organization_id, array['pos.use']);
  perform app.sales_require_branch(s.organization_id, s.branch_id);
  if s.status <> 'open' then raise exception 'SALES_CASH_SESSION_NOT_OPEN: session is closed'; end if;
  if s.version <> p_expected_version then raise exception 'CONFLICT: cash session changed'; end if;
  if p_counted is null or jsonb_typeof(p_counted) <> 'object'
     or exists (select 1 from jsonb_each_text(p_counted) c where c.key not in ('cash', 'upi', 'card', 'netbanking', 'wallet', 'bank_transfer', 'cheque', 'other')
       or c.value !~ '^[0-9]{1,16}$') then
    raise exception 'VALIDATION_FAILED: counted amounts per payment method';
  end if;
  select jsonb_object_agg(method, total::text) into v_expected from (
    select m.method, sum(m.amount)::bigint as total from (
      select 'cash' as method, s.opening_float_minor::bigint as amount
      union all
      select p.method, (p.amount_minor - p.refunded_minor)::bigint from public.payment_records p
      where p.cash_session_id = s.id and p.kind = 'payment') m
    group by m.method) e;
  for v_method in select k from (select jsonb_object_keys(v_expected) as k union select jsonb_object_keys(p_counted)) keys order by k loop
    v_diff := coalesce((p_counted ->> v_method)::bigint, 0) - coalesce((v_expected ->> v_method)::bigint, 0);
    v_variance := v_variance || jsonb_build_object(v_method, v_diff::text);
    v_total := v_total + v_diff;
  end loop;
  update public.cash_sessions set status = 'closed', closed_at = now(), closed_by = v_actor, expected = v_expected, counted = p_counted,
    variance = v_variance, variance_minor = v_total, notes = coalesce(p_notes, notes), updated_by = coalesce(v_actor, updated_by)
  where id = s.id;
  perform app.append_event('CashSessionClosed', 1, s.organization_id, v_actor, jsonb_build_object(
    'organizationId', s.organization_id, 'branchId', s.branch_id, 'cashSessionId', s.id, 'openedAt', app.sales_iso(s.opened_at),
    'closedAt', app.sales_iso(now()), 'openingFloat', app.sales_money(s.opening_float_minor, s.currency),
    'expected', (select coalesce(jsonb_agg(jsonb_build_object('method', key, 'amount', app.sales_money(value::bigint, s.currency)) order by key), '[]'::jsonb) from jsonb_each_text(v_expected)),
    'counted', (select coalesce(jsonb_agg(jsonb_build_object('method', key, 'amount', app.sales_money(value::bigint, s.currency)) order by key), '[]'::jsonb) from jsonb_each_text(p_counted)),
    'variance', app.sales_money(v_total, s.currency)), p_correlation_id);
  return (select to_jsonb(c) from public.cash_sessions c where c.id = s.id);
end $$;

-- -----------------------------------------------------------------------------
-- Jobs (worker): overdue sweep, reminders, merged customers
-- -----------------------------------------------------------------------------
create or replace function public.sales_mark_overdue(p_as_of timestamptz default now())
returns integer language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  perform app.sales_require_worker();
  with moved as (
    update public.invoices i set status = 'overdue'
    where i.status in ('issued', 'partially_paid') and i.due_at < p_as_of and app.sales_outstanding(i) > 0
    returning 1)
  select count(*) into v_count from moved;
  return v_count;
end $$;

create or replace function public.sales_reminder_candidates(p_as_of timestamptz, p_due_soon_days integer, p_limit integer default 200)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform app.sales_require_worker();
  return coalesce((select jsonb_agg(c order by c ->> 'dueAt', c ->> 'invoiceId') from (
    select jsonb_build_object('organizationId', i.organization_id, 'invoiceId', i.id, 'number', i.number, 'customerId', i.customer_id,
      'customer', i.customer_snapshot, 'status', i.status, 'dueAt', app.sales_iso(i.due_at),
      'outstandingMinor', app.sales_outstanding(i)::text, 'currency', i.currency, 'timezone', o.timezone,
      'sent', coalesce((select jsonb_agg(jsonb_build_object('kind', r.kind, 'sentOn', r.sent_on::text) order by r.sent_on)
        from public.invoice_reminders r where r.invoice_id = i.id), '[]'::jsonb)) as c
    from public.invoices i join public.organizations o on o.id = i.organization_id
    where i.status in ('issued', 'partially_paid', 'overdue') and i.number is not null and i.due_at is not null
      and i.due_at <= p_as_of + make_interval(days => greatest(p_due_soon_days, 0)) and app.sales_outstanding(i) > 0
    order by i.due_at, i.id
    limit greatest(least(coalesce(p_limit, 200), 1000), 1)) x), '[]'::jsonb);
end $$;

create or replace function public.sales_record_reminder(p_invoice_id uuid, p_kind text, p_sent_on date, p_channel text default null,
  p_correlation_id text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare v public.invoices; v_id uuid;
begin
  perform app.sales_require_worker();
  select * into v from public.invoices where id = p_invoice_id;
  if v.id is null then raise exception 'SALES_INVOICE_NOT_FOUND: %', p_invoice_id; end if;
  insert into public.invoice_reminders (organization_id, invoice_id, kind, sent_on, channel)
  values (v.organization_id, v.id, p_kind, p_sent_on, p_channel)
  on conflict (invoice_id, kind, sent_on) do nothing
  returning id into v_id;
  if v_id is null then return false; end if;
  if p_kind in ('overdue', 'final') and v.due_at is not null then
    perform app.append_event('InvoiceOverdue', 1, v.organization_id, null, jsonb_build_object(
      'organizationId', v.organization_id, 'invoiceId', v.id, 'customerId', v.customer_id, 'dueAt', app.sales_iso(v.due_at),
      'outstanding', app.sales_money(app.sales_outstanding(v), v.currency)), p_correlation_id);
  end if;
  return true;
end $$;

-- ADR-0075: fold merged customers into the survivor across every sales table (idempotent).
create or replace function public.sales_reassign_customer(p_org uuid, p_survivor uuid, p_losers uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  perform app.sales_require_worker();
  update public.invoices set customer_id = p_survivor where organization_id = p_org and customer_id = any (p_losers);
  get diagnostics v_count = row_count;
  update public.payment_records set customer_id = p_survivor where organization_id = p_org and customer_id = any (p_losers);
  update public.credit_notes set customer_id = p_survivor where organization_id = p_org and customer_id = any (p_losers);
  update public.quotations set customer_id = p_survivor where organization_id = p_org and customer_id = any (p_losers);
  update public.sales_orders set customer_id = p_survivor where organization_id = p_org and customer_id = any (p_losers);
  update public.delivery_challans set customer_id = p_survivor where organization_id = p_org and customer_id = any (p_losers);
  update public.recurring_invoices set customer_id = p_survivor,
    template = jsonb_set(template, '{customerId}', to_jsonb(p_survivor::text))
  where organization_id = p_org and customer_id = any (p_losers);
  update public.sales_pending_orders set customer_id = p_survivor where organization_id = p_org and customer_id = any (p_losers);
  return v_count;
end $$;

-- -----------------------------------------------------------------------------
-- Quotations, sales orders, challans
-- -----------------------------------------------------------------------------
create or replace function public.sales_save_quotation(p_quotation jsonb, p_expected_version integer default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n public.quotations := jsonb_populate_record(null::public.quotations, p_quotation); v_actor uuid; v_existing public.quotations;
begin
  v_actor := app.sales_require(n.organization_id, array['quotation.manage']);
  perform app.sales_require_branch(n.organization_id, n.branch_id);
  perform app.sales_check_document(p_quotation);
  if p_expected_version is null then
    insert into public.quotations (id, organization_id, branch_id, status, customer_id, customer_snapshot, place_of_supply_state_code,
      supplier_state_code, reverse_charge, rounding_policy, document_kind, is_inter_state, currency, subtotal_minor, discount_minor,
      taxable_minor, tax_minor, round_off_minor, grand_total_minor, bill_discount, tax_breakup, amount_in_words, notes, terms,
      valid_until, created_by, updated_by)
    values (n.id, n.organization_id, n.branch_id, 'draft', n.customer_id, n.customer_snapshot, n.place_of_supply_state_code,
      n.supplier_state_code, coalesce(n.reverse_charge, false), coalesce(n.rounding_policy, 'invoice'), coalesce(n.document_kind, 'tax_invoice'),
      coalesce(n.is_inter_state, false), coalesce(n.currency, 'INR'), n.subtotal_minor, n.discount_minor, n.taxable_minor, n.tax_minor,
      n.round_off_minor, n.grand_total_minor, n.bill_discount, coalesce(n.tax_breakup, '[]'), coalesce(n.amount_in_words, ''), n.notes,
      n.terms, n.valid_until, v_actor, v_actor);
  else
    select * into v_existing from public.quotations where id = n.id and organization_id = n.organization_id for update;
    if v_existing.id is null then raise exception 'SALES_QUOTATION_NOT_FOUND: %', n.id; end if;
    if v_existing.status <> 'draft' or v_existing.version <> p_expected_version then raise exception 'CONFLICT: quotation changed or sent'; end if;
    update public.quotations set branch_id = n.branch_id, customer_id = n.customer_id, customer_snapshot = n.customer_snapshot,
      place_of_supply_state_code = n.place_of_supply_state_code, supplier_state_code = n.supplier_state_code,
      reverse_charge = coalesce(n.reverse_charge, false), rounding_policy = coalesce(n.rounding_policy, 'invoice'),
      document_kind = coalesce(n.document_kind, 'tax_invoice'), is_inter_state = coalesce(n.is_inter_state, false),
      subtotal_minor = n.subtotal_minor, discount_minor = n.discount_minor, taxable_minor = n.taxable_minor, tax_minor = n.tax_minor,
      round_off_minor = n.round_off_minor, grand_total_minor = n.grand_total_minor, bill_discount = n.bill_discount,
      tax_breakup = coalesce(n.tax_breakup, '[]'), amount_in_words = coalesce(n.amount_in_words, ''), notes = n.notes, terms = n.terms,
      valid_until = n.valid_until, updated_by = coalesce(v_actor, updated_by)
    where id = n.id;
    delete from public.quotation_lines where quotation_id = n.id;
  end if;
  insert into public.quotation_lines (id, quotation_id, organization_id, line_no, product_id, variant_id, category_id, description, hsn_sac,
    quantity_scaled, unit, unit_price_minor, price_includes_tax, discount, gross_minor, discount_minor, taxable_minor, tax_rate_bp,
    cess_bp, supply_type, tax_minor, total_minor, taxes, snapshot, batch_id, currency, created_by, updated_by)
  select l.id, n.id, n.organization_id, l.line_no, l.product_id, l.variant_id, l.category_id, l.description, l.hsn_sac,
    l.quantity_scaled, l.unit, l.unit_price_minor, coalesce(l.price_includes_tax, false), l.discount, l.gross_minor,
    coalesce(l.discount_minor, 0), l.taxable_minor, l.tax_rate_bp, coalesce(l.cess_bp, 0), coalesce(l.supply_type, 'taxable'),
    l.tax_minor, l.total_minor, coalesce(l.taxes, '[]'), l.snapshot, l.batch_id, coalesce(n.currency, 'INR'), v_actor, v_actor
  from jsonb_populate_recordset(null::public.invoice_lines, p_quotation -> 'lines') l;
  return app.sales_quotation_json(n.id);
end $$;

create or replace function app.sales_quotation_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(q) || jsonb_build_object('lines', coalesce((
    select jsonb_agg(to_jsonb(l) order by l.line_no) from public.quotation_lines l where l.quotation_id = q.id), '[]'::jsonb))
  from public.quotations q where q.id = p_id
$$;

create or replace function public.sales_quotation_transition(p_quotation_id uuid, p_event text, p_expected_version integer,
  p_reason text default null, p_converted_type text default null, p_converted_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare q public.quotations; v_actor uuid; v_today date; v_number jsonb;
begin
  select * into q from public.quotations where id = p_quotation_id for update;
  if q.id is null then raise exception 'SALES_QUOTATION_NOT_FOUND: %', p_quotation_id; end if;
  v_actor := app.sales_require(q.organization_id, array['quotation.manage']);
  perform app.sales_require_branch(q.organization_id, q.branch_id);
  if q.version <> p_expected_version then raise exception 'CONFLICT: quotation changed'; end if;
  v_today := app.sales_local_date(q.organization_id);
  -- one update per transition: the version moves by exactly one, like the aggregate's
  if p_event = 'send' and q.status = 'draft' then
    v_number := app.sales_next_number(q.organization_id, 'quotation', v_today);
    update public.quotations set status = 'sent', number = v_number ->> 'number', fiscal_year = v_number ->> 'fiscalYear', sent_at = now(),
      updated_by = coalesce(v_actor, updated_by) where id = q.id;
  elsif p_event = 'accept' and q.status = 'sent' then
    if q.valid_until is not null and q.valid_until < v_today then raise exception 'SALES_QUOTATION_EXPIRED'; end if;
    update public.quotations set status = 'accepted', decided_at = now(), updated_by = coalesce(v_actor, updated_by) where id = q.id;
  elsif p_event = 'reject' and q.status = 'sent' then
    update public.quotations set status = 'rejected', decided_at = now(), rejection_reason = p_reason,
      updated_by = coalesce(v_actor, updated_by) where id = q.id;
  elsif p_event = 'expire' and q.status = 'sent' and q.valid_until is not null and q.valid_until < v_today then
    update public.quotations set status = 'expired', updated_by = coalesce(v_actor, updated_by) where id = q.id;
  elsif p_event = 'convert' and q.status = 'accepted' and p_converted_type in ('sales_order', 'invoice') and p_converted_id is not null then
    update public.quotations set status = 'converted', converted_type = p_converted_type, converted_id = p_converted_id,
      updated_by = coalesce(v_actor, updated_by) where id = q.id;
  else
    raise exception 'INVALID_STATE_TRANSITION: quotation % cannot %', q.status, p_event;
  end if;
  return app.sales_quotation_json(q.id);
end $$;

create or replace function public.sales_save_sales_order(p_order jsonb, p_expected_version integer default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n public.sales_orders := jsonb_populate_record(null::public.sales_orders, p_order); v_actor uuid; v_existing public.sales_orders;
begin
  v_actor := app.sales_require(n.organization_id, array['quotation.manage']);
  perform app.sales_require_branch(n.organization_id, n.branch_id);
  perform app.sales_check_document(p_order);
  if p_expected_version is null then
    insert into public.sales_orders (id, organization_id, branch_id, status, customer_id, customer_snapshot, place_of_supply_state_code,
      supplier_state_code, reverse_charge, rounding_policy, document_kind, is_inter_state, currency, subtotal_minor, discount_minor,
      taxable_minor, tax_minor, round_off_minor, grand_total_minor, bill_discount, tax_breakup, amount_in_words, notes, terms,
      quotation_id, created_by, updated_by)
    values (n.id, n.organization_id, n.branch_id, 'draft', n.customer_id, n.customer_snapshot, n.place_of_supply_state_code,
      n.supplier_state_code, coalesce(n.reverse_charge, false), coalesce(n.rounding_policy, 'invoice'), coalesce(n.document_kind, 'tax_invoice'),
      coalesce(n.is_inter_state, false), coalesce(n.currency, 'INR'), n.subtotal_minor, n.discount_minor, n.taxable_minor, n.tax_minor,
      n.round_off_minor, n.grand_total_minor, n.bill_discount, coalesce(n.tax_breakup, '[]'), coalesce(n.amount_in_words, ''), n.notes,
      n.terms, n.quotation_id, v_actor, v_actor);
  else
    select * into v_existing from public.sales_orders where id = n.id and organization_id = n.organization_id for update;
    if v_existing.id is null then raise exception 'SALES_ORDER_NOT_FOUND: %', n.id; end if;
    if v_existing.status <> 'draft' or v_existing.version <> p_expected_version then raise exception 'CONFLICT: sales order changed'; end if;
    update public.sales_orders set branch_id = n.branch_id, customer_id = n.customer_id, customer_snapshot = n.customer_snapshot,
      subtotal_minor = n.subtotal_minor, discount_minor = n.discount_minor, taxable_minor = n.taxable_minor, tax_minor = n.tax_minor,
      round_off_minor = n.round_off_minor, grand_total_minor = n.grand_total_minor, bill_discount = n.bill_discount,
      tax_breakup = coalesce(n.tax_breakup, '[]'), amount_in_words = coalesce(n.amount_in_words, ''), notes = n.notes, terms = n.terms,
      updated_by = coalesce(v_actor, updated_by)
    where id = n.id;
    delete from public.sales_order_lines where sales_order_id = n.id;
  end if;
  insert into public.sales_order_lines (id, sales_order_id, organization_id, line_no, product_id, variant_id, category_id, description, hsn_sac,
    quantity_scaled, unit, unit_price_minor, price_includes_tax, discount, gross_minor, discount_minor, taxable_minor, tax_rate_bp,
    cess_bp, supply_type, tax_minor, total_minor, taxes, snapshot, batch_id, currency, created_by, updated_by)
  select l.id, n.id, n.organization_id, l.line_no, l.product_id, l.variant_id, l.category_id, l.description, l.hsn_sac,
    l.quantity_scaled, l.unit, l.unit_price_minor, coalesce(l.price_includes_tax, false), l.discount, l.gross_minor,
    coalesce(l.discount_minor, 0), l.taxable_minor, l.tax_rate_bp, coalesce(l.cess_bp, 0), coalesce(l.supply_type, 'taxable'),
    l.tax_minor, l.total_minor, coalesce(l.taxes, '[]'), l.snapshot, l.batch_id, coalesce(n.currency, 'INR'), v_actor, v_actor
  from jsonb_populate_recordset(null::public.invoice_lines, p_order -> 'lines') l;
  return app.sales_sales_order_json(n.id);
end $$;

create or replace function app.sales_sales_order_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(o) || jsonb_build_object('lines', coalesce((
    select jsonb_agg(to_jsonb(l) order by l.line_no) from public.sales_order_lines l where l.sales_order_id = o.id), '[]'::jsonb))
  from public.sales_orders o where o.id = p_id
$$;

create or replace function public.sales_sales_order_transition(p_order_id uuid, p_event text, p_expected_version integer,
  p_reason text default null, p_invoice_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.sales_orders; v_actor uuid; v_number jsonb;
begin
  select * into o from public.sales_orders where id = p_order_id for update;
  if o.id is null then raise exception 'SALES_ORDER_NOT_FOUND: %', p_order_id; end if;
  v_actor := app.sales_require(o.organization_id, array['quotation.manage']);
  perform app.sales_require_branch(o.organization_id, o.branch_id);
  if o.version <> p_expected_version then raise exception 'CONFLICT: sales order changed'; end if;
  if p_event = 'confirm' and o.status = 'draft' then
    v_number := app.sales_next_number(o.organization_id, 'sales_order', app.sales_local_date(o.organization_id));
    update public.sales_orders set status = 'confirmed', number = v_number ->> 'number', fiscal_year = v_number ->> 'fiscalYear',
      confirmed_at = now(), updated_by = coalesce(v_actor, updated_by) where id = o.id;
  elsif p_event = 'fulfil' and o.status = 'confirmed' then
    update public.sales_orders set status = 'fulfilled', fulfilled_at = now(), invoice_id = coalesce(p_invoice_id, invoice_id),
      updated_by = coalesce(v_actor, updated_by) where id = o.id;
  elsif p_event = 'cancel' and o.status in ('draft', 'confirmed') and length(btrim(coalesce(p_reason, ''))) >= 3 then
    update public.sales_orders set status = 'cancelled', cancelled_at = now(), cancel_reason = btrim(p_reason),
      updated_by = coalesce(v_actor, updated_by) where id = o.id;
  else
    raise exception 'INVALID_STATE_TRANSITION: sales order % cannot %', o.status, p_event;
  end if;
  return app.sales_sales_order_json(o.id);
end $$;

create or replace function public.sales_create_challan(p_challan jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n public.delivery_challans := jsonb_populate_record(null::public.delivery_challans, p_challan); v_actor uuid; v_number jsonb; v_date date;
begin
  v_actor := app.sales_require(n.organization_id, array['invoice.create']);
  perform app.sales_require_branch(n.organization_id, n.branch_id);
  if jsonb_array_length(coalesce(p_challan -> 'lines', '[]')) = 0 then raise exception 'SALES_INVOICE_EMPTY: add at least one line'; end if;
  v_date := app.sales_local_date(n.organization_id);
  v_number := app.sales_next_number(n.organization_id, 'challan', v_date);
  insert into public.delivery_challans (id, organization_id, branch_id, number, fiscal_year, status, purpose, customer_id, customer_snapshot,
    source_type, source_id, notes, issue_date, created_by, updated_by)
  values (n.id, n.organization_id, n.branch_id, v_number ->> 'number', v_number ->> 'fiscalYear', 'issued', n.purpose, n.customer_id,
    n.customer_snapshot, n.source_type, n.source_id, n.notes, v_date, v_actor, v_actor);
  insert into public.delivery_challan_lines (id, challan_id, organization_id, line_no, product_id, variant_id, description, hsn_sac,
    quantity_scaled, unit, value_minor, currency, created_by, updated_by)
  select l.id, n.id, n.organization_id, l.line_no, l.product_id, l.variant_id, l.description, l.hsn_sac, l.quantity_scaled, l.unit,
    l.value_minor, coalesce(l.currency, 'INR'), v_actor, v_actor
  from jsonb_populate_recordset(null::public.delivery_challan_lines, p_challan -> 'lines') l;
  return app.sales_challan_json(n.id);
end $$;

create or replace function app.sales_challan_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(c) || jsonb_build_object('lines', coalesce((
    select jsonb_agg(to_jsonb(l) order by l.line_no) from public.delivery_challan_lines l where l.challan_id = c.id), '[]'::jsonb))
  from public.delivery_challans c where c.id = p_id
$$;

create or replace function public.sales_challan_transition(p_challan_id uuid, p_event text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.delivery_challans; v_actor uuid;
begin
  select * into c from public.delivery_challans where id = p_challan_id for update;
  if c.id is null then raise exception 'SALES_CHALLAN_NOT_FOUND: %', p_challan_id; end if;
  v_actor := app.sales_require(c.organization_id, array['invoice.create']);
  perform app.sales_require_branch(c.organization_id, c.branch_id);
  if p_event = 'deliver' and c.status = 'issued' then
    update public.delivery_challans set status = 'delivered', delivered_at = now(), updated_by = coalesce(v_actor, updated_by) where id = c.id;
  elsif p_event = 'cancel' and c.status = 'issued' and length(btrim(coalesce(p_reason, ''))) >= 3 then
    update public.delivery_challans set status = 'cancelled', cancelled_at = now(), cancel_reason = btrim(p_reason),
      updated_by = coalesce(v_actor, updated_by) where id = c.id;
  else
    raise exception 'INVALID_STATE_TRANSITION: challan % cannot %', c.status, p_event;
  end if;
  return app.sales_challan_json(c.id);
end $$;

-- -----------------------------------------------------------------------------
-- Recurring invoices and storefront orders (worker paths)
-- -----------------------------------------------------------------------------
create or replace function public.sales_save_recurring_invoice(p_recurring jsonb, p_expected_version integer default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n public.recurring_invoices := jsonb_populate_record(null::public.recurring_invoices, p_recurring); v_actor uuid; v_existing public.recurring_invoices;
begin
  v_actor := app.sales_require(n.organization_id, array['invoice.create']);
  perform app.sales_require_branch(n.organization_id, n.branch_id);
  if p_expected_version is null then
    insert into public.recurring_invoices (id, organization_id, name, customer_id, branch_id, template, frequency, interval_count, start_on,
      end_on, max_runs, status, auto_issue, next_run_on, run_count, last_run_on, last_invoice_id, created_by, updated_by)
    values (n.id, n.organization_id, n.name, n.customer_id, n.branch_id, n.template, n.frequency, coalesce(n.interval_count, 1), n.start_on,
      n.end_on, n.max_runs, coalesce(n.status, 'active'), coalesce(n.auto_issue, false), n.next_run_on, coalesce(n.run_count, 0),
      n.last_run_on, n.last_invoice_id, v_actor, v_actor);
  else
    select * into v_existing from public.recurring_invoices where id = n.id and organization_id = n.organization_id for update;
    if v_existing.id is null then raise exception 'SALES_RECURRING_NOT_FOUND: %', n.id; end if;
    if v_existing.version <> p_expected_version then raise exception 'CONFLICT: recurring invoice changed'; end if;
    update public.recurring_invoices set name = n.name, template = n.template, status = n.status, auto_issue = n.auto_issue,
      next_run_on = n.next_run_on, run_count = n.run_count, end_on = n.end_on, max_runs = n.max_runs, updated_by = coalesce(v_actor, updated_by)
    where id = n.id;
  end if;
  return (select to_jsonb(r) from public.recurring_invoices r where r.id = n.id);
end $$;

create or replace function public.sales_due_recurring(p_today date, p_limit integer default 200)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform app.sales_require_worker();
  return coalesce((select jsonb_agg(to_jsonb(r) order by r.next_run_on, r.id) from (
    select * from public.recurring_invoices where status = 'active' and next_run_on <= p_today
    order by next_run_on, id limit greatest(least(coalesce(p_limit, 200), 1000), 1)) r), '[]'::jsonb);
end $$;

-- Records a run only while p_run_on is still the next run (idempotent for the same run and invoice).
create or replace function public.sales_record_recurring_run(p_org uuid, p_id uuid, p_run_on date, p_invoice_id uuid, p_next_run_on date, p_status text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.recurring_invoices;
begin
  perform app.sales_require_worker();
  select * into r from public.recurring_invoices where id = p_id and organization_id = p_org for update;
  if r.id is null then raise exception 'SALES_RECURRING_NOT_FOUND: %', p_id; end if;
  if r.last_run_on = p_run_on and r.last_invoice_id = p_invoice_id then return to_jsonb(r); end if;
  if r.next_run_on is distinct from p_run_on then raise exception 'SALES_SCHEDULE_INVALID: % is not the next run', p_run_on; end if;
  update public.recurring_invoices set run_count = run_count + 1, last_run_on = p_run_on, last_invoice_id = p_invoice_id,
    next_run_on = p_next_run_on, status = p_status
  where id = p_id;
  return (select to_jsonb(x) from public.recurring_invoices x where x.id = p_id);
end $$;

create or replace function public.sales_store_pending_order(p_order jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare n public.sales_pending_orders := jsonb_populate_record(null::public.sales_pending_orders, p_order);
begin
  perform app.sales_require_worker();
  insert into public.sales_pending_orders (organization_id, order_id, order_number, customer_id, branch_id, lines, total_minor, currency, placed_at)
  values (n.organization_id, n.order_id, n.order_number, n.customer_id, n.branch_id, n.lines, n.total_minor, coalesce(n.currency, 'INR'), n.placed_at)
  on conflict (organization_id, order_id) do nothing;
end $$;

create or replace function public.sales_add_pending_payment(p_org uuid, p_order_id uuid, p_payment jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.sales_pending_orders;
begin
  perform app.sales_require_worker();
  select * into o from public.sales_pending_orders where organization_id = p_org and order_id = p_order_id for update;
  if o.order_id is null then return null; end if;
  if not o.payments @> jsonb_build_array(jsonb_build_object('paymentId', p_payment ->> 'paymentId')) then
    update public.sales_pending_orders set payments = payments || jsonb_build_array(p_payment) where organization_id = p_org and order_id = p_order_id;
  end if;
  return (select to_jsonb(x) from public.sales_pending_orders x where x.organization_id = p_org and x.order_id = p_order_id);
end $$;

create or replace function public.sales_mark_order_invoiced(p_org uuid, p_order_id uuid, p_invoice_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.sales_require_worker();
  update public.sales_pending_orders set invoice_id = p_invoice_id where organization_id = p_org and order_id = p_order_id;
end $$;

-- -----------------------------------------------------------------------------
-- Reads: lists (security invoker: RLS decides rows), lookups for other modules, settings
-- -----------------------------------------------------------------------------
create or replace function public.sales_list_invoices(p_org uuid, p_filters jsonb default '{}', p_limit integer default 25, p_cursor jsonb default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  with rows as (
    select i.* from public.invoices i
    where i.organization_id = p_org
      and (p_filters -> 'statuses' is null or jsonb_typeof(p_filters -> 'statuses') = 'null' or i.status in (select jsonb_array_elements_text(p_filters -> 'statuses')))
      and (p_filters ->> 'customerId' is null or i.customer_id = (p_filters ->> 'customerId')::uuid)
      and (p_filters ->> 'branchId' is null or i.branch_id = (p_filters ->> 'branchId')::uuid)
      and (p_filters ->> 'isProforma' is null or i.is_proforma = (p_filters ->> 'isProforma')::boolean)
      and (p_filters ->> 'issuedFrom' is null or i.issued_at >= (p_filters ->> 'issuedFrom')::timestamptz)
      and (p_filters ->> 'issuedTo' is null or i.issued_at <= (p_filters ->> 'issuedTo')::timestamptz)
      and (p_filters ->> 'search' is null or i.number ilike '%' || (p_filters ->> 'search') || '%'
        or (i.customer_snapshot ->> 'name') ilike '%' || (p_filters ->> 'search') || '%')
      and (p_cursor is null or (i.created_at, i.id) < ((p_cursor ->> 'c')::timestamptz, (p_cursor ->> 'i')::uuid))
    order by i.created_at desc, i.id desc
    limit least(greatest(coalesce(p_limit, 25), 1), 100) + 1)
  select jsonb_build_object('rows', coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc, r.id desc), '[]'::jsonb)) from rows r
$$;

create or replace function public.sales_list_my_invoices(p_org uuid default null, p_limit integer default 25, p_cursor jsonb default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  with rows as (
    select i.* from public.invoices i
    where app.sales_customer_of_user(i.customer_id) and i.status <> 'draft' and not i.is_proforma
      and (p_org is null or i.organization_id = p_org)
      and (p_cursor is null or (i.created_at, i.id) < ((p_cursor ->> 'c')::timestamptz, (p_cursor ->> 'i')::uuid))
    order by i.created_at desc, i.id desc
    limit least(greatest(coalesce(p_limit, 25), 1), 100) + 1)
  select jsonb_build_object('rows', coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc, r.id desc), '[]'::jsonb)) from rows r
$$;

-- Quotations, sales orders, challans, recurring schedules and cash sessions, newest first (RLS applies).
create or replace function public.sales_list_documents(p_kind text, p_org uuid, p_branch uuid default null, p_limit integer default 25, p_cursor jsonb default null)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare v_table text; v_order text; v_lines text; v_result jsonb;
begin
  v_table := case p_kind when 'quotation' then 'quotations' when 'sales_order' then 'sales_orders' when 'challan' then 'delivery_challans'
    when 'recurring' then 'recurring_invoices' when 'cash_session' then 'cash_sessions' end;
  if v_table is null then raise exception 'VALIDATION_FAILED: unknown document kind %', p_kind; end if;
  v_order := case when p_kind = 'cash_session' then 'opened_at' else 'created_at' end;
  v_lines := case p_kind when 'quotation' then '(select coalesce(jsonb_agg(to_jsonb(l) order by l.line_no), ''[]'') from public.quotation_lines l where l.quotation_id = d.id)'
    when 'sales_order' then '(select coalesce(jsonb_agg(to_jsonb(l) order by l.line_no), ''[]'') from public.sales_order_lines l where l.sales_order_id = d.id)'
    when 'challan' then '(select coalesce(jsonb_agg(to_jsonb(l) order by l.line_no), ''[]'') from public.delivery_challan_lines l where l.challan_id = d.id)'
    else '''[]''::jsonb' end;
  execute format(
    'select coalesce(jsonb_agg(to_jsonb(d) || jsonb_build_object(''lines'', %s) order by d.%I desc, d.id desc), ''[]'') from (
       select * from public.%I x where x.organization_id = $1 and ($2::uuid is null or x.branch_id = $2)
         and ($3::jsonb is null or (x.%I, x.id) < (($3 ->> ''c'')::timestamptz, ($3 ->> ''i'')::uuid))
       order by x.%I desc, x.id desc limit $4) d', v_lines, v_order, v_table, v_order, v_order)
  into v_result using p_org, p_branch, p_cursor, least(greatest(coalesce(p_limit, 25), 1), 100) + 1;
  return jsonb_build_object('rows', v_result);
end $$;

-- Facts of an issued invoice by id, typed number or fingerprint (rewards, orders, payments, QR).
create or replace function public.sales_invoice_facts(p_org uuid, p_invoice_id uuid default null, p_number text default null, p_fingerprint text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_id uuid;
begin
  perform app.sales_require(p_org, array['invoice.view', 'payment.record']);
  select i.id into v_id from public.invoices i
  where i.organization_id = p_org and i.status <> 'draft' and not i.is_proforma
    and ((p_invoice_id is not null and i.id = p_invoice_id)
      or (p_number is not null and i.number_key = upper(regexp_replace(p_number, '[^A-Za-z0-9]', '', 'g')))
      or (p_fingerprint is not null and i.fingerprint = p_fingerprint))
  order by i.created_at
  limit 1;
  return case when v_id is null then null else app.sales_invoice_json(v_id) end;
end $$;

-- Reviews: the invoice when its customer row is linked to the user (the caller themselves, or the worker).
create or replace function public.sales_invoice_purchase(p_user uuid, p_org uuid, p_invoice_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null and auth.uid() <> p_user then
    raise exception 'FORBIDDEN: only your own purchases' using errcode = '42501';
  end if;
  if auth.uid() is null and not app.sales_is_worker() then
    raise exception 'UNAUTHENTICATED: sign in to continue' using errcode = '28000';
  end if;
  return (select jsonb_build_object('invoiceId', i.id, 'organizationId', i.organization_id, 'customerId', i.customer_id,
      'status', i.status, 'issuedAt', app.sales_iso(i.issued_at))
    from public.invoices i join public.customers c on c.id = i.customer_id and c.organization_id = i.organization_id
    where i.id = p_invoice_id and i.organization_id = p_org and c.user_id = p_user
      and i.status not in ('draft', 'void') and not i.is_proforma);
end $$;

create or replace function public.sales_settings(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not app.sales_is_worker() and not app.is_member(p_org) then
    raise exception 'FORBIDDEN: members only' using errcode = '42501';
  end if;
  return app.sales_settings_json(p_org);
end $$;

create or replace function public.sales_seller_profile(p_org uuid, p_branch uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not app.sales_is_worker() and not app.is_member(p_org) then
    raise exception 'FORBIDDEN: members only' using errcode = '42501';
  end if;
  return (select jsonb_build_object(
      'organizationId', o.id, 'legalName', o.legal_name, 'displayName', o.display_name, 'gstin', coalesce(b.gstin, o.gstin), 'pan', o.pan,
      'stateCode', o.state_code, 'address', coalesce(nullif(b.address, '{}'::jsonb), d.address, '{}'::jsonb),
      'phone', coalesce(b.phone, o.contact ->> 'phone'), 'email', coalesce(b.email, o.contact ->> 'email'),
      'logoFileId', o.logo_file_id, 'brandColor', o.brand_color, 'branchName', b.name,
      'footerNote', s.templates ->> 'footerNote', 'termsAndConditions', s.templates ->> 'termsAndConditions',
      'signatureFileId', s.templates ->> 'signatureFileId')
    from public.organizations o
    left join public.branches b on b.id = p_branch and b.organization_id = o.id
    left join public.branches d on d.organization_id = o.id and d.is_default
    left join public.organization_settings s on s.organization_id = o.id
    where o.id = p_org);
end $$;

-- -----------------------------------------------------------------------------
-- Row Level Security: members read by permission and branch; customers read their own issued
-- invoices and lines; every write goes through the functions above.
-- -----------------------------------------------------------------------------
alter table public.invoices enable row level security;
alter table public.invoice_lines enable row level security;
alter table public.quotations enable row level security;
alter table public.quotation_lines enable row level security;
alter table public.sales_orders enable row level security;
alter table public.sales_order_lines enable row level security;
alter table public.credit_notes enable row level security;
alter table public.credit_note_lines enable row level security;
alter table public.delivery_challans enable row level security;
alter table public.delivery_challan_lines enable row level security;
alter table public.recurring_invoices enable row level security;
alter table public.cash_sessions enable row level security;
alter table public.payment_records enable row level security;
alter table public.invoice_reminders enable row level security;
alter table public.sales_pending_orders enable row level security;

create policy invoices_select_members on public.invoices for select to authenticated
  using (app.has_permission(organization_id, 'invoice.view') and app.has_branch_access(organization_id, branch_id));
create policy invoices_select_customers on public.invoices for select to authenticated
  using (status <> 'draft' and not is_proforma and app.sales_customer_of_user(customer_id));
create policy invoice_lines_select on public.invoice_lines for select to authenticated
  using (exists (select 1 from public.invoices i where i.id = invoice_id));
create policy quotations_select_members on public.quotations for select to authenticated
  using ((app.has_permission(organization_id, 'quotation.manage') or app.has_permission(organization_id, 'invoice.view'))
    and app.has_branch_access(organization_id, branch_id));
create policy quotation_lines_select on public.quotation_lines for select to authenticated
  using (exists (select 1 from public.quotations q where q.id = quotation_id));
create policy sales_orders_select_members on public.sales_orders for select to authenticated
  using ((app.has_permission(organization_id, 'quotation.manage') or app.has_permission(organization_id, 'invoice.view'))
    and app.has_branch_access(organization_id, branch_id));
create policy sales_order_lines_select on public.sales_order_lines for select to authenticated
  using (exists (select 1 from public.sales_orders o where o.id = sales_order_id));
create policy credit_notes_select_members on public.credit_notes for select to authenticated
  using (app.has_permission(organization_id, 'invoice.view') and app.has_branch_access(organization_id, branch_id));
create policy credit_note_lines_select on public.credit_note_lines for select to authenticated
  using (exists (select 1 from public.credit_notes c where c.id = credit_note_id));
create policy delivery_challans_select_members on public.delivery_challans for select to authenticated
  using (app.has_permission(organization_id, 'invoice.view') and app.has_branch_access(organization_id, branch_id));
create policy delivery_challan_lines_select on public.delivery_challan_lines for select to authenticated
  using (exists (select 1 from public.delivery_challans c where c.id = challan_id));
create policy recurring_invoices_select_members on public.recurring_invoices for select to authenticated
  using (app.has_permission(organization_id, 'invoice.view') and app.has_branch_access(organization_id, branch_id));
create policy cash_sessions_select_members on public.cash_sessions for select to authenticated
  using ((app.has_permission(organization_id, 'pos.use') or app.has_permission(organization_id, 'invoice.view'))
    and app.has_branch_access(organization_id, branch_id));
create policy payment_records_select_members on public.payment_records for select to authenticated
  using ((app.has_permission(organization_id, 'invoice.view') or app.has_permission(organization_id, 'payment.record'))
    and app.has_branch_access(organization_id, branch_id));
create policy invoice_reminders_select_members on public.invoice_reminders for select to authenticated
  using (app.has_permission(organization_id, 'invoice.view'));
-- sales_pending_orders: no policy (service role only).

-- Supabase's default privileges grant every new table to anon and authenticated: take them back.
revoke all on public.invoices, public.invoice_lines, public.quotations, public.quotation_lines, public.sales_orders,
  public.sales_order_lines, public.credit_notes, public.credit_note_lines, public.delivery_challans, public.delivery_challan_lines,
  public.recurring_invoices, public.cash_sessions, public.payment_records, public.invoice_reminders, public.sales_pending_orders from anon;
revoke insert, update, delete, truncate, references, trigger on public.invoices, public.invoice_lines, public.quotations,
  public.quotation_lines, public.sales_orders, public.sales_order_lines, public.credit_notes, public.credit_note_lines,
  public.delivery_challans, public.delivery_challan_lines, public.recurring_invoices, public.cash_sessions, public.payment_records,
  public.invoice_reminders from authenticated;
revoke all on public.sales_pending_orders from authenticated;
grant select on public.invoices, public.invoice_lines, public.quotations, public.quotation_lines, public.sales_orders,
  public.sales_order_lines, public.credit_notes, public.credit_note_lines, public.delivery_challans, public.delivery_challan_lines,
  public.recurring_invoices, public.cash_sessions, public.payment_records, public.invoice_reminders to authenticated;
grant all on public.invoices, public.invoice_lines, public.quotations, public.quotation_lines, public.sales_orders,
  public.sales_order_lines, public.credit_notes, public.credit_note_lines, public.delivery_challans, public.delivery_challan_lines,
  public.recurring_invoices, public.cash_sessions, public.payment_records, public.invoice_reminders, public.sales_pending_orders to service_role;

-- -----------------------------------------------------------------------------
-- Function grants, by name. Internal helpers (app.sales_*) run inside the definer functions and are
-- executable by nobody else, except the RLS helper that policies call as the signed-in user.
-- -----------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'app' and p.proname like 'sales\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end $$;
grant execute on function app.sales_customer_of_user(uuid) to authenticated, service_role;

-- user-facing: authenticated members (each function checks permissions) and the service role
revoke all on function public.sales_save_invoice_draft(jsonb, integer) from public, anon;
revoke all on function public.sales_issue_invoice(uuid, text, text) from public, anon;
revoke all on function public.sales_attach_qr_signature(uuid, text) from public, anon;
revoke all on function public.sales_void_invoice(uuid, text, integer, text) from public, anon;
revoke all on function public.sales_write_off(uuid, text, integer, text) from public, anon;
revoke all on function public.sales_record_payment(jsonb, text) from public, anon;
revoke all on function public.sales_record_advance(jsonb) from public, anon;
revoke all on function public.sales_allocate_advance(uuid, uuid, uuid, uuid, bigint, text, text) from public, anon;
revoke all on function public.sales_issue_credit_note(jsonb, text, text) from public, anon;
revoke all on function public.sales_pos_checkout(jsonb, text) from public, anon;
revoke all on function public.sales_open_cash_session(jsonb) from public, anon;
revoke all on function public.sales_close_cash_session(uuid, jsonb, text, integer, text) from public, anon;
revoke all on function public.sales_save_quotation(jsonb, integer) from public, anon;
revoke all on function public.sales_quotation_transition(uuid, text, integer, text, text, uuid) from public, anon;
revoke all on function public.sales_save_sales_order(jsonb, integer) from public, anon;
revoke all on function public.sales_sales_order_transition(uuid, text, integer, text, uuid) from public, anon;
revoke all on function public.sales_create_challan(jsonb) from public, anon;
revoke all on function public.sales_challan_transition(uuid, text, text) from public, anon;
revoke all on function public.sales_save_recurring_invoice(jsonb, integer) from public, anon;
revoke all on function public.sales_list_invoices(uuid, jsonb, integer, jsonb) from public, anon;
revoke all on function public.sales_list_my_invoices(uuid, integer, jsonb) from public, anon;
revoke all on function public.sales_list_documents(text, uuid, uuid, integer, jsonb) from public, anon;
revoke all on function public.sales_invoice_facts(uuid, uuid, text, text) from public, anon;
revoke all on function public.sales_invoice_purchase(uuid, uuid, uuid) from public, anon;
revoke all on function public.sales_settings(uuid) from public, anon;
revoke all on function public.sales_seller_profile(uuid, uuid) from public, anon;
grant execute on function
  public.sales_save_invoice_draft(jsonb, integer),
  public.sales_issue_invoice(uuid, text, text),
  public.sales_attach_qr_signature(uuid, text),
  public.sales_void_invoice(uuid, text, integer, text),
  public.sales_write_off(uuid, text, integer, text),
  public.sales_record_payment(jsonb, text),
  public.sales_record_advance(jsonb),
  public.sales_allocate_advance(uuid, uuid, uuid, uuid, bigint, text, text),
  public.sales_issue_credit_note(jsonb, text, text),
  public.sales_pos_checkout(jsonb, text),
  public.sales_open_cash_session(jsonb),
  public.sales_close_cash_session(uuid, jsonb, text, integer, text),
  public.sales_save_quotation(jsonb, integer),
  public.sales_quotation_transition(uuid, text, integer, text, text, uuid),
  public.sales_save_sales_order(jsonb, integer),
  public.sales_sales_order_transition(uuid, text, integer, text, uuid),
  public.sales_create_challan(jsonb),
  public.sales_challan_transition(uuid, text, text),
  public.sales_save_recurring_invoice(jsonb, integer),
  public.sales_list_invoices(uuid, jsonb, integer, jsonb),
  public.sales_list_my_invoices(uuid, integer, jsonb),
  public.sales_list_documents(text, uuid, uuid, integer, jsonb),
  public.sales_invoice_facts(uuid, uuid, text, text),
  public.sales_invoice_purchase(uuid, uuid, uuid),
  public.sales_settings(uuid),
  public.sales_seller_profile(uuid, uuid)
to authenticated, service_role;

-- worker only: the event worker and the scheduled jobs (service role)
revoke all on function public.sales_record_refund(uuid, text, text, bigint, text, timestamptz) from public, anon, authenticated;
revoke all on function public.sales_mark_overdue(timestamptz) from public, anon, authenticated;
revoke all on function public.sales_reminder_candidates(timestamptz, integer, integer) from public, anon, authenticated;
revoke all on function public.sales_record_reminder(uuid, text, date, text, text) from public, anon, authenticated;
revoke all on function public.sales_reassign_customer(uuid, uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.sales_due_recurring(date, integer) from public, anon, authenticated;
revoke all on function public.sales_record_recurring_run(uuid, uuid, date, uuid, date, text) from public, anon, authenticated;
revoke all on function public.sales_store_pending_order(jsonb) from public, anon, authenticated;
revoke all on function public.sales_add_pending_payment(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.sales_mark_order_invoiced(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function
  public.sales_record_refund(uuid, text, text, bigint, text, timestamptz),
  public.sales_mark_overdue(timestamptz),
  public.sales_reminder_candidates(timestamptz, integer, integer),
  public.sales_record_reminder(uuid, text, date, text, text),
  public.sales_reassign_customer(uuid, uuid, uuid[]),
  public.sales_due_recurring(date, integer),
  public.sales_record_recurring_run(uuid, uuid, date, uuid, date, text),
  public.sales_store_pending_order(jsonb),
  public.sales_add_pending_payment(uuid, uuid, jsonb),
  public.sales_mark_order_invoiced(uuid, uuid, uuid)
to service_role;
