-- =============================================================================
-- Purchasing: vendors, purchase orders, goods receipts (stock in through inventory_receive in the
-- same transaction), vendor bills with GST input and reverse charge, payments, debit notes and
-- returns to vendor (stock out through inventory_adjust), expenses with categories, recurring
-- expenses and payables reminders. See docs/modules/purchasing.md and ADR-0066/0067.
--
-- Documents are written only by the SQL functions below (no write policies), which re-check every
-- invariant the TypeScript domain enforces: totals add up, 3-way caps (never receive more than
-- ordered, never bill more than received), payments and debit notes never exceed what is
-- outstanding, gapless numbers per series and fiscal year, and events appended in the same
-- transaction. Errors are raised as 'CODE: message'; the Supabase adapters map CODE back to
-- PurchasingErrors. Amounts are bigint minor units capped at 2^53 - 1 (exact as JSON numbers).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(name) between 2 and 200),
  -- the case-insensitive sort key of the vendor list (keyset on (name_key, id))
  name_key text generated always as (lower(name)) stored,
  legal_name text check (legal_name is null or length(legal_name) <= 200),
  gst_treatment text not null default 'unregistered'
    check (gst_treatment in ('registered', 'composition', 'unregistered', 'overseas')),
  gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  pan text check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  state_code text check (state_code is null or state_code ~ '^[0-9]{2}$'),
  email text check (email is null or length(email) <= 200),
  phone text check (phone is null or length(phone) <= 20),
  contact_person text check (contact_person is null or length(contact_person) <= 120),
  address jsonb not null default '{}' check (jsonb_typeof(address) = 'object'),
  payment_terms_days integer not null default 0 check (payment_terms_days between 0 and 365),
  bank_account_holder text check (bank_account_holder is null or length(bank_account_holder) <= 120),
  bank_name text check (bank_name is null or length(bank_name) <= 120),
  -- only the masked form is ever stored (ADR-0067)
  bank_account_masked text check (bank_account_masked is null or bank_account_masked ~ '^X{0,16}[0-9]{4}$'),
  bank_ifsc text check (bank_ifsc is null or bank_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  bank_upi_id text check (bank_upi_id is null or bank_upi_id ~ '^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$'),
  notes text check (notes is null or length(notes) <= 2000),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  constraint vendors_organization_id_id_key unique (organization_id, id),
  -- a registered vendor has a GSTIN and the others never do; its state follows the GSTIN
  constraint vendors_registered_gstin check ((gst_treatment = 'registered') = (gstin is not null)),
  constraint vendors_gstin_state check (gstin is null or state_code = left(gstin, 2))
);
comment on table public.vendors is 'Suppliers: profile, GST identity (tax reads gstin), payment terms, masked bank details.';
-- explain: the tax module's counterparty lookup and the duplicate check read live GSTINs per organization
create unique index vendors_organization_id_gstin_idx on public.vendors (organization_id, gstin)
  where gstin is not null and deleted_at is null;
create index vendors_organization_id_name_key_idx on public.vendors (organization_id, name_key, id);
select app.add_standard_triggers('public.vendors');

create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  number text not null,
  vendor_id uuid not null,
  location_id uuid references public.branches (id),
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'partially_received', 'received', 'closed', 'cancelled')),
  ordered_at timestamptz not null,
  expected_at timestamptz,
  currency char(3) not null default 'INR',
  notes text check (notes is null or length(notes) <= 2000),
  subtotal_minor bigint not null check (subtotal_minor between 0 and 9007199254740991),
  tax_total_minor bigint not null check (tax_total_minor between 0 and 9007199254740991),
  total_minor bigint not null check (total_minor between 0 and 9007199254740991),
  tax_breakup jsonb not null default '[]' check (jsonb_typeof(tax_breakup) = 'array'),
  sent_at timestamptz,
  closed_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text check (cancel_reason is null or length(cancel_reason) <= 2000),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint purchase_orders_organization_id_id_key unique (organization_id, id),
  constraint purchase_orders_organization_id_number_key unique (organization_id, number),
  constraint purchase_orders_vendor_same_org_fkey foreign key (organization_id, vendor_id)
    references public.vendors (organization_id, id),
  constraint purchase_orders_totals check (total_minor = subtotal_minor + tax_total_minor),
  constraint purchase_orders_expected_after_order check (expected_at is null or expected_at >= ordered_at)
);
create index purchase_orders_organization_id_ordered_at_idx on public.purchase_orders (organization_id, ordered_at desc, id desc);
create index purchase_orders_vendor_id_idx on public.purchase_orders (organization_id, vendor_id);
create index purchase_orders_status_idx on public.purchase_orders (organization_id, status);
select app.add_standard_triggers('public.purchase_orders');

create table public.purchase_order_lines (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references public.purchase_orders (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  line_no integer not null check (line_no between 1 and 200),
  product_id uuid not null,
  variant_id uuid not null references public.product_variants (id),
  description text not null check (length(description) between 1 and 500),
  hsn_sac text check (hsn_sac is null or hsn_sac ~ '^[0-9]{4,8}$'),
  unit text not null,
  quantity_scaled bigint not null check (quantity_scaled > 0 and quantity_scaled <= 1000000000000),
  unit_cost_minor bigint not null check (unit_cost_minor between 0 and 9007199254740991),
  currency char(3) not null default 'INR',
  tax_rate_bp integer not null check (tax_rate_bp between 0 and 10000),
  cess_bp integer not null default 0 check (cess_bp between 0 and 10000),
  taxable_minor bigint not null check (taxable_minor between 0 and 9007199254740991),
  tax_minor bigint not null check (tax_minor between 0 and 9007199254740991),
  received_scaled bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (purchase_order_id, line_no),
  constraint purchase_order_lines_product_same_org_fkey foreign key (organization_id, product_id)
    references public.products (organization_id, id),
  -- never received above what was ordered
  constraint purchase_order_lines_received_within check (received_scaled between 0 and quantity_scaled)
);
create index purchase_order_lines_purchase_order_id_idx on public.purchase_order_lines (purchase_order_id);
select app.add_standard_triggers('public.purchase_order_lines');

create table public.goods_receipts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  number text not null,
  vendor_id uuid not null,
  purchase_order_id uuid,
  location_id uuid not null references public.branches (id),
  received_at timestamptz not null,
  vendor_reference text check (vendor_reference is null or length(vendor_reference) <= 64),
  notes text check (notes is null or length(notes) <= 2000),
  currency char(3) not null default 'INR',
  total_value_minor bigint not null check (total_value_minor between 0 and 9007199254740991),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint goods_receipts_organization_id_id_key unique (organization_id, id),
  constraint goods_receipts_organization_id_number_key unique (organization_id, number),
  constraint goods_receipts_vendor_same_org_fkey foreign key (organization_id, vendor_id)
    references public.vendors (organization_id, id),
  constraint goods_receipts_order_same_org_fkey foreign key (organization_id, purchase_order_id)
    references public.purchase_orders (organization_id, id)
);
create index goods_receipts_organization_id_received_at_idx on public.goods_receipts (organization_id, received_at desc, id desc);
create index goods_receipts_purchase_order_id_idx on public.goods_receipts (purchase_order_id) where purchase_order_id is not null;
create index goods_receipts_vendor_id_idx on public.goods_receipts (organization_id, vendor_id);
select app.add_standard_triggers('public.goods_receipts');

create table public.goods_receipt_lines (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references public.goods_receipts (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  line_no integer not null check (line_no between 1 and 200),
  purchase_order_line_id uuid references public.purchase_order_lines (id),
  product_id uuid not null,
  variant_id uuid not null references public.product_variants (id),
  description text not null check (length(description) between 1 and 500),
  hsn_sac text check (hsn_sac is null or hsn_sac ~ '^[0-9]{4,8}$'),
  unit text not null,
  quantity_scaled bigint not null check (quantity_scaled > 0 and quantity_scaled <= 1000000000000),
  unit_cost_minor bigint not null check (unit_cost_minor between 0 and 9007199254740991),
  currency char(3) not null default 'INR',
  value_minor bigint not null check (value_minor between 0 and 9007199254740991),
  batch_number text check (batch_number is null or length(batch_number) between 1 and 64),
  expiry_date date,
  manufactured_date date,
  billed_scaled bigint not null default 0,
  returned_scaled bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (receipt_id, line_no),
  constraint goods_receipt_lines_product_same_org_fkey foreign key (organization_id, product_id)
    references public.products (organization_id, id),
  -- 3-way match: bills never cover more than was received; returns never exceed it either
  constraint goods_receipt_lines_billed_within check (billed_scaled between 0 and quantity_scaled),
  constraint goods_receipt_lines_returned_within check (returned_scaled between 0 and quantity_scaled),
  constraint goods_receipt_lines_batch_dates check (expiry_date is null or manufactured_date is null or expiry_date >= manufactured_date)
);
create index goods_receipt_lines_receipt_id_idx on public.goods_receipt_lines (receipt_id);
create index goods_receipt_lines_purchase_order_line_id_idx on public.goods_receipt_lines (purchase_order_line_id)
  where purchase_order_line_id is not null;
select app.add_standard_triggers('public.goods_receipt_lines');

create table public.vendor_bills (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- assigned when recorded; drafts have none
  number text,
  vendor_id uuid not null,
  vendor_invoice_number text check (vendor_invoice_number is null or length(vendor_invoice_number) between 1 and 64),
  purchase_order_id uuid,
  bill_date timestamptz not null,
  due_at timestamptz,
  supplier_state_code text check (supplier_state_code is null or supplier_state_code ~ '^[0-9]{2}$'),
  place_of_supply_state_code text check (place_of_supply_state_code is null or place_of_supply_state_code ~ '^[0-9]{2}$'),
  charges_gst boolean not null,
  reverse_charge boolean not null default false,
  currency char(3) not null default 'INR',
  subtotal_minor bigint not null check (subtotal_minor between 0 and 9007199254740991),
  tax_total_minor bigint not null check (tax_total_minor between 0 and 9007199254740991),
  total_minor bigint not null check (total_minor between 0 and 9007199254740991),
  payable_minor bigint not null check (payable_minor between 0 and 9007199254740991),
  paid_minor bigint not null default 0 check (paid_minor >= 0),
  debited_minor bigint not null default 0 check (debited_minor >= 0),
  tax_breakup jsonb not null default '[]' check (jsonb_typeof(tax_breakup) = 'array'),
  status text not null default 'draft' check (status in ('draft', 'recorded', 'partially_paid', 'paid', 'void')),
  notes text check (notes is null or length(notes) <= 2000),
  attachment_file_id uuid references public.files (id),
  recorded_at timestamptz,
  voided_at timestamptz,
  void_reason text check (void_reason is null or length(void_reason) <= 500),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint vendor_bills_organization_id_id_key unique (organization_id, id),
  constraint vendor_bills_vendor_same_org_fkey foreign key (organization_id, vendor_id)
    references public.vendors (organization_id, id),
  constraint vendor_bills_order_same_org_fkey foreign key (organization_id, purchase_order_id)
    references public.purchase_orders (organization_id, id),
  -- no rupee round-off: accounting credits payables with exactly these amounts (ADR-0066)
  constraint vendor_bills_totals check (total_minor = subtotal_minor + tax_total_minor
    and payable_minor = case when reverse_charge then subtotal_minor else total_minor end),
  -- payments and debit notes never exceed what the vendor is owed
  constraint vendor_bills_settled_within check (paid_minor + debited_minor <= payable_minor),
  -- numbered once recorded; drafts have no number, and a voided draft never gets one
  constraint vendor_bills_number_when_recorded check (case when status = 'draft' then number is null
    when status = 'void' then true else number is not null end),
  constraint vendor_bills_due_after_bill check (due_at is null or due_at >= bill_date)
);
create unique index vendor_bills_organization_id_number_idx on public.vendor_bills (organization_id, number) where number is not null;
-- explain: a vendor invoice is recorded once (ITC matching); drafts and voided bills do not count
create unique index vendor_bills_vendor_invoice_idx on public.vendor_bills (organization_id, vendor_id, lower(vendor_invoice_number))
  where vendor_invoice_number is not null and status in ('recorded', 'partially_paid', 'paid');
create index vendor_bills_organization_id_bill_date_idx on public.vendor_bills (organization_id, bill_date desc, id desc);
create index vendor_bills_vendor_id_idx on public.vendor_bills (organization_id, vendor_id, status);
-- explain: payables summary, due filters and the reminders job scan open bills by due date
create index vendor_bills_open_due_idx on public.vendor_bills (organization_id, due_at, id)
  where status in ('recorded', 'partially_paid');
create index vendor_bills_reminder_scan_idx on public.vendor_bills (due_at, id)
  where status in ('recorded', 'partially_paid') and due_at is not null;
select app.add_standard_triggers('public.vendor_bills');

create table public.vendor_bill_lines (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.vendor_bills (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  line_no integer not null check (line_no between 1 and 200),
  kind text not null check (kind in ('inventory', 'expense', 'asset')),
  goods_receipt_line_id uuid references public.goods_receipt_lines (id),
  product_id uuid,
  variant_id uuid references public.product_variants (id),
  expense_category_key text check (expense_category_key is null or expense_category_key ~ '^[a-z][a-z0-9_]{1,39}$'),
  description text not null check (length(description) between 1 and 500),
  hsn_sac text check (hsn_sac is null or hsn_sac ~ '^[0-9]{4,8}$'),
  unit text,
  quantity_scaled bigint check (quantity_scaled is null or (quantity_scaled > 0 and quantity_scaled <= 1000000000000)),
  unit_cost_minor bigint check (unit_cost_minor is null or unit_cost_minor between 0 and 9007199254740991),
  currency char(3) not null default 'INR',
  tax_rate_bp integer not null check (tax_rate_bp between 0 and 10000),
  cess_bp integer not null default 0 check (cess_bp between 0 and 10000),
  supply_type text not null default 'taxable' check (supply_type in ('taxable', 'exempt', 'nil_rated', 'non_gst')),
  taxable_minor bigint not null check (taxable_minor between 0 and 9007199254740991),
  tax_minor bigint not null check (tax_minor between 0 and 9007199254740991),
  debited_scaled bigint,
  debited_taxable_minor bigint not null default 0,
  debited_tax_minor bigint not null default 0 check (debited_tax_minor >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (bill_id, line_no),
  constraint vendor_bill_lines_product_same_org_fkey foreign key (organization_id, product_id)
    references public.products (organization_id, id),
  constraint vendor_bill_lines_kind_rules check (
    (kind <> 'inventory' or (goods_receipt_line_id is not null and variant_id is not null and quantity_scaled is not null))
    and (kind = 'inventory' or goods_receipt_line_id is null)
    and ((kind = 'expense') = (expense_category_key is not null))),
  constraint vendor_bill_lines_priced check ((quantity_scaled is null) = (unit_cost_minor is null)),
  -- debit notes never take more than the line had
  constraint vendor_bill_lines_debited_within check (debited_taxable_minor between 0 and taxable_minor
    and (debited_scaled is null or (quantity_scaled is not null and debited_scaled between 0 and quantity_scaled)))
);
create index vendor_bill_lines_bill_id_idx on public.vendor_bill_lines (bill_id);
create index vendor_bill_lines_goods_receipt_line_id_idx on public.vendor_bill_lines (goods_receipt_line_id)
  where goods_receipt_line_id is not null;
select app.add_standard_triggers('public.vendor_bill_lines');

-- Payables reminders already sent, one row per bill and stage (kept off vendor_bills so a reminder
-- never bumps the bill's version under a member's edit).
create table public.vendor_bill_reminders (
  bill_id uuid not null references public.vendor_bills (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  stage text not null check (stage in ('due_soon', 'overdue')),
  reminded_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (bill_id, stage)
);
create index vendor_bill_reminders_organization_id_idx on public.vendor_bill_reminders (organization_id);
select app.add_standard_triggers('public.vendor_bill_reminders');

create table public.debit_notes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  number text not null,
  bill_id uuid not null,
  vendor_id uuid not null,
  issued_at timestamptz not null,
  reason text not null check (reason in ('return', 'price_difference', 'discount', 'shortage', 'damaged', 'other')),
  notes text check (notes is null or length(notes) <= 2000),
  reverse_charge boolean not null,
  currency char(3) not null default 'INR',
  subtotal_minor bigint not null check (subtotal_minor between 0 and 9007199254740991),
  tax_total_minor bigint not null check (tax_total_minor between 0 and 9007199254740991),
  total_minor bigint not null check (total_minor between 0 and 9007199254740991),
  applied_minor bigint not null check (applied_minor > 0 and applied_minor <= 9007199254740991),
  tax_breakup jsonb not null default '[]' check (jsonb_typeof(tax_breakup) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint debit_notes_organization_id_id_key unique (organization_id, id),
  constraint debit_notes_organization_id_number_key unique (organization_id, number),
  constraint debit_notes_bill_same_org_fkey foreign key (organization_id, bill_id)
    references public.vendor_bills (organization_id, id),
  constraint debit_notes_vendor_same_org_fkey foreign key (organization_id, vendor_id)
    references public.vendors (organization_id, id),
  constraint debit_notes_totals check (total_minor = subtotal_minor + tax_total_minor
    and applied_minor = case when reverse_charge then subtotal_minor else total_minor end)
);
create index debit_notes_organization_id_issued_at_idx on public.debit_notes (organization_id, issued_at desc, id desc);
create index debit_notes_bill_id_idx on public.debit_notes (bill_id);
select app.add_standard_triggers('public.debit_notes');

create table public.debit_note_lines (
  id uuid primary key default gen_random_uuid(),
  debit_note_id uuid not null references public.debit_notes (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  line_no integer not null check (line_no between 1 and 200),
  bill_line_id uuid not null references public.vendor_bill_lines (id),
  kind text not null check (kind in ('inventory', 'expense', 'asset')),
  goods_receipt_line_id uuid references public.goods_receipt_lines (id),
  product_id uuid,
  variant_id uuid,
  expense_category_key text,
  description text not null,
  -- the bill line's unit, so a note line reads on its own
  unit text,
  quantity_scaled bigint check (quantity_scaled is null or quantity_scaled > 0),
  returned_scaled bigint check (returned_scaled is null or returned_scaled > 0),
  location_id uuid references public.branches (id),
  tax_rate_bp integer not null check (tax_rate_bp between 0 and 10000),
  cess_bp integer not null default 0 check (cess_bp between 0 and 10000),
  supply_type text not null default 'taxable' check (supply_type in ('taxable', 'exempt', 'nil_rated', 'non_gst')),
  currency char(3) not null default 'INR',
  taxable_minor bigint not null check (taxable_minor between 0 and 9007199254740991),
  tax_minor bigint not null check (tax_minor between 0 and 9007199254740991),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (debit_note_id, line_no),
  constraint debit_note_lines_returns check (returned_scaled is null
    or (kind = 'inventory' and location_id is not null and returned_scaled = quantity_scaled))
);
create index debit_note_lines_debit_note_id_idx on public.debit_note_lines (debit_note_id);
create index debit_note_lines_bill_line_id_idx on public.debit_note_lines (bill_line_id);
select app.add_standard_triggers('public.debit_note_lines');

create table public.vendor_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- one row per bill; a payment that settles several bills shares the group id
  group_id uuid not null,
  vendor_id uuid not null,
  bill_id uuid not null,
  amount_minor bigint not null check (amount_minor > 0 and amount_minor <= 9007199254740991),
  currency char(3) not null default 'INR',
  method text not null check (method in ('cash', 'upi', 'card', 'netbanking', 'bank_transfer', 'cheque', 'other')),
  -- accounting's bank account; null means cash (checked by purchasing_record_payment)
  bank_account_id uuid,
  reference text check (reference is null or length(reference) <= 64),
  paid_at timestamptz not null,
  notes text check (notes is null or length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint vendor_payments_bill_same_org_fkey foreign key (organization_id, bill_id)
    references public.vendor_bills (organization_id, id),
  constraint vendor_payments_vendor_same_org_fkey foreign key (organization_id, vendor_id)
    references public.vendors (organization_id, id)
);
create index vendor_payments_organization_id_paid_at_idx on public.vendor_payments (organization_id, paid_at desc, id desc);
create index vendor_payments_bill_id_idx on public.vendor_payments (bill_id);
create index vendor_payments_vendor_id_idx on public.vendor_payments (organization_id, vendor_id);
create index vendor_payments_group_id_idx on public.vendor_payments (group_id);
select app.add_standard_triggers('public.vendor_payments');

create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- accounting maps a category to its ledger account through the role expense_<key>
  key text not null check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  name text not null check (length(name) between 2 and 80),
  is_system boolean not null default false,
  is_active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint expense_categories_organization_id_key_key unique (organization_id, key),
  constraint expense_categories_organization_id_id_key unique (organization_id, id)
);
select app.add_standard_triggers('public.expense_categories');

create table public.recurring_expenses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(name) between 2 and 200),
  category_key text not null,
  description text not null check (length(description) between 1 and 500),
  vendor_id uuid,
  branch_id uuid references public.branches (id),
  currency char(3) not null default 'INR',
  tax_rate_bp integer not null default 0 check (tax_rate_bp between 0 and 10000),
  subtotal_minor bigint not null check (subtotal_minor between 0 and 9007199254740991),
  tax_total_minor bigint not null check (tax_total_minor between 0 and 9007199254740991),
  total_minor bigint not null check (total_minor > 0 and total_minor <= 9007199254740991),
  tax_breakup jsonb not null default '[]' check (jsonb_typeof(tax_breakup) = 'array'),
  method text not null check (method in ('cash', 'upi', 'card', 'netbanking', 'bank_transfer', 'cheque', 'other')),
  paid_from_account_id uuid,
  frequency text not null check (frequency in ('weekly', 'monthly', 'quarterly', 'yearly')),
  start_on date not null,
  end_on date,
  occurrences_run integer not null default 0 check (occurrences_run >= 0),
  next_run_on date,
  last_run_on date,
  is_active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint recurring_expenses_organization_id_id_key unique (organization_id, id),
  constraint recurring_expenses_category_same_org_fkey foreign key (organization_id, category_key)
    references public.expense_categories (organization_id, key),
  constraint recurring_expenses_vendor_same_org_fkey foreign key (organization_id, vendor_id)
    references public.vendors (organization_id, id),
  constraint recurring_expenses_totals check (total_minor = subtotal_minor + tax_total_minor),
  constraint recurring_expenses_schedule check (end_on is null or end_on >= start_on)
);
-- explain: the daily job finds active templates with an occurrence due
create index recurring_expenses_due_idx on public.recurring_expenses (next_run_on, id) where is_active and next_run_on is not null;
create index recurring_expenses_organization_id_idx on public.recurring_expenses (organization_id, name, id);
select app.add_standard_triggers('public.recurring_expenses');

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  number text not null,
  category_key text not null,
  description text not null check (length(description) between 1 and 500),
  vendor_id uuid,
  payee_name text check (payee_name is null or length(payee_name) <= 200),
  branch_id uuid references public.branches (id),
  at timestamptz not null,
  currency char(3) not null default 'INR',
  tax_rate_bp integer not null default 0 check (tax_rate_bp between 0 and 10000),
  subtotal_minor bigint not null check (subtotal_minor between 0 and 9007199254740991),
  tax_total_minor bigint not null check (tax_total_minor between 0 and 9007199254740991),
  total_minor bigint not null check (total_minor > 0 and total_minor <= 9007199254740991),
  tax_breakup jsonb not null default '[]' check (jsonb_typeof(tax_breakup) = 'array'),
  method text not null check (method in ('cash', 'upi', 'card', 'netbanking', 'bank_transfer', 'cheque', 'other')),
  paid_from_account_id uuid,
  reference text check (reference is null or length(reference) <= 64),
  receipt_file_id uuid references public.files (id),
  recurring_expense_id uuid,
  occurrence_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint expenses_organization_id_number_key unique (organization_id, number),
  constraint expenses_category_same_org_fkey foreign key (organization_id, category_key)
    references public.expense_categories (organization_id, key),
  constraint expenses_vendor_same_org_fkey foreign key (organization_id, vendor_id)
    references public.vendors (organization_id, id),
  constraint expenses_recurring_same_org_fkey foreign key (organization_id, recurring_expense_id)
    references public.recurring_expenses (organization_id, id),
  constraint expenses_totals check (total_minor = subtotal_minor + tax_total_minor),
  constraint expenses_occurrence check ((recurring_expense_id is null) = (occurrence_on is null))
);
-- one expense per occurrence of a recurring template, whatever runs the job
create unique index expenses_recurring_occurrence_idx on public.expenses (recurring_expense_id, occurrence_on)
  where recurring_expense_id is not null;
create index expenses_organization_id_at_idx on public.expenses (organization_id, at desc, id desc);
create index expenses_category_idx on public.expenses (organization_id, category_key, at desc);
create index expenses_vendor_id_idx on public.expenses (vendor_id) where vendor_id is not null;
select app.add_standard_triggers('public.expenses');

-- -----------------------------------------------------------------------------
-- Helpers (app schema; executable only inside the functions, except the two RLS predicates)
-- -----------------------------------------------------------------------------
create or replace function app.purchasing_iso(p_at timestamptz) returns text
language sql immutable as $$ select to_char(p_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;

create or replace function app.purchasing_money(p_minor bigint, p_currency text) returns jsonb
language sql immutable as $$ select jsonb_build_object('amount', p_minor::text, 'currency', p_currency) $$;

create or replace function app.purchasing_quantity(p_scaled bigint, p_unit text) returns jsonb
language sql immutable as $$
  select case when p_scaled is null then 'null'::jsonb else jsonb_build_object('scaled', p_scaled::text, 'unit', p_unit) end
$$;

-- unit cost x quantity (scaled by 1000), rounded half up to the paisa: the rule TypeScript, inventory
-- and accounting use for line values.
create or replace function app.purchasing_value(p_unit_cost bigint, p_scaled bigint) returns bigint
language sql immutable as $$ select round(p_unit_cost::numeric * p_scaled / 1000)::bigint $$;

-- A whole number of minor units or thousandths from JSON (digit string or number) within range.
create or replace function app.purchasing_int(p_value text, p_field text, p_min bigint, p_max bigint) returns bigint
language plpgsql immutable as $$
declare v numeric;
begin
  if p_value is null or p_value !~ '^-?[0-9]{1,16}$' then
    raise exception 'VALIDATION_FAILED: % must be a whole number', p_field;
  end if;
  v := p_value::numeric;
  if v < p_min or v > p_max then
    raise exception 'VALIDATION_FAILED: % is out of range (%)', p_field, p_value;
  end if;
  return v::bigint;
end $$;

-- Read access to purchase documents: buyers, accountants (ledger) and platform admins.
create or replace function app.purchasing_can_view(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.has_permission(p_org, 'purchase.manage') or app.has_permission(p_org, 'ledger.view') or app.is_platform_admin()
$$;

create or replace function app.purchasing_can_view_expenses(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.has_permission(p_org, 'expense.manage') or app.has_permission(p_org, 'ledger.view') or app.is_platform_admin()
$$;

-- Permission gate of the functions. Anonymous callers are refused; a call without a JWT (and not
-- the anon role) is the service; members need one of the permissions. Returns the actor or null.
create or replace function app.purchasing_require(p_org uuid, p_permissions text[]) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null and (coalesce(auth.role(), '') in ('anon', 'authenticated')
                         or coalesce(current_setting('role', true), '') = 'anon') then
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

-- Worker-only functions refuse every API caller, should an EXECUTE grant ever leak.
create or replace function app.purchasing_require_service() returns void
language plpgsql stable as $$
begin
  if auth.uid() is not null or coalesce(auth.role(), '') not in ('service_role', '') then
    raise exception 'FORBIDDEN: purchasing jobs run as the service role' using errcode = '42501';
  end if;
end $$;

-- Gapless number per organization, series and fiscal year in the organization's calendar.
create or replace function app.purchasing_next_number(p_org uuid, p_series text, p_prefix text, p_at timestamptz) returns text
language plpgsql security definer set search_path = public as $$
declare v_tz text; v_start integer;
begin
  select timezone, fiscal_year_start_month into v_tz, v_start from public.organizations where id = p_org;
  return app.next_document_number(p_org, p_series,
    app.fiscal_year((p_at at time zone coalesce(v_tz, 'Asia/Kolkata'))::date, coalesce(v_start, 4)), p_prefix, 4);
end $$;

create or replace function app.purchasing_check_text(p_value text, p_field text, p_max integer, p_required boolean default false) returns text
language plpgsql immutable as $$
declare v text := nullif(btrim(coalesce(p_value, '')), '');
begin
  if v is null and p_required then
    raise exception 'VALIDATION_FAILED: % is required', p_field;
  end if;
  if v is not null and length(v) > p_max then
    raise exception 'VALIDATION_FAILED: % has at most % characters', p_field, p_max;
  end if;
  return v;
end $$;

-- A vendor new documents may name (present, not archived).
create or replace function app.purchasing_active_vendor(p_org uuid, p_vendor uuid) returns public.vendors
language plpgsql stable security definer set search_path = public as $$
declare v public.vendors;
begin
  select * into v from public.vendors where id = p_vendor and organization_id = p_org;
  if v.id is null then
    raise exception 'PURCHASING_VENDOR_NOT_FOUND: vendor % not found', p_vendor;
  end if;
  if v.deleted_at is not null then
    raise exception 'PURCHASING_VENDOR_ARCHIVED: vendor % is archived', p_vendor;
  end if;
  return v;
end $$;

-- An active branch of the organization the caller may work in.
create or replace function app.purchasing_location(p_org uuid, p_location uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.branches b where b.id = p_location and b.organization_id = p_org
                 and b.is_active and b.deleted_at is null) then
    raise exception 'PURCHASING_LOCATION_NOT_FOUND: location % not found', p_location;
  end if;
  if auth.uid() is not null and not app.has_branch_access(p_org, p_location) then
    raise exception 'FORBIDDEN: no access to location %', p_location using errcode = '42501';
  end if;
  return p_location;
end $$;

-- A file of the organization that was not deleted (receipt photos, bill scans).
create or replace function app.purchasing_check_file(p_org uuid, p_file uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if p_file is not null and not exists (select 1 from public.files f where f.id = p_file
      and f.organization_id = p_org and f.status <> 'deleted') then
    raise exception 'PURCHASING_FILE_NOT_FOUND: file % not found', p_file;
  end if;
  return p_file;
end $$;

-- Accounting's bank accounts (payments) and, for expenses, ledger accounts too: an id accounting
-- cannot resolve would park the posting, so it is refused here.
create or replace function app.purchasing_check_account(p_org uuid, p_account uuid, p_ledger_too boolean) returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if p_account is null then
    return null;
  end if;
  if exists (select 1 from public.bank_accounts b where b.id = p_account and b.organization_id = p_org) then
    return p_account;
  end if;
  if p_ledger_too and exists (select 1 from public.accounts a where a.id = p_account and a.organization_id = p_org
                              and a.deleted_at is null) then
    return p_account;
  end if;
  raise exception 'PURCHASING_ACCOUNT_NOT_FOUND: account % not found', p_account;
end $$;

-- A catalog variant of the organization that can be stocked (a product, not a service).
create or replace function app.purchasing_stock_item(p_org uuid, p_product uuid, p_variant uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_type text;
begin
  select p.type into v_type
  from public.product_variants pv join public.products p on p.id = pv.product_id and p.organization_id = pv.organization_id
  where pv.id = p_variant and pv.organization_id = p_org and p.id = p_product;
  if v_type is null then
    raise exception 'PURCHASING_PRODUCT_NOT_FOUND: variant % not found', p_variant;
  end if;
  if v_type <> 'product' then
    raise exception 'PURCHASING_NOT_STOCKABLE: variant % is a service', p_variant;
  end if;
end $$;

-- The breakup rows TypeScript computed (tax module's calculator): known heads, digit amounts, and
-- the tax column adding up to the document's tax total. Returns the sum.
create or replace function app.purchasing_check_breakup(p_breakup jsonb, p_tax_total bigint) returns jsonb
language plpgsql immutable as $$
declare v_row jsonb; v_sum bigint := 0;
begin
  if p_breakup is null or jsonb_typeof(p_breakup) <> 'array' then
    raise exception 'VALIDATION_FAILED: taxBreakup must be an array';
  end if;
  for v_row in select value from jsonb_array_elements(p_breakup) loop
    if v_row ->> 'taxType' not in ('CGST', 'SGST', 'IGST', 'CESS', 'VAT', 'NONE')
       or coalesce(v_row ->> 'rateBasisPoints', '') !~ '^[0-9]{1,5}$'
       or coalesce(v_row -> 'taxableAmount' ->> 'amount', '') !~ '^[0-9]{1,16}$'
       or coalesce(v_row -> 'taxAmount' ->> 'amount', '') !~ '^[0-9]{1,16}$' then
      raise exception 'VALIDATION_FAILED: malformed tax breakup row';
    end if;
    v_sum := v_sum + (v_row -> 'taxAmount' ->> 'amount')::bigint;
  end loop;
  if v_sum <> p_tax_total then
    raise exception 'PURCHASING_TOTALS_MISMATCH: breakup tax % <> tax total %', v_sum, p_tax_total;
  end if;
  return p_breakup;
end $$;

-- Occurrence k (0-based) of a schedule: months are added to the anchor (Postgres clamps to the month
-- end), the same rule as the TypeScript occurrenceOn.
create or replace function app.purchasing_occurrence_on(p_start date, p_frequency text, p_k integer) returns date
language sql immutable as $$
  select case p_frequency
    when 'weekly' then p_start + 7 * p_k
    when 'monthly' then (p_start + make_interval(months => p_k))::date
    when 'quarterly' then (p_start + make_interval(months => 3 * p_k))::date
    else (p_start + make_interval(months => 12 * p_k))::date
  end
$$;

create or replace function app.purchasing_next_run(p_start date, p_frequency text, p_k integer, p_end date) returns date
language sql immutable as $$
  select case when p_end is not null and app.purchasing_occurrence_on(p_start, p_frequency, p_k) > p_end then null
              else app.purchasing_occurrence_on(p_start, p_frequency, p_k) end
$$;

-- Seeds the default expense categories of an organization (idempotent).
create or replace function app.purchasing_seed_categories(p_org uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.expense_categories (organization_id, key, name, is_system)
  select p_org, d.key, d.name, true
  from (values ('rent', 'Rent'), ('salaries', 'Salaries'), ('utilities', 'Utilities'), ('marketing', 'Marketing'),
               ('transport', 'Transport'), ('software', 'Software'), ('bank_charges', 'Bank charges'),
               ('misc', 'Miscellaneous')) as d(key, name)
  on conflict (organization_id, key) do nothing
$$;

-- -----------------------------------------------------------------------------
-- Documents as JSON: the row (snake_case, what PostgREST selects return) plus its lines, so one row
-- schema in the adapters reads both function results and table selects.
-- -----------------------------------------------------------------------------
create or replace function app.purchasing_order_doc(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(o) || jsonb_build_object('lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.line_no)
    from public.purchase_order_lines l where l.purchase_order_id = o.id), '[]'::jsonb))
  from public.purchase_orders o where o.id = p_id
$$;

create or replace function app.purchasing_receipt_doc(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(r) || jsonb_build_object('lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.line_no)
    from public.goods_receipt_lines l where l.receipt_id = r.id), '[]'::jsonb))
  from public.goods_receipts r where r.id = p_id
$$;

create or replace function app.purchasing_bill_doc(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(b) || jsonb_build_object(
    'lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.line_no) from public.vendor_bill_lines l where l.bill_id = b.id), '[]'::jsonb),
    'reminders', coalesce((select jsonb_agg(jsonb_build_object('stage', r.stage, 'reminded_at', r.reminded_at) order by r.stage)
      from public.vendor_bill_reminders r where r.bill_id = b.id), '[]'::jsonb))
  from public.vendor_bills b where b.id = p_id
$$;

create or replace function app.purchasing_note_doc(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(n) || jsonb_build_object('lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.line_no)
    from public.debit_note_lines l where l.debit_note_id = n.id), '[]'::jsonb))
  from public.debit_notes n where n.id = p_id
$$;

-- -----------------------------------------------------------------------------
-- Event payloads (the catalog shapes in packages/events/src/catalog/purchasing.ts)
-- -----------------------------------------------------------------------------
create or replace function app.purchasing_bill_recorded_payload(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'organizationId', b.organization_id, 'billId', b.id, 'billNumber', b.number, 'vendorId', b.vendor_id,
    'billDate', app.purchasing_iso(b.bill_date),
    'dueAt', case when b.due_at is null then null else app.purchasing_iso(b.due_at) end,
    'subtotal', app.purchasing_money(b.subtotal_minor, b.currency),
    'taxTotal', app.purchasing_money(b.tax_total_minor, b.currency),
    'total', app.purchasing_money(b.total_minor, b.currency),
    'taxBreakup', b.tax_breakup,
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', l.kind, 'productId', l.product_id, 'expenseCategoryKey', l.expense_category_key,
        'description', l.description, 'quantity', app.purchasing_quantity(l.quantity_scaled, l.unit),
        'taxableAmount', app.purchasing_money(l.taxable_minor, l.currency),
        'taxAmount', app.purchasing_money(l.tax_minor, l.currency)) order by l.line_no)
      from public.vendor_bill_lines l where l.bill_id = b.id), '[]'::jsonb),
    'reverseCharge', b.reverse_charge)
  from public.vendor_bills b where b.id = p_id
$$;

create or replace function app.purchasing_note_payload(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'organizationId', n.organization_id, 'debitNoteId', n.id, 'debitNoteNumber', n.number, 'billId', n.bill_id,
    'vendorId', n.vendor_id, 'reason', n.reason, 'issuedAt', app.purchasing_iso(n.issued_at),
    'subtotal', app.purchasing_money(n.subtotal_minor, n.currency),
    'taxTotal', app.purchasing_money(n.tax_total_minor, n.currency),
    'total', app.purchasing_money(n.total_minor, n.currency),
    'taxBreakup', n.tax_breakup,
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', l.kind, 'productId', l.product_id, 'variantId', l.variant_id,
        'expenseCategoryKey', l.expense_category_key, 'description', l.description,
        'quantity', app.purchasing_quantity(l.quantity_scaled, coalesce(l.unit, 'unit')),
        'returnedQuantity', app.purchasing_quantity(l.returned_scaled, coalesce(l.unit, 'unit')),
        'taxableAmount', app.purchasing_money(l.taxable_minor, l.currency),
        'taxAmount', app.purchasing_money(l.tax_minor, l.currency)) order by l.line_no)
      from public.debit_note_lines l where l.debit_note_id = n.id), '[]'::jsonb),
    'reverseCharge', n.reverse_charge)
  from public.debit_notes n where n.id = p_id
$$;

create or replace function app.purchasing_expense_payload(e public.expenses) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'organizationId', e.organization_id, 'expenseId', e.id, 'categoryKey', e.category_key,
    'amount', app.purchasing_money(e.subtotal_minor, e.currency),
    'taxAmount', app.purchasing_money(e.tax_total_minor, e.currency),
    'paidFromAccountId', e.paid_from_account_id, 'at', app.purchasing_iso(e.at),
    'receiptFileId', e.receipt_file_id)
$$;

-- -----------------------------------------------------------------------------
-- Guards on the two tables members write directly
-- -----------------------------------------------------------------------------
-- Recurring templates: members edit the description, payment details, end date and pause state;
-- the schedule's run state and the priced amounts change only inside the job function. Direct
-- writes run as the API roles; the security definer functions run as the table owner.
create or replace function app.purchasing_recurring_guard() returns trigger
language plpgsql as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.occurrences_run := 0;
    new.last_run_on := null;
    new.next_run_on := app.purchasing_next_run(new.start_on, new.frequency, 0, new.end_on);
    return new;
  end if;
  new.organization_id := old.organization_id;
  new.start_on := old.start_on;
  new.frequency := old.frequency;
  new.currency := old.currency;
  new.tax_rate_bp := old.tax_rate_bp;
  new.subtotal_minor := old.subtotal_minor;
  new.tax_total_minor := old.tax_total_minor;
  new.total_minor := old.total_minor;
  new.tax_breakup := old.tax_breakup;
  new.occurrences_run := old.occurrences_run;
  new.last_run_on := old.last_run_on;
  new.next_run_on := app.purchasing_next_run(old.start_on, old.frequency, old.occurrences_run, new.end_on);
  return new;
end $$;
create trigger recurring_expenses_guard before insert or update on public.recurring_expenses
  for each row execute function app.purchasing_recurring_guard();

-- Categories: members never create system categories, and a key (accounting's mapping) and the
-- system flag never change.
create or replace function app.purchasing_category_guard() returns trigger
language plpgsql as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.is_system := false;
    return new;
  end if;
  new.organization_id := old.organization_id;
  new.key := old.key;
  new.is_system := old.is_system;
  return new;
end $$;
create trigger expense_categories_guard before insert or update on public.expense_categories
  for each row execute function app.purchasing_category_guard();

-- -----------------------------------------------------------------------------
-- Row Level Security: reads for the roles that use the data; the only direct writes are vendors,
-- custom expense categories and recurring templates. Documents change through the functions.
-- -----------------------------------------------------------------------------
alter table public.vendors enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_order_lines enable row level security;
alter table public.goods_receipts enable row level security;
alter table public.goods_receipt_lines enable row level security;
alter table public.vendor_bills enable row level security;
alter table public.vendor_bill_lines enable row level security;
alter table public.vendor_bill_reminders enable row level security;
alter table public.debit_notes enable row level security;
alter table public.debit_note_lines enable row level security;
alter table public.vendor_payments enable row level security;
alter table public.expense_categories enable row level security;
alter table public.recurring_expenses enable row level security;
alter table public.expenses enable row level security;

create policy vendors_select_users on public.vendors for select to authenticated
  using (app.purchasing_can_view(organization_id) or app.has_permission(organization_id, 'expense.manage'));
create policy vendors_insert_buyers on public.vendors for insert to authenticated
  with check (app.has_permission(organization_id, 'purchase.manage'));
create policy vendors_update_buyers on public.vendors for update to authenticated
  using (app.has_permission(organization_id, 'purchase.manage'))
  with check (app.has_permission(organization_id, 'purchase.manage'));

create policy purchase_orders_select_viewers on public.purchase_orders for select to authenticated
  using (app.purchasing_can_view(organization_id));
create policy purchase_order_lines_select_viewers on public.purchase_order_lines for select to authenticated
  using (app.purchasing_can_view(organization_id));
create policy goods_receipts_select_viewers on public.goods_receipts for select to authenticated
  using (app.purchasing_can_view(organization_id));
create policy goods_receipt_lines_select_viewers on public.goods_receipt_lines for select to authenticated
  using (app.purchasing_can_view(organization_id));
create policy vendor_bills_select_viewers on public.vendor_bills for select to authenticated
  using (app.purchasing_can_view(organization_id));
create policy vendor_bill_lines_select_viewers on public.vendor_bill_lines for select to authenticated
  using (app.purchasing_can_view(organization_id));
create policy vendor_bill_reminders_select_viewers on public.vendor_bill_reminders for select to authenticated
  using (app.purchasing_can_view(organization_id));
create policy debit_notes_select_viewers on public.debit_notes for select to authenticated
  using (app.purchasing_can_view(organization_id));
create policy debit_note_lines_select_viewers on public.debit_note_lines for select to authenticated
  using (app.purchasing_can_view(organization_id));
create policy vendor_payments_select_viewers on public.vendor_payments for select to authenticated
  using (app.purchasing_can_view(organization_id));

create policy expense_categories_select_users on public.expense_categories for select to authenticated
  using (app.purchasing_can_view_expenses(organization_id) or app.has_permission(organization_id, 'purchase.manage'));
create policy expense_categories_insert_spenders on public.expense_categories for insert to authenticated
  with check (app.has_permission(organization_id, 'expense.manage'));
create policy expense_categories_update_spenders on public.expense_categories for update to authenticated
  using (app.has_permission(organization_id, 'expense.manage'))
  with check (app.has_permission(organization_id, 'expense.manage'));

create policy recurring_expenses_select_viewers on public.recurring_expenses for select to authenticated
  using (app.purchasing_can_view_expenses(organization_id));
create policy recurring_expenses_insert_spenders on public.recurring_expenses for insert to authenticated
  with check (app.has_permission(organization_id, 'expense.manage'));
create policy recurring_expenses_update_spenders on public.recurring_expenses for update to authenticated
  using (app.has_permission(organization_id, 'expense.manage'))
  with check (app.has_permission(organization_id, 'expense.manage'));

create policy expenses_select_viewers on public.expenses for select to authenticated
  using (app.purchasing_can_view_expenses(organization_id));

-- Anonymous callers never touch purchasing data, whatever the platform's default table grants; and
-- documents members cannot write directly lose the write privileges too (RLS already denies them).
revoke all on public.vendors, public.purchase_orders, public.purchase_order_lines, public.goods_receipts,
  public.goods_receipt_lines, public.vendor_bills, public.vendor_bill_lines, public.vendor_bill_reminders,
  public.debit_notes, public.debit_note_lines, public.vendor_payments, public.expense_categories,
  public.recurring_expenses, public.expenses
from anon;
revoke insert, update, delete, truncate on public.purchase_orders, public.purchase_order_lines, public.goods_receipts,
  public.goods_receipt_lines, public.vendor_bills, public.vendor_bill_lines, public.vendor_bill_reminders,
  public.debit_notes, public.debit_note_lines, public.vendor_payments, public.expenses
from authenticated;
revoke delete, truncate on public.vendors, public.expense_categories, public.recurring_expenses from authenticated;

-- -----------------------------------------------------------------------------
-- Categories and catalog facts
-- -----------------------------------------------------------------------------
-- Seeds the default categories on first use and returns every category of the organization.
create or replace function public.purchasing_ensure_categories(p_org uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform app.purchasing_require(p_org, array['expense.manage', 'purchase.manage', 'ledger.view']);
  perform app.purchasing_seed_categories(p_org);
  return (select coalesce(jsonb_agg(to_jsonb(c) order by c.is_system desc, c.name, c.id), '[]'::jsonb)
          from public.expense_categories c where c.organization_id = p_org);
end $$;

-- The product facts a purchase line freezes, for buyers who may not hold product.view (the
-- catalog's own snapshot function runs under its RLS). Active variants of live products only.
create or replace function public.purchasing_product_snapshots(p_org uuid, p_variant_ids uuid[]) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.purchasing_require(p_org, array['purchase.manage', 'expense.manage']);
  if coalesce(cardinality(p_variant_ids), 0) > 500 then
    raise exception 'VALIDATION_FAILED: at most 500 variants per call';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'productId', p.id, 'variantId', v.id, 'type', p.type,
      'name', case when v.name is null then p.name else p.name || ' (' || v.name || ')' end,
      'sku', v.sku, 'hsnSac', p.hsn_sac, 'unit', p.unit, 'taxRateBasisPoints', p.tax_rate_bp,
      'cessBasisPoints', p.cess_bp, 'costMinor', v.cost_minor, 'currency', v.currency) order by v.id), '[]'::jsonb)
    from public.product_variants v
    join public.products p on p.id = v.product_id and p.organization_id = v.organization_id
    where v.organization_id = p_org and v.is_active and p.deleted_at is null and v.id = any (p_variant_ids));
end $$;

-- -----------------------------------------------------------------------------
-- Purchase orders: create (numbered PO), revise a draft, or take one status step.
-- p_order: {id, vendorId, locationId, status, orderedAt, expectedAt, currency, notes, cancelReason,
--   subtotalMinor, taxTotalMinor, taxBreakup, lines:[{id, lineNo, productId, variantId, description,
--   hsnSac, unit, quantityScaled, unitCostMinor, taxRateBasisPoints, cessBasisPoints, taxableMinor, taxMinor}]}
-- -----------------------------------------------------------------------------
create or replace function public.purchasing_save_purchase_order(
  p_org uuid,
  p_order jsonb,
  p_expected_version integer default null,
  p_idempotency_key text default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_stored jsonb;
  v_id uuid := (p_order ->> 'id')::uuid;
  v_po public.purchase_orders;
  v_status text := coalesce(p_order ->> 'status', 'draft');
  v_currency text := coalesce(p_order ->> 'currency', 'INR');
  v_location uuid := nullif(p_order ->> 'locationId', '')::uuid;
  v_vendor uuid := (p_order ->> 'vendorId')::uuid;
  v_line jsonb;
  v_qty bigint;
  v_cost bigint;
  v_taxable bigint;
  v_tax bigint;
  v_sub bigint := 0;
  v_tax_total bigint := 0;
begin
  v_actor := app.purchasing_require(p_org, array['purchase.manage']);
  if v_id is null then
    raise exception 'VALIDATION_FAILED: id is required';
  end if;
  if p_expected_version is not null then
    select * into v_po from public.purchase_orders where id = v_id and organization_id = p_org for update;
    if v_po.id is null then
      raise exception 'PURCHASING_PO_NOT_FOUND: purchase order % not found', v_id;
    end if;
    if v_po.version <> p_expected_version then
      raise exception 'CONFLICT: purchase order changed (version % <> %)', v_po.version, p_expected_version;
    end if;
    if v_po.status <> v_status then
      -- one state-machine step: send, cancel before receipts, close after them
      if not ((v_po.status = 'draft' and v_status in ('sent', 'cancelled'))
              or (v_po.status = 'sent' and v_status = 'cancelled')
              or (v_po.status in ('partially_received', 'received') and v_status = 'closed')) then
        raise exception 'INVALID_STATE_TRANSITION: % -> %', v_po.status, v_status;
      end if;
      update public.purchase_orders set
        status = v_status,
        sent_at = case when v_status = 'sent' then now() else sent_at end,
        cancelled_at = case when v_status = 'cancelled' then now() else cancelled_at end,
        cancel_reason = case when v_status = 'cancelled'
          then app.purchasing_check_text(p_order ->> 'cancelReason', 'cancelReason', 2000) else cancel_reason end,
        closed_at = case when v_status = 'closed' then now() else closed_at end,
        updated_by = coalesce(v_actor, updated_by)
      where id = v_id;
      return app.purchasing_order_doc(v_id);
    end if;
    if v_po.status <> 'draft' then
      raise exception 'PURCHASING_PO_NOT_EDITABLE: only draft purchase orders can be edited';
    end if;
  else
    if p_idempotency_key is not null then
      perform pg_advisory_xact_lock(hashtextextended('purchasing.po:' || p_org || ':' || p_idempotency_key, 0));
      v_stored := app.idempotency_lookup(p_org::text, 'purchasing.create_purchase_order', p_idempotency_key);
      if v_stored is not null then
        return v_stored;
      end if;
    end if;
    if v_status <> 'draft' then
      raise exception 'INVALID_STATE_TRANSITION: purchase orders start as drafts';
    end if;
  end if;
  perform app.purchasing_active_vendor(p_org, v_vendor);
  if v_location is not null then
    perform app.purchasing_location(p_org, v_location);
  end if;
  if jsonb_typeof(p_order -> 'lines') is distinct from 'array' or jsonb_array_length(p_order -> 'lines') not between 1 and 200 then
    raise exception 'PURCHASING_EMPTY_DOCUMENT: give between 1 and 200 lines';
  end if;
  for v_line in select value from jsonb_array_elements(p_order -> 'lines') loop
    perform app.purchasing_stock_item(p_org, (v_line ->> 'productId')::uuid, (v_line ->> 'variantId')::uuid);
    v_qty := app.purchasing_int(v_line ->> 'quantityScaled', 'quantityScaled', 1, 1000000000000);
    v_cost := app.purchasing_int(v_line ->> 'unitCostMinor', 'unitCostMinor', 0, 9007199254740991);
    v_taxable := app.purchasing_int(v_line ->> 'taxableMinor', 'taxableMinor', 0, 9007199254740991);
    v_tax := app.purchasing_int(v_line ->> 'taxMinor', 'taxMinor', 0, 9007199254740991);
    if v_taxable <> app.purchasing_value(v_cost, v_qty) then
      raise exception 'PURCHASING_TOTALS_MISMATCH: line % is not unit cost x quantity', v_line ->> 'lineNo';
    end if;
    v_sub := v_sub + v_taxable;
    v_tax_total := v_tax_total + v_tax;
  end loop;
  if v_sub <> app.purchasing_int(p_order ->> 'subtotalMinor', 'subtotalMinor', 0, 9007199254740991)
     or v_tax_total <> app.purchasing_int(p_order ->> 'taxTotalMinor', 'taxTotalMinor', 0, 9007199254740991) then
    raise exception 'PURCHASING_TOTALS_MISMATCH: the lines do not add up to the totals';
  end if;
  perform app.purchasing_check_breakup(coalesce(p_order -> 'taxBreakup', '[]'::jsonb), v_tax_total);
  if p_expected_version is null then
    insert into public.purchase_orders (id, organization_id, number, vendor_id, location_id, status, ordered_at, expected_at,
      currency, notes, subtotal_minor, tax_total_minor, total_minor, tax_breakup, created_by, updated_by)
    values (v_id, p_org, app.purchasing_next_number(p_org, 'purchase_order', 'PO', (p_order ->> 'orderedAt')::timestamptz),
      v_vendor, v_location, 'draft', (p_order ->> 'orderedAt')::timestamptz, nullif(p_order ->> 'expectedAt', '')::timestamptz,
      v_currency, app.purchasing_check_text(p_order ->> 'notes', 'notes', 2000), v_sub, v_tax_total, v_sub + v_tax_total,
      coalesce(p_order -> 'taxBreakup', '[]'::jsonb), v_actor, v_actor);
  else
    delete from public.purchase_order_lines where purchase_order_id = v_id;
    update public.purchase_orders set
      vendor_id = v_vendor, location_id = v_location, ordered_at = (p_order ->> 'orderedAt')::timestamptz,
      expected_at = nullif(p_order ->> 'expectedAt', '')::timestamptz,
      notes = app.purchasing_check_text(p_order ->> 'notes', 'notes', 2000),
      subtotal_minor = v_sub, tax_total_minor = v_tax_total, total_minor = v_sub + v_tax_total,
      tax_breakup = coalesce(p_order -> 'taxBreakup', '[]'::jsonb), updated_by = coalesce(v_actor, updated_by)
    where id = v_id;
  end if;
  insert into public.purchase_order_lines (id, purchase_order_id, organization_id, line_no, product_id, variant_id, description,
    hsn_sac, unit, quantity_scaled, unit_cost_minor, currency, tax_rate_bp, cess_bp, taxable_minor, tax_minor, created_by, updated_by)
  select (l ->> 'id')::uuid, v_id, p_org, (l ->> 'lineNo')::integer, (l ->> 'productId')::uuid, (l ->> 'variantId')::uuid,
    app.purchasing_check_text(l ->> 'description', 'description', 500, true), nullif(l ->> 'hsnSac', ''), l ->> 'unit',
    (l ->> 'quantityScaled')::bigint, (l ->> 'unitCostMinor')::bigint, v_currency, (l ->> 'taxRateBasisPoints')::integer,
    coalesce((l ->> 'cessBasisPoints')::integer, 0), (l ->> 'taxableMinor')::bigint, (l ->> 'taxMinor')::bigint, v_actor, v_actor
  from jsonb_array_elements(p_order -> 'lines') l;
  v_stored := app.purchasing_order_doc(v_id);
  if p_expected_version is null and p_idempotency_key is not null then
    perform app.idempotency_store(p_org::text, 'purchasing.create_purchase_order', p_idempotency_key, v_stored);
  end if;
  return v_stored;
end $$;

-- -----------------------------------------------------------------------------
-- Goods receipts: numbered GRN, booked against the order (never above what is open), stock in
-- through inventory_receive in the same transaction, GoodsReceived appended. Idempotent by key.
-- p_receipt: {id, vendorId, purchaseOrderId, locationId, receivedAt, vendorReference, notes, currency,
--   lines:[{id, lineNo, purchaseOrderLineId, productId, variantId, description, hsnSac, unit,
--   quantityScaled, unitCostMinor, batch:{batchNumber, expiryDate, manufacturedDate}|null}]}
-- -----------------------------------------------------------------------------
create or replace function public.purchasing_receive_goods(
  p_org uuid,
  p_receipt jsonb,
  p_idempotency_key text default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_stored jsonb;
  v_id uuid := (p_receipt ->> 'id')::uuid;
  v_vendor uuid := (p_receipt ->> 'vendorId')::uuid;
  v_order_id uuid := nullif(p_receipt ->> 'purchaseOrderId', '')::uuid;
  v_order public.purchase_orders;
  v_location uuid;
  v_received_at timestamptz := coalesce((p_receipt ->> 'receivedAt')::timestamptz, now());
  v_currency text := coalesce(p_receipt ->> 'currency', 'INR');
  v_line jsonb;
  v_po_line public.purchase_order_lines;
  v_qty bigint;
  v_cost bigint;
  v_total bigint := 0;
  v_stock jsonb := '[]';
  v_batch jsonb;
  v_open integer;
  v_result jsonb;
begin
  v_actor := app.purchasing_require(p_org, array['purchase.manage']);
  if v_id is null then
    raise exception 'VALIDATION_FAILED: id is required';
  end if;
  if p_idempotency_key is not null then
    perform pg_advisory_xact_lock(hashtextextended('purchasing.grn:' || p_org || ':' || p_idempotency_key, 0));
    v_stored := app.idempotency_lookup(p_org::text, 'purchasing.receive_goods', p_idempotency_key);
    if v_stored is not null then
      return v_stored;
    end if;
  end if;
  perform app.purchasing_active_vendor(p_org, v_vendor);
  v_location := app.purchasing_location(p_org, (p_receipt ->> 'locationId')::uuid);
  if v_order_id is not null then
    select * into v_order from public.purchase_orders where id = v_order_id and organization_id = p_org for update;
    if v_order.id is null then
      raise exception 'PURCHASING_PO_NOT_FOUND: purchase order % not found', v_order_id;
    end if;
    if v_order.vendor_id <> v_vendor then
      raise exception 'PURCHASING_VENDOR_MISMATCH: the purchase order belongs to another vendor';
    end if;
    if v_order.status not in ('sent', 'partially_received') then
      raise exception 'PURCHASING_PO_NOT_RECEIVABLE: the purchase order is %', v_order.status;
    end if;
  end if;
  if jsonb_typeof(p_receipt -> 'lines') is distinct from 'array' or jsonb_array_length(p_receipt -> 'lines') not between 1 and 200 then
    raise exception 'PURCHASING_EMPTY_DOCUMENT: give between 1 and 200 lines';
  end if;
  insert into public.goods_receipts (id, organization_id, number, vendor_id, purchase_order_id, location_id, received_at,
    vendor_reference, notes, currency, total_value_minor, created_by, updated_by)
  values (v_id, p_org, app.purchasing_next_number(p_org, 'goods_receipt', 'GRN', v_received_at), v_vendor, v_order_id,
    v_location, v_received_at, app.purchasing_check_text(p_receipt ->> 'vendorReference', 'vendorReference', 64),
    app.purchasing_check_text(p_receipt ->> 'notes', 'notes', 2000), v_currency, 0, v_actor, v_actor);
  for v_line in select value from jsonb_array_elements(p_receipt -> 'lines') loop
    perform app.purchasing_stock_item(p_org, (v_line ->> 'productId')::uuid, (v_line ->> 'variantId')::uuid);
    v_qty := app.purchasing_int(v_line ->> 'quantityScaled', 'quantityScaled', 1, 1000000000000);
    v_cost := app.purchasing_int(v_line ->> 'unitCostMinor', 'unitCostMinor', 0, 9007199254740991);
    v_batch := case when jsonb_typeof(v_line -> 'batch') = 'object' then v_line -> 'batch' else null end;
    if nullif(v_line ->> 'purchaseOrderLineId', '') is not null then
      if v_order_id is null then
        raise exception 'PURCHASING_PO_NOT_FOUND: receipt lines reference an order';
      end if;
      select * into v_po_line from public.purchase_order_lines
      where id = (v_line ->> 'purchaseOrderLineId')::uuid and purchase_order_id = v_order_id for update;
      if v_po_line.id is null or v_po_line.variant_id <> (v_line ->> 'variantId')::uuid then
        raise exception 'PURCHASING_LINE_NOT_FOUND: order line % not found', v_line ->> 'purchaseOrderLineId';
      end if;
      if v_po_line.received_scaled + v_qty > v_po_line.quantity_scaled then
        raise exception 'PURCHASING_OVER_RECEIPT: order line % has % open, % received',
          v_po_line.line_no, v_po_line.quantity_scaled - v_po_line.received_scaled, v_qty;
      end if;
      update public.purchase_order_lines set received_scaled = received_scaled + v_qty, updated_by = coalesce(v_actor, updated_by)
      where id = v_po_line.id;
    end if;
    insert into public.goods_receipt_lines (id, receipt_id, organization_id, line_no, purchase_order_line_id, product_id, variant_id,
      description, hsn_sac, unit, quantity_scaled, unit_cost_minor, currency, value_minor, batch_number, expiry_date,
      manufactured_date, created_by, updated_by)
    values ((v_line ->> 'id')::uuid, v_id, p_org, (v_line ->> 'lineNo')::integer, nullif(v_line ->> 'purchaseOrderLineId', '')::uuid,
      (v_line ->> 'productId')::uuid, (v_line ->> 'variantId')::uuid,
      app.purchasing_check_text(v_line ->> 'description', 'description', 500, true), nullif(v_line ->> 'hsnSac', ''),
      v_line ->> 'unit', v_qty, v_cost, v_currency, app.purchasing_value(v_cost, v_qty),
      app.purchasing_check_text(v_batch ->> 'batchNumber', 'batchNumber', 64), nullif(v_batch ->> 'expiryDate', '')::date,
      nullif(v_batch ->> 'manufacturedDate', '')::date, v_actor, v_actor);
    v_total := v_total + app.purchasing_value(v_cost, v_qty);
    v_stock := v_stock || jsonb_strip_nulls(jsonb_build_object(
      'variantId', v_line ->> 'variantId', 'quantityScaled', v_qty::text, 'unitCostMinor', v_cost::text,
      'currency', v_currency, 'batch', v_batch));
  end loop;
  update public.goods_receipts set total_value_minor = v_total where id = v_id;
  if v_order_id is not null then
    select count(*) into v_open from public.purchase_order_lines
    where purchase_order_id = v_order_id and received_scaled < quantity_scaled;
    update public.purchase_orders set status = case when v_open = 0 then 'received' else 'partially_received' end,
      updated_by = coalesce(v_actor, updated_by)
    where id = v_order_id;
  end if;
  -- ADR-0064: stock in, atomically with the receipt, idempotent per receipt id
  perform public.inventory_receive(p_org, v_location, 'goods_receipt', v_id, v_stock, v_received_at);
  perform app.append_event('GoodsReceived', 1, p_org, v_actor, jsonb_build_object(
    'organizationId', p_org, 'receiptId', v_id, 'purchaseOrderId', v_order_id, 'locationId', v_location,
    'lines', (select jsonb_agg(jsonb_build_object('productId', l.product_id, 'variantId', l.variant_id,
        'quantity', app.purchasing_quantity(l.quantity_scaled, l.unit),
        'unitCost', app.purchasing_money(l.unit_cost_minor, l.currency)) order by l.line_no)
      from public.goods_receipt_lines l where l.receipt_id = v_id),
    'receivedAt', app.purchasing_iso(v_received_at)), p_correlation_id);
  v_result := jsonb_build_object('receipt', app.purchasing_receipt_doc(v_id),
    'order', case when v_order_id is null then null else app.purchasing_order_doc(v_order_id) end);
  if p_idempotency_key is not null then
    perform app.idempotency_store(p_org::text, 'purchasing.receive_goods', p_idempotency_key, v_result);
  end if;
  return v_result;
end $$;

-- -----------------------------------------------------------------------------
-- Vendor bills: save a draft, or record (numbered BILL) a new bill or a stored draft. Stock lines
-- bill goods receipt lines of the same vendor, never above what is unbilled; a vendor invoice is
-- recorded once; totals must add up (no round-off). Recording appends VendorBillRecorded.
-- p_bill: {id, vendorId, vendorInvoiceNumber, purchaseOrderId, billDate, dueAt, supplierStateCode,
--   placeOfSupplyStateCode, chargesGst, reverseCharge, currency, subtotalMinor, taxTotalMinor,
--   totalMinor, payableMinor, taxBreakup, notes, attachmentFileId, lines:[{id, lineNo, kind,
--   goodsReceiptLineId, productId, variantId, expenseCategoryKey, description, hsnSac, unit,
--   quantityScaled, unitCostMinor, taxRateBasisPoints, cessBasisPoints, supplyType, taxableMinor, taxMinor}]}
-- -----------------------------------------------------------------------------
create or replace function public.purchasing_record_bill(
  p_org uuid,
  p_bill jsonb,
  p_as_draft boolean default false,
  p_expected_version integer default null,
  p_idempotency_key text default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_stored jsonb;
  v_id uuid := (p_bill ->> 'id')::uuid;
  v_existing public.vendor_bills;
  v_vendor uuid := (p_bill ->> 'vendorId')::uuid;
  v_order uuid := nullif(p_bill ->> 'purchaseOrderId', '')::uuid;
  v_rc boolean := coalesce((p_bill ->> 'reverseCharge')::boolean, false);
  v_currency text := coalesce(p_bill ->> 'currency', 'INR');
  v_bill_date timestamptz := (p_bill ->> 'billDate')::timestamptz;
  v_invoice text := app.purchasing_check_text(p_bill ->> 'vendorInvoiceNumber', 'vendorInvoiceNumber', 64);
  v_status text := case when coalesce(p_as_draft, false) then 'draft' else 'recorded' end;
  v_number text;
  v_line jsonb;
  v_kind text;
  v_qty bigint;
  v_cost bigint;
  v_taxable bigint;
  v_tax bigint;
  v_sub bigint := 0;
  v_tax_total bigint := 0;
  v_receipt_line public.goods_receipt_lines;
  v_receipt_vendor uuid;
begin
  v_actor := app.purchasing_require(p_org, array['purchase.manage']);
  if v_id is null or v_bill_date is null then
    raise exception 'VALIDATION_FAILED: id and billDate are required';
  end if;
  if v_status = 'recorded' and p_idempotency_key is not null then
    perform pg_advisory_xact_lock(hashtextextended('purchasing.bill:' || p_org || ':' || p_idempotency_key, 0));
    v_stored := app.idempotency_lookup(p_org::text, 'purchasing.record_bill', p_idempotency_key);
    if v_stored is not null then
      return v_stored;
    end if;
  end if;
  select * into v_existing from public.vendor_bills where id = v_id and organization_id = p_org for update;
  if v_existing.id is not null then
    if v_existing.status <> 'draft' then
      raise exception 'PURCHASING_BILL_NOT_EDITABLE: the bill is %', v_existing.status;
    end if;
    if p_expected_version is distinct from v_existing.version then
      raise exception 'CONFLICT: vendor bill changed (version % <> %)', v_existing.version, p_expected_version;
    end if;
  end if;
  perform app.purchasing_active_vendor(p_org, v_vendor);
  if v_order is not null and not exists (select 1 from public.purchase_orders o
      where o.id = v_order and o.organization_id = p_org and o.vendor_id = v_vendor) then
    raise exception 'PURCHASING_VENDOR_MISMATCH: purchase order % is not this vendor''s', v_order;
  end if;
  perform app.purchasing_check_file(p_org, nullif(p_bill ->> 'attachmentFileId', '')::uuid);
  if jsonb_typeof(p_bill -> 'lines') is distinct from 'array' or jsonb_array_length(p_bill -> 'lines') not between 1 and 200 then
    raise exception 'PURCHASING_EMPTY_DOCUMENT: give between 1 and 200 lines';
  end if;
  if (select count(*) from jsonb_array_elements(p_bill -> 'lines') l where l ->> 'goodsReceiptLineId' is not null)
     <> (select count(distinct l ->> 'goodsReceiptLineId') from jsonb_array_elements(p_bill -> 'lines') l
         where l ->> 'goodsReceiptLineId' is not null) then
    raise exception 'VALIDATION_FAILED: a goods receipt line is billed twice on one bill';
  end if;
  for v_line in select value from jsonb_array_elements(p_bill -> 'lines') loop
    v_kind := v_line ->> 'kind';
    v_taxable := app.purchasing_int(v_line ->> 'taxableMinor', 'taxableMinor', 0, 9007199254740991);
    v_tax := app.purchasing_int(v_line ->> 'taxMinor', 'taxMinor', 0, 9007199254740991);
    if (v_line ->> 'quantityScaled' is null) <> (v_line ->> 'unitCostMinor' is null) then
      raise exception 'VALIDATION_FAILED: quantity and unit cost go together (line %)', v_line ->> 'lineNo';
    end if;
    if v_line ->> 'quantityScaled' is not null then
      v_qty := app.purchasing_int(v_line ->> 'quantityScaled', 'quantityScaled', 1, 1000000000000);
      v_cost := app.purchasing_int(v_line ->> 'unitCostMinor', 'unitCostMinor', 0, 9007199254740991);
      if v_taxable <> app.purchasing_value(v_cost, v_qty) then
        raise exception 'PURCHASING_TOTALS_MISMATCH: line % is not unit cost x quantity', v_line ->> 'lineNo';
      end if;
    end if;
    if v_kind = 'inventory' then
      select * into v_receipt_line from public.goods_receipt_lines
      where id = nullif(v_line ->> 'goodsReceiptLineId', '')::uuid and organization_id = p_org for update;
      if v_receipt_line.id is null or v_receipt_line.variant_id is distinct from nullif(v_line ->> 'variantId', '')::uuid
         or v_line ->> 'quantityScaled' is null then
        raise exception 'PURCHASING_LINE_NOT_FOUND: goods receipt line % not found', v_line ->> 'goodsReceiptLineId';
      end if;
      select vendor_id into v_receipt_vendor from public.goods_receipts where id = v_receipt_line.receipt_id;
      if v_receipt_vendor <> v_vendor then
        raise exception 'PURCHASING_VENDOR_MISMATCH: goods receipt of another vendor';
      end if;
      if v_status = 'recorded' and v_receipt_line.billed_scaled + v_qty > v_receipt_line.quantity_scaled then
        raise exception 'PURCHASING_OVER_BILLED: receipt line has % unbilled, % billed',
          v_receipt_line.quantity_scaled - v_receipt_line.billed_scaled, v_qty;
      end if;
    elsif v_kind = 'expense' then
      if not exists (select 1 from public.expense_categories c where c.organization_id = p_org
                     and c.key = v_line ->> 'expenseCategoryKey' and c.is_active) then
        raise exception 'PURCHASING_CATEGORY_NOT_FOUND: category % not found', v_line ->> 'expenseCategoryKey';
      end if;
    elsif v_kind is distinct from 'asset' then
      raise exception 'VALIDATION_FAILED: line kind is inventory, expense or asset';
    end if;
    if v_kind <> 'inventory' and nullif(v_line ->> 'variantId', '') is not null and not exists (
        select 1 from public.product_variants pv where pv.id = (v_line ->> 'variantId')::uuid and pv.organization_id = p_org
        and pv.product_id = nullif(v_line ->> 'productId', '')::uuid) then
      raise exception 'PURCHASING_PRODUCT_NOT_FOUND: variant % not found', v_line ->> 'variantId';
    end if;
    v_sub := v_sub + v_taxable;
    v_tax_total := v_tax_total + v_tax;
  end loop;
  if v_sub <> app.purchasing_int(p_bill ->> 'subtotalMinor', 'subtotalMinor', 0, 9007199254740991)
     or v_tax_total <> app.purchasing_int(p_bill ->> 'taxTotalMinor', 'taxTotalMinor', 0, 9007199254740991)
     or v_sub + v_tax_total <> app.purchasing_int(p_bill ->> 'totalMinor', 'totalMinor', 0, 9007199254740991)
     or (case when v_rc then v_sub else v_sub + v_tax_total end)
        <> app.purchasing_int(p_bill ->> 'payableMinor', 'payableMinor', 0, 9007199254740991) then
    raise exception 'PURCHASING_TOTALS_MISMATCH: the lines do not add up to the totals';
  end if;
  perform app.purchasing_check_breakup(coalesce(p_bill -> 'taxBreakup', '[]'::jsonb), v_tax_total);
  if v_status = 'recorded' then
    if v_invoice is not null and exists (select 1 from public.vendor_bills b where b.organization_id = p_org
        and b.vendor_id = v_vendor and lower(b.vendor_invoice_number) = lower(v_invoice)
        and b.status in ('recorded', 'partially_paid', 'paid') and b.id <> v_id) then
      raise exception 'PURCHASING_DUPLICATE_VENDOR_INVOICE: invoice % of this vendor is already recorded', v_invoice;
    end if;
    v_number := app.purchasing_next_number(p_org, 'vendor_bill', 'BILL', v_bill_date);
  end if;
  if v_existing.id is null then
    insert into public.vendor_bills (id, organization_id, number, vendor_id, vendor_invoice_number, purchase_order_id, bill_date,
      due_at, supplier_state_code, place_of_supply_state_code, charges_gst, reverse_charge, currency, subtotal_minor,
      tax_total_minor, total_minor, payable_minor, tax_breakup, status, notes, attachment_file_id, recorded_at, created_by, updated_by)
    values (v_id, p_org, v_number, v_vendor, v_invoice, v_order, v_bill_date, nullif(p_bill ->> 'dueAt', '')::timestamptz,
      nullif(p_bill ->> 'supplierStateCode', ''), nullif(p_bill ->> 'placeOfSupplyStateCode', ''),
      coalesce((p_bill ->> 'chargesGst')::boolean, false), v_rc, v_currency, v_sub, v_tax_total, v_sub + v_tax_total,
      case when v_rc then v_sub else v_sub + v_tax_total end, coalesce(p_bill -> 'taxBreakup', '[]'::jsonb), v_status,
      app.purchasing_check_text(p_bill ->> 'notes', 'notes', 2000), nullif(p_bill ->> 'attachmentFileId', '')::uuid,
      case when v_status = 'recorded' then now() end, v_actor, v_actor);
  else
    delete from public.vendor_bill_lines where bill_id = v_id;
    update public.vendor_bills set number = v_number, vendor_id = v_vendor, vendor_invoice_number = v_invoice,
      purchase_order_id = v_order, bill_date = v_bill_date, due_at = nullif(p_bill ->> 'dueAt', '')::timestamptz,
      supplier_state_code = nullif(p_bill ->> 'supplierStateCode', ''),
      place_of_supply_state_code = nullif(p_bill ->> 'placeOfSupplyStateCode', ''),
      charges_gst = coalesce((p_bill ->> 'chargesGst')::boolean, false), reverse_charge = v_rc, currency = v_currency,
      subtotal_minor = v_sub, tax_total_minor = v_tax_total, total_minor = v_sub + v_tax_total,
      payable_minor = case when v_rc then v_sub else v_sub + v_tax_total end,
      tax_breakup = coalesce(p_bill -> 'taxBreakup', '[]'::jsonb), status = v_status,
      notes = app.purchasing_check_text(p_bill ->> 'notes', 'notes', 2000),
      attachment_file_id = nullif(p_bill ->> 'attachmentFileId', '')::uuid,
      recorded_at = case when v_status = 'recorded' then now() end, updated_by = coalesce(v_actor, updated_by)
    where id = v_id;
  end if;
  insert into public.vendor_bill_lines (id, bill_id, organization_id, line_no, kind, goods_receipt_line_id, product_id, variant_id,
    expense_category_key, description, hsn_sac, unit, quantity_scaled, unit_cost_minor, currency, tax_rate_bp, cess_bp,
    supply_type, taxable_minor, tax_minor, debited_scaled, created_by, updated_by)
  select (l ->> 'id')::uuid, v_id, p_org, (l ->> 'lineNo')::integer, l ->> 'kind', nullif(l ->> 'goodsReceiptLineId', '')::uuid,
    nullif(l ->> 'productId', '')::uuid, nullif(l ->> 'variantId', '')::uuid, nullif(l ->> 'expenseCategoryKey', ''),
    app.purchasing_check_text(l ->> 'description', 'description', 500, true), nullif(l ->> 'hsnSac', ''), nullif(l ->> 'unit', ''),
    (l ->> 'quantityScaled')::bigint, (l ->> 'unitCostMinor')::bigint, v_currency, (l ->> 'taxRateBasisPoints')::integer,
    coalesce((l ->> 'cessBasisPoints')::integer, 0), coalesce(l ->> 'supplyType', 'taxable'), (l ->> 'taxableMinor')::bigint,
    (l ->> 'taxMinor')::bigint, case when l ->> 'quantityScaled' is null then null else 0 end, v_actor, v_actor
  from jsonb_array_elements(p_bill -> 'lines') l;
  if v_status = 'recorded' then
    update public.goods_receipt_lines g set billed_scaled = g.billed_scaled + b.quantity_scaled,
      updated_by = coalesce(v_actor, g.updated_by)
    from public.vendor_bill_lines b
    where b.bill_id = v_id and b.kind = 'inventory' and g.id = b.goods_receipt_line_id;
    perform app.append_event('VendorBillRecorded', 1, p_org, v_actor, app.purchasing_bill_recorded_payload(v_id), p_correlation_id);
  end if;
  v_stored := app.purchasing_bill_doc(v_id);
  if v_status = 'recorded' and p_idempotency_key is not null then
    perform app.idempotency_store(p_org::text, 'purchasing.record_bill', p_idempotency_key, v_stored);
  end if;
  return v_stored;
end $$;

-- Voids a draft or an untouched recorded bill; a recorded one releases its receipt quantities and
-- appends VendorBillVoided (accounting and the GST ledger reverse what the bill posted).
create or replace function public.purchasing_void_bill(
  p_org uuid,
  p_bill_id uuid,
  p_reason text,
  p_expected_version integer,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_bill public.vendor_bills;
  v_reason text := app.purchasing_check_text(p_reason, 'reason', 500, true);
begin
  v_actor := app.purchasing_require(p_org, array['purchase.manage']);
  select * into v_bill from public.vendor_bills where id = p_bill_id and organization_id = p_org for update;
  if v_bill.id is null then
    raise exception 'PURCHASING_BILL_NOT_FOUND: bill % not found', p_bill_id;
  end if;
  if v_bill.version is distinct from p_expected_version then
    raise exception 'CONFLICT: vendor bill changed (version % <> %)', v_bill.version, p_expected_version;
  end if;
  if v_bill.paid_minor > 0 or v_bill.debited_minor > 0 then
    raise exception 'PURCHASING_BILL_NOT_VOIDABLE: the bill has payments or debit notes';
  end if;
  if v_bill.status not in ('draft', 'recorded') then
    raise exception 'INVALID_STATE_TRANSITION: % -> void', v_bill.status;
  end if;
  if v_bill.status = 'recorded' then
    update public.goods_receipt_lines g set billed_scaled = g.billed_scaled - b.quantity_scaled,
      updated_by = coalesce(v_actor, g.updated_by)
    from public.vendor_bill_lines b
    where b.bill_id = p_bill_id and b.kind = 'inventory' and g.id = b.goods_receipt_line_id;
  end if;
  update public.vendor_bills set status = 'void', voided_at = now(), void_reason = v_reason,
    updated_by = coalesce(v_actor, updated_by)
  where id = p_bill_id;
  if v_bill.status = 'recorded' then
    perform app.append_event('VendorBillVoided', 1, p_org, v_actor, jsonb_build_object(
      'organizationId', p_org, 'billId', p_bill_id, 'billNumber', v_bill.number, 'vendorId', v_bill.vendor_id,
      'reason', v_reason, 'voidedAt', app.purchasing_iso(now()),
      'total', app.purchasing_money(v_bill.total_minor, v_bill.currency)), p_correlation_id);
  end if;
  return app.purchasing_bill_doc(p_bill_id);
end $$;

-- -----------------------------------------------------------------------------
-- Vendor payments: one row per bill (sharing group_id), bills locked in id order, never above what
-- a bill still owes (overpayment refused), one VendorBillPaid per row. Idempotent by key.
-- p_payment: {groupId, vendorId, method, bankAccountId, reference, paidAt, notes, currency,
--   allocations:[{id, billId, amountMinor}]}
-- -----------------------------------------------------------------------------
create or replace function public.purchasing_record_payment(
  p_org uuid,
  p_payment jsonb,
  p_idempotency_key text default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_stored jsonb;
  v_vendor uuid := (p_payment ->> 'vendorId')::uuid;
  v_group uuid := (p_payment ->> 'groupId')::uuid;
  v_paid_at timestamptz := coalesce((p_payment ->> 'paidAt')::timestamptz, now());
  v_method text := p_payment ->> 'method';
  v_bank uuid;
  v_alloc jsonb;
  v_bill public.vendor_bills;
  v_amount bigint;
  v_outstanding bigint;
  v_payment public.vendor_payments;
  v_payments jsonb := '[]';
  v_bills jsonb := '[]';
begin
  v_actor := app.purchasing_require(p_org, array['purchase.manage']);
  if p_idempotency_key is not null then
    perform pg_advisory_xact_lock(hashtextextended('purchasing.payment:' || p_org || ':' || p_idempotency_key, 0));
    v_stored := app.idempotency_lookup(p_org::text, 'purchasing.record_payment', p_idempotency_key);
    if v_stored is not null then
      return v_stored;
    end if;
  end if;
  if not exists (select 1 from public.vendors where id = v_vendor and organization_id = p_org) then
    raise exception 'PURCHASING_VENDOR_NOT_FOUND: vendor % not found', v_vendor;
  end if;
  if v_group is null or v_method is null
     or v_method not in ('cash', 'upi', 'card', 'netbanking', 'bank_transfer', 'cheque', 'other') then
    raise exception 'VALIDATION_FAILED: groupId and a known method are required';
  end if;
  v_bank := app.purchasing_check_account(p_org, nullif(p_payment ->> 'bankAccountId', '')::uuid, false);
  if jsonb_typeof(p_payment -> 'allocations') is distinct from 'array'
     or jsonb_array_length(p_payment -> 'allocations') not between 1 and 50 then
    raise exception 'PURCHASING_EMPTY_DOCUMENT: give between 1 and 50 allocations';
  end if;
  if (select count(distinct a ->> 'billId') from jsonb_array_elements(p_payment -> 'allocations') a)
     <> jsonb_array_length(p_payment -> 'allocations') then
    raise exception 'VALIDATION_FAILED: a bill appears twice in one payment';
  end if;
  for v_alloc in select a from jsonb_array_elements(p_payment -> 'allocations') a order by a ->> 'billId' loop
    select * into v_bill from public.vendor_bills where id = (v_alloc ->> 'billId')::uuid and organization_id = p_org for update;
    if v_bill.id is null then
      raise exception 'PURCHASING_BILL_NOT_FOUND: bill % not found', v_alloc ->> 'billId';
    end if;
    if v_bill.vendor_id <> v_vendor then
      raise exception 'PURCHASING_VENDOR_MISMATCH: bill % belongs to another vendor', v_bill.id;
    end if;
    v_outstanding := v_bill.payable_minor - v_bill.paid_minor - v_bill.debited_minor;
    if v_bill.status not in ('recorded', 'partially_paid') or v_outstanding <= 0 then
      raise exception 'PURCHASING_BILL_NOT_PAYABLE: bill % is %', v_bill.id, v_bill.status;
    end if;
    v_amount := app.purchasing_int(v_alloc ->> 'amountMinor', 'amountMinor', 1, 9007199254740991);
    if v_amount > v_outstanding then
      raise exception 'PURCHASING_OVERPAYMENT: bill % has % outstanding, % paid', v_bill.id, v_outstanding, v_amount;
    end if;
    update public.vendor_bills set paid_minor = paid_minor + v_amount,
      status = case when v_amount = v_outstanding then 'paid' else 'partially_paid' end,
      updated_by = coalesce(v_actor, updated_by)
    where id = v_bill.id;
    insert into public.vendor_payments (id, organization_id, group_id, vendor_id, bill_id, amount_minor, currency, method,
      bank_account_id, reference, paid_at, notes, created_by, updated_by)
    values ((v_alloc ->> 'id')::uuid, p_org, v_group, v_vendor, v_bill.id, v_amount, v_bill.currency, v_method, v_bank,
      app.purchasing_check_text(p_payment ->> 'reference', 'reference', 64), v_paid_at,
      app.purchasing_check_text(p_payment ->> 'notes', 'notes', 2000), v_actor, v_actor)
    returning * into v_payment;
    perform app.append_event('VendorBillPaid', 1, p_org, v_actor, jsonb_build_object(
      'organizationId', p_org, 'billId', v_bill.id, 'vendorId', v_vendor, 'paymentId', v_payment.id,
      'amount', app.purchasing_money(v_amount, v_bill.currency), 'bankAccountId', v_bank,
      'paidAt', app.purchasing_iso(v_paid_at)), p_correlation_id);
    v_payments := v_payments || to_jsonb(v_payment);
    v_bills := v_bills || app.purchasing_bill_doc(v_bill.id);
  end loop;
  v_stored := jsonb_build_object('payments', v_payments, 'bills', v_bills);
  if p_idempotency_key is not null then
    perform app.idempotency_store(p_org::text, 'purchasing.record_payment', p_idempotency_key, v_stored);
  end if;
  return v_stored;
end $$;

-- -----------------------------------------------------------------------------
-- Debit notes (numbered DN) against a recorded bill: per line quantity and value caps, never above
-- the outstanding amount (a settled bill becomes paid). Returned goods leave stock from their
-- receipt's location through inventory_adjust in the same transaction (one call per location,
-- one line per tracked variant; the member needs inventory.adjust, checked inside). Appends
-- DebitNoteIssued. Idempotent by key.
-- p_note: {id, billId, issuedAt, reason, notes, currency, subtotalMinor, taxTotalMinor, totalMinor,
--   appliedMinor, taxBreakup, lines:[{id, lineNo, billLineId, quantityScaled, returnedScaled,
--   taxableMinor, taxMinor}]}
-- -----------------------------------------------------------------------------
create or replace function public.purchasing_issue_debit_note(
  p_org uuid,
  p_note jsonb,
  p_idempotency_key text default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_stored jsonb;
  v_id uuid := (p_note ->> 'id')::uuid;
  v_bill public.vendor_bills;
  v_issued_at timestamptz := coalesce((p_note ->> 'issuedAt')::timestamptz, now());
  v_reason text := p_note ->> 'reason';
  v_line jsonb;
  v_bill_line public.vendor_bill_lines;
  v_receipt_line public.goods_receipt_lines;
  v_location uuid;
  v_qty bigint;
  v_returned bigint;
  v_taxable bigint;
  v_tax bigint;
  v_sub bigint := 0;
  v_tax_total bigint := 0;
  v_applied bigint;
  v_outstanding bigint;
  v_number text;
  v_adjust jsonb;
begin
  v_actor := app.purchasing_require(p_org, array['purchase.manage']);
  if v_id is null then
    raise exception 'VALIDATION_FAILED: id is required';
  end if;
  if p_idempotency_key is not null then
    perform pg_advisory_xact_lock(hashtextextended('purchasing.dn:' || p_org || ':' || p_idempotency_key, 0));
    v_stored := app.idempotency_lookup(p_org::text, 'purchasing.issue_debit_note', p_idempotency_key);
    if v_stored is not null then
      return v_stored;
    end if;
  end if;
  if v_reason is null or v_reason not in ('return', 'price_difference', 'discount', 'shortage', 'damaged', 'other') then
    raise exception 'VALIDATION_FAILED: unknown debit note reason';
  end if;
  select * into v_bill from public.vendor_bills where id = (p_note ->> 'billId')::uuid and organization_id = p_org for update;
  if v_bill.id is null then
    raise exception 'PURCHASING_BILL_NOT_FOUND: bill % not found', p_note ->> 'billId';
  end if;
  if v_bill.status not in ('recorded', 'partially_paid', 'paid') then
    raise exception 'PURCHASING_BILL_NOT_PAYABLE: the bill is %', v_bill.status;
  end if;
  if v_issued_at < v_bill.bill_date then
    raise exception 'VALIDATION_FAILED: a debit note cannot predate its bill';
  end if;
  if jsonb_typeof(p_note -> 'lines') is distinct from 'array' or jsonb_array_length(p_note -> 'lines') not between 1 and 200 then
    raise exception 'PURCHASING_EMPTY_DOCUMENT: give between 1 and 200 lines';
  end if;
  if (select count(distinct l ->> 'billLineId') from jsonb_array_elements(p_note -> 'lines') l)
     <> jsonb_array_length(p_note -> 'lines') then
    raise exception 'VALIDATION_FAILED: a bill line appears twice in one debit note';
  end if;
  -- first pass: caps per line (the rows stay locked for the second pass)
  for v_line in select value from jsonb_array_elements(p_note -> 'lines') loop
    select * into v_bill_line from public.vendor_bill_lines
    where id = (v_line ->> 'billLineId')::uuid and bill_id = v_bill.id for update;
    if v_bill_line.id is null then
      raise exception 'PURCHASING_LINE_NOT_FOUND: bill line % not found', v_line ->> 'billLineId';
    end if;
    v_taxable := app.purchasing_int(v_line ->> 'taxableMinor', 'taxableMinor', 0, 9007199254740991);
    v_tax := app.purchasing_int(v_line ->> 'taxMinor', 'taxMinor', 0, 9007199254740991);
    v_qty := case when v_line ->> 'quantityScaled' is null then null
      else app.purchasing_int(v_line ->> 'quantityScaled', 'quantityScaled', 1, 1000000000000) end;
    v_returned := case when v_line ->> 'returnedScaled' is null then null
      else app.purchasing_int(v_line ->> 'returnedScaled', 'returnedScaled', 1, 1000000000000) end;
    if v_qty is not null and (v_bill_line.quantity_scaled is null
        or coalesce(v_bill_line.debited_scaled, 0) + v_qty > v_bill_line.quantity_scaled) then
      raise exception 'PURCHASING_DEBIT_QUANTITY_EXCEEDED: bill line % has % left', v_bill_line.line_no,
        coalesce(v_bill_line.quantity_scaled - v_bill_line.debited_scaled, 0);
    end if;
    if v_bill_line.debited_taxable_minor + v_taxable > v_bill_line.taxable_minor then
      raise exception 'PURCHASING_DEBIT_AMOUNT_EXCEEDED: bill line % has % left', v_bill_line.line_no,
        v_bill_line.taxable_minor - v_bill_line.debited_taxable_minor;
    end if;
    if v_returned is not null then
      if v_bill_line.kind <> 'inventory' or v_qty is null or v_returned <> v_qty then
        raise exception 'PURCHASING_RETURN_NOT_STOCK: only stock lines are returned, by quantity';
      end if;
      select * into v_receipt_line from public.goods_receipt_lines where id = v_bill_line.goods_receipt_line_id for update;
      if v_receipt_line.returned_scaled + v_returned > v_receipt_line.quantity_scaled then
        raise exception 'PURCHASING_DEBIT_QUANTITY_EXCEEDED: more returned than received';
      end if;
      select location_id into v_location from public.goods_receipts where id = v_receipt_line.receipt_id;
      if auth.uid() is not null and not app.has_branch_access(p_org, v_location) then
        raise exception 'FORBIDDEN: no access to location %', v_location using errcode = '42501';
      end if;
    end if;
    v_sub := v_sub + v_taxable;
    v_tax_total := v_tax_total + v_tax;
  end loop;
  v_applied := case when v_bill.reverse_charge then v_sub else v_sub + v_tax_total end;
  if v_sub <> app.purchasing_int(p_note ->> 'subtotalMinor', 'subtotalMinor', 0, 9007199254740991)
     or v_tax_total <> app.purchasing_int(p_note ->> 'taxTotalMinor', 'taxTotalMinor', 0, 9007199254740991)
     or v_applied <> app.purchasing_int(p_note ->> 'appliedMinor', 'appliedMinor', 0, 9007199254740991) then
    raise exception 'PURCHASING_TOTALS_MISMATCH: the lines do not add up to the totals';
  end if;
  perform app.purchasing_check_breakup(coalesce(p_note -> 'taxBreakup', '[]'::jsonb), v_tax_total);
  v_outstanding := v_bill.payable_minor - v_bill.paid_minor - v_bill.debited_minor;
  if v_applied <= 0 or v_applied > v_outstanding then
    raise exception 'PURCHASING_DEBIT_EXCEEDS_OUTSTANDING: the bill has % outstanding, the note takes %', v_outstanding, v_applied;
  end if;
  v_number := app.purchasing_next_number(p_org, 'debit_note', 'DN', v_issued_at);
  insert into public.debit_notes (id, organization_id, number, bill_id, vendor_id, issued_at, reason, notes, reverse_charge,
    currency, subtotal_minor, tax_total_minor, total_minor, applied_minor, tax_breakup, created_by, updated_by)
  values (v_id, p_org, v_number, v_bill.id, v_bill.vendor_id, v_issued_at, v_reason,
    app.purchasing_check_text(p_note ->> 'notes', 'notes', 2000), v_bill.reverse_charge, v_bill.currency, v_sub, v_tax_total,
    v_sub + v_tax_total, v_applied, coalesce(p_note -> 'taxBreakup', '[]'::jsonb), v_actor, v_actor);
  -- second pass: book the debits and returns
  for v_line in select value from jsonb_array_elements(p_note -> 'lines') loop
    select * into v_bill_line from public.vendor_bill_lines where id = (v_line ->> 'billLineId')::uuid;
    v_qty := (v_line ->> 'quantityScaled')::bigint;
    v_returned := (v_line ->> 'returnedScaled')::bigint;
    v_location := null;
    if v_returned is not null then
      select r.location_id into v_location from public.goods_receipt_lines g join public.goods_receipts r on r.id = g.receipt_id
      where g.id = v_bill_line.goods_receipt_line_id;
      update public.goods_receipt_lines set returned_scaled = returned_scaled + v_returned,
        updated_by = coalesce(v_actor, updated_by)
      where id = v_bill_line.goods_receipt_line_id;
    end if;
    update public.vendor_bill_lines set
      debited_scaled = case when v_qty is null then debited_scaled else coalesce(debited_scaled, 0) + v_qty end,
      debited_taxable_minor = debited_taxable_minor + (v_line ->> 'taxableMinor')::bigint,
      debited_tax_minor = debited_tax_minor + (v_line ->> 'taxMinor')::bigint,
      updated_by = coalesce(v_actor, updated_by)
    where id = v_bill_line.id;
    insert into public.debit_note_lines (id, debit_note_id, organization_id, line_no, bill_line_id, kind, goods_receipt_line_id,
      product_id, variant_id, expense_category_key, description, unit, quantity_scaled, returned_scaled, location_id, tax_rate_bp,
      cess_bp, supply_type, currency, taxable_minor, tax_minor, created_by, updated_by)
    values ((v_line ->> 'id')::uuid, v_id, p_org, (v_line ->> 'lineNo')::integer, v_bill_line.id, v_bill_line.kind,
      v_bill_line.goods_receipt_line_id, v_bill_line.product_id, v_bill_line.variant_id, v_bill_line.expense_category_key,
      v_bill_line.description, v_bill_line.unit, v_qty, v_returned, v_location, v_bill_line.tax_rate_bp, v_bill_line.cess_bp,
      v_bill_line.supply_type, v_bill.currency, (v_line ->> 'taxableMinor')::bigint, (v_line ->> 'taxMinor')::bigint,
      v_actor, v_actor);
  end loop;
  update public.vendor_bills set debited_minor = debited_minor + v_applied,
    status = case when v_applied = v_outstanding then 'paid' else status end,
    updated_by = coalesce(v_actor, updated_by)
  where id = v_bill.id;
  -- stock out for returned goods, per receipt location, one line per tracked variant
  for v_location in select distinct location_id from public.debit_note_lines where debit_note_id = v_id and location_id is not null loop
    select jsonb_agg(jsonb_build_object('variantId', x.variant_id, 'deltaScaled', (-x.quantity)::text) order by x.variant_id)
    into v_adjust
    from (select l.variant_id, sum(l.returned_scaled) as quantity
          from public.debit_note_lines l
          join public.product_variants pv on pv.id = l.variant_id
          join public.products p on p.id = pv.product_id and p.organization_id = pv.organization_id
          where l.debit_note_id = v_id and l.location_id = v_location and pv.track_inventory and p.type = 'product'
          group by l.variant_id) x;
    if v_adjust is not null then
      perform public.inventory_adjust(p_org, v_location, v_adjust, 'Returned to vendor: ' || v_number,
        'debit_note:' || v_id || ':' || v_location, p_correlation_id);
    end if;
  end loop;
  perform app.append_event('DebitNoteIssued', 1, p_org, v_actor, app.purchasing_note_payload(v_id), p_correlation_id);
  v_stored := jsonb_build_object('note', app.purchasing_note_doc(v_id), 'bill', app.purchasing_bill_doc(v_bill.id));
  if p_idempotency_key is not null then
    perform app.idempotency_store(p_org::text, 'purchasing.issue_debit_note', p_idempotency_key, v_stored);
  end if;
  return v_stored;
end $$;

-- -----------------------------------------------------------------------------
-- Expenses (numbered EXP): category of the organization, optional vendor, branch, paying account
-- (accounting bank or ledger account) and receipt photo; totals must add up. Appends ExpenseRecorded.
-- p_expense: {id, categoryKey, description, vendorId, payeeName, branchId, at, currency,
--   taxRateBasisPoints, subtotalMinor, taxTotalMinor, totalMinor, taxBreakup, method,
--   paidFromAccountId, reference, receiptFileId}
-- -----------------------------------------------------------------------------
create or replace function app.purchasing_insert_expense(
  p_org uuid,
  p_expense jsonb,
  p_actor uuid,
  p_recurring_id uuid,
  p_occurrence_on date,
  p_at timestamptz,
  p_correlation_id text
) returns public.expenses
language plpgsql security definer set search_path = public as $$
declare
  v_expense public.expenses;
  v_vendor uuid := nullif(p_expense ->> 'vendorId', '')::uuid;
  v_branch uuid := nullif(p_expense ->> 'branchId', '')::uuid;
  v_sub bigint := app.purchasing_int(p_expense ->> 'subtotalMinor', 'subtotalMinor', 0, 9007199254740991);
  v_tax bigint := app.purchasing_int(p_expense ->> 'taxTotalMinor', 'taxTotalMinor', 0, 9007199254740991);
  v_method text := p_expense ->> 'method';
begin
  perform app.purchasing_seed_categories(p_org);
  if not exists (select 1 from public.expense_categories c where c.organization_id = p_org
                 and c.key = p_expense ->> 'categoryKey' and c.is_active) then
    raise exception 'PURCHASING_CATEGORY_NOT_FOUND: category % not found', p_expense ->> 'categoryKey';
  end if;
  if v_vendor is not null then
    if p_recurring_id is null then
      perform app.purchasing_active_vendor(p_org, v_vendor);
    elsif not exists (select 1 from public.vendors where id = v_vendor and organization_id = p_org) then
      raise exception 'PURCHASING_VENDOR_NOT_FOUND: vendor % not found', v_vendor;
    end if;
  end if;
  if v_branch is not null then
    perform app.purchasing_location(p_org, v_branch);
  end if;
  if v_method is null or v_method not in ('cash', 'upi', 'card', 'netbanking', 'bank_transfer', 'cheque', 'other') then
    raise exception 'VALIDATION_FAILED: unknown payment method';
  end if;
  if v_sub + v_tax <> app.purchasing_int(p_expense ->> 'totalMinor', 'totalMinor', 1, 9007199254740991) then
    raise exception 'PURCHASING_TOTALS_MISMATCH: amount and tax do not add up to the total';
  end if;
  perform app.purchasing_check_breakup(coalesce(p_expense -> 'taxBreakup', '[]'::jsonb), v_tax);
  insert into public.expenses (id, organization_id, number, category_key, description, vendor_id, payee_name, branch_id, at,
    currency, tax_rate_bp, subtotal_minor, tax_total_minor, total_minor, tax_breakup, method, paid_from_account_id,
    reference, receipt_file_id, recurring_expense_id, occurrence_on, created_by, updated_by)
  values ((p_expense ->> 'id')::uuid, p_org, app.purchasing_next_number(p_org, 'expense', 'EXP', p_at), p_expense ->> 'categoryKey',
    app.purchasing_check_text(p_expense ->> 'description', 'description', 500, true), v_vendor,
    app.purchasing_check_text(p_expense ->> 'payeeName', 'payeeName', 200), v_branch, p_at,
    coalesce(p_expense ->> 'currency', 'INR'), coalesce((p_expense ->> 'taxRateBasisPoints')::integer, 0), v_sub, v_tax,
    v_sub + v_tax, coalesce(p_expense -> 'taxBreakup', '[]'::jsonb), v_method,
    app.purchasing_check_account(p_org, nullif(p_expense ->> 'paidFromAccountId', '')::uuid, true),
    app.purchasing_check_text(p_expense ->> 'reference', 'reference', 64),
    app.purchasing_check_file(p_org, nullif(p_expense ->> 'receiptFileId', '')::uuid),
    p_recurring_id, p_occurrence_on, p_actor, p_actor)
  returning * into v_expense;
  perform app.append_event('ExpenseRecorded', 1, p_org, p_actor, app.purchasing_expense_payload(v_expense), p_correlation_id);
  return v_expense;
end $$;

create or replace function public.purchasing_record_expense(
  p_org uuid,
  p_expense jsonb,
  p_idempotency_key text default null,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_stored jsonb;
  v_expense public.expenses;
begin
  v_actor := app.purchasing_require(p_org, array['expense.manage']);
  if p_idempotency_key is not null then
    perform pg_advisory_xact_lock(hashtextextended('purchasing.expense:' || p_org || ':' || p_idempotency_key, 0));
    v_stored := app.idempotency_lookup(p_org::text, 'purchasing.record_expense', p_idempotency_key);
    if v_stored is not null then
      return v_stored;
    end if;
  end if;
  v_expense := app.purchasing_insert_expense(p_org, p_expense, v_actor, null, null,
    coalesce((p_expense ->> 'at')::timestamptz, now()), p_correlation_id);
  v_stored := to_jsonb(v_expense);
  if p_idempotency_key is not null then
    perform app.idempotency_store(p_org::text, 'purchasing.record_expense', p_idempotency_key, v_stored);
  end if;
  return v_stored;
end $$;

-- -----------------------------------------------------------------------------
-- Recurring expenses job (service role, daily through pg_cron and the jobs Edge Function)
-- -----------------------------------------------------------------------------
-- Active templates with an occurrence due on or before p_as_of (default: each organization's today).
create or replace function public.purchasing_due_recurring_expenses(p_as_of date default null, p_limit integer default 100) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.purchasing_require_service();
  return (select coalesce(jsonb_agg(to_jsonb(r) order by r.next_run_on, r.id), '[]'::jsonb) from (
    select r.* from public.recurring_expenses r join public.organizations o on o.id = r.organization_id
    where r.is_active and r.next_run_on is not null
      and r.next_run_on <= coalesce(p_as_of, (now() at time zone coalesce(o.timezone, 'Asia/Kolkata'))::date)
    order by r.next_run_on, r.id
    limit least(greatest(coalesce(p_limit, 100), 1), 500)) r);
end $$;

-- Records one occurrence (the scheduled one) as an expense dated at the start of that day in the
-- organization's time zone and advances the schedule; a repeated or out-of-turn run returns null.
create or replace function public.purchasing_run_recurring_expense(
  p_recurring_id uuid,
  p_occurrence_on date,
  p_expense_id uuid,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_template public.recurring_expenses;
  v_expense public.expenses;
  v_tz text;
begin
  perform app.purchasing_require_service();
  select * into v_template from public.recurring_expenses where id = p_recurring_id for update;
  if v_template.id is null then
    raise exception 'PURCHASING_RECURRING_NOT_FOUND: recurring expense % not found', p_recurring_id;
  end if;
  if not v_template.is_active or v_template.next_run_on is distinct from p_occurrence_on
     or exists (select 1 from public.expenses e where e.recurring_expense_id = p_recurring_id and e.occurrence_on = p_occurrence_on) then
    return 'null'::jsonb;
  end if;
  select timezone into v_tz from public.organizations where id = v_template.organization_id;
  v_expense := app.purchasing_insert_expense(v_template.organization_id, jsonb_build_object(
      'id', p_expense_id, 'categoryKey', v_template.category_key, 'description', v_template.description,
      'vendorId', v_template.vendor_id, 'branchId', v_template.branch_id, 'currency', v_template.currency,
      'taxRateBasisPoints', v_template.tax_rate_bp, 'subtotalMinor', v_template.subtotal_minor::text,
      'taxTotalMinor', v_template.tax_total_minor::text, 'totalMinor', v_template.total_minor::text,
      'taxBreakup', v_template.tax_breakup, 'method', v_template.method,
      'paidFromAccountId', v_template.paid_from_account_id),
    null, v_template.id, p_occurrence_on, (p_occurrence_on::timestamp at time zone coalesce(v_tz, 'Asia/Kolkata')),
    p_correlation_id);
  update public.recurring_expenses set occurrences_run = occurrences_run + 1, last_run_on = p_occurrence_on,
    next_run_on = app.purchasing_next_run(start_on, frequency, occurrences_run + 1, end_on)
  where id = p_recurring_id;
  return jsonb_build_object(
    'recurring', (select to_jsonb(r) from public.recurring_expenses r where r.id = p_recurring_id),
    'expense', to_jsonb(v_expense));
end $$;

-- -----------------------------------------------------------------------------
-- Payables reminders job (service role): open bills due within p_due_soon_days or overdue at
-- p_as_of, each bill and stage once (vendor_bill_reminders), one VendorBillDue each.
-- -----------------------------------------------------------------------------
create or replace function public.purchasing_remind_payables_due(
  p_as_of timestamptz default now(),
  p_due_soon_days integer default 3,
  p_limit integer default 200,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_row record;
  v_bill public.vendor_bills;
  v_result jsonb := '[]';
  v_days integer := least(greatest(coalesce(p_due_soon_days, 3), 1), 30);
  v_as_of timestamptz := coalesce(p_as_of, now());
begin
  perform app.purchasing_require_service();
  for v_row in
    select b.id, case when b.due_at < v_as_of then 'overdue' else 'due_soon' end as stage
    from public.vendor_bills b
    where b.status in ('recorded', 'partially_paid') and b.due_at is not null
      and b.payable_minor - b.paid_minor - b.debited_minor > 0
      and b.due_at < v_as_of + make_interval(days => v_days)
      and not exists (select 1 from public.vendor_bill_reminders r where r.bill_id = b.id
                      and r.stage = case when b.due_at < v_as_of then 'overdue' else 'due_soon' end)
    order by b.due_at, b.id
    limit least(greatest(coalesce(p_limit, 200), 1), 500)
    for update of b skip locked
  loop
    insert into public.vendor_bill_reminders (bill_id, organization_id, stage, reminded_at)
    select v_row.id, b.organization_id, v_row.stage, now() from public.vendor_bills b where b.id = v_row.id
    on conflict do nothing;
    if found then
      select * into v_bill from public.vendor_bills where id = v_row.id;
      perform app.append_event('VendorBillDue', 1, v_bill.organization_id, null, jsonb_build_object(
        'organizationId', v_bill.organization_id, 'billId', v_bill.id, 'billNumber', v_bill.number,
        'vendorId', v_bill.vendor_id, 'dueAt', app.purchasing_iso(v_bill.due_at),
        'outstanding', app.purchasing_money(v_bill.payable_minor - v_bill.paid_minor - v_bill.debited_minor, v_bill.currency),
        'overdue', v_row.stage = 'overdue'), p_correlation_id);
      v_result := v_result || jsonb_build_object('stage', v_row.stage, 'bill', app.purchasing_bill_doc(v_bill.id));
    end if;
  end loop;
  return v_result;
end $$;

-- -----------------------------------------------------------------------------
-- Reads that aggregate (security definer with the same permission rule as the RLS policies)
-- -----------------------------------------------------------------------------
-- Payables dashboard and aging (the TypeScript summarizePayables rules).
create or replace function public.purchasing_payables_summary(
  p_org uuid,
  p_as_of timestamptz default now(),
  p_due_soon_days integer default 7,
  p_top integer default 5
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_as_of timestamptz := coalesce(p_as_of, now());
  v_days integer := least(greatest(coalesce(p_due_soon_days, 7), 1), 90);
begin
  perform app.purchasing_require(p_org, array['purchase.manage', 'ledger.view']);
  return (
    with open as (
      select b.vendor_id, b.due_at, b.payable_minor - b.paid_minor - b.debited_minor as owed,
        case when b.due_at is null or b.due_at >= v_as_of then 'current'
             when floor(extract(epoch from (v_as_of - b.due_at)) / 86400) <= 30 then 'days_1_30'
             when floor(extract(epoch from (v_as_of - b.due_at)) / 86400) <= 60 then 'days_31_60'
             when floor(extract(epoch from (v_as_of - b.due_at)) / 86400) <= 90 then 'days_61_90'
             else 'days_over_90' end as bucket
      from public.vendor_bills b
      where b.organization_id = p_org and b.status in ('recorded', 'partially_paid') and b.currency = 'INR'
        and b.payable_minor - b.paid_minor - b.debited_minor > 0
    ), per_vendor as (
      select o.vendor_id, v.name, count(*) as bills, sum(o.owed) as owed,
        coalesce(sum(o.owed) filter (where o.bucket <> 'current'), 0) as late
      from open o join public.vendors v on v.id = o.vendor_id
      group by o.vendor_id, v.name
    )
    select jsonb_build_object(
      'asOf', app.purchasing_iso(v_as_of), 'currency', 'INR',
      'openBillCount', (select count(*) from open),
      'overdueBillCount', (select count(*) from open where bucket <> 'current'),
      'outstandingMinor', (select coalesce(sum(owed), 0) from open)::text,
      'overdueMinor', (select coalesce(sum(owed), 0) from open where bucket <> 'current')::text,
      'dueSoonMinor', (select coalesce(sum(owed), 0) from open where bucket = 'current' and due_at is not null
                       and due_at < v_as_of + make_interval(days => v_days))::text,
      'dueSoonDays', v_days,
      'aging', jsonb_build_object(
        'current', (select coalesce(sum(owed), 0) from open where bucket = 'current')::text,
        'days_1_30', (select coalesce(sum(owed), 0) from open where bucket = 'days_1_30')::text,
        'days_31_60', (select coalesce(sum(owed), 0) from open where bucket = 'days_31_60')::text,
        'days_61_90', (select coalesce(sum(owed), 0) from open where bucket = 'days_61_90')::text,
        'days_over_90', (select coalesce(sum(owed), 0) from open where bucket = 'days_over_90')::text),
      'vendors', coalesce((select jsonb_agg(jsonb_build_object('vendorId', x.vendor_id, 'vendorName', x.name,
          'billCount', x.bills, 'outstandingMinor', x.owed::text, 'overdueMinor', x.late::text)
          order by x.owed desc, x.name, x.vendor_id)
        from (select * from per_vendor order by owed desc, name, vendor_id
              limit least(greatest(coalesce(p_top, 5), 1), 20)) x), '[]'::jsonb))
  );
end $$;

-- Expense totals per category for [p_from, p_to), largest first.
create or replace function public.purchasing_expense_totals(p_org uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.purchasing_require(p_org, array['expense.manage', 'ledger.view']);
  if p_from is null or p_to is null or p_to <= p_from then
    raise exception 'VALIDATION_FAILED: the period must end after it starts';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('categoryKey', t.category_key, 'count', t.n,
      'amountMinor', t.amount::text, 'taxMinor', t.tax::text, 'totalMinor', t.total::text, 'currency', t.currency)
      order by t.total desc, t.category_key), '[]'::jsonb)
    from (select e.category_key, e.currency, count(*) as n, sum(e.subtotal_minor) as amount,
            sum(e.tax_total_minor) as tax, sum(e.total_minor) as total
          from public.expenses e
          where e.organization_id = p_org and e.at >= p_from and e.at < p_to
          group by e.category_key, e.currency) t);
end $$;

-- -----------------------------------------------------------------------------
-- Grants. Supabase's default privileges grant EXECUTE on new functions in public to anon and
-- authenticated directly, so every function is revoked by name: user-facing functions keep
-- authenticated (each checks the permission inside) and the service role; the jobs keep only the
-- service role. App helpers run only inside the functions, except the RLS predicates and the pure
-- schedule math the recurring guard evaluates as the writing member.
-- -----------------------------------------------------------------------------
revoke all on function
  public.purchasing_ensure_categories(uuid),
  public.purchasing_product_snapshots(uuid, uuid[]),
  public.purchasing_save_purchase_order(uuid, jsonb, integer, text, text),
  public.purchasing_receive_goods(uuid, jsonb, text, text),
  public.purchasing_record_bill(uuid, jsonb, boolean, integer, text, text),
  public.purchasing_void_bill(uuid, uuid, text, integer, text),
  public.purchasing_record_payment(uuid, jsonb, text, text),
  public.purchasing_issue_debit_note(uuid, jsonb, text, text),
  public.purchasing_record_expense(uuid, jsonb, text, text),
  public.purchasing_payables_summary(uuid, timestamptz, integer, integer),
  public.purchasing_expense_totals(uuid, timestamptz, timestamptz),
  public.purchasing_due_recurring_expenses(date, integer),
  public.purchasing_run_recurring_expense(uuid, date, uuid, text),
  public.purchasing_remind_payables_due(timestamptz, integer, integer, text)
from public, anon, authenticated;

grant execute on function
  public.purchasing_ensure_categories(uuid),
  public.purchasing_product_snapshots(uuid, uuid[]),
  public.purchasing_save_purchase_order(uuid, jsonb, integer, text, text),
  public.purchasing_receive_goods(uuid, jsonb, text, text),
  public.purchasing_record_bill(uuid, jsonb, boolean, integer, text, text),
  public.purchasing_void_bill(uuid, uuid, text, integer, text),
  public.purchasing_record_payment(uuid, jsonb, text, text),
  public.purchasing_issue_debit_note(uuid, jsonb, text, text),
  public.purchasing_record_expense(uuid, jsonb, text, text),
  public.purchasing_payables_summary(uuid, timestamptz, integer, integer),
  public.purchasing_expense_totals(uuid, timestamptz, timestamptz)
to authenticated, service_role;

grant execute on function
  public.purchasing_due_recurring_expenses(date, integer),
  public.purchasing_run_recurring_expense(uuid, date, uuid, text),
  public.purchasing_remind_payables_due(timestamptz, integer, integer, text)
to service_role;

revoke all on function
  app.purchasing_iso(timestamptz), app.purchasing_money(bigint, text), app.purchasing_quantity(bigint, text),
  app.purchasing_value(bigint, bigint), app.purchasing_int(text, text, bigint, bigint),
  app.purchasing_can_view(uuid), app.purchasing_can_view_expenses(uuid), app.purchasing_require(uuid, text[]),
  app.purchasing_require_service(), app.purchasing_next_number(uuid, text, text, timestamptz),
  app.purchasing_check_text(text, text, integer, boolean), app.purchasing_active_vendor(uuid, uuid),
  app.purchasing_location(uuid, uuid), app.purchasing_check_file(uuid, uuid), app.purchasing_check_account(uuid, uuid, boolean),
  app.purchasing_stock_item(uuid, uuid, uuid), app.purchasing_check_breakup(jsonb, bigint),
  app.purchasing_occurrence_on(date, text, integer), app.purchasing_next_run(date, text, integer, date),
  app.purchasing_seed_categories(uuid), app.purchasing_order_doc(uuid), app.purchasing_receipt_doc(uuid),
  app.purchasing_bill_doc(uuid), app.purchasing_note_doc(uuid), app.purchasing_bill_recorded_payload(uuid),
  app.purchasing_note_payload(uuid), app.purchasing_expense_payload(public.expenses),
  app.purchasing_recurring_guard(), app.purchasing_category_guard(),
  app.purchasing_insert_expense(uuid, jsonb, uuid, uuid, date, timestamptz, text)
from public, anon, authenticated;
-- Evaluated as the caller: by the RLS policies and by the recurring guard on direct writes.
grant execute on function app.purchasing_can_view(uuid), app.purchasing_can_view_expenses(uuid),
  app.purchasing_occurrence_on(date, text, integer), app.purchasing_next_run(date, text, integer, date)
to authenticated, service_role;
