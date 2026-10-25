-- =============================================================================
-- Accounting: chart of accounts, double-entry journals (balanced, immutable, period-locked),
-- fiscal years and periods, materialised account balances, banking (statements, rules,
-- reconciliations), recurring journals, budgets, fixed assets, exchange-rate model.
-- See docs/modules/accounting.md. Errors are raised as 'CODE: message' (adapters parse CODE).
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
  group_key text not null,
  parent_id uuid references public.accounts (id),
  is_system boolean not null default false,
  system_key text,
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
  check (not (is_bank or is_cash) or type = 'asset')
);
comment on table public.accounts is 'Chart of accounts per organization; system_key names the role posting rules resolve (ar, sales, gst_output_cgst, ...).';
create index accounts_organization_id_idx on public.accounts (organization_id, code);
-- explain: posting rules resolve one account per system role per organization
create index accounts_system_key_idx on public.accounts (organization_id, system_key) where system_key is not null;
select app.add_standard_triggers('public.accounts');

create table public.fiscal_years (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  label text not null,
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
  exclude using gist (organization_id with =, daterange(start_date, end_date, '[]') with &&)
);
-- explain: every posting resolves the period containing its date
create index accounting_periods_lookup_idx on public.accounting_periods (organization_id, start_date, end_date);
create index accounting_periods_fiscal_year_id_idx on public.accounting_periods (fiscal_year_id);
select app.add_standard_triggers('public.accounting_periods');

create table public.journals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  number text,
  journal_date date not null,
  period_id uuid references public.accounting_periods (id),
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'posted', 'reversed')),
  source_type text,
  source_id text,
  narration text not null check (length(narration) between 1 and 500),
  branch_id uuid references public.branches (id),
  currency char(3) not null default 'INR',
  posted_at timestamptz,
  posted_by uuid,
  reversed_by_journal_id uuid references public.journals (id),
  reverses_journal_id uuid references public.journals (id),
  attachment_file_ids uuid[] not null default '{}',
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (status not in ('posted', 'reversed') or (number is not null and period_id is not null and posted_at is not null))
);
comment on table public.journals is 'Journal vouchers. Posted and reversed journals are immutable (trigger); corrections are reversal journals.';
create unique index journals_organization_id_number_key on public.journals (organization_id, number) where number is not null;
-- explain: auto-posting is idempotent per source document
create unique index journals_source_unique_idx on public.journals (organization_id, source_type, source_id) where source_type is not null and source_id is not null;
create index journals_organization_date_idx on public.journals (organization_id, journal_date desc, id desc);
create index journals_period_id_idx on public.journals (period_id);
create index journals_status_idx on public.journals (organization_id, status) where status in ('draft', 'pending_approval');
select app.add_standard_triggers('public.journals');
alter table public.fiscal_years add constraint fiscal_years_closing_journal_id_fkey foreign key (closing_journal_id) references public.journals (id);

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
  narration text,
  created_at timestamptz not null default now(),
  unique (journal_id, line_no),
  check ((debit_minor > 0 and credit_minor = 0) or (credit_minor > 0 and debit_minor = 0))
);
create index journal_lines_journal_id_idx on public.journal_lines (journal_id);
-- explain: general ledger, registers and balances aggregate by account
create index journal_lines_account_idx on public.journal_lines (organization_id, account_id);
-- explain: party statements and aging filter the control accounts by party
create index journal_lines_party_idx on public.journal_lines (organization_id, party_type, party_id) where party_id is not null;

create table public.account_balances (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  account_id uuid not null references public.accounts (id),
  period_id uuid not null references public.accounting_periods (id),
  branch_id uuid,
  is_closing boolean not null default false,
  debit_minor bigint not null default 0,
  credit_minor bigint not null default 0,
  updated_at timestamptz not null default now(),
  unique nulls not distinct (organization_id, account_id, period_id, branch_id, is_closing)
);
comment on table public.account_balances is 'Materialised debit/credit per account, period and branch, maintained by trigger from posted journal lines.';
create index account_balances_period_idx on public.account_balances (organization_id, period_id);

create table public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  account_id uuid not null references public.accounts (id),
  name text not null check (length(name) between 1 and 120),
  bank_name text,
  account_number_masked text,
  ifsc text,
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
create index bank_accounts_organization_id_idx on public.bank_accounts (organization_id);
select app.add_standard_triggers('public.bank_accounts');

create table public.bank_statement_imports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  bank_account_id uuid not null references public.bank_accounts (id) on delete cascade,
  file_id uuid,
  imported_rows integer not null default 0,
  duplicate_rows integer not null default 0,
  status text not null default 'completed' check (status in ('completed', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
create index bank_statement_imports_bank_account_id_idx on public.bank_statement_imports (bank_account_id, created_at desc);
select app.add_standard_triggers('public.bank_statement_imports');

create table public.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.bank_statement_imports (id) on delete cascade,
  bank_account_id uuid not null references public.bank_accounts (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  txn_date date not null,
  narration text not null,
  debit_minor bigint not null default 0,
  credit_minor bigint not null default 0,
  balance_minor bigint,
  currency char(3) not null default 'INR',
  status text not null default 'unmatched' check (status in ('unmatched', 'matched', 'excluded')),
  matched_journal_id uuid references public.journals (id),
  matched_payment_id uuid,
  category_account_id uuid references public.accounts (id),
  fingerprint text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (bank_account_id, fingerprint),
  check (debit_minor >= 0 and credit_minor >= 0)
);
create index bank_statement_lines_lookup_idx on public.bank_statement_lines (organization_id, bank_account_id, txn_date, id);
create index bank_statement_lines_status_idx on public.bank_statement_lines (bank_account_id, status) where status = 'unmatched';
select app.add_standard_triggers('public.bank_statement_lines');

create table public.reconciliation_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  bank_account_id uuid references public.bank_accounts (id) on delete cascade,
  pattern text not null check (length(pattern) between 1 and 200),
  match_type text not null default 'contains' check (match_type in ('contains', 'regex')),
  account_id uuid not null references public.accounts (id),
  party_type text check (party_type is null or party_type in ('customer', 'vendor')),
  priority integer not null default 100,
  is_active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
create index reconciliation_rules_organization_id_idx on public.reconciliation_rules (organization_id, priority);
select app.add_standard_triggers('public.reconciliation_rules');

create table public.reconciliations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  bank_account_id uuid not null references public.bank_accounts (id) on delete cascade,
  statement_date date not null,
  statement_balance_minor bigint not null,
  ledger_balance_minor bigint not null,
  difference_minor bigint not null,
  currency char(3) not null default 'INR',
  status text not null check (status in ('balanced', 'unbalanced')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
create index reconciliations_bank_account_id_idx on public.reconciliations (bank_account_id, statement_date desc);
select app.add_standard_triggers('public.reconciliations');

create table public.recurring_journals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  template jsonb not null,
  schedule text not null,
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
-- explain: the scheduled job scans every organisation for due templates
create index recurring_journals_due_idx on public.recurring_journals (next_run_at) where is_active;
create index recurring_journals_organization_id_idx on public.recurring_journals (organization_id);
select app.add_standard_triggers('public.recurring_journals');

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  fiscal_year_id uuid not null references public.fiscal_years (id) on delete cascade,
  account_id uuid not null references public.accounts (id),
  branch_id uuid references public.branches (id),
  currency char(3) not null default 'INR',
  period_amounts jsonb not null default '{}',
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
  disposal_value_minor bigint,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  check (salvage_minor <= cost_minor)
);
create index fixed_assets_organization_id_idx on public.fixed_assets (organization_id, status);
select app.add_standard_triggers('public.fixed_assets');

create table public.depreciation_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  asset_id uuid not null references public.fixed_assets (id) on delete cascade,
  period_id uuid not null references public.accounting_periods (id),
  period_start date not null,
  amount_minor bigint not null check (amount_minor >= 0),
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

-- TODO(later-multi-currency): model only; journals stay in the ledger currency until the feature is built.
create table public.exchange_rates (
  base char(3) not null,
  quote char(3) not null,
  rate numeric(18, 8) not null check (rate > 0),
  as_of date not null,
  created_at timestamptz not null default now(),
  primary key (base, quote, as_of)
);

-- -----------------------------------------------------------------------------
-- Integrity triggers: balanced journals, immutability of posted journals, locked periods,
-- materialised balances.
-- -----------------------------------------------------------------------------
create or replace function app.acct_check_journal_balanced() returns trigger
language plpgsql as $$
declare
  v_journal_id uuid := case when tg_table_name = 'journals' then new.id else coalesce(new.journal_id, old.journal_id) end;
  v_status text;
  v_debit bigint;
  v_credit bigint;
  v_count integer;
begin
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

-- Deferred so a function can insert the header and the lines before the check runs at commit.
create constraint trigger journal_lines_balanced
  after insert or update or delete on public.journal_lines
  deferrable initially deferred for each row execute function app.acct_check_journal_balanced();
create constraint trigger journals_balanced
  after insert or update of status on public.journals
  deferrable initially deferred for each row
  when (new.status in ('posted', 'reversed'))
  execute function app.acct_check_journal_balanced();

create or replace function app.acct_journals_immutable() returns trigger
language plpgsql as $$
declare
  v_old jsonb;
  v_new jsonb;
begin
  if old.status not in ('posted', 'reversed') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'ACCT_JOURNAL_IMMUTABLE: posted journal % cannot be deleted', old.id;
  end if;
  -- The only legal change is posted -> reversed, stamping the reversing journal.
  v_old := to_jsonb(old) - 'status' - 'reversed_by_journal_id' - 'updated_at' - 'updated_by' - 'version';
  v_new := to_jsonb(new) - 'status' - 'reversed_by_journal_id' - 'updated_at' - 'updated_by' - 'version';
  if v_old <> v_new
     or not (old.status = 'posted' and new.status = 'reversed' and new.reversed_by_journal_id is not null)
     and not (old.status = new.status and old.reversed_by_journal_id is not distinct from new.reversed_by_journal_id) then
    raise exception 'ACCT_JOURNAL_IMMUTABLE: posted journal % never changes; post a reversal', old.id;
  end if;
  return new;
end $$;
create trigger journals_immutable before update or delete on public.journals
  for each row execute function app.acct_journals_immutable();

create or replace function app.acct_journal_lines_immutable() returns trigger
language plpgsql as $$
declare v_status text;
begin
  select status into v_status from public.journals where id = coalesce(old.journal_id, new.journal_id);
  if v_status in ('posted', 'reversed') then
    raise exception 'ACCT_JOURNAL_IMMUTABLE: lines of posted journal % never change', old.journal_id;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger journal_lines_immutable before update or delete on public.journal_lines
  for each row execute function app.acct_journal_lines_immutable();

create or replace function app.acct_refuse_locked_period() returns trigger
language plpgsql as $$
declare v_period public.accounting_periods%rowtype; v_fy_status text;
begin
  if new.status <> 'posted' or (tg_op = 'UPDATE' and old.status = 'posted') then
    return new;
  end if;
  select * into v_period from public.accounting_periods where id = new.period_id;
  if v_period.id is null or v_period.organization_id <> new.organization_id
     or new.journal_date < v_period.start_date or new.journal_date > v_period.end_date then
    raise exception 'ACCT_PERIOD_NOT_FOUND: period % does not contain %', new.period_id, new.journal_date;
  end if;
  if v_period.status = 'locked' then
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

-- Adds one line to the materialised balances (called only for posted journals).
create or replace function app.acct_apply_line_balance(p_line public.journal_lines, p_journal public.journals) returns void
language sql as $$
  insert into public.account_balances (organization_id, account_id, period_id, branch_id, is_closing, debit_minor, credit_minor, updated_at)
  values (p_journal.organization_id, p_line.account_id, p_journal.period_id, coalesce(p_line.branch_id, p_journal.branch_id),
          p_journal.source_type is not distinct from 'fiscal_year_close', p_line.debit_minor, p_line.credit_minor, now())
  on conflict (organization_id, account_id, period_id, branch_id, is_closing) do update
    set debit_minor = public.account_balances.debit_minor + excluded.debit_minor,
        credit_minor = public.account_balances.credit_minor + excluded.credit_minor,
        updated_at = now()
$$;

create or replace function app.acct_balances_on_line_insert() returns trigger
language plpgsql as $$
declare v_journal public.journals%rowtype;
begin
  select * into v_journal from public.journals where id = new.journal_id;
  if v_journal.status = 'posted' then
    perform app.acct_apply_line_balance(new, v_journal);
  end if;
  return new;
end $$;
create trigger journal_lines_apply_balances after insert on public.journal_lines
  for each row execute function app.acct_balances_on_line_insert();

create or replace function app.acct_balances_on_post() returns trigger
language plpgsql as $$
declare v_line public.journal_lines%rowtype;
begin
  if new.status = 'posted' and old.status in ('draft', 'pending_approval') then
    for v_line in select * from public.journal_lines where journal_id = new.id loop
      perform app.acct_apply_line_balance(v_line, new);
    end loop;
  end if;
  return new;
end $$;
create trigger journals_apply_balances after update of status on public.journals
  for each row execute function app.acct_balances_on_post();

-- -----------------------------------------------------------------------------
-- Helpers (app schema)
-- -----------------------------------------------------------------------------
create or replace function app.acct_iso(p_at timestamptz) returns text
language sql immutable as $$ select to_char(p_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;

-- Permission gate shared by the write functions. The service role (event worker, jobs) passes
-- without membership; everyone else needs the permission on the organization.
create or replace function app.acct_require_permission(p_org uuid, p_permission text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_user uuid := auth.uid();
begin
  if auth.role() = 'service_role' then
    return v_user;
  end if;
  if v_user is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not app.has_permission(p_org, p_permission) then
    raise exception 'FORBIDDEN: % required', p_permission using errcode = '42501';
  end if;
  return v_user;
end $$;

-- Reads: ledger.view, platform admins and the service role.
create or replace function app.acct_require_view(p_org uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() = 'service_role' or app.is_platform_admin() then
    return;
  end if;
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not app.has_permission(p_org, 'ledger.view') then
    raise exception 'FORBIDDEN: ledger.view required' using errcode = '42501';
  end if;
end $$;

create or replace function app.acct_journal_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(j) || jsonb_build_object(
    'journal_lines',
    coalesce((select jsonb_agg(to_jsonb(l) order by l.line_no) from public.journal_lines l where l.journal_id = j.id), '[]'::jsonb))
  from public.journals j where j.id = p_id
$$;

-- Same algorithm as the TypeScript `statementFingerprint`: date|narration|debit|credit|balance.
create or replace function app.acct_statement_fingerprint(p_date date, p_narration text, p_debit bigint, p_credit bigint, p_balance bigint) returns text
language sql immutable as $$
  select p_date::text || '|' || lower(trim(regexp_replace(p_narration, '\s+', ' ', 'g'))) || '|' || p_debit::text || '|' || p_credit::text || '|' || coalesce(p_balance::text, '')
$$;

-- Finds or creates the fiscal year (and its twelve calendar-month periods) containing p_date.
create or replace function app.acct_fiscal_year_for(p_org uuid, p_date date) returns public.fiscal_years
language plpgsql security definer set search_path = public as $$
declare
  v_fy public.fiscal_years%rowtype;
  v_start_month integer;
  v_start date;
  v_end date;
  v_label text;
  v_cursor date;
  v_period_end date;
begin
  select * into v_fy from public.fiscal_years where organization_id = p_org and p_date between start_date and end_date;
  if v_fy.id is not null then
    return v_fy;
  end if;
  select coalesce(fiscal_year_start_month, 4) into v_start_month from public.organizations where id = p_org;
  if v_start_month is null then
    raise exception 'NOT_FOUND: organization %', p_org;
  end if;
  v_start := case when extract(month from p_date) >= v_start_month
    then make_date(extract(year from p_date)::int, v_start_month, 1)
    else make_date(extract(year from p_date)::int - 1, v_start_month, 1) end;
  v_end := (v_start + interval '1 year' - interval '1 day')::date;
  v_label := case when v_start_month = 1 then extract(year from v_start)::int::text else app.fiscal_year(p_date, v_start_month) end;
  insert into public.fiscal_years (organization_id, label, start_date, end_date)
  values (p_org, v_label, v_start, v_end)
  on conflict (organization_id, label) do nothing;
  select * into v_fy from public.fiscal_years where organization_id = p_org and label = v_label;
  v_cursor := v_start;
  while v_cursor <= v_end loop
    v_period_end := least((date_trunc('month', v_cursor) + interval '1 month' - interval '1 day')::date, v_end);
    insert into public.accounting_periods (organization_id, fiscal_year_id, start_date, end_date)
    values (p_org, v_fy.id, v_cursor, v_period_end);
    v_cursor := v_period_end + 1;
  end loop;
  return v_fy;
end $$;

create or replace function app.acct_period_for(p_org uuid, p_date date) returns public.accounting_periods
language plpgsql security definer set search_path = public as $$
declare v_fy public.fiscal_years%rowtype; v_period public.accounting_periods%rowtype;
begin
  v_fy := app.acct_fiscal_year_for(p_org, p_date);
  select * into v_period from public.accounting_periods
  where fiscal_year_id = v_fy.id and p_date between start_date and end_date;
  if v_period.id is null then
    raise exception 'ACCT_PERIOD_NOT_FOUND: no period for %', p_date;
  end if;
  return v_period;
end $$;

-- Validates the lines of a journal document (count, one side each, accounts of this org, balance).
create or replace function app.acct_check_lines(p_org uuid, p_lines jsonb) returns void
language plpgsql security definer set search_path = public as $$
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
  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_d := coalesce((v_line ->> 'debitMinor')::bigint, 0);
    v_c := coalesce((v_line ->> 'creditMinor')::bigint, 0);
    if not ((v_d > 0 and v_c = 0) or (v_c > 0 and v_d = 0)) then
      raise exception 'ACCT_JOURNAL_LINE_INVALID: each line carries exactly one positive side';
    end if;
    select * into v_account from public.accounts where id = (v_line ->> 'accountId')::uuid and organization_id = p_org and deleted_at is null;
    if v_account.id is null then
      raise exception 'ACCT_ACCOUNT_NOT_FOUND: %', v_line ->> 'accountId';
    end if;
    if not v_account.is_active then
      raise exception 'ACCT_ACCOUNT_INACTIVE: %', v_account.code;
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
    insert into public.journal_lines (journal_id, organization_id, line_no, account_id, debit_minor, credit_minor, currency, branch_id, party_type, party_id, tax_type, tax_rate_bp, narration)
    values (
      p_journal_id, p_org, v_no, (v_line ->> 'accountId')::uuid,
      coalesce((v_line ->> 'debitMinor')::bigint, 0), coalesce((v_line ->> 'creditMinor')::bigint, 0), p_currency,
      (v_line ->> 'branchId')::uuid, v_line ->> 'partyType', v_line ->> 'partyId', v_line ->> 'taxType',
      (v_line ->> 'taxRateBp')::integer, v_line ->> 'narration');
  end loop;
end $$;

-- Posts a journal document (used by every write function). Idempotent on (sourceType, sourceId);
-- promotes an existing draft / pending journal of the same id. Appends JournalPosted.
create or replace function app.acct_post(p_org uuid, p_journal jsonb, p_actor uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := coalesce((p_journal ->> 'id')::uuid, gen_random_uuid());
  v_existing public.journals%rowtype;
  v_date date := (p_journal ->> 'journalDate')::date;
  v_period public.accounting_periods%rowtype;
  v_fy public.fiscal_years%rowtype;
  v_number text;
  v_currency text := coalesce(p_journal ->> 'currency', 'INR');
  v_source_type text := p_journal ->> 'sourceType';
  v_source_id text := p_journal ->> 'sourceId';
  v_total bigint;
  v_lines jsonb;
begin
  if v_source_type is not null and v_source_id is not null then
    select * into v_existing from public.journals
    where organization_id = p_org and source_type = v_source_type and source_id = v_source_id and status in ('posted', 'reversed');
    if v_existing.id is not null then
      return v_existing.id;
    end if;
  end if;
  select * into v_existing from public.journals where id = v_id for update;
  if v_existing.id is not null then
    if v_existing.organization_id <> p_org then
      raise exception 'ACCT_JOURNAL_NOT_FOUND: %', v_id;
    end if;
    if v_existing.status in ('posted', 'reversed') then
      return v_existing.id;
    end if;
    -- Promote the stored draft: its lines are authoritative.
    select coalesce(jsonb_agg(jsonb_build_object('accountId', account_id, 'debitMinor', debit_minor::text, 'creditMinor', credit_minor::text) order by line_no), '[]'::jsonb)
      into v_lines from public.journal_lines where journal_id = v_id;
    v_date := v_existing.journal_date;
    v_currency := v_existing.currency;
  else
    v_lines := p_journal -> 'lines';
  end if;
  if v_date is null then
    raise exception 'VALIDATION_FAILED: journalDate is required';
  end if;
  perform app.acct_check_lines(p_org, v_lines);
  v_period := app.acct_period_for(p_org, v_date);
  if p_journal ->> 'periodId' is not null and (p_journal ->> 'periodId')::uuid <> v_period.id then
    raise exception 'ACCT_PERIOD_NOT_FOUND: period % does not contain %', p_journal ->> 'periodId', v_date;
  end if;
  if v_period.status = 'locked' then
    raise exception 'ACCT_PERIOD_LOCKED: % is in a locked period', v_date;
  end if;
  select * into v_fy from public.fiscal_years where id = v_period.fiscal_year_id;
  if v_fy.status = 'closed' then
    raise exception 'ACCT_FISCAL_YEAR_CLOSED: % is in a closed fiscal year', v_date;
  end if;
  v_number := app.next_document_number(p_org, 'journal', v_fy.label, 'JV', 4);
  if v_existing.id is not null then
    update public.journals
    set status = 'posted', number = v_number, period_id = v_period.id, posted_at = now(), posted_by = p_actor, updated_by = p_actor
    where id = v_id;
  else
    insert into public.journals (id, organization_id, number, journal_date, period_id, status, source_type, source_id, narration, branch_id, currency,
                                 posted_at, posted_by, reverses_journal_id, attachment_file_ids, created_by, updated_by)
    values (v_id, p_org, v_number, v_date, v_period.id, 'posted', v_source_type, v_source_id, p_journal ->> 'narration', (p_journal ->> 'branchId')::uuid, v_currency,
            now(), p_actor, (p_journal ->> 'reversesJournalId')::uuid,
            coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p_journal -> 'attachmentFileIds', '[]'::jsonb)) x), '{}'),
            p_actor, p_actor);
    perform app.acct_insert_lines(v_id, p_org, v_currency, v_lines);
  end if;
  select coalesce(sum(debit_minor), 0) into v_total from public.journal_lines where journal_id = v_id;
  perform app.append_event('JournalPosted', 1, p_org, p_actor, jsonb_build_object(
    'organizationId', p_org, 'journalId', v_id, 'sourceType', coalesce(v_source_type, 'manual'), 'sourceId', v_source_id,
    'postedAt', app.acct_iso(now()), 'totalDebit', jsonb_build_object('amount', v_total::text, 'currency', v_currency)));
  return v_id;
end $$;

revoke all on function
  app.acct_require_permission(uuid, text), app.acct_require_view(uuid), app.acct_journal_json(uuid),
  app.acct_fiscal_year_for(uuid, date), app.acct_period_for(uuid, date), app.acct_check_lines(uuid, jsonb),
  app.acct_insert_lines(uuid, uuid, text, jsonb), app.acct_post(uuid, jsonb, uuid),
  app.acct_apply_line_balance(public.journal_lines, public.journals)
from public;
grant execute on function app.acct_statement_fingerprint(date, text, bigint, bigint, bigint), app.acct_iso(timestamptz) to authenticated, service_role;
