-- =============================================================================
-- Accounting: chart of accounts, double-entry journals (balanced, immutable, period-locked),
-- fiscal years and periods, materialised account balances, banking (statements, rules,
-- reconciliations), recurring journals, budgets, fixed assets, the accounting policy and the
-- exchange-rate model. See docs/modules/accounting.md and ADR-0080..0082.
--
-- Integrity lives here, not in the callers: journals are written only by the SQL functions below
-- (inserted as drafts, lines added, then flipped to posted), a deferred constraint trigger refuses
-- an unbalanced posted journal at commit, posted journals and their lines never change, postings
-- into locked periods or closed years are refused, and `account_balances` follows every posting.
-- Errors are raised as 'CODE: message'; the Supabase adapters map CODE onto AccountingErrors.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  code text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$'),
  name text not null check (length(name) between 2 and 120),
  type text not null check (type in ('asset', 'liability', 'equity', 'income', 'expense')),
  group_key text not null check (group_key ~ '^[a-z][a-z0-9_]{1,63}$'),
  parent_id uuid references public.accounts (id),
  is_system boolean not null default false,
  system_key text check (system_key is null or system_key ~ '^[a-z][a-z0-9_]{1,63}$'),
  normal_balance text not null check (normal_balance in ('debit', 'credit')),
  is_bank boolean not null default false,
  is_cash boolean not null default false,
  currency char(3) not null default 'INR',
  is_active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  unique (organization_id, code),
  check (not (is_bank and is_cash)),
  check (not (is_bank or is_cash) or type = 'asset'),
  check (parent_id is null or parent_id <> id)
);
comment on table public.accounts is 'Chart of accounts per organization; system_key names the role posting rules resolve (ar, sales, gst_output_cgst, expense_<category>, ...).';
create index accounts_organization_id_idx on public.accounts (organization_id, code);
-- explain: posting rules resolve exactly one active account per role and organization
create unique index accounts_system_key_unique_idx on public.accounts (organization_id, system_key)
  where system_key is not null and is_active and deleted_at is null;
create index accounts_parent_id_idx on public.accounts (parent_id) where parent_id is not null;
select app.add_standard_triggers('public.accounts');

create table public.accounting_settings (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  require_journal_approval boolean not null default false,
  loyalty_point_value_minor bigint not null default 0 check (loyalty_point_value_minor between 0 and 100000),
  currency char(3) not null default 'INR',
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.accounting_settings is 'Accounting policy per organization (ADR-0082): maker-checker for manual journals, loyalty point value for the liability model. No row means the defaults.';
select app.add_standard_triggers('public.accounting_settings');

create table public.fiscal_years (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  label text not null check (length(label) between 4 and 12),
  start_date date not null,
  end_date date not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  closed_at timestamptz,
  closing_journal_id uuid,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (organization_id, label),
  check (end_date > start_date),
  check (status = 'open' or closed_at is not null),
  exclude using gist (organization_id with =, daterange(start_date, end_date, '[]') with &&)
);
create index fiscal_years_organization_id_idx on public.fiscal_years (organization_id, start_date);
select app.add_standard_triggers('public.fiscal_years');

create table public.accounting_periods (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  fiscal_year_id uuid not null references public.fiscal_years (id) on delete cascade,
  start_date date not null,
  end_date date not null,
  status text not null default 'open' check (status in ('open', 'locked')),
  locked_by uuid,
  locked_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (end_date >= start_date),
  check (status = 'open' or locked_at is not null),
  exclude using gist (organization_id with =, daterange(start_date, end_date, '[]') with &&)
);
-- explain: every posting resolves the period containing its date
create index accounting_periods_lookup_idx on public.accounting_periods (organization_id, start_date, end_date);
create index accounting_periods_fiscal_year_id_idx on public.accounting_periods (fiscal_year_id, start_date);
select app.add_standard_triggers('public.accounting_periods');

create table public.journals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  number text,
  journal_date date not null,
  period_id uuid references public.accounting_periods (id),
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'posted', 'reversed')),
  source_type text check (source_type is null or source_type ~ '^[a-z][a-z0-9_]{1,63}$'),
  source_id text check (source_id is null or length(source_id) between 1 and 200),
  narration text not null check (length(narration) between 1 and 500),
  branch_id uuid references public.branches (id),
  currency char(3) not null default 'INR',
  posted_at timestamptz,
  posted_by uuid,
  reversed_by_journal_id uuid references public.journals (id),
  reverses_journal_id uuid references public.journals (id),
  attachment_file_ids uuid[] not null default '{}' check (cardinality(attachment_file_ids) <= 20),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (status not in ('posted', 'reversed') or (number is not null and period_id is not null and posted_at is not null)),
  check (status <> 'reversed' or reversed_by_journal_id is not null)
);
comment on table public.journals is 'Journal vouchers. Posted and reversed journals are immutable (trigger); corrections are reversal journals.';
-- explain: JV numbers are gapless per organization and fiscal year
create unique index journals_organization_id_number_key on public.journals (organization_id, number) where number is not null;
-- explain: auto-posting is idempotent per source document
create unique index journals_source_unique_idx on public.journals (organization_id, source_type, source_id)
  where source_type is not null and source_id is not null;
-- explain: keyset pagination (journal_date desc, id desc) and date-range reports
create index journals_organization_date_idx on public.journals (organization_id, journal_date desc, id desc);
create index journals_period_id_idx on public.journals (period_id);
create index journals_status_idx on public.journals (organization_id, status) where status in ('draft', 'pending_approval');
select app.add_standard_triggers('public.journals');
alter table public.fiscal_years add constraint fiscal_years_closing_journal_id_fkey
  foreign key (closing_journal_id) references public.journals (id);

create table public.journal_lines (
  id uuid primary key default gen_random_uuid(),
  journal_id uuid not null references public.journals (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  line_no integer not null check (line_no > 0),
  account_id uuid not null references public.accounts (id),
  debit_minor bigint not null default 0,
  credit_minor bigint not null default 0,
  currency char(3) not null default 'INR',
  branch_id uuid references public.branches (id),
  party_type text check (party_type is null or party_type in ('customer', 'vendor')),
  party_id text,
  tax_type text check (tax_type is null or tax_type in ('CGST', 'SGST', 'IGST', 'CESS', 'VAT', 'NONE')),
  tax_rate_bp integer check (tax_rate_bp is null or tax_rate_bp >= 0),
  narration text check (narration is null or length(narration) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (journal_id, line_no),
  check ((debit_minor > 0 and credit_minor = 0) or (credit_minor > 0 and debit_minor = 0)),
  check (party_id is null or party_type is not null)
);
create index journal_lines_journal_id_idx on public.journal_lines (journal_id, line_no);
-- explain: general ledger, registers and balances aggregate by account
create index journal_lines_account_idx on public.journal_lines (organization_id, account_id);
-- explain: party statements and aging filter the control accounts by party
create index journal_lines_party_idx on public.journal_lines (organization_id, party_type, party_id) where party_id is not null;
select app.add_standard_triggers('public.journal_lines');

create table public.account_balances (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  account_id uuid not null references public.accounts (id),
  period_id uuid not null references public.accounting_periods (id),
  branch_id uuid,
  is_closing boolean not null default false,
  debit_minor bigint not null default 0,
  credit_minor bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique nulls not distinct (organization_id, account_id, period_id, branch_id, is_closing)
);
comment on table public.account_balances is 'Materialised debit/credit per account, period, branch and closing flag, maintained by trigger when a journal posts (fast trial balance).';
create index account_balances_period_idx on public.account_balances (organization_id, period_id);
select app.add_standard_triggers('public.account_balances');

create table public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  account_id uuid not null references public.accounts (id),
  name text not null check (length(name) between 1 and 120),
  bank_name text,
  account_number_masked text check (account_number_masked is null or account_number_masked ~ '^X{0,12}[0-9A-Za-z]{1,4}$'),
  ifsc text check (ifsc is null or ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  upi_id text,
  opening_balance_minor bigint not null default 0,
  currency char(3) not null default 'INR',
  is_petty_cash boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  unique (account_id)
);
create index bank_accounts_organization_id_idx on public.bank_accounts (organization_id, name);
select app.add_standard_triggers('public.bank_accounts');

create table public.bank_statement_imports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  bank_account_id uuid not null references public.bank_accounts (id) on delete cascade,
  file_id uuid,
  imported_rows integer not null default 0 check (imported_rows >= 0),
  duplicate_rows integer not null default 0 check (duplicate_rows >= 0),
  status text not null default 'completed' check (status in ('completed', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
create index bank_statement_imports_bank_account_id_idx on public.bank_statement_imports (bank_account_id, created_at desc);
create index bank_statement_imports_organization_id_idx on public.bank_statement_imports (organization_id);
select app.add_standard_triggers('public.bank_statement_imports');

create table public.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.bank_statement_imports (id) on delete cascade,
  bank_account_id uuid not null references public.bank_accounts (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  txn_date date not null,
  narration text not null check (length(narration) <= 1000),
  debit_minor bigint not null default 0,
  credit_minor bigint not null default 0,
  balance_minor bigint,
  currency char(3) not null default 'INR',
  status text not null default 'unmatched' check (status in ('unmatched', 'matched', 'excluded')),
  matched_journal_id uuid references public.journals (id),
  matched_payment_id uuid,
  category_account_id uuid references public.accounts (id),
  party_type text check (party_type is null or party_type in ('customer', 'vendor')),
  party_id text,
  fingerprint text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (bank_account_id, fingerprint),
  check ((debit_minor > 0 and credit_minor = 0) or (credit_minor > 0 and debit_minor = 0)),
  check (party_id is null or party_type is not null),
  check (status <> 'unmatched' or (matched_journal_id is null and matched_payment_id is null))
);
-- explain: statement screens page lines of one bank account by date with the id tiebreaker
create index bank_statement_lines_lookup_idx on public.bank_statement_lines (organization_id, bank_account_id, txn_date, id);
create index bank_statement_lines_status_idx on public.bank_statement_lines (bank_account_id, status) where status = 'unmatched';
-- explain: one statement line per journal and bank account
create unique index bank_statement_lines_journal_unique_idx on public.bank_statement_lines (bank_account_id, matched_journal_id)
  where matched_journal_id is not null;
select app.add_standard_triggers('public.bank_statement_lines');

create table public.reconciliation_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  bank_account_id uuid references public.bank_accounts (id) on delete cascade,
  pattern text not null check (length(pattern) between 1 and 200),
  match_type text not null default 'contains' check (match_type in ('contains', 'regex')),
  amount_minor bigint check (amount_minor is null or amount_minor > 0),
  amount_tolerance_minor bigint not null default 0 check (amount_tolerance_minor >= 0),
  currency char(3) not null default 'INR',
  direction text check (direction is null or direction in ('debit', 'credit')),
  account_id uuid not null references public.accounts (id),
  party_type text check (party_type is null or party_type in ('customer', 'vendor')),
  party_id text,
  priority integer not null default 100 check (priority between 0 and 10000),
  is_active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (party_id is null or party_type is not null)
);
create index reconciliation_rules_organization_id_idx on public.reconciliation_rules (organization_id, priority, created_at, id);
select app.add_standard_triggers('public.reconciliation_rules');

create table public.reconciliations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  bank_account_id uuid not null references public.bank_accounts (id) on delete cascade,
  statement_date date not null,
  statement_balance_minor bigint not null,
  ledger_balance_minor bigint not null,
  difference_minor bigint not null,
  unmatched_lines integer not null default 0 check (unmatched_lines >= 0),
  currency char(3) not null default 'INR',
  status text not null check (status in ('balanced', 'unbalanced')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (difference_minor = statement_balance_minor - ledger_balance_minor),
  check (status = 'unbalanced' or (difference_minor = 0 and unmatched_lines = 0 and completed_at is not null))
);
create index reconciliations_bank_account_id_idx on public.reconciliations (bank_account_id, statement_date desc, created_at desc);
create index reconciliations_organization_id_idx on public.reconciliations (organization_id);
select app.add_standard_triggers('public.reconciliations');

create table public.recurring_journals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  template jsonb not null check (jsonb_typeof(template) = 'object' and jsonb_typeof(template -> 'lines') = 'array'),
  schedule text not null check (schedule ~ '^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY);INTERVAL=[1-9][0-9]?(;BYMONTHDAY=([1-9]|[12][0-9]|3[01]))?$'),
  start_date date not null,
  next_run_at date not null,
  last_run_at date,
  is_active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
-- explain: the scheduled job scans every organization for due templates
create index recurring_journals_due_idx on public.recurring_journals (next_run_at) where is_active;
create index recurring_journals_organization_id_idx on public.recurring_journals (organization_id, name);
select app.add_standard_triggers('public.recurring_journals');

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  fiscal_year_id uuid not null references public.fiscal_years (id) on delete cascade,
  account_id uuid not null references public.accounts (id),
  branch_id uuid references public.branches (id),
  currency char(3) not null default 'INR',
  period_amounts jsonb not null default '{}' check (jsonb_typeof(period_amounts) = 'object'),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique nulls not distinct (organization_id, fiscal_year_id, account_id, branch_id)
);
create index budgets_fiscal_year_id_idx on public.budgets (organization_id, fiscal_year_id);
select app.add_standard_triggers('public.budgets');

create table public.fixed_assets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  asset_account_id uuid not null references public.accounts (id),
  depreciation_account_id uuid not null references public.accounts (id),
  accumulated_account_id uuid not null references public.accounts (id),
  cost_minor bigint not null check (cost_minor > 0),
  salvage_minor bigint not null default 0 check (salvage_minor >= 0),
  currency char(3) not null default 'INR',
  purchase_date date not null,
  method text not null check (method in ('slm', 'wdv')),
  life_years integer not null check (life_years between 1 and 60),
  rate_bp integer check (rate_bp is null or rate_bp between 1 and 10000),
  status text not null default 'active' check (status in ('active', 'disposed')),
  disposed_at date,
  disposal_value_minor bigint check (disposal_value_minor is null or disposal_value_minor >= 0),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (salvage_minor <= cost_minor),
  check (status = 'active' or disposed_at is not null)
);
create index fixed_assets_organization_id_idx on public.fixed_assets (organization_id, status, purchase_date);
select app.add_standard_triggers('public.fixed_assets');

create table public.depreciation_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  asset_id uuid not null references public.fixed_assets (id) on delete cascade,
  period_id uuid not null references public.accounting_periods (id),
  period_start date not null,
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null default 'INR',
  journal_id uuid not null references public.journals (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (asset_id, period_id)
);
create index depreciation_entries_asset_id_idx on public.depreciation_entries (organization_id, asset_id, period_start);
select app.add_standard_triggers('public.depreciation_entries');

-- TODO(later-multi-currency): model only; journals stay in the ledger currency until the feature is
-- built. Market data, not tenant data: every member reads it, platform admins maintain it.
create table public.exchange_rates (
  base char(3) not null check (base ~ '^[A-Z]{3}$'),
  quote char(3) not null check (quote ~ '^[A-Z]{3}$'),
  rate numeric(18, 8) not null check (rate > 0),
  as_of date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (base, quote, as_of),
  check (base <> quote)
);
select app.add_standard_triggers('public.exchange_rates');

-- -----------------------------------------------------------------------------
-- Integrity triggers. Every trigger function is `security definer`: a deferred check fires at
-- commit as the calling role, and it must see the journal and its lines whatever RLS lets that
-- role read, or an unreadable journal would silently skip the check.
-- -----------------------------------------------------------------------------

-- Debits equal credits and at least two lines, for every posted (or reversed) journal.
create or replace function app.acct_check_journal_balanced() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_journal_id uuid;
  v_status text;
  v_debit bigint;
  v_credit bigint;
  v_count integer;
begin
  -- Separate branches: a journals row has no journal_id and a deleted line has no NEW.
  if tg_table_name = 'journals' then
    v_journal_id := new.id;
  elsif tg_op = 'DELETE' then
    v_journal_id := old.journal_id;
  else
    v_journal_id := new.journal_id;
  end if;
  select status into v_status from public.journals where id = v_journal_id;
  if v_status is null or v_status not in ('posted', 'reversed') then
    return null;
  end if;
  select coalesce(sum(debit_minor), 0), coalesce(sum(credit_minor), 0), count(*)
    into v_debit, v_credit, v_count
  from public.journal_lines where journal_id = v_journal_id;
  if v_count < 2 then
    raise exception 'ACCT_JOURNAL_TOO_FEW_LINES: journal % has % line(s)', v_journal_id, v_count;
  end if;
  if v_debit <> v_credit then
    raise exception 'ACCT_JOURNAL_UNBALANCED: journal % debits % <> credits %', v_journal_id, v_debit, v_credit;
  end if;
  return null;
end $$;

-- Deferred so a function inserts the header and the lines before the check runs at commit.
create constraint trigger journal_lines_balanced
  after insert or update or delete on public.journal_lines
  deferrable initially deferred for each row execute function app.acct_check_journal_balanced();
create constraint trigger journals_balanced
  after insert or update of status on public.journals
  deferrable initially deferred for each row
  when (new.status in ('posted', 'reversed'))
  execute function app.acct_check_journal_balanced();

-- A posted journal never changes; the one legal update is posted -> reversed, stamping the mirror.
create or replace function app.acct_journals_immutable() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb;
  v_new jsonb;
begin
  if old.status not in ('posted', 'reversed') then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'ACCT_JOURNAL_IMMUTABLE: posted journal % cannot be deleted', old.id;
  end if;
  v_old := to_jsonb(old) - 'status' - 'reversed_by_journal_id' - 'updated_at' - 'updated_by' - 'version';
  v_new := to_jsonb(new) - 'status' - 'reversed_by_journal_id' - 'updated_at' - 'updated_by' - 'version';
  if v_old <> v_new
     or not (
       (old.status = 'posted' and new.status = 'reversed' and new.reversed_by_journal_id is not null)
       or (old.status = new.status and old.reversed_by_journal_id is not distinct from new.reversed_by_journal_id)
     ) then
    raise exception 'ACCT_JOURNAL_IMMUTABLE: posted journal % never changes; post a reversal', old.id;
  end if;
  return new;
end $$;
create trigger journals_immutable before update or delete on public.journals
  for each row execute function app.acct_journals_immutable();

-- Lines of a posted journal are neither added, changed nor removed.
create or replace function app.acct_journal_lines_immutable() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_row public.journal_lines%rowtype;
  v_status text;
begin
  if tg_op = 'DELETE' then v_row := old; else v_row := new; end if;
  if auth.uid() is not null and not app.is_member(v_row.organization_id) then
    raise exception 'FORBIDDEN: not a member of this organization' using errcode = '42501';
  end if;
  select status into v_status from public.journals where id = v_row.journal_id;
  if v_status in ('posted', 'reversed') then
    raise exception 'ACCT_JOURNAL_IMMUTABLE: lines of posted journal % never change', v_row.journal_id;
  end if;
  if tg_op = 'UPDATE' and new.journal_id <> old.journal_id then
    raise exception 'ACCT_JOURNAL_IMMUTABLE: a line never moves to another journal';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end $$;
create trigger journal_lines_immutable before insert or update or delete on public.journal_lines
  for each row execute function app.acct_journal_lines_immutable();

-- A posting needs the period containing its date, open, in an open fiscal year. The only exception
-- is the closing journal `acct_close_fiscal_year` posts into the (possibly locked) final month; it
-- names that journal in the transaction-local setting `app.acct_closing_journal`.
create or replace function app.acct_refuse_locked_period() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_period public.accounting_periods%rowtype;
  v_fy_status text;
begin
  if new.status <> 'posted' or (tg_op = 'UPDATE' and old.status = 'posted') then
    return new;
  end if;
  select * into v_period from public.accounting_periods where id = new.period_id;
  if v_period.id is null or v_period.organization_id <> new.organization_id
     or new.journal_date < v_period.start_date or new.journal_date > v_period.end_date then
    raise exception 'ACCT_PERIOD_NOT_FOUND: period % does not contain %', new.period_id, new.journal_date;
  end if;
  if v_period.status = 'locked'
     and not (new.source_type = 'fiscal_year_close'
              and coalesce(current_setting('app.acct_closing_journal', true), '') = new.id::text) then
    raise exception 'ACCT_PERIOD_LOCKED: period % to % is locked', v_period.start_date, v_period.end_date;
  end if;
  select status into v_fy_status from public.fiscal_years where id = v_period.fiscal_year_id;
  if v_fy_status = 'closed' then
    raise exception 'ACCT_FISCAL_YEAR_CLOSED: fiscal year of % is closed', new.journal_date;
  end if;
  return new;
end $$;
create trigger journals_refuse_locked_period before insert or update of status on public.journals
  for each row execute function app.acct_refuse_locked_period();

-- When a journal posts, its lines are added to `account_balances` (per period, branch and the
-- closing flag). Reversal leaves the original's lines in place: the mirror journal offsets them.
create or replace function app.acct_balances_on_post() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'posted' and (tg_op = 'INSERT' or old.status in ('draft', 'pending_approval')) then
    insert into public.account_balances (organization_id, account_id, period_id, branch_id, is_closing, debit_minor, credit_minor)
    select new.organization_id, l.account_id, new.period_id, coalesce(l.branch_id, new.branch_id),
           new.source_type is not distinct from 'fiscal_year_close', sum(l.debit_minor), sum(l.credit_minor)
    from public.journal_lines l
    where l.journal_id = new.id
    group by l.account_id, coalesce(l.branch_id, new.branch_id)
    on conflict (organization_id, account_id, period_id, branch_id, is_closing) do update
      set debit_minor = public.account_balances.debit_minor + excluded.debit_minor,
          credit_minor = public.account_balances.credit_minor + excluded.credit_minor;
  end if;
  return new;
end $$;
create trigger journals_apply_balances after insert or update of status on public.journals
  for each row execute function app.acct_balances_on_post();

-- Same-organization references. RLS hides other tenants' rows from a reader, but a foreign key
-- only checks existence, so every cross-row reference is checked here for every writer.
-- Members reach this through the invoker-rights guards below, so it answers only for an
-- organization the caller belongs to (definer functions and the service role have no uid).
create or replace function app.acct_account_type(p_org uuid, p_account uuid) returns text
language sql stable security definer set search_path = public as $$
  select type from public.accounts
  where id = p_account and organization_id = p_org and deleted_at is null
    and (auth.uid() is null or app.is_member(p_org))
$$;

create or replace function app.acct_accounts_guard() returns trigger
language plpgsql as $$
begin
  if current_user = 'authenticated' and not app.is_member(new.organization_id) then
    raise exception 'FORBIDDEN: not a member of this organization' using errcode = '42501';
  end if;
  if new.parent_id is not null
     and app.acct_account_type(new.organization_id, new.parent_id) is distinct from new.type then
    raise exception 'ACCT_INVALID_ACCOUNT: the parent must be an account of the same organization and type';
  end if;
  -- Members write custom accounts through RLS; roles and types are seeded and never change.
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' then
      if new.is_system or (new.system_key is not null and new.system_key !~ '^expense_[a-z0-9][a-z0-9_]{0,55}$') then
        raise exception 'FORBIDDEN: system accounts come from the chart templates' using errcode = '42501';
      end if;
    else
      if new.organization_id <> old.organization_id or new.code <> old.code or new.type <> old.type
         or new.normal_balance <> old.normal_balance or new.is_system <> old.is_system
         or new.system_key is distinct from old.system_key or new.is_bank <> old.is_bank
         or new.is_cash <> old.is_cash or new.currency <> old.currency
         or new.deleted_at is distinct from old.deleted_at then
        raise exception 'FORBIDDEN: only the name, group, parent and active flag of an account change' using errcode = '42501';
      end if;
      if old.is_system and not new.is_active then
        raise exception 'ACCT_SYSTEM_ACCOUNT_PROTECTED: % carries a posting role', old.code;
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger accounts_guard before insert or update on public.accounts
  for each row execute function app.acct_accounts_guard();

-- Members may only store a category suggestion on a statement line; matching goes through
-- `acct_match_statement_line`.
create or replace function app.acct_statement_lines_guard() returns trigger
language plpgsql as $$
begin
  if current_user = 'authenticated' and not app.is_member(new.organization_id) then
    raise exception 'FORBIDDEN: not a member of this organization' using errcode = '42501';
  end if;
  if new.category_account_id is not null
     and app.acct_account_type(new.organization_id, new.category_account_id) is null then
    raise exception 'ACCT_ACCOUNT_NOT_FOUND: category account %', new.category_account_id;
  end if;
  if current_user = 'authenticated'
     and (to_jsonb(new) - 'category_account_id' - 'party_type' - 'party_id' - 'updated_at' - 'updated_by')
         <> (to_jsonb(old) - 'category_account_id' - 'party_type' - 'party_id' - 'updated_at' - 'updated_by') then
    raise exception 'FORBIDDEN: statement lines are matched through acct_match_statement_line' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger bank_statement_lines_guard before update on public.bank_statement_lines
  for each row execute function app.acct_statement_lines_guard();

create or replace function app.acct_rules_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not app.is_member(new.organization_id) then
    raise exception 'FORBIDDEN: not a member of this organization' using errcode = '42501';
  end if;
  if app.acct_account_type(new.organization_id, new.account_id) is null then
    raise exception 'ACCT_ACCOUNT_NOT_FOUND: rule account %', new.account_id;
  end if;
  if new.bank_account_id is not null and not exists (
    select 1 from public.bank_accounts where id = new.bank_account_id and organization_id = new.organization_id) then
    raise exception 'ACCT_BANK_ACCOUNT_NOT_FOUND: rule bank account %', new.bank_account_id;
  end if;
  if tg_op = 'UPDATE' and new.organization_id <> old.organization_id then
    raise exception 'FORBIDDEN: a rule never moves to another organization' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger reconciliation_rules_guard before insert or update on public.reconciliation_rules
  for each row execute function app.acct_rules_guard();

create or replace function app.acct_budgets_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not app.is_member(new.organization_id) then
    raise exception 'FORBIDDEN: not a member of this organization' using errcode = '42501';
  end if;
  if app.acct_account_type(new.organization_id, new.account_id) is null then
    raise exception 'ACCT_ACCOUNT_NOT_FOUND: budget account %', new.account_id;
  end if;
  if not exists (select 1 from public.fiscal_years where id = new.fiscal_year_id and organization_id = new.organization_id) then
    raise exception 'ACCT_FISCAL_YEAR_NOT_FOUND: %', new.fiscal_year_id;
  end if;
  if new.branch_id is not null and not exists (
    select 1 from public.branches where id = new.branch_id and organization_id = new.organization_id) then
    raise exception 'NOT_FOUND: branch %', new.branch_id;
  end if;
  if tg_op = 'UPDATE' and (new.organization_id <> old.organization_id or new.fiscal_year_id <> old.fiscal_year_id
     or new.account_id <> old.account_id or new.branch_id is distinct from old.branch_id) then
    raise exception 'FORBIDDEN: a budget keeps its year, account and branch' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger budgets_guard before insert or update on public.budgets
  for each row execute function app.acct_budgets_guard();

create or replace function app.acct_recurring_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.organization_id <> old.organization_id then
    raise exception 'FORBIDDEN: a recurring journal never moves to another organization' using errcode = '42501';
  end if;
  if jsonb_array_length(new.template -> 'lines') < 2 then
    raise exception 'ACCT_JOURNAL_TOO_FEW_LINES: a recurring journal needs at least two lines';
  end if;
  return new;
end $$;
create trigger recurring_journals_guard before insert or update on public.recurring_journals
  for each row execute function app.acct_recurring_guard();

-- -----------------------------------------------------------------------------
-- Helpers (app schema). Called only from the functions below, except `acct_can_view` (policies)
-- and `acct_account_type` (invoker-rights guards).
-- -----------------------------------------------------------------------------
create or replace function app.acct_iso(p_at timestamptz) returns text
language sql immutable as $$ select to_char(p_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;

-- Read access to the books: `ledger.view` or a platform admin (support, accountant workspace).
create or replace function app.acct_can_view(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.has_permission(p_org, 'ledger.view') or app.is_platform_admin()
$$;

-- Permission gate of the write functions. The service role (event worker, jobs) and definer-owned
-- callers without a JWT pass without membership; a member needs the permission on the
-- organization; anon and a token without a user are refused.
create or replace function app.acct_require_permission(p_org uuid, p_permission text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then
    if coalesce(auth.role(), '') in ('authenticated', 'anon') then
      raise exception 'UNAUTHENTICATED: sign in to continue' using errcode = '28000';
    end if;
    return null;
  end if;
  if not app.has_permission(p_org, p_permission) then
    raise exception 'FORBIDDEN: % required', p_permission using errcode = '42501';
  end if;
  return v_user;
end $$;

-- Reads: `ledger.view`, platform admins and the service role.
create or replace function app.acct_require_view(p_org uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    if coalesce(auth.role(), '') in ('authenticated', 'anon') then
      raise exception 'UNAUTHENTICATED: sign in to continue' using errcode = '28000';
    end if;
    return;
  end if;
  if not app.acct_can_view(p_org) then
    raise exception 'FORBIDDEN: ledger.view required' using errcode = '42501';
  end if;
end $$;

-- Fiscal years are structure, not postings: anyone who works the books may make one exist.
create or replace function app.acct_require_any(p_org uuid, p_permissions text[]) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_key text;
begin
  if auth.uid() is null then
    if coalesce(auth.role(), '') in ('authenticated', 'anon') then
      raise exception 'UNAUTHENTICATED: sign in to continue' using errcode = '28000';
    end if;
    return;
  end if;
  foreach v_key in array p_permissions loop
    if app.has_permission(p_org, v_key) then
      return;
    end if;
  end loop;
  raise exception 'FORBIDDEN: one of % required', array_to_string(p_permissions, ', ') using errcode = '42501';
end $$;

-- A journal with its lines, the shape the Supabase adapters parse (`JournalRowSchema`). Volatile on
-- purpose: it reads rows the calling function wrote moments earlier.
create or replace function app.acct_journal_json(p_id uuid) returns jsonb
language sql security definer set search_path = public as $$
  select to_jsonb(j) || jsonb_build_object(
    'journal_lines',
    coalesce((select jsonb_agg(to_jsonb(l) order by l.line_no) from public.journal_lines l where l.journal_id = j.id), '[]'::jsonb))
  from public.journals j where j.id = p_id
$$;

-- Same algorithm as the TypeScript `statementFingerprint`: date|narration|debit|credit|balance.
create or replace function app.acct_statement_fingerprint(p_date date, p_narration text, p_debit bigint, p_credit bigint, p_balance bigint) returns text
language sql immutable as $$
  select p_date::text || '|' || lower(trim(regexp_replace(coalesce(p_narration, ''), '\s+', ' ', 'g'))) || '|'
         || p_debit::text || '|' || p_credit::text || '|' || coalesce(p_balance::text, '')
$$;

-- Today in the organization's zone (India by default).
create or replace function app.acct_today(p_org uuid) returns date
language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce((select timezone from public.organizations where id = p_org), 'Asia/Kolkata'))::date
$$;

-- Finds, or creates with its calendar-month periods, the fiscal year containing p_date. A new year
-- is clipped so it never overlaps an existing one (after a change of start month the first new year
-- is a shorter transition year, labelled with a `T` suffix when its calendar label is taken); the
-- same rule as the TypeScript `fiscalYearBoundsAround`. Concurrent creators converge on one row.
create or replace function app.acct_fiscal_year_for(p_org uuid, p_date date) returns public.fiscal_years
language plpgsql security definer set search_path = public as $$
declare
  v_fy public.fiscal_years%rowtype;
  v_start_month integer;
  v_start date;
  v_end date;
  v_label text;
  v_bound date;
  v_cursor date;
  v_period_end date;
begin
  if p_date is null then
    raise exception 'VALIDATION_FAILED: a date is required';
  end if;
  select * into v_fy from public.fiscal_years where organization_id = p_org and p_date between start_date and end_date;
  if v_fy.id is not null then
    return v_fy;
  end if;
  select fiscal_year_start_month into v_start_month from public.organizations where id = p_org;
  if v_start_month is null then
    raise exception 'NOT_FOUND: organization %', p_org;
  end if;
  v_start := case when extract(month from p_date) >= v_start_month
    then make_date(extract(year from p_date)::int, v_start_month, 1)
    else make_date(extract(year from p_date)::int - 1, v_start_month, 1) end;
  v_end := (v_start + interval '1 year' - interval '1 day')::date;
  v_label := case when v_start_month = 1 then extract(year from v_start)::int::text else app.fiscal_year(p_date, v_start_month) end;
  select max(end_date) + 1 into v_bound from public.fiscal_years
  where organization_id = p_org and end_date < p_date and end_date >= v_start;
  if v_bound is not null then v_start := v_bound; end if;
  select min(start_date) - 1 into v_bound from public.fiscal_years
  where organization_id = p_org and start_date > p_date and start_date <= v_end;
  if v_bound is not null then v_end := v_bound; end if;
  if exists (select 1 from public.fiscal_years where organization_id = p_org and label = v_label) then
    v_label := v_label || 'T';
  end if;
  -- No conflict target: the label key and the overlap exclusion both make a concurrent twin a no-op.
  insert into public.fiscal_years (organization_id, label, start_date, end_date)
  values (p_org, v_label, v_start, v_end)
  on conflict do nothing
  returning * into v_fy;
  if v_fy.id is null then
    select * into v_fy from public.fiscal_years where organization_id = p_org and p_date between start_date and end_date;
    if v_fy.id is null then
      raise exception 'ACCT_FISCAL_YEAR_OVERLAP: no fiscal year can be created for %', p_date;
    end if;
    return v_fy;
  end if;
  v_cursor := v_start;
  while v_cursor <= v_end loop
    v_period_end := least((date_trunc('month', v_cursor) + interval '1 month' - interval '1 day')::date, v_end);
    insert into public.accounting_periods (organization_id, fiscal_year_id, start_date, end_date)
    values (p_org, v_fy.id, v_cursor, v_period_end);
    v_cursor := v_period_end + 1;
  end loop;
  return v_fy;
end $$;

-- The period containing p_date, share-locked so a concurrent lock or year close waits for this
-- posting (and a posting waits for them).
create or replace function app.acct_period_for(p_org uuid, p_date date) returns public.accounting_periods
language plpgsql security definer set search_path = public as $$
declare v_fy public.fiscal_years%rowtype; v_period public.accounting_periods%rowtype;
begin
  v_fy := app.acct_fiscal_year_for(p_org, p_date);
  select * into v_period from public.accounting_periods
  where fiscal_year_id = v_fy.id and p_date between start_date and end_date
  for share;
  if v_period.id is null then
    raise exception 'ACCT_PERIOD_NOT_FOUND: no period for %', p_date;
  end if;
  return v_period;
end $$;

-- Validates the lines of a journal document: at least two, one positive side each, active accounts
-- of this organization, debits equal to credits.
create or replace function app.acct_check_lines(p_org uuid, p_lines jsonb) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  v_line jsonb;
  v_debit bigint := 0;
  v_credit bigint := 0;
  v_d bigint;
  v_c bigint;
  v_account public.accounts%rowtype;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) < 2 then
    raise exception 'ACCT_JOURNAL_TOO_FEW_LINES: a journal needs at least two lines';
  end if;
  if jsonb_array_length(p_lines) > 500 then
    raise exception 'VALIDATION_FAILED: at most 500 lines per journal';
  end if;
  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_d := coalesce((v_line ->> 'debitMinor')::bigint, 0);
    v_c := coalesce((v_line ->> 'creditMinor')::bigint, 0);
    if not ((v_d > 0 and v_c = 0) or (v_c > 0 and v_d = 0)) then
      raise exception 'ACCT_JOURNAL_LINE_INVALID: each line carries exactly one positive side';
    end if;
    select * into v_account from public.accounts
    where id = (v_line ->> 'accountId')::uuid and organization_id = p_org and deleted_at is null;
    if v_account.id is null then
      raise exception 'ACCT_ACCOUNT_NOT_FOUND: %', v_line ->> 'accountId';
    end if;
    if not v_account.is_active then
      raise exception 'ACCT_ACCOUNT_INACTIVE: %', v_account.code;
    end if;
    if (v_line ->> 'branchId') is not null and not exists (
      select 1 from public.branches where id = (v_line ->> 'branchId')::uuid and organization_id = p_org) then
      raise exception 'NOT_FOUND: branch %', v_line ->> 'branchId';
    end if;
    v_debit := v_debit + v_d;
    v_credit := v_credit + v_c;
  end loop;
  if v_debit <> v_credit then
    raise exception 'ACCT_JOURNAL_UNBALANCED: debits % <> credits %', v_debit, v_credit;
  end if;
end $$;

create or replace function app.acct_insert_lines(p_journal_id uuid, p_org uuid, p_currency text, p_lines jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_line jsonb; v_no integer := 0;
begin
  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_no := v_no + 1;
    insert into public.journal_lines (journal_id, organization_id, line_no, account_id, debit_minor, credit_minor, currency,
                                      branch_id, party_type, party_id, tax_type, tax_rate_bp, narration)
    values (
      p_journal_id, p_org, v_no, (v_line ->> 'accountId')::uuid,
      coalesce((v_line ->> 'debitMinor')::bigint, 0), coalesce((v_line ->> 'creditMinor')::bigint, 0), p_currency,
      (v_line ->> 'branchId')::uuid, v_line ->> 'partyType', v_line ->> 'partyId', v_line ->> 'taxType',
      (v_line ->> 'taxRateBp')::integer, v_line ->> 'narration');
  end loop;
end $$;

-- The stored lines of a journal as a document (to re-validate a promoted draft, or to mirror it).
create or replace function app.acct_lines_json(p_journal_id uuid, p_mirror boolean) returns jsonb
language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'accountId', account_id,
    'debitMinor', (case when p_mirror then credit_minor else debit_minor end)::text,
    'creditMinor', (case when p_mirror then debit_minor else credit_minor end)::text,
    'branchId', branch_id, 'partyType', party_type, 'partyId', party_id,
    'taxType', tax_type, 'taxRateBp', tax_rate_bp, 'narration', narration) order by line_no), '[]'::jsonb)
  from public.journal_lines where journal_id = p_journal_id
$$;

-- Posts a journal document: the one path to a posted journal. Idempotent on (sourceType, sourceId);
-- promotes a stored draft or pending journal of the same id (its stored lines are authoritative);
-- otherwise inserts the journal as a draft, adds the lines and flips it to posted, so the triggers
-- see the complete journal. Enforces the maker-checker policy for manual journals, assigns the
-- gapless JV number of the fiscal year and appends `JournalPosted`.
create or replace function app.acct_post(p_org uuid, p_journal jsonb, p_actor uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := coalesce((p_journal ->> 'id')::uuid, gen_random_uuid());
  v_source_type text := nullif(p_journal ->> 'sourceType', '');
  v_source_id text := nullif(p_journal ->> 'sourceId', '');
  v_existing public.journals%rowtype;
  v_earlier public.journals%rowtype;
  v_date date;
  v_currency text;
  v_lines jsonb;
  v_period public.accounting_periods%rowtype;
  v_fy public.fiscal_years%rowtype;
  v_number text;
  v_total bigint;
  v_requires_checker boolean;
begin
  select * into v_existing from public.journals where id = v_id for update;
  if v_existing.id is not null then
    if v_existing.organization_id <> p_org then
      raise exception 'ACCT_JOURNAL_NOT_FOUND: %', v_id;
    end if;
    if v_existing.status in ('posted', 'reversed') then
      return v_existing.id;
    end if;
    -- A stored draft keeps its own source; the unique index guarantees nobody else holds it.
    v_source_type := v_existing.source_type;
    v_source_id := v_existing.source_id;
  elsif v_source_type is not null and v_source_id is not null then
    select * into v_earlier from public.journals
    where organization_id = p_org and source_type = v_source_type and source_id = v_source_id;
    if v_earlier.id is not null then
      if v_earlier.status in ('posted', 'reversed') then
        return v_earlier.id;
      end if;
      raise exception 'DUPLICATE_REQUEST: % % already has an unposted journal', v_source_type, v_source_id;
    end if;
  end if;
  select coalesce(require_journal_approval, false) into v_requires_checker
  from public.accounting_settings where organization_id = p_org;
  v_requires_checker := coalesce(v_requires_checker, false);
  if v_existing.id is not null then
    -- Maker-checker: a pending journal, or any manual journal while approval is required, is posted
    -- by someone other than its author (owners with the wildcard excepted).
    if auth.uid() is not null and v_existing.created_by = auth.uid()
       and (v_existing.status = 'pending_approval' or (v_requires_checker and v_existing.source_type = 'manual'))
       and not app.has_permission(p_org, '*') then
      raise exception 'FORBIDDEN: a journal cannot be approved by its author' using errcode = '42501';
    end if;
    v_lines := app.acct_lines_json(v_id, false);
    perform app.acct_check_lines(p_org, v_lines);
    v_date := v_existing.journal_date;
  else
    if auth.uid() is not null and v_requires_checker and v_source_type = 'manual' then
      raise exception 'ACCT_APPROVAL_REQUIRED: manual journals wait for a second person';
    end if;
    v_date := (p_journal ->> 'journalDate')::date;
    if v_date is null then
      raise exception 'VALIDATION_FAILED: journalDate is required';
    end if;
    if coalesce(trim(p_journal ->> 'narration'), '') = '' then
      raise exception 'VALIDATION_FAILED: a journal needs a narration';
    end if;
    v_lines := p_journal -> 'lines';
    perform app.acct_check_lines(p_org, v_lines);
    v_currency := upper(coalesce(nullif(p_journal ->> 'currency', ''), (select currency from public.organizations where id = p_org), 'INR'));
    insert into public.journals (id, organization_id, journal_date, status, source_type, source_id, narration, branch_id, currency,
                                 reverses_journal_id, attachment_file_ids, created_by, updated_by)
    values (v_id, p_org, v_date, 'draft', v_source_type, v_source_id, left(trim(coalesce(p_journal ->> 'narration', '')), 500),
            (p_journal ->> 'branchId')::uuid, v_currency, (p_journal ->> 'reversesJournalId')::uuid,
            coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p_journal -> 'attachmentFileIds', '[]'::jsonb)) x), '{}'),
            p_actor, p_actor)
    on conflict (organization_id, source_type, source_id) where source_type is not null and source_id is not null do nothing;
    if not found then
      -- A concurrent delivery of the same source document won the race.
      select * into v_earlier from public.journals
      where organization_id = p_org and source_type = v_source_type and source_id = v_source_id;
      if v_earlier.status in ('posted', 'reversed') then
        return v_earlier.id;
      end if;
      raise exception 'DUPLICATE_REQUEST: % % is being posted concurrently', v_source_type, v_source_id;
    end if;
    perform app.acct_insert_lines(v_id, p_org, v_currency, v_lines);
  end if;
  v_period := app.acct_period_for(p_org, v_date);
  if p_journal ->> 'periodId' is not null and (p_journal ->> 'periodId')::uuid <> v_period.id then
    raise exception 'ACCT_PERIOD_NOT_FOUND: period % does not contain %', p_journal ->> 'periodId', v_date;
  end if;
  if v_period.status = 'locked'
     and not (v_source_type = 'fiscal_year_close'
              and coalesce(current_setting('app.acct_closing_journal', true), '') = v_id::text) then
    raise exception 'ACCT_PERIOD_LOCKED: % is in a locked period', v_date;
  end if;
  select * into v_fy from public.fiscal_years where id = v_period.fiscal_year_id;
  if v_fy.status = 'closed' then
    raise exception 'ACCT_FISCAL_YEAR_CLOSED: % is in a closed fiscal year', v_date;
  end if;
  v_number := app.next_document_number(p_org, 'journal', v_fy.label, 'JV', 4);
  update public.journals
  set status = 'posted', number = v_number, period_id = v_period.id, posted_at = now(), posted_by = p_actor, updated_by = p_actor
  where id = v_id
  returning * into v_existing;
  select coalesce(sum(debit_minor), 0) into v_total from public.journal_lines where journal_id = v_id;
  perform app.append_event('JournalPosted', 1, p_org, p_actor, jsonb_build_object(
      'organizationId', p_org, 'journalId', v_id, 'sourceType', coalesce(v_existing.source_type, 'manual'),
      'sourceId', v_existing.source_id, 'postedAt', app.acct_iso(v_existing.posted_at),
      'totalDebit', jsonb_build_object('amount', v_total::text, 'currency', v_existing.currency)),
    nullif(p_journal ->> 'correlationId', ''), nullif(p_journal ->> 'causationId', ''));
  return v_id;
end $$;

-- Posts the mirror of a posted journal and marks the original reversed, in one transaction.
create or replace function app.acct_reverse(
  p_org uuid, p_original uuid, p_date date, p_reason text, p_reversal_id uuid, p_actor uuid,
  p_correlation_id text, p_causation_id text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_original public.journals%rowtype;
  v_reversal uuid;
begin
  select * into v_original from public.journals where id = p_original for update;
  if v_original.id is null or v_original.organization_id <> p_org then
    raise exception 'ACCT_JOURNAL_NOT_FOUND: %', p_original;
  end if;
  if v_original.status = 'reversed' or v_original.reversed_by_journal_id is not null then
    raise exception 'ACCT_JOURNAL_ALREADY_REVERSED: %', coalesce(v_original.number, v_original.id::text);
  end if;
  if v_original.status <> 'posted' then
    raise exception 'ACCT_JOURNAL_IMMUTABLE: only a posted journal can be reversed (status %)', v_original.status;
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'VALIDATION_FAILED: a reversal needs a reason';
  end if;
  v_reversal := app.acct_post(p_org, jsonb_build_object(
    'id', coalesce(p_reversal_id, gen_random_uuid()),
    'journalDate', coalesce(p_date, app.acct_today(p_org)),
    'narration', left('Reversal of ' || coalesce(v_original.number, v_original.id::text) || ': ' || trim(p_reason), 500),
    'sourceType', 'reversal', 'sourceId', v_original.id::text,
    'branchId', v_original.branch_id, 'currency', v_original.currency,
    'reversesJournalId', v_original.id,
    'lines', app.acct_lines_json(v_original.id, true),
    'correlationId', p_correlation_id, 'causationId', p_causation_id), p_actor);
  update public.journals
  set status = 'reversed', reversed_by_journal_id = v_reversal, updated_by = p_actor
  where id = v_original.id;
  return v_reversal;
end $$;

-- Per account: debits and credits before p_from (opening) and within [p_from, p_to] (movement).
-- Whole periods come from `account_balances`; periods cut by p_from or p_to come from the lines.
-- p_from null means from the beginning (no opening). Closing journals count only when asked.
create or replace function app.acct_balances_between(
  p_org uuid, p_from date, p_to date, p_branch uuid, p_include_closing boolean
) returns table (account_id uuid, opening_debit bigint, opening_credit bigint, debit bigint, credit bigint)
language sql stable security definer set search_path = public as $$
  with periods as (
    select p.id,
      case
        when p_from is not null and p.end_date < p_from then 'opening'
        when p.start_date > p_to then 'after'
        when (p_from is null or p.start_date >= p_from) and p.end_date <= p_to then 'movement'
        else 'partial'
      end as kind
    from public.accounting_periods p
    where p.organization_id = p_org
  ),
  whole as (
    select ab.account_id,
      sum(case when pr.kind = 'opening' then ab.debit_minor else 0 end) as od,
      sum(case when pr.kind = 'opening' then ab.credit_minor else 0 end) as oc,
      sum(case when pr.kind = 'movement' then ab.debit_minor else 0 end) as d,
      sum(case when pr.kind = 'movement' then ab.credit_minor else 0 end) as c
    from public.account_balances ab
    join periods pr on pr.id = ab.period_id and pr.kind in ('opening', 'movement')
    where ab.organization_id = p_org
      and (p_branch is null or ab.branch_id = p_branch)
      and (p_include_closing or not ab.is_closing)
    group by ab.account_id
  ),
  partial as (
    select l.account_id,
      sum(case when p_from is not null and j.journal_date < p_from then l.debit_minor else 0 end) as od,
      sum(case when p_from is not null and j.journal_date < p_from then l.credit_minor else 0 end) as oc,
      sum(case when p_from is null or j.journal_date >= p_from then l.debit_minor else 0 end) as d,
      sum(case when p_from is null or j.journal_date >= p_from then l.credit_minor else 0 end) as c
    from public.journals j
    join periods pr on pr.id = j.period_id and pr.kind = 'partial'
    join public.journal_lines l on l.journal_id = j.id
    where j.organization_id = p_org
      and j.status in ('posted', 'reversed')
      and j.journal_date <= p_to
      and (p_branch is null or coalesce(l.branch_id, j.branch_id) = p_branch)
      and (p_include_closing or j.source_type is distinct from 'fiscal_year_close')
    group by l.account_id
  )
  select u.account_id, sum(u.od)::bigint, sum(u.oc)::bigint, sum(u.d)::bigint, sum(u.c)::bigint
  from (select * from whole union all select * from partial) u
  group by u.account_id
$$;

-- -----------------------------------------------------------------------------
-- Chart of accounts and policy
-- -----------------------------------------------------------------------------

-- Seeds the chart from template records (`InitializeChart`, the `OrganizationCreated` handler).
-- Idempotent: an existing code or an already mapped role keeps the organization's account; a parent
-- id that is not an account of the organization is dropped. Returns every account of the chart.
create or replace function public.acct_initialize_chart(p_org uuid, p_accounts jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := app.acct_require_permission(p_org, 'ledger.post');
  v_record jsonb;
  v_created integer := 0;
  v_parent uuid;
begin
  if p_accounts is null or jsonb_typeof(p_accounts) <> 'array' then
    raise exception 'VALIDATION_FAILED: accounts must be an array';
  end if;
  for v_record in select * from jsonb_array_elements(p_accounts) loop
    continue when exists (select 1 from public.accounts where organization_id = p_org and code = v_record ->> 'code');
    continue when v_record ->> 'system_key' is not null and exists (
      select 1 from public.accounts
      where organization_id = p_org and system_key = v_record ->> 'system_key' and is_active and deleted_at is null);
    v_parent := (v_record ->> 'parent_id')::uuid;
    if v_parent is not null and not exists (select 1 from public.accounts where id = v_parent and organization_id = p_org) then
      v_parent := null;
    end if;
    insert into public.accounts (id, organization_id, code, name, type, group_key, parent_id, is_system, system_key,
                                 normal_balance, is_bank, is_cash, currency, created_by, updated_by)
    values (coalesce((v_record ->> 'id')::uuid, gen_random_uuid()), p_org, v_record ->> 'code', v_record ->> 'name',
            v_record ->> 'type', v_record ->> 'group_key', v_parent, coalesce((v_record ->> 'is_system')::boolean, true),
            v_record ->> 'system_key', v_record ->> 'normal_balance', coalesce((v_record ->> 'is_bank')::boolean, false),
            coalesce((v_record ->> 'is_cash')::boolean, false), coalesce(v_record ->> 'currency', 'INR'), v_actor, v_actor);
    v_created := v_created + 1;
  end loop;
  return jsonb_build_object(
    'created', v_created,
    'accounts', coalesce((select jsonb_agg(to_jsonb(a) order by a.code) from public.accounts a
                          where a.organization_id = p_org and a.deleted_at is null), '[]'::jsonb));
end $$;

-- The accounting policy (`UpdateAccountingPolicy`): optimistic on the version, 0 for the first save.
create or replace function public.acct_save_settings(
  p_org uuid, p_require_journal_approval boolean, p_loyalty_point_value_minor bigint, p_expected_version integer
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := app.acct_require_permission(p_org, 'organization.manage');
  v_row public.accounting_settings%rowtype;
begin
  if p_require_journal_approval is null or p_loyalty_point_value_minor is null
     or p_loyalty_point_value_minor < 0 or p_loyalty_point_value_minor > 100000 then
    raise exception 'ACCT_SETTINGS_INVALID: approval flag and a point value between 0 and 100000 paise are required';
  end if;
  select * into v_row from public.accounting_settings where organization_id = p_org for update;
  if v_row.organization_id is null then
    if coalesce(p_expected_version, 0) <> 0 then
      raise exception 'CONFLICT: settings version 0 does not match expected %', p_expected_version;
    end if;
    insert into public.accounting_settings (organization_id, require_journal_approval, loyalty_point_value_minor, currency, created_by, updated_by)
    values (p_org, p_require_journal_approval, p_loyalty_point_value_minor,
            coalesce((select currency from public.organizations where id = p_org), 'INR'), v_actor, v_actor)
    returning * into v_row;
  else
    if v_row.version <> p_expected_version then
      raise exception 'CONFLICT: settings version % does not match expected %', v_row.version, p_expected_version;
    end if;
    update public.accounting_settings
    set require_journal_approval = p_require_journal_approval, loyalty_point_value_minor = p_loyalty_point_value_minor, updated_by = v_actor
    where organization_id = p_org
    returning * into v_row;
  end if;
  return to_jsonb(v_row);
end $$;

-- -----------------------------------------------------------------------------
-- Journals
-- -----------------------------------------------------------------------------

-- Source types members may post through `acct_post_journal`. Event postings (invoice, ...) are the
-- worker's: a member must never pre-empt a document's auto-posting with a journal of its own.
create or replace function app.acct_member_source_types() returns text[]
language sql immutable as $$ select array['manual', 'recurring', 'transfer', 'opening_balance'] $$;

-- Source types only the functions of this file create (reversals, closing, statement categorisation,
-- depreciation, asset purchases and disposals); `acct_post_journal` refuses them for everyone.
create or replace function app.acct_internal_source_types() returns text[]
language sql immutable as $$
  select array['reversal', 'fiscal_year_close', 'bank_statement', 'depreciation', 'fixed_asset_purchase', 'fixed_asset_disposal']
$$;

-- Saves a draft or pending journal (`PostManualJournal` with approval or as a draft, `RejectJournal`).
-- An update carries the stored version plus one, the bump the domain applied; lines are replaced.
create or replace function public.acct_save_draft_journal(p_org uuid, p_journal jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := app.acct_require_permission(p_org, 'ledger.post');
  v_id uuid := coalesce((p_journal ->> 'id')::uuid, gen_random_uuid());
  v_status text := coalesce(p_journal ->> 'status', 'draft');
  v_version integer := coalesce((p_journal ->> 'version')::integer, 1);
  v_source_type text := nullif(p_journal ->> 'sourceType', '');
  v_existing public.journals%rowtype;
  v_currency text;
begin
  if v_status not in ('draft', 'pending_approval') then
    raise exception 'VALIDATION_FAILED: only drafts and journals pending approval are saved';
  end if;
  if v_source_type is not null and (v_actor is not null and v_source_type <> 'manual') then
    raise exception 'VALIDATION_FAILED: members save manual journals only';
  end if;
  if coalesce(trim(p_journal ->> 'narration'), '') = '' or (p_journal ->> 'journalDate') is null then
    raise exception 'VALIDATION_FAILED: a journal needs a date and a narration';
  end if;
  perform app.acct_check_lines(p_org, p_journal -> 'lines');
  select * into v_existing from public.journals where id = v_id for update;
  if v_existing.id is not null then
    if v_existing.organization_id <> p_org then
      raise exception 'ACCT_JOURNAL_NOT_FOUND: %', v_id;
    end if;
    if v_existing.status in ('posted', 'reversed') then
      raise exception 'ACCT_JOURNAL_IMMUTABLE: posted journal % never changes; post a reversal', v_id;
    end if;
    if v_existing.version <> v_version - 1 then
      raise exception 'CONFLICT: journal version % does not match expected %', v_existing.version, v_version - 1;
    end if;
    delete from public.journal_lines where journal_id = v_id;
    update public.journals
    set journal_date = (p_journal ->> 'journalDate')::date, narration = left(trim(p_journal ->> 'narration'), 500), status = v_status,
        branch_id = (p_journal ->> 'branchId')::uuid, updated_by = v_actor,
        attachment_file_ids = coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p_journal -> 'attachmentFileIds', '[]'::jsonb)) x), '{}')
    where id = v_id;
    v_currency := v_existing.currency;
  else
    v_currency := upper(coalesce(nullif(p_journal ->> 'currency', ''), (select currency from public.organizations where id = p_org), 'INR'));
    insert into public.journals (id, organization_id, journal_date, status, source_type, source_id, narration, branch_id, currency,
                                 attachment_file_ids, version, created_by, updated_by)
    values (v_id, p_org, (p_journal ->> 'journalDate')::date, v_status, v_source_type, nullif(p_journal ->> 'sourceId', ''),
            left(trim(p_journal ->> 'narration'), 500), (p_journal ->> 'branchId')::uuid, v_currency,
            coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p_journal -> 'attachmentFileIds', '[]'::jsonb)) x), '{}'),
            v_version, v_actor, v_actor);
  end if;
  perform app.acct_insert_lines(v_id, p_org, v_currency, p_journal -> 'lines');
  return app.acct_journal_json(v_id);
end $$;

-- `acct_post_journal(p_org, p_journal)`: validates balance, period and accounts, assigns the number,
-- inserts, updates the balances and appends `JournalPosted`; the only path to a posted journal for
-- callers outside this file. Idempotent on (sourceType, sourceId).
create or replace function public.acct_post_journal(p_org uuid, p_journal jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := app.acct_require_permission(p_org, 'ledger.post');
  v_source_type text := nullif(p_journal ->> 'sourceType', '');
  v_id uuid;
begin
  if p_journal is null or jsonb_typeof(p_journal) <> 'object' then
    raise exception 'VALIDATION_FAILED: a journal document is required';
  end if;
  if v_source_type = any (app.acct_internal_source_types())
     or (auth.uid() is not null and v_source_type is not null and not v_source_type = any (app.acct_member_source_types())) then
    raise exception 'VALIDATION_FAILED: % journals are posted by the system', v_source_type;
  end if;
  v_id := app.acct_post(p_org, p_journal - 'reversesJournalId', v_actor);
  return app.acct_journal_json(v_id);
end $$;

-- `acct_reverse_journal(p_journal_id, p_date, p_reason)`: posts the mirror and marks the original.
create or replace function public.acct_reverse_journal(
  p_journal_id uuid, p_date date, p_reason text, p_reversal_id uuid default null,
  p_correlation_id text default null, p_causation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := (select organization_id from public.journals where id = p_journal_id);
  v_actor uuid;
  v_reversal uuid;
begin
  if v_org is null then
    raise exception 'ACCT_JOURNAL_NOT_FOUND: %', p_journal_id;
  end if;
  v_actor := app.acct_require_permission(v_org, 'ledger.post');
  v_reversal := app.acct_reverse(v_org, p_journal_id, p_date, p_reason, p_reversal_id, v_actor, p_correlation_id, p_causation_id);
  return jsonb_build_object('original', app.acct_journal_json(p_journal_id), 'reversal', app.acct_journal_json(v_reversal));
end $$;

-- -----------------------------------------------------------------------------
-- Fiscal years and periods
-- -----------------------------------------------------------------------------

create or replace function public.acct_ensure_period(p_org uuid, p_date date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_period public.accounting_periods%rowtype;
begin
  perform app.acct_require_any(p_org, array['ledger.view', 'ledger.post', 'period.lock', 'bank.reconcile']);
  v_period := app.acct_period_for(p_org, p_date);
  return jsonb_build_object(
    'fiscal_year', (select to_jsonb(f) from public.fiscal_years f where f.id = v_period.fiscal_year_id),
    'period', to_jsonb(v_period));
end $$;

create or replace function app.acct_change_period(
  p_period_id uuid, p_expected_version integer, p_correlation_id text, p_lock boolean
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_period public.accounting_periods%rowtype;
  v_actor uuid;
begin
  select * into v_period from public.accounting_periods where id = p_period_id for update;
  if v_period.id is null then
    raise exception 'ACCT_PERIOD_NOT_FOUND: %', p_period_id;
  end if;
  v_actor := app.acct_require_permission(v_period.organization_id, 'period.lock');
  if p_expected_version is not null and v_period.version <> p_expected_version then
    raise exception 'CONFLICT: period version % does not match expected %', v_period.version, p_expected_version;
  end if;
  if v_period.status <> (case when p_lock then 'open' else 'locked' end) then
    raise exception 'INVALID_STATE_TRANSITION: period is already %', v_period.status;
  end if;
  if not p_lock and (select status from public.fiscal_years where id = v_period.fiscal_year_id) = 'closed' then
    raise exception 'ACCT_FISCAL_YEAR_CLOSED: periods of a closed fiscal year stay locked';
  end if;
  update public.accounting_periods
  set status = case when p_lock then 'locked' else 'open' end,
      locked_by = case when p_lock then v_actor end,
      locked_at = case when p_lock then now() end,
      updated_by = v_actor
  where id = p_period_id
  returning * into v_period;
  if p_lock then
    perform app.append_event('PeriodLocked', 1, v_period.organization_id, v_actor, jsonb_build_object(
      'organizationId', v_period.organization_id, 'periodId', v_period.id, 'lockedAt', app.acct_iso(v_period.locked_at)),
      p_correlation_id, null);
  else
    perform app.append_event('PeriodUnlocked', 1, v_period.organization_id, v_actor, jsonb_build_object(
      'organizationId', v_period.organization_id, 'periodId', v_period.id, 'unlockedAt', app.acct_iso(now())),
      p_correlation_id, null);
  end if;
  return to_jsonb(v_period);
end $$;

-- `period.lock`: a locked period refuses postings (here and in `journals_refuse_locked_period`).
create or replace function public.acct_lock_period(
  p_period_id uuid, p_expected_version integer default null, p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_org uuid := (select organization_id from public.accounting_periods where id = p_period_id);
begin
  if v_org is null then
    raise exception 'ACCT_PERIOD_NOT_FOUND: %', p_period_id;
  end if;
  perform app.acct_require_permission(v_org, 'period.lock');
  return app.acct_change_period(p_period_id, p_expected_version, p_correlation_id, true);
end $$;

-- Reopens a locked period of an open fiscal year; a closed year's periods stay locked.
create or replace function public.acct_unlock_period(
  p_period_id uuid, p_expected_version integer default null, p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_org uuid := (select organization_id from public.accounting_periods where id = p_period_id);
begin
  if v_org is null then
    raise exception 'ACCT_PERIOD_NOT_FOUND: %', p_period_id;
  end if;
  perform app.acct_require_permission(v_org, 'period.lock');
  return app.acct_change_period(p_period_id, p_expected_version, p_correlation_id, false);
end $$;

-- Year end: posts the closing journal (every income and expense balance to Retained Earnings, the
-- lines built here) on the last day, even into a locked final month; verifies the P&L nets to zero;
-- locks every period, closes the year and opens the next one. Earlier years must be closed first so
-- each year's result reaches retained earnings exactly once.
create or replace function public.acct_close_fiscal_year(
  p_fy_id uuid, p_journal jsonb default null, p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_fy public.fiscal_years%rowtype;
  v_org uuid;
  v_actor uuid;
  v_retained uuid;
  v_lines jsonb;
  v_net bigint;
  v_journal uuid;
  v_locked uuid[];
  v_next public.fiscal_years%rowtype;
begin
  select * into v_fy from public.fiscal_years where id = p_fy_id for update;
  if v_fy.id is null then
    raise exception 'ACCT_FISCAL_YEAR_NOT_FOUND: %', p_fy_id;
  end if;
  v_org := v_fy.organization_id;
  v_actor := app.acct_require_permission(v_org, 'period.lock');
  if v_fy.status = 'closed' then
    raise exception 'ACCT_FISCAL_YEAR_CLOSED: % is already closed', v_fy.label;
  end if;
  if exists (select 1 from public.fiscal_years where organization_id = v_org and status = 'open' and end_date < v_fy.start_date) then
    raise exception 'ACCT_PREVIOUS_YEAR_OPEN: close the earlier fiscal years first';
  end if;
  -- Postings into the year wait for this transaction (they share-lock their period).
  perform 1 from public.accounting_periods where fiscal_year_id = v_fy.id for update;
  select id into v_retained from public.accounts
  where organization_id = v_org and system_key = 'retained_earnings' and is_active and deleted_at is null;
  with nets as (
    select a.id, a.code, sum(ab.debit_minor - ab.credit_minor) as net
    from public.account_balances ab
    join public.accounting_periods p on p.id = ab.period_id and p.end_date <= v_fy.end_date
    join public.accounts a on a.id = ab.account_id and a.type in ('income', 'expense')
    where ab.organization_id = v_org
    group by a.id, a.code
    having sum(ab.debit_minor - ab.credit_minor) <> 0
  )
  select jsonb_agg(jsonb_build_object(
           'accountId', id,
           'debitMinor', (case when net < 0 then -net else 0 end)::text,
           'creditMinor', (case when net > 0 then net else 0 end)::text) order by code),
         coalesce(sum(net), 0)
  into v_lines, v_net
  from nets;
  if v_lines is not null then
    if v_retained is null then
      raise exception 'ACCT_MAPPING_MISSING: retained_earnings';
    end if;
    -- The nets of the P&L accounts move to Retained Earnings: a profit (credit balance) is a credit.
    if v_net <> 0 then
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'accountId', v_retained,
        'debitMinor', (case when v_net > 0 then v_net else 0 end)::text,
        'creditMinor', (case when v_net < 0 then -v_net else 0 end)::text));
    end if;
    v_journal := coalesce((p_journal ->> 'id')::uuid, gen_random_uuid());
    perform set_config('app.acct_closing_journal', v_journal::text, true);
    perform app.acct_post(v_org, jsonb_build_object(
      'id', v_journal, 'journalDate', v_fy.end_date,
      'narration', coalesce(nullif(trim(p_journal ->> 'narration'), ''), 'Closing entries for ' || v_fy.label),
      'sourceType', 'fiscal_year_close', 'sourceId', v_fy.id::text,
      'lines', v_lines, 'correlationId', p_correlation_id), v_actor);
    perform set_config('app.acct_closing_journal', '', true);
  end if;
  if exists (
    select 1 from public.account_balances ab
    join public.accounting_periods p on p.id = ab.period_id and p.end_date <= v_fy.end_date
    join public.accounts a on a.id = ab.account_id and a.type in ('income', 'expense')
    where ab.organization_id = v_org
    group by ab.account_id having sum(ab.debit_minor - ab.credit_minor) <> 0) then
    raise exception 'ACCT_CLOSING_INCOMPLETE: income and expense accounts do not net to zero';
  end if;
  with locked as (
    update public.accounting_periods
    set status = 'locked', locked_by = v_actor, locked_at = now(), updated_by = v_actor
    where fiscal_year_id = v_fy.id and status = 'open'
    returning id, locked_at
  ), events as (
    select id, app.append_event('PeriodLocked', 1, v_org, v_actor, jsonb_build_object(
      'organizationId', v_org, 'periodId', id, 'lockedAt', app.acct_iso(locked_at)), p_correlation_id, null)
    from locked
  )
  select coalesce(array_agg(id), '{}') into v_locked from events;
  update public.fiscal_years
  set status = 'closed', closed_at = now(), closing_journal_id = v_journal, updated_by = v_actor
  where id = v_fy.id
  returning * into v_fy;
  v_next := app.acct_fiscal_year_for(v_org, v_fy.end_date + 1);
  return jsonb_build_object(
    'fiscal_year', to_jsonb(v_fy),
    'closing_journal', case when v_journal is null then null else app.acct_journal_json(v_journal) end,
    'next_fiscal_year', to_jsonb(v_next),
    'locked_period_ids', to_jsonb(v_locked));
end $$;

-- -----------------------------------------------------------------------------
-- Banking
-- -----------------------------------------------------------------------------

-- Bank, UPI or petty-cash account (`bank.reconcile`). Creates the ledger account when one is given,
-- links it (one bank account per ledger account), and posts a non-zero opening balance against
-- Opening Balance Equity. The opening journal's lines are built here, so this permission never
-- posts anything but that pair; p_journal contributes its id, date and narration.
create or replace function public.acct_create_bank_account(
  p_org uuid, p_bank jsonb, p_ledger_account jsonb default null, p_journal jsonb default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := app.acct_require_permission(p_org, 'bank.reconcile');
  v_account public.accounts%rowtype;
  v_bank public.bank_accounts%rowtype;
  v_equity uuid;
  v_opening bigint := coalesce((p_bank ->> 'openingBalanceMinor')::bigint, 0);
  v_amount bigint;
begin
  if p_ledger_account is not null then
    if p_ledger_account ->> 'type' <> 'asset' or not (coalesce((p_ledger_account ->> 'is_bank')::boolean, false)
                                                      or coalesce((p_ledger_account ->> 'is_cash')::boolean, false)) then
      raise exception 'ACCT_INVALID_ACCOUNT: a bank ledger account is an asset flagged bank or cash';
    end if;
    insert into public.accounts (id, organization_id, code, name, type, group_key, is_system, system_key, normal_balance,
                                 is_bank, is_cash, currency, created_by, updated_by)
    values (coalesce((p_ledger_account ->> 'id')::uuid, gen_random_uuid()), p_org, p_ledger_account ->> 'code',
            p_ledger_account ->> 'name', 'asset', coalesce(p_ledger_account ->> 'group_key', 'bank'), false, null, 'debit',
            coalesce((p_ledger_account ->> 'is_bank')::boolean, false), coalesce((p_ledger_account ->> 'is_cash')::boolean, false),
            coalesce(p_ledger_account ->> 'currency', 'INR'), v_actor, v_actor);
  end if;
  select * into v_account from public.accounts
  where id = (p_bank ->> 'accountId')::uuid and organization_id = p_org and deleted_at is null;
  if v_account.id is null then
    raise exception 'ACCT_ACCOUNT_NOT_FOUND: %', p_bank ->> 'accountId';
  end if;
  if not v_account.is_active then
    raise exception 'ACCT_ACCOUNT_INACTIVE: %', v_account.code;
  end if;
  if not (v_account.is_bank or v_account.is_cash) then
    raise exception 'ACCT_INVALID_ACCOUNT: % is not a bank or cash account', v_account.code;
  end if;
  if exists (select 1 from public.bank_accounts where account_id = v_account.id) then
    raise exception 'ACCT_INVALID_ACCOUNT: % is already linked to a bank account', v_account.code;
  end if;
  insert into public.bank_accounts (id, organization_id, account_id, name, bank_name, account_number_masked, ifsc, upi_id,
                                    opening_balance_minor, currency, is_petty_cash, created_by, updated_by)
  values (coalesce((p_bank ->> 'id')::uuid, gen_random_uuid()), p_org, v_account.id, p_bank ->> 'name', p_bank ->> 'bankName',
          p_bank ->> 'accountNumberMasked', p_bank ->> 'ifsc', p_bank ->> 'upiId', v_opening,
          coalesce(p_bank ->> 'currency', v_account.currency), coalesce((p_bank ->> 'isPettyCash')::boolean, false), v_actor, v_actor)
  returning * into v_bank;
  if v_opening <> 0 then
    select id into v_equity from public.accounts
    where organization_id = p_org and system_key = 'opening_balance_equity' and is_active and deleted_at is null;
    if v_equity is null then
      raise exception 'ACCT_MAPPING_MISSING: opening_balance_equity';
    end if;
    v_amount := abs(v_opening);
    perform app.acct_post(p_org, jsonb_build_object(
      'id', coalesce((p_journal ->> 'id')::uuid, gen_random_uuid()),
      'journalDate', coalesce((p_journal ->> 'journalDate')::date, app.acct_today(p_org)),
      'narration', coalesce(nullif(trim(p_journal ->> 'narration'), ''), 'Opening balance of ' || v_bank.name),
      'sourceType', 'opening_balance', 'sourceId', 'bank:' || v_bank.id::text, 'currency', v_bank.currency,
      'correlationId', p_journal ->> 'correlationId',
      'lines', case when v_opening > 0
        then jsonb_build_array(
          jsonb_build_object('accountId', v_account.id, 'debitMinor', v_amount::text),
          jsonb_build_object('accountId', v_equity, 'creditMinor', v_amount::text))
        else jsonb_build_array(
          jsonb_build_object('accountId', v_account.id, 'creditMinor', v_amount::text),
          jsonb_build_object('accountId', v_equity, 'debitMinor', v_amount::text))
        end), v_actor);
  end if;
  return to_jsonb(v_bank);
end $$;

-- `acct_import_statement(p_org, p_bank_account, p_rows)`: stores parsed statement rows, skipping
-- any whose fingerprint (recomputed here, never trusted from the client) the bank account already
-- has, including duplicates within the file.
create or replace function public.acct_import_statement(
  p_org uuid, p_bank_account uuid, p_rows jsonb, p_import_id uuid default null, p_file_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := app.acct_require_permission(p_org, 'bank.reconcile');
  v_bank public.bank_accounts%rowtype;
  v_import public.bank_statement_imports%rowtype;
  v_row jsonb;
  v_line public.bank_statement_lines%rowtype;
  v_lines jsonb := '[]'::jsonb;
  v_no integer := 0;
  v_imported integer := 0;
  v_date date;
  v_narration text;
  v_debit bigint;
  v_credit bigint;
  v_balance bigint;
begin
  select * into v_bank from public.bank_accounts where id = p_bank_account and organization_id = p_org and deleted_at is null;
  if v_bank.id is null then
    raise exception 'ACCT_BANK_ACCOUNT_NOT_FOUND: %', p_bank_account;
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 10000 then
    raise exception 'ACCT_STATEMENT_PARSE_FAILED: rows must be an array of at most 10000 lines';
  end if;
  insert into public.bank_statement_imports (id, organization_id, bank_account_id, file_id, created_by, updated_by)
  values (coalesce(p_import_id, gen_random_uuid()), p_org, v_bank.id, p_file_id, v_actor, v_actor)
  returning * into v_import;
  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_no := v_no + 1;
    v_date := (v_row ->> 'txnDate')::date;
    v_narration := left(coalesce(v_row ->> 'narration', ''), 1000);
    v_debit := coalesce((v_row ->> 'debitMinor')::bigint, 0);
    v_credit := coalesce((v_row ->> 'creditMinor')::bigint, 0);
    v_balance := (v_row ->> 'balanceMinor')::bigint;
    if v_date is null or not ((v_debit > 0 and v_credit = 0) or (v_credit > 0 and v_debit = 0)) then
      raise exception 'ACCT_STATEMENT_PARSE_FAILED: row % needs a date and exactly one of withdrawal or deposit', v_no;
    end if;
    insert into public.bank_statement_lines (import_id, bank_account_id, organization_id, txn_date, narration, debit_minor,
                                             credit_minor, balance_minor, currency, fingerprint, created_by, updated_by)
    values (v_import.id, v_bank.id, p_org, v_date, v_narration, v_debit, v_credit, v_balance, v_bank.currency,
            app.acct_statement_fingerprint(v_date, v_narration, v_debit, v_credit, v_balance), v_actor, v_actor)
    on conflict (bank_account_id, fingerprint) do nothing
    returning * into v_line;
    if found then
      v_imported := v_imported + 1;
      v_lines := v_lines || jsonb_build_array(to_jsonb(v_line));
    end if;
  end loop;
  update public.bank_statement_imports
  set imported_rows = v_imported, duplicate_rows = v_no - v_imported
  where id = v_import.id
  returning * into v_import;
  return jsonb_build_object('import', to_jsonb(v_import), 'lines', v_lines);
end $$;

-- Settles one statement line: match a posted journal that moves this bank account, match a
-- payment, categorise it (the journal is built here: Dr category / Cr bank for money out, the
-- mirror for money in), exclude it, or undo any of those (a categorisation journal the line owns
-- is reversed in the same transaction).
create or replace function public.acct_match_statement_line(
  p_line_id uuid, p_action text, p_journal_id uuid default null, p_payment_id uuid default null,
  p_category jsonb default null, p_journal jsonb default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_line public.bank_statement_lines%rowtype;
  v_bank public.bank_accounts%rowtype;
  v_actor uuid;
  v_target public.journals%rowtype;
  v_category public.accounts%rowtype;
  v_party_type text;
  v_party_id text;
  v_amount bigint;
  v_journal uuid;
  v_party jsonb;
begin
  select * into v_line from public.bank_statement_lines where id = p_line_id for update;
  if v_line.id is null then
    raise exception 'ACCT_STATEMENT_LINE_NOT_FOUND: %', p_line_id;
  end if;
  v_actor := app.acct_require_permission(v_line.organization_id, 'bank.reconcile');
  select * into v_bank from public.bank_accounts where id = v_line.bank_account_id;
  if p_action is distinct from 'unmatch' and v_line.status <> 'unmatched' then
    raise exception 'ACCT_STATEMENT_LINE_ALREADY_MATCHED: line is %', v_line.status;
  end if;
  case p_action
    when 'match_journal' then
      select * into v_target from public.journals where id = p_journal_id and organization_id = v_line.organization_id;
      if v_target.id is null or v_target.status <> 'posted' then
        raise exception 'ACCT_JOURNAL_NOT_FOUND: no posted journal %', p_journal_id;
      end if;
      if not exists (select 1 from public.journal_lines where journal_id = v_target.id and account_id = v_bank.account_id)
         or exists (select 1 from public.bank_statement_lines where bank_account_id = v_bank.id and matched_journal_id = v_target.id) then
        raise exception 'ACCT_STATEMENT_MATCH_INVALID: journal % does not move this bank account or is already matched', p_journal_id;
      end if;
      update public.bank_statement_lines set status = 'matched', matched_journal_id = v_target.id, updated_by = v_actor
      where id = v_line.id returning * into v_line;
    when 'match_payment' then
      if p_payment_id is null then
        raise exception 'VALIDATION_FAILED: a payment id is required';
      end if;
      update public.bank_statement_lines set status = 'matched', matched_payment_id = p_payment_id, updated_by = v_actor
      where id = v_line.id returning * into v_line;
    when 'categorize' then
      select * into v_category from public.accounts
      where id = (p_category ->> 'accountId')::uuid and organization_id = v_line.organization_id and deleted_at is null and is_active;
      if v_category.id is null then
        raise exception 'ACCT_ACCOUNT_NOT_FOUND: %', p_category ->> 'accountId';
      end if;
      if v_category.id = v_bank.account_id then
        raise exception 'ACCT_STATEMENT_MATCH_INVALID: a line cannot be categorised to its own bank account';
      end if;
      v_party_type := nullif(p_category ->> 'partyType', '');
      v_party_id := nullif(p_category ->> 'partyId', '');
      if v_party_id is not null and v_party_type is null then
        raise exception 'VALIDATION_FAILED: a counterparty needs its type';
      end if;
      v_party := case when v_party_type is null then '{}'::jsonb
                      else jsonb_build_object('partyType', v_party_type, 'partyId', v_party_id) end;
      v_amount := greatest(v_line.debit_minor, v_line.credit_minor);
      v_journal := coalesce((p_journal ->> 'id')::uuid, gen_random_uuid());
      perform app.acct_post(v_line.organization_id, jsonb_build_object(
        'id', v_journal, 'journalDate', v_line.txn_date,
        'narration', left(coalesce(nullif(trim(p_journal ->> 'narration'), ''), nullif(trim(v_line.narration), ''), 'Bank statement line'), 500),
        'sourceType', 'bank_statement', 'sourceId', v_line.id::text || ':' || v_journal::text, 'currency', v_bank.currency,
        'correlationId', p_journal ->> 'correlationId',
        'lines', case when v_line.debit_minor > 0
          then jsonb_build_array(
            jsonb_build_object('accountId', v_category.id, 'debitMinor', v_amount::text) || v_party,
            jsonb_build_object('accountId', v_bank.account_id, 'creditMinor', v_amount::text))
          else jsonb_build_array(
            jsonb_build_object('accountId', v_bank.account_id, 'debitMinor', v_amount::text),
            jsonb_build_object('accountId', v_category.id, 'creditMinor', v_amount::text) || v_party)
          end), v_actor);
      update public.bank_statement_lines
      set status = 'matched', matched_journal_id = v_journal, category_account_id = v_category.id,
          party_type = v_party_type, party_id = v_party_id, updated_by = v_actor
      where id = v_line.id returning * into v_line;
    when 'exclude' then
      update public.bank_statement_lines set status = 'excluded', updated_by = v_actor
      where id = v_line.id returning * into v_line;
    when 'unmatch' then
      select * into v_target from public.journals where id = v_line.matched_journal_id;
      if v_target.id is not null and v_target.source_type = 'bank_statement'
         and v_target.source_id like v_line.id::text || ':%' and v_target.status = 'posted' then
        v_journal := app.acct_reverse(v_line.organization_id, v_target.id,
          coalesce((p_journal ->> 'journalDate')::date, app.acct_today(v_line.organization_id)),
          'statement line unmatched', (p_journal ->> 'id')::uuid, v_actor, p_journal ->> 'correlationId', null);
      end if;
      update public.bank_statement_lines
      set status = 'unmatched', matched_journal_id = null, matched_payment_id = null, updated_by = v_actor
      where id = v_line.id returning * into v_line;
    else
      raise exception 'VALIDATION_FAILED: unknown action %', p_action;
  end case;
  return jsonb_build_object(
    'line', to_jsonb(v_line),
    'journal', case when v_journal is null then null else app.acct_journal_json(v_journal) end);
end $$;

-- Closing-balance check: the ledger balance of the bank's account up to the statement date against
-- the statement's closing balance, recomputed here with the unmatched lines, so a client can never
-- store a "balanced" reconciliation the books do not support. Each run is kept as history.
create or replace function public.acct_reconcile(
  p_org uuid, p_bank_account uuid, p_statement_date date, p_statement_balance_minor bigint, p_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := app.acct_require_permission(p_org, 'bank.reconcile');
  v_bank public.bank_accounts%rowtype;
  v_ledger bigint;
  v_unmatched integer;
  v_row public.reconciliations%rowtype;
  v_balanced boolean;
begin
  select * into v_bank from public.bank_accounts where id = p_bank_account and organization_id = p_org and deleted_at is null;
  if v_bank.id is null then
    raise exception 'ACCT_BANK_ACCOUNT_NOT_FOUND: %', p_bank_account;
  end if;
  if p_statement_date is null or p_statement_balance_minor is null then
    raise exception 'VALIDATION_FAILED: statement date and balance are required';
  end if;
  select coalesce(sum(b.opening_debit + b.debit - b.opening_credit - b.credit), 0) into v_ledger
  from app.acct_balances_between(p_org, null, p_statement_date, null, true) b
  where b.account_id = v_bank.account_id;
  select count(*) into v_unmatched from public.bank_statement_lines
  where bank_account_id = v_bank.id and status = 'unmatched' and txn_date <= p_statement_date;
  v_balanced := p_statement_balance_minor = v_ledger and v_unmatched = 0;
  insert into public.reconciliations (id, organization_id, bank_account_id, statement_date, statement_balance_minor,
                                      ledger_balance_minor, difference_minor, unmatched_lines, currency, status, completed_at,
                                      created_by, updated_by)
  values (coalesce(p_id, gen_random_uuid()), p_org, v_bank.id, p_statement_date, p_statement_balance_minor, v_ledger,
          p_statement_balance_minor - v_ledger, v_unmatched, v_bank.currency,
          case when v_balanced then 'balanced' else 'unbalanced' end, case when v_balanced then now() end, v_actor, v_actor)
  returning * into v_row;
  return to_jsonb(v_row);
end $$;

-- -----------------------------------------------------------------------------
-- Fixed assets
-- -----------------------------------------------------------------------------

-- Registers an asset (`ledger.post`); when it was paid from a bank account the acquisition journal
-- posts in the same transaction.
create or replace function public.acct_add_fixed_asset(p_org uuid, p_asset jsonb, p_journal jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := app.acct_require_permission(p_org, 'ledger.post');
  v_asset public.fixed_assets%rowtype;
begin
  if app.acct_account_type(p_org, (p_asset ->> 'assetAccountId')::uuid) is distinct from 'asset'
     or app.acct_account_type(p_org, (p_asset ->> 'depreciationAccountId')::uuid) is distinct from 'expense'
     or app.acct_account_type(p_org, (p_asset ->> 'accumulatedAccountId')::uuid) is distinct from 'asset' then
    raise exception 'ACCT_FIXED_ASSET_INVALID: asset and accumulated accounts are assets, the depreciation account an expense';
  end if;
  insert into public.fixed_assets (id, organization_id, name, asset_account_id, depreciation_account_id, accumulated_account_id,
                                   cost_minor, salvage_minor, currency, purchase_date, method, life_years, rate_bp, created_by, updated_by)
  values (coalesce((p_asset ->> 'id')::uuid, gen_random_uuid()), p_org, p_asset ->> 'name', (p_asset ->> 'assetAccountId')::uuid,
          (p_asset ->> 'depreciationAccountId')::uuid, (p_asset ->> 'accumulatedAccountId')::uuid,
          (p_asset ->> 'costMinor')::bigint, coalesce((p_asset ->> 'salvageMinor')::bigint, 0), coalesce(p_asset ->> 'currency', 'INR'),
          (p_asset ->> 'purchaseDate')::date, p_asset ->> 'method', (p_asset ->> 'lifeYears')::integer, (p_asset ->> 'rateBp')::integer,
          v_actor, v_actor)
  returning * into v_asset;
  if p_journal is not null then
    perform app.acct_post(p_org, p_journal || jsonb_build_object('sourceType', 'fixed_asset_purchase', 'sourceId', v_asset.id::text), v_actor);
  end if;
  return to_jsonb(v_asset);
end $$;

-- One month of depreciation (`RunDepreciation`): Dr depreciation / Cr accumulated, built here from
-- the asset; refused twice for a period, after disposal, and beyond cost minus salvage.
create or replace function public.acct_record_depreciation(
  p_org uuid, p_asset_id uuid, p_period_id uuid, p_amount_minor bigint, p_journal jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := app.acct_require_permission(p_org, 'ledger.post');
  v_asset public.fixed_assets%rowtype;
  v_period public.accounting_periods%rowtype;
  v_recorded bigint;
  v_date date;
  v_journal uuid;
  v_entry public.depreciation_entries%rowtype;
begin
  select * into v_asset from public.fixed_assets where id = p_asset_id and organization_id = p_org for update;
  if v_asset.id is null then
    raise exception 'ACCT_FIXED_ASSET_NOT_FOUND: %', p_asset_id;
  end if;
  if v_asset.status <> 'active' then
    raise exception 'ACCT_FIXED_ASSET_DISPOSED: %', v_asset.name;
  end if;
  select * into v_period from public.accounting_periods where id = p_period_id and organization_id = p_org;
  if v_period.id is null then
    raise exception 'ACCT_PERIOD_NOT_FOUND: %', p_period_id;
  end if;
  if exists (select 1 from public.depreciation_entries where asset_id = v_asset.id and period_id = v_period.id) then
    raise exception 'ACCT_DEPRECIATION_ALREADY_RUN: % for %', v_asset.name, v_period.start_date;
  end if;
  select coalesce(sum(amount_minor), 0) into v_recorded from public.depreciation_entries where asset_id = v_asset.id;
  if p_amount_minor is null or p_amount_minor <= 0 or v_recorded + p_amount_minor > v_asset.cost_minor - v_asset.salvage_minor then
    raise exception 'ACCT_FIXED_ASSET_INVALID: depreciation never exceeds cost less salvage';
  end if;
  v_date := coalesce((p_journal ->> 'journalDate')::date, v_period.end_date);
  if v_date not between v_period.start_date and v_period.end_date then
    raise exception 'ACCT_PERIOD_NOT_FOUND: % is outside the period', v_date;
  end if;
  v_journal := app.acct_post(p_org, jsonb_build_object(
    'id', coalesce((p_journal ->> 'id')::uuid, gen_random_uuid()), 'journalDate', v_date,
    'narration', coalesce(nullif(trim(p_journal ->> 'narration'), ''), 'Depreciation of ' || v_asset.name),
    'sourceType', 'depreciation',
    'sourceId', coalesce(nullif(p_journal ->> 'sourceId', ''), v_asset.id::text || ':' || v_period.start_date::text),
    'currency', v_asset.currency,
    'correlationId', p_journal ->> 'correlationId', 'causationId', p_journal ->> 'causationId',
    'lines', jsonb_build_array(
      jsonb_build_object('accountId', v_asset.depreciation_account_id, 'debitMinor', p_amount_minor::text),
      jsonb_build_object('accountId', v_asset.accumulated_account_id, 'creditMinor', p_amount_minor::text))), v_actor);
  insert into public.depreciation_entries (organization_id, asset_id, period_id, period_start, amount_minor, currency, journal_id, created_by, updated_by)
  values (p_org, v_asset.id, v_period.id, v_period.start_date, p_amount_minor, v_asset.currency, v_journal, v_actor, v_actor)
  returning * into v_entry;
  return jsonb_build_object('entry', to_jsonb(v_entry), 'journal', app.acct_journal_json(v_journal));
end $$;

-- Sells or scraps an asset (`ledger.post`): optimistic on the version the caller loaded, then posts
-- the disposal journal and marks the asset disposed.
create or replace function public.acct_dispose_fixed_asset(
  p_org uuid, p_asset_id uuid, p_expected_version integer, p_disposed_at date, p_disposal_value_minor bigint, p_journal jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := app.acct_require_permission(p_org, 'ledger.post');
  v_asset public.fixed_assets%rowtype;
  v_journal uuid;
begin
  select * into v_asset from public.fixed_assets where id = p_asset_id and organization_id = p_org for update;
  if v_asset.id is null then
    raise exception 'ACCT_FIXED_ASSET_NOT_FOUND: %', p_asset_id;
  end if;
  if v_asset.status = 'disposed' then
    raise exception 'ACCT_FIXED_ASSET_DISPOSED: %', v_asset.name;
  end if;
  if p_expected_version is not null and v_asset.version <> p_expected_version then
    raise exception 'CONFLICT: asset version % does not match expected %', v_asset.version, p_expected_version;
  end if;
  if p_disposed_at is null or p_disposed_at < v_asset.purchase_date or coalesce(p_disposal_value_minor, 0) < 0 then
    raise exception 'ACCT_FIXED_ASSET_INVALID: disposal on or after purchase, for a value of zero or more';
  end if;
  v_journal := app.acct_post(p_org, p_journal || jsonb_build_object(
    'journalDate', p_disposed_at, 'sourceType', 'fixed_asset_disposal', 'sourceId', v_asset.id::text), v_actor);
  update public.fixed_assets
  set status = 'disposed', disposed_at = p_disposed_at, disposal_value_minor = coalesce(p_disposal_value_minor, 0), updated_by = v_actor
  where id = v_asset.id
  returning * into v_asset;
  return jsonb_build_object('asset', to_jsonb(v_asset), 'journal', app.acct_journal_json(v_journal));
end $$;

-- -----------------------------------------------------------------------------
-- Reports (ledger.view). Balances come from `account_balances` for whole periods; drill-down rows
-- come from `journal_lines`. Every function returns jsonb.
-- -----------------------------------------------------------------------------

-- `acct_trial_balance(p_org, p_from, p_to, p_branch)`: opening (before p_from) and movement per account.
create or replace function public.acct_trial_balance(
  p_org uuid, p_from date, p_to date, p_branch uuid default null, p_include_closing boolean default false
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.acct_require_view(p_org);
  if p_to is null or (p_from is not null and p_from > p_to) then
    raise exception 'VALIDATION_FAILED: the range needs an end on or after its start';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'account_id', b.account_id, 'opening_debit_minor', b.opening_debit, 'opening_credit_minor', b.opening_credit,
      'debit_minor', b.debit, 'credit_minor', b.credit) order by a.code)
    from app.acct_balances_between(p_org, p_from, p_to, p_branch, coalesce(p_include_closing, false)) b
    join public.accounts a on a.id = b.account_id), '[]'::jsonb);
end $$;

-- `acct_pl`: income and expense movement of the range in natural sign (closing entries excluded).
create or replace function public.acct_pl(p_org uuid, p_from date, p_to date, p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_rows jsonb; v_income bigint; v_expenses bigint;
begin
  perform app.acct_require_view(p_org);
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'VALIDATION_FAILED: the range needs a start and an end on or after it';
  end if;
  with lines as (
    select a.id, a.code, a.name, a.type, a.group_key,
           case when a.type = 'income' then b.credit - b.debit else b.debit - b.credit end as amount
    from app.acct_balances_between(p_org, p_from, p_to, p_branch, false) b
    join public.accounts a on a.id = b.account_id and a.type in ('income', 'expense')
  )
  select coalesce(jsonb_agg(jsonb_build_object('account_id', id, 'code', code, 'name', name, 'type', type,
                                               'group_key', group_key, 'amount_minor', amount) order by code)
                  filter (where amount <> 0), '[]'::jsonb),
         coalesce(sum(amount) filter (where type = 'income'), 0),
         coalesce(sum(amount) filter (where type = 'expense'), 0)
  into v_rows, v_income, v_expenses
  from lines;
  return jsonb_build_object('rows', v_rows, 'total_income_minor', v_income, 'total_expenses_minor', v_expenses,
                            'net_profit_minor', v_income - v_expenses);
end $$;

-- `acct_balance_sheet(p_org, p_as_of)`: closing balances of balance-sheet accounts; the P&L not yet
-- closed to retained earnings shows as current earnings under equity.
create or replace function public.acct_balance_sheet(p_org uuid, p_as_of date, p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_rows jsonb; v_assets bigint; v_liabilities bigint; v_equity bigint; v_earnings bigint;
begin
  perform app.acct_require_view(p_org);
  if p_as_of is null then
    raise exception 'VALIDATION_FAILED: an as-of date is required';
  end if;
  with balances as (
    select a.id, a.code, a.name, a.type, a.group_key,
           case when a.type in ('asset', 'expense')
                then b.opening_debit + b.debit - b.opening_credit - b.credit
                else b.opening_credit + b.credit - b.opening_debit - b.debit end as amount
    from app.acct_balances_between(p_org, null, p_as_of, p_branch, true) b
    join public.accounts a on a.id = b.account_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('account_id', id, 'code', code, 'name', name, 'type', type,
                                               'group_key', group_key, 'amount_minor', amount) order by code)
                  filter (where amount <> 0 and type in ('asset', 'liability', 'equity')), '[]'::jsonb),
         coalesce(sum(amount) filter (where type = 'asset'), 0),
         coalesce(sum(amount) filter (where type = 'liability'), 0),
         coalesce(sum(amount) filter (where type = 'equity'), 0),
         coalesce(sum(amount) filter (where type = 'income'), 0) - coalesce(sum(amount) filter (where type = 'expense'), 0)
  into v_rows, v_assets, v_liabilities, v_equity, v_earnings
  from balances;
  return jsonb_build_object('rows', v_rows, 'current_earnings_minor', v_earnings, 'total_assets_minor', v_assets,
                            'total_liabilities_minor', v_liabilities, 'total_equity_minor', v_equity + v_earnings,
                            'is_balanced', v_assets = v_liabilities + v_equity + v_earnings);
end $$;

-- Debits and credits per account and calendar month (budgets vs actuals, trends).
create or replace function public.acct_monthly_movements(
  p_org uuid, p_from date, p_to date, p_branch uuid default null, p_include_closing boolean default false
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.acct_require_view(p_org);
  return coalesce((
    select jsonb_agg(jsonb_build_object('account_id', account_id, 'month', month, 'debit_minor', d, 'credit_minor', c)
                     order by month, account_id)
    from (
      select l.account_id, to_char(j.journal_date, 'YYYY-MM') as month, sum(l.debit_minor) as d, sum(l.credit_minor) as c
      from public.journals j
      join public.journal_lines l on l.journal_id = j.id
      where j.organization_id = p_org and j.status in ('posted', 'reversed')
        and (p_from is null or j.journal_date >= p_from) and j.journal_date <= p_to
        and (p_branch is null or coalesce(l.branch_id, j.branch_id) = p_branch)
        and (coalesce(p_include_closing, false) or j.source_type is distinct from 'fiscal_year_close')
      group by l.account_id, to_char(j.journal_date, 'YYYY-MM')
    ) m), '[]'::jsonb);
end $$;

-- Posted lines with their journal header: the drill-down unit of every report (general ledger, day
-- book, registers, tax summary). Ordered by (journal_date, journal_id, line_no).
create or replace function public.acct_ledger_entries(
  p_org uuid, p_from date, p_to date, p_accounts uuid[] default null, p_branch uuid default null,
  p_party_type text default null, p_party_id text default null, p_source_types text[] default null,
  p_include_closing boolean default false
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.acct_require_view(p_org);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'journal_id', j.id, 'journal_number', j.number, 'journal_date', j.journal_date, 'journal_status', j.status,
      'narration', j.narration, 'source_type', j.source_type, 'source_id', j.source_id, 'line_no', l.line_no,
      'account_id', l.account_id, 'debit_minor', l.debit_minor, 'credit_minor', l.credit_minor, 'currency', l.currency,
      'branch_id', coalesce(l.branch_id, j.branch_id), 'party_type', l.party_type, 'party_id', l.party_id,
      'tax_type', l.tax_type, 'tax_rate_bp', l.tax_rate_bp, 'line_narration', l.narration)
      order by j.journal_date, j.id, l.line_no)
    from public.journals j
    join public.journal_lines l on l.journal_id = j.id
    where j.organization_id = p_org and j.status in ('posted', 'reversed')
      and j.journal_date between p_from and p_to
      and (p_accounts is null or l.account_id = any (p_accounts))
      and (p_branch is null or coalesce(l.branch_id, j.branch_id) = p_branch)
      and (p_party_type is null or l.party_type = p_party_type)
      and (p_party_id is null or l.party_id = p_party_id)
      and (p_source_types is null or j.source_type = any (p_source_types))
      and (coalesce(p_include_closing, false) or j.source_type is distinct from 'fiscal_year_close')), '[]'::jsonb);
end $$;

-- Control-account (AR for customers, AP for vendors) lines carrying a party, up to p_as_of: the
-- input of aging and party statements.
create or replace function public.acct_party_entries(
  p_org uuid, p_party_type text, p_as_of date, p_party_id text default null
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.acct_require_view(p_org);
  if p_party_type not in ('customer', 'vendor') then
    raise exception 'VALIDATION_FAILED: party type is customer or vendor';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'party_id', l.party_id, 'journal_id', j.id, 'journal_number', j.number, 'journal_date', j.journal_date,
      'source_type', j.source_type, 'source_id', j.source_id, 'narration', j.narration,
      'debit_minor', l.debit_minor, 'credit_minor', l.credit_minor, 'currency', l.currency)
      order by l.party_id, j.journal_date, j.id, l.line_no)
    from public.journals j
    join public.journal_lines l on l.journal_id = j.id
    join public.accounts a on a.id = l.account_id
      and a.system_key = case when p_party_type = 'customer' then 'ar' else 'ap' end
    where j.organization_id = p_org and j.status in ('posted', 'reversed') and j.journal_date <= p_as_of
      and l.party_type = p_party_type and l.party_id is not null
      and (p_party_id is null or l.party_id = p_party_id)), '[]'::jsonb);
end $$;

-- -----------------------------------------------------------------------------
-- Row Level Security. Reads: `ledger.view` or platform admin (bank accounts also for the people who
-- record payments and expenses against them). Direct writes exist only where the adapters write
-- through PostgREST; journals, periods, balances, statements, reconciliations and assets are
-- written by the functions above. Nothing is ever deleted through the API.
-- -----------------------------------------------------------------------------
alter table public.accounts enable row level security;
alter table public.accounting_settings enable row level security;
alter table public.fiscal_years enable row level security;
alter table public.accounting_periods enable row level security;
alter table public.journals enable row level security;
alter table public.journal_lines enable row level security;
alter table public.account_balances enable row level security;
alter table public.bank_accounts enable row level security;
alter table public.bank_statement_imports enable row level security;
alter table public.bank_statement_lines enable row level security;
alter table public.reconciliation_rules enable row level security;
alter table public.reconciliations enable row level security;
alter table public.recurring_journals enable row level security;
alter table public.budgets enable row level security;
alter table public.fixed_assets enable row level security;
alter table public.depreciation_entries enable row level security;
alter table public.exchange_rates enable row level security;

create policy accounts_select_viewers on public.accounts for select to authenticated
  using (app.acct_can_view(organization_id));
create policy accounts_insert_posters on public.accounts for insert to authenticated
  with check (app.has_permission(organization_id, 'ledger.post'));
create policy accounts_update_posters on public.accounts for update to authenticated
  using (app.has_permission(organization_id, 'ledger.post'))
  with check (app.has_permission(organization_id, 'ledger.post'));

create policy accounting_settings_select_members on public.accounting_settings for select to authenticated
  using (app.is_member(organization_id) or app.is_platform_admin());

create policy fiscal_years_select_viewers on public.fiscal_years for select to authenticated
  using (app.acct_can_view(organization_id));
create policy accounting_periods_select_viewers on public.accounting_periods for select to authenticated
  using (app.acct_can_view(organization_id));
create policy journals_select_viewers on public.journals for select to authenticated
  using (app.acct_can_view(organization_id));
create policy journal_lines_select_viewers on public.journal_lines for select to authenticated
  using (app.acct_can_view(organization_id));
create policy account_balances_select_viewers on public.account_balances for select to authenticated
  using (app.acct_can_view(organization_id));

create policy bank_accounts_select_users on public.bank_accounts for select to authenticated
  using (app.acct_can_view(organization_id)
         or app.has_permission(organization_id, 'payment.record')
         or app.has_permission(organization_id, 'expense.manage')
         or app.has_permission(organization_id, 'purchase.manage'));
create policy bank_statement_imports_select_viewers on public.bank_statement_imports for select to authenticated
  using (app.acct_can_view(organization_id));
create policy bank_statement_lines_select_viewers on public.bank_statement_lines for select to authenticated
  using (app.acct_can_view(organization_id));
create policy bank_statement_lines_update_reconcilers on public.bank_statement_lines for update to authenticated
  using (app.has_permission(organization_id, 'bank.reconcile'))
  with check (app.has_permission(organization_id, 'bank.reconcile'));
create policy reconciliation_rules_select_viewers on public.reconciliation_rules for select to authenticated
  using (app.acct_can_view(organization_id));
create policy reconciliation_rules_insert_reconcilers on public.reconciliation_rules for insert to authenticated
  with check (app.has_permission(organization_id, 'bank.reconcile'));
create policy reconciliation_rules_update_reconcilers on public.reconciliation_rules for update to authenticated
  using (app.has_permission(organization_id, 'bank.reconcile'))
  with check (app.has_permission(organization_id, 'bank.reconcile'));
create policy reconciliations_select_viewers on public.reconciliations for select to authenticated
  using (app.acct_can_view(organization_id));

create policy recurring_journals_select_viewers on public.recurring_journals for select to authenticated
  using (app.acct_can_view(organization_id));
create policy recurring_journals_insert_posters on public.recurring_journals for insert to authenticated
  with check (app.has_permission(organization_id, 'ledger.post'));
create policy recurring_journals_update_posters on public.recurring_journals for update to authenticated
  using (app.has_permission(organization_id, 'ledger.post'))
  with check (app.has_permission(organization_id, 'ledger.post'));

create policy budgets_select_viewers on public.budgets for select to authenticated
  using (app.acct_can_view(organization_id));
create policy budgets_insert_posters on public.budgets for insert to authenticated
  with check (app.has_permission(organization_id, 'ledger.post'));
create policy budgets_update_posters on public.budgets for update to authenticated
  using (app.has_permission(organization_id, 'ledger.post'))
  with check (app.has_permission(organization_id, 'ledger.post'));

create policy fixed_assets_select_viewers on public.fixed_assets for select to authenticated
  using (app.acct_can_view(organization_id));
create policy depreciation_entries_select_viewers on public.depreciation_entries for select to authenticated
  using (app.acct_can_view(organization_id));

create policy exchange_rates_select_signed_in on public.exchange_rates for select to authenticated using (true);
create policy exchange_rates_insert_admins on public.exchange_rates for insert to authenticated
  with check (app.is_platform_admin());
create policy exchange_rates_update_admins on public.exchange_rates for update to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

-- Anonymous callers never touch the books, whatever the platform's default table grants.
revoke all on public.accounts, public.accounting_settings, public.fiscal_years, public.accounting_periods, public.journals,
  public.journal_lines, public.account_balances, public.bank_accounts, public.bank_statement_imports,
  public.bank_statement_lines, public.reconciliation_rules, public.reconciliations, public.recurring_journals,
  public.budgets, public.fixed_assets, public.depreciation_entries, public.exchange_rates
from anon;

-- -----------------------------------------------------------------------------
-- Grants. Supabase's default privileges grant EXECUTE on new functions to anon and authenticated
-- directly (not through PUBLIC), so every function is revoked from all three by name. The public
-- functions are what end users call (each checks the permission inside) and the worker calls;
-- the app helpers run only inside them, except the two that policies and guards evaluate.
-- -----------------------------------------------------------------------------
revoke all on function
  public.acct_initialize_chart(uuid, jsonb),
  public.acct_save_settings(uuid, boolean, bigint, integer),
  public.acct_save_draft_journal(uuid, jsonb),
  public.acct_post_journal(uuid, jsonb),
  public.acct_reverse_journal(uuid, date, text, uuid, text, text),
  public.acct_ensure_period(uuid, date),
  public.acct_lock_period(uuid, integer, text),
  public.acct_unlock_period(uuid, integer, text),
  public.acct_close_fiscal_year(uuid, jsonb, text),
  public.acct_create_bank_account(uuid, jsonb, jsonb, jsonb),
  public.acct_import_statement(uuid, uuid, jsonb, uuid, uuid),
  public.acct_match_statement_line(uuid, text, uuid, uuid, jsonb, jsonb),
  public.acct_reconcile(uuid, uuid, date, bigint, uuid),
  public.acct_add_fixed_asset(uuid, jsonb, jsonb),
  public.acct_record_depreciation(uuid, uuid, uuid, bigint, jsonb),
  public.acct_dispose_fixed_asset(uuid, uuid, integer, date, bigint, jsonb),
  public.acct_trial_balance(uuid, date, date, uuid, boolean),
  public.acct_pl(uuid, date, date, uuid),
  public.acct_balance_sheet(uuid, date, uuid),
  public.acct_monthly_movements(uuid, date, date, uuid, boolean),
  public.acct_ledger_entries(uuid, date, date, uuid[], uuid, text, text, text[], boolean),
  public.acct_party_entries(uuid, text, date, text)
from public, anon, authenticated;

grant execute on function
  public.acct_initialize_chart(uuid, jsonb),
  public.acct_save_settings(uuid, boolean, bigint, integer),
  public.acct_save_draft_journal(uuid, jsonb),
  public.acct_post_journal(uuid, jsonb),
  public.acct_reverse_journal(uuid, date, text, uuid, text, text),
  public.acct_ensure_period(uuid, date),
  public.acct_lock_period(uuid, integer, text),
  public.acct_unlock_period(uuid, integer, text),
  public.acct_close_fiscal_year(uuid, jsonb, text),
  public.acct_create_bank_account(uuid, jsonb, jsonb, jsonb),
  public.acct_import_statement(uuid, uuid, jsonb, uuid, uuid),
  public.acct_match_statement_line(uuid, text, uuid, uuid, jsonb, jsonb),
  public.acct_reconcile(uuid, uuid, date, bigint, uuid),
  public.acct_add_fixed_asset(uuid, jsonb, jsonb),
  public.acct_record_depreciation(uuid, uuid, uuid, bigint, jsonb),
  public.acct_dispose_fixed_asset(uuid, uuid, integer, date, bigint, jsonb),
  public.acct_trial_balance(uuid, date, date, uuid, boolean),
  public.acct_pl(uuid, date, date, uuid),
  public.acct_balance_sheet(uuid, date, uuid),
  public.acct_monthly_movements(uuid, date, date, uuid, boolean),
  public.acct_ledger_entries(uuid, date, date, uuid[], uuid, text, text, text[], boolean),
  public.acct_party_entries(uuid, text, date, text)
to authenticated, service_role;

revoke all on function
  app.acct_check_journal_balanced(), app.acct_journals_immutable(), app.acct_journal_lines_immutable(),
  app.acct_refuse_locked_period(), app.acct_balances_on_post(), app.acct_account_type(uuid, uuid),
  app.acct_accounts_guard(), app.acct_statement_lines_guard(), app.acct_rules_guard(), app.acct_budgets_guard(),
  app.acct_recurring_guard(), app.acct_iso(timestamptz), app.acct_can_view(uuid),
  app.acct_require_permission(uuid, text), app.acct_require_view(uuid), app.acct_require_any(uuid, text[]),
  app.acct_journal_json(uuid), app.acct_statement_fingerprint(date, text, bigint, bigint, bigint),
  app.acct_today(uuid), app.acct_fiscal_year_for(uuid, date), app.acct_period_for(uuid, date),
  app.acct_check_lines(uuid, jsonb), app.acct_insert_lines(uuid, uuid, text, jsonb), app.acct_lines_json(uuid, boolean),
  app.acct_post(uuid, jsonb, uuid), app.acct_reverse(uuid, uuid, date, text, uuid, uuid, text, text),
  app.acct_balances_between(uuid, date, date, uuid, boolean), app.acct_member_source_types(),
  app.acct_internal_source_types(), app.acct_change_period(uuid, integer, text, boolean)
from public, anon, authenticated;
-- Evaluated as the caller: by RLS policies (`acct_can_view`) and by the invoker-rights guards.
grant execute on function app.acct_can_view(uuid), app.acct_account_type(uuid, uuid) to authenticated, service_role;
