-- pgTAP: accounting module. Schema and grants; tenant isolation for every table (select, insert,
-- update); and for every SQL function its happy path, permission failure and invariants: balanced
-- journals (deferred trigger), immutability, locked periods and closed years, gapless numbering,
-- source idempotency, the balances read model after posting and reversal, maker-checker, year-end
-- close, statements and reconciliation, fixed assets and the report functions.
begin;
select plan(228);

-- -----------------------------------------------------------------------------
-- Schema, RLS and function hygiene
-- -----------------------------------------------------------------------------
select is(
  (select array_agg(t order by t) from unnest(array[
     'accounts', 'accounting_settings', 'fiscal_years', 'accounting_periods', 'journals', 'journal_lines',
     'account_balances', 'bank_accounts', 'bank_statement_imports', 'bank_statement_lines', 'reconciliation_rules',
     'reconciliations', 'recurring_journals', 'budgets', 'fixed_assets', 'depreciation_entries', 'exchange_rates']) t
   where to_regclass('public.' || t) is not null),
  array['account_balances', 'accounting_periods', 'accounting_settings', 'accounts', 'bank_accounts', 'bank_statement_imports',
        'bank_statement_lines', 'budgets', 'depreciation_entries', 'exchange_rates', 'fiscal_years', 'fixed_assets',
        'journal_lines', 'journals', 'reconciliation_rules', 'reconciliations', 'recurring_journals'],
  'every accounting table exists');
select is(
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
     and c.relname in ('accounts', 'accounting_settings', 'fiscal_years', 'accounting_periods', 'journals', 'journal_lines',
       'account_balances', 'bank_accounts', 'bank_statement_imports', 'bank_statement_lines', 'reconciliation_rules',
       'reconciliations', 'recurring_journals', 'budgets', 'fixed_assets', 'depreciation_entries', 'exchange_rates')),
  0::bigint, 'RLS is enabled on every accounting table');
select is(
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname like 'acct\_%'),
  22::bigint, 'the module exposes 22 public functions');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname like 'acct\_%' and not p.prosecdef),
  null::text[], 'every public function is security definer');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'app') and p.proname like 'acct\_%' and p.prosecdef
     and not coalesce(p.proconfig @> array['search_path=public'], false)),
  null::text[], 'every security definer function pins search_path = public');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname like 'acct\_%'
     and p.prosrc !~ 'acct_require_(permission|view|any)|has_permission'),
  null::text[], 'every public function checks a permission (app.has_permission through the acct_require helpers)');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname in ('acct_require_permission', 'acct_require_view', 'acct_require_any', 'acct_can_view')
     and p.prosrc !~ 'has_permission|acct_can_view'),
  null::text[], 'the permission helpers delegate to app.has_permission');
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'app') and p.proname like 'acct\_%' and has_function_privilege('anon', p.oid, 'execute')),
  'anon cannot execute any accounting function');
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'app') and p.proname like 'acct\_%' and has_function_privilege('public', p.oid, 'execute')),
  'PUBLIC cannot execute any accounting function');
select is(
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname like 'acct\_%' and has_function_privilege('authenticated', p.oid, 'execute')
     and has_function_privilege('service_role', p.oid, 'execute')),
  22::bigint, 'members and the worker execute the 22 public functions (each checks permissions inside)');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname like 'acct\_%' and has_function_privilege('authenticated', p.oid, 'execute')),
  array['acct_account_type', 'acct_can_view'], 'members execute only the two helpers that policies and guards evaluate');
select has_trigger('public', 'journal_lines', 'journal_lines_balanced', 'deferred balance trigger on journal lines');
select has_trigger('public', 'journals', 'journals_immutable', 'immutability trigger on journals');
select has_trigger('public', 'journals', 'journals_refuse_locked_period', 'locked-period trigger on journals');
select ok((select tgdeferrable and tginitdeferred from pg_trigger where tgname = 'journal_lines_balanced'),
  'the balance check is deferrable initially deferred');

-- -----------------------------------------------------------------------------
-- Fixtures: two tenants with a chart, members, settings, periods and one row of every table
-- -----------------------------------------------------------------------------
select tests.two_tenants('acct') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.default_branch(:'org_a'::uuid) as branch_a \gset
select tests.default_branch(:'org_b'::uuid) as branch_b \gset
select tests.create_user('acct-accountant@example.com') as accountant_a \gset
select tests.add_member(:'org_a'::uuid, :'accountant_a'::uuid, 'accountant');
select tests.create_user('acct-accountant-2@example.com') as accountant_a2 \gset
select tests.add_member(:'org_a'::uuid, :'accountant_a2'::uuid, 'accountant');
select tests.create_user('acct-viewer@example.com') as viewer_a \gset
select tests.add_member(:'org_a'::uuid, :'viewer_a'::uuid, 'viewer');
select tests.create_user('acct-cashier@example.com') as cashier_a \gset
select tests.add_member(:'org_a'::uuid, :'cashier_a'::uuid, 'cashier');

select $j$[
  {"code":"1000","name":"Cash in Hand","type":"asset","group_key":"cash","system_key":"cash","normal_balance":"debit","is_cash":true},
  {"code":"1100","name":"Bank Account","type":"asset","group_key":"bank","system_key":"bank","normal_balance":"debit","is_bank":true},
  {"code":"1200","name":"Accounts Receivable","type":"asset","group_key":"receivables","system_key":"ar","normal_balance":"debit"},
  {"code":"1500","name":"Fixed Assets","type":"asset","group_key":"fixed_assets","system_key":"fixed_assets","normal_balance":"debit"},
  {"code":"1510","name":"Accumulated Depreciation","type":"asset","group_key":"fixed_assets","system_key":"accumulated_depreciation","normal_balance":"credit"},
  {"code":"2000","name":"Accounts Payable","type":"liability","group_key":"payables","system_key":"ap","normal_balance":"credit"},
  {"code":"3100","name":"Opening Balance Equity","type":"equity","group_key":"equity","system_key":"opening_balance_equity","normal_balance":"credit"},
  {"code":"3200","name":"Retained Earnings","type":"equity","group_key":"retained_earnings","system_key":"retained_earnings","normal_balance":"credit"},
  {"code":"4000","name":"Sales","type":"income","group_key":"sales","system_key":"sales","normal_balance":"credit"},
  {"code":"4320","name":"Profit on Sale of Assets","type":"income","group_key":"other_income","system_key":"asset_disposal","normal_balance":"credit"},
  {"code":"5110","name":"Rent","type":"expense","group_key":"operating_expenses","system_key":"expense_rent","normal_balance":"debit"},
  {"code":"5200","name":"Depreciation","type":"expense","group_key":"operating_expenses","system_key":"depreciation_expense","normal_balance":"debit"}
]$j$ as chart \gset

select tests.authenticate_as(:'owner_a'::uuid);
select (public.acct_initialize_chart(:'org_a'::uuid, :'chart'::jsonb) ->> 'created')::int as created_a \gset
select tests.clear_auth();
select public.acct_initialize_chart(:'org_b'::uuid, :'chart'::jsonb);
select id as cash_a from public.accounts where organization_id = :'org_a'::uuid and system_key = 'cash' \gset
select id as bank_a from public.accounts where organization_id = :'org_a'::uuid and system_key = 'bank' \gset
select id as ar_a from public.accounts where organization_id = :'org_a'::uuid and system_key = 'ar' \gset
select id as sales_a from public.accounts where organization_id = :'org_a'::uuid and system_key = 'sales' \gset
select id as rent_a from public.accounts where organization_id = :'org_a'::uuid and system_key = 'expense_rent' \gset
select id as retained_a from public.accounts where organization_id = :'org_a'::uuid and system_key = 'retained_earnings' \gset
select id as fixed_a from public.accounts where organization_id = :'org_a'::uuid and system_key = 'fixed_assets' \gset
select id as accum_a from public.accounts where organization_id = :'org_a'::uuid and system_key = 'accumulated_depreciation' \gset
select id as dep_a from public.accounts where organization_id = :'org_a'::uuid and system_key = 'depreciation_expense' \gset
select id as gain_a from public.accounts where organization_id = :'org_a'::uuid and system_key = 'asset_disposal' \gset
select id as bank_b from public.accounts where organization_id = :'org_b'::uuid and system_key = 'bank' \gset
select id as rent_b from public.accounts where organization_id = :'org_b'::uuid and system_key = 'expense_rent' \gset
select id as sales_b from public.accounts where organization_id = :'org_b'::uuid and system_key = 'sales' \gset

-- B's rows, written in the service context (the worker): one per table
select (public.acct_post_journal(:'org_b'::uuid, jsonb_build_object(
  'journalDate', '2026-04-05', 'narration', 'B rent', 'sourceType', 'manual',
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'rent_b', 'debitMinor', '50000'),
                             jsonb_build_object('accountId', :'bank_b', 'creditMinor', '50000')))) ->> 'id') as journal_b \gset
select public.acct_save_draft_journal(:'org_b'::uuid, jsonb_build_object(
  'journalDate', '2026-04-07', 'narration', 'B draft', 'sourceType', 'manual', 'status', 'draft', 'version', 1,
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'rent_b', 'debitMinor', '700'),
                             jsonb_build_object('accountId', :'bank_b', 'creditMinor', '700')))) ->> 'id' as draft_b \gset
select id as period_b from public.accounting_periods where organization_id = :'org_b'::uuid and start_date = '2026-04-01' \gset
select id as fy_b from public.fiscal_years where organization_id = :'org_b'::uuid \gset
select public.acct_create_bank_account(:'org_b'::uuid,
  jsonb_build_object('name', 'B Bank', 'accountId', :'bank_b', 'openingBalanceMinor', '0', 'currency', 'INR')) ->> 'id' as bankacc_b \gset
select public.acct_import_statement(:'org_b'::uuid, :'bankacc_b'::uuid,
  '[{"txnDate":"2026-04-06","narration":"B line","debitMinor":"100","creditMinor":"0","balanceMinor":null}]'::jsonb) as import_b_doc \gset
select (:'import_b_doc'::jsonb -> 'import' ->> 'id') as import_b, (:'import_b_doc'::jsonb -> 'lines' -> 0 ->> 'id') as line_b \gset
insert into public.reconciliation_rules (organization_id, pattern, account_id) values (:'org_b'::uuid, 'b-rule', :'rent_b'::uuid);
select id as rule_b from public.reconciliation_rules where organization_id = :'org_b'::uuid \gset
select public.acct_reconcile(:'org_b'::uuid, :'bankacc_b'::uuid, '2026-04-30', 0) ->> 'id' as recon_b \gset
insert into public.recurring_journals (organization_id, name, template, schedule, start_date, next_run_at)
values (:'org_b'::uuid, 'B recurring', '{"narration":"x","currency":"INR","lines":[{},{}]}', 'FREQ=MONTHLY;INTERVAL=1', '2026-05-01', '2026-05-01');
select id as recurring_b from public.recurring_journals where organization_id = :'org_b'::uuid \gset
insert into public.budgets (organization_id, fiscal_year_id, account_id, period_amounts)
values (:'org_b'::uuid, :'fy_b'::uuid, :'rent_b'::uuid, '{"2026-04":"50000"}');
select id as budget_b from public.budgets where organization_id = :'org_b'::uuid \gset
select public.acct_add_fixed_asset(:'org_b'::uuid, jsonb_build_object(
  'name', 'B Laptop', 'assetAccountId', (select id from public.accounts where organization_id = :'org_b'::uuid and system_key = 'fixed_assets'),
  'depreciationAccountId', (select id from public.accounts where organization_id = :'org_b'::uuid and system_key = 'depreciation_expense'),
  'accumulatedAccountId', (select id from public.accounts where organization_id = :'org_b'::uuid and system_key = 'accumulated_depreciation'),
  'costMinor', '1200000', 'salvageMinor', '0', 'currency', 'INR', 'purchaseDate', '2026-04-01', 'method', 'slm', 'lifeYears', 1)) ->> 'id' as asset_b \gset
select public.acct_record_depreciation(:'org_b'::uuid, :'asset_b'::uuid, :'period_b'::uuid, 100000,
  '{"journalDate":"2026-04-30","narration":"B depreciation"}'::jsonb) -> 'entry' ->> 'id' as dep_entry_b \gset
select public.acct_save_settings(:'org_b'::uuid, false, 25, 0) ->> 'version' as settings_b_version \gset
insert into public.exchange_rates (base, quote, rate, as_of) values ('USD', 'INR', 83.12345678, '2026-04-01');

-- -----------------------------------------------------------------------------
-- Tenant isolation: owner A reads none of B's rows ...
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.accounts where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B accounts');
select is((select count(*) from public.accounts where organization_id = :'org_a'::uuid), 12::bigint, 'A reads its own chart');
select is((select count(*) from public.accounting_settings where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B settings');
select is((select count(*) from public.fiscal_years where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B fiscal years');
select is((select count(*) from public.accounting_periods where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B periods');
select is((select count(*) from public.journals where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B journals');
select is((select count(*) from public.journal_lines where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B journal lines');
select is((select count(*) from public.account_balances where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B balances');
select is((select count(*) from public.bank_accounts where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B bank accounts');
select is((select count(*) from public.bank_statement_imports where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B statement imports');
select is((select count(*) from public.bank_statement_lines where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B statement lines');
select is((select count(*) from public.reconciliation_rules where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B rules');
select is((select count(*) from public.reconciliations where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B reconciliations');
select is((select count(*) from public.recurring_journals where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B recurring journals');
select is((select count(*) from public.budgets where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B budgets');
select is((select count(*) from public.fixed_assets where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B fixed assets');
select is((select count(*) from public.depreciation_entries where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B depreciation');
select is((select count(*) from public.exchange_rates), 1::bigint, 'exchange rates are shared market data every member reads');

-- ... cannot insert rows for B ...
select throws_ok(format($$insert into public.accounts (organization_id, code, name, type, group_key, normal_balance) values (%L, '9999', 'Sneaky', 'expense', 'ops', 'debit')$$, :'org_b'),
  '42501', null, 'A cannot insert accounts for B');
select throws_ok(format($$insert into public.accounting_settings (organization_id) values (%L)$$, :'org_b'),
  '42501', null, 'A cannot insert settings for B');
select throws_ok(format($$insert into public.fiscal_years (organization_id, label, start_date, end_date) values (%L, '2030-31', '2030-04-01', '2031-03-31')$$, :'org_b'),
  '42501', null, 'A cannot insert fiscal years for B');
select throws_ok(format($$insert into public.accounting_periods (organization_id, fiscal_year_id, start_date, end_date) values (%L, %L, '2030-04-01', '2030-04-30')$$, :'org_b', :'fy_b'),
  '42501', null, 'A cannot insert periods for B');
select throws_ok(format($$insert into public.journals (organization_id, journal_date, narration) values (%L, '2026-04-05', 'Sneaky')$$, :'org_b'),
  '42501', null, 'A cannot insert journals for B');
select throws_ok(format($$insert into public.journal_lines (journal_id, organization_id, line_no, account_id, debit_minor) values (%L, %L, 9, %L, 1)$$, :'draft_b', :'org_b', :'rent_b'),
  '42501', null, 'A cannot insert journal lines for B');
select throws_ok(format($$insert into public.account_balances (organization_id, account_id, period_id, debit_minor) values (%L, %L, %L, 1)$$, :'org_b', :'rent_b', :'period_b'),
  '42501', null, 'A cannot insert balances for B');
select throws_ok(format($$insert into public.bank_accounts (organization_id, account_id, name) values (%L, %L, 'Sneaky')$$, :'org_b', :'rent_b'),
  '42501', null, 'A cannot insert bank accounts for B');
select throws_ok(format($$insert into public.bank_statement_imports (organization_id, bank_account_id) values (%L, %L)$$, :'org_b', :'bankacc_b'),
  '42501', null, 'A cannot insert statement imports for B');
select throws_ok(format($$insert into public.bank_statement_lines (import_id, bank_account_id, organization_id, txn_date, narration, debit_minor, fingerprint) values (%L, %L, %L, '2026-04-07', 'x', 1, 'fp')$$, :'import_b', :'bankacc_b', :'org_b'),
  '42501', null, 'A cannot insert statement lines for B');
select throws_ok(format($$insert into public.reconciliation_rules (organization_id, pattern, account_id) values (%L, 'x', %L)$$, :'org_b', :'rent_b'),
  '42501', null, 'A cannot insert rules for B');
select throws_ok(format($$insert into public.reconciliations (organization_id, bank_account_id, statement_date, statement_balance_minor, ledger_balance_minor, difference_minor, status) values (%L, %L, '2026-04-30', 0, 0, 0, 'unbalanced')$$, :'org_b', :'bankacc_b'),
  '42501', null, 'A cannot insert reconciliations for B');
select throws_ok(format($$insert into public.recurring_journals (organization_id, name, template, schedule, start_date, next_run_at) values (%L, 'x', '{"lines":[{},{}]}', 'FREQ=DAILY;INTERVAL=1', '2026-05-01', '2026-05-01')$$, :'org_b'),
  '42501', null, 'A cannot insert recurring journals for B');
select throws_ok(format($$insert into public.budgets (organization_id, fiscal_year_id, account_id) values (%L, %L, %L)$$, :'org_b', :'fy_b', :'sales_b'),
  '42501', null, 'A cannot insert budgets for B');
select throws_ok(format($$insert into public.fixed_assets (organization_id, name, asset_account_id, depreciation_account_id, accumulated_account_id, cost_minor, purchase_date, method, life_years) values (%L, 'x', %L, %L, %L, 1, '2026-04-01', 'slm', 1)$$, :'org_b', :'rent_b', :'rent_b', :'rent_b'),
  '42501', null, 'A cannot insert fixed assets for B');
select throws_ok(format($$insert into public.depreciation_entries (organization_id, asset_id, period_id, period_start, amount_minor, journal_id) values (%L, %L, %L, '2026-05-01', 1, %L)$$, :'org_b', :'asset_b', :'period_b', :'journal_b'),
  '42501', null, 'A cannot insert depreciation entries for B');
select throws_ok($$insert into public.exchange_rates (base, quote, rate, as_of) values ('EUR', 'INR', 90, '2026-04-01')$$,
  '42501', null, 'members cannot write the exchange-rate model');

-- ... and cannot change B's rows (updates match nothing)
update public.accounts set name = 'Hacked' where organization_id = :'org_b'::uuid;
update public.accounting_settings set require_journal_approval = true where organization_id = :'org_b'::uuid;
update public.fiscal_years set label = 'hacked' where organization_id = :'org_b'::uuid;
update public.accounting_periods set status = 'locked', locked_at = now() where organization_id = :'org_b'::uuid;
update public.journals set narration = 'Hacked' where organization_id = :'org_b'::uuid;
update public.journal_lines set narration = 'Hacked' where organization_id = :'org_b'::uuid;
update public.journals set narration = 'Hacked draft' where id = :'draft_b'::uuid;
update public.account_balances set debit_minor = 0 where organization_id = :'org_b'::uuid;
update public.bank_accounts set name = 'Hacked' where organization_id = :'org_b'::uuid;
update public.bank_statement_imports set imported_rows = 99 where organization_id = :'org_b'::uuid;
update public.bank_statement_lines set narration = 'Hacked' where organization_id = :'org_b'::uuid;
update public.reconciliation_rules set pattern = 'hacked' where organization_id = :'org_b'::uuid;
update public.reconciliations set status = 'balanced' where organization_id = :'org_b'::uuid;
update public.recurring_journals set name = 'Hacked' where organization_id = :'org_b'::uuid;
update public.budgets set period_amounts = '{}' where organization_id = :'org_b'::uuid;
update public.fixed_assets set name = 'Hacked' where organization_id = :'org_b'::uuid;
update public.depreciation_entries set amount_minor = 1 where organization_id = :'org_b'::uuid;
update public.exchange_rates set rate = 1 where base = 'USD';
select tests.clear_auth();
select is((select name from public.accounts where id = :'bank_b'::uuid), 'Bank Account', 'cross-tenant account update is a no-op');
select is((select require_journal_approval from public.accounting_settings where organization_id = :'org_b'::uuid), false, 'cross-tenant settings update is a no-op');
select is((select label from public.fiscal_years where id = :'fy_b'::uuid), '2026-27', 'cross-tenant fiscal year update is a no-op');
select is((select status from public.accounting_periods where id = :'period_b'::uuid), 'open', 'cross-tenant period update is a no-op');
select is((select narration from public.journals where id = :'journal_b'::uuid), 'B rent', 'cross-tenant journal update is a no-op');
select is((select count(*) from public.journal_lines where organization_id = :'org_b'::uuid and narration = 'Hacked'), 0::bigint, 'cross-tenant line update is a no-op');
select is((select narration from public.journals where id = :'draft_b'::uuid), 'B draft', 'cross-tenant draft update is a no-op');
select is((select sum(debit_minor) from public.account_balances where organization_id = :'org_b'::uuid and account_id = :'rent_b'::uuid), 50000::numeric, 'cross-tenant balance update is a no-op');
select is((select name from public.bank_accounts where id = :'bankacc_b'::uuid), 'B Bank', 'cross-tenant bank account update is a no-op');
select is((select imported_rows from public.bank_statement_imports where id = :'import_b'::uuid), 1, 'cross-tenant import update is a no-op');
select is((select narration from public.bank_statement_lines where id = :'line_b'::uuid), 'B line', 'cross-tenant statement line update is a no-op');
select is((select pattern from public.reconciliation_rules where id = :'rule_b'::uuid), 'b-rule', 'cross-tenant rule update is a no-op');
select is((select status from public.reconciliations where id = :'recon_b'::uuid), 'unbalanced', 'cross-tenant reconciliation update is a no-op');
select is((select name from public.recurring_journals where id = :'recurring_b'::uuid), 'B recurring', 'cross-tenant recurring journal update is a no-op');
select is((select period_amounts from public.budgets where id = :'budget_b'::uuid), '{"2026-04":"50000"}'::jsonb, 'cross-tenant budget update is a no-op');
select is((select name from public.fixed_assets where id = :'asset_b'::uuid), 'B Laptop', 'cross-tenant fixed asset update is a no-op');
select is((select amount_minor from public.depreciation_entries where id = :'dep_entry_b'::uuid), 100000::bigint, 'cross-tenant depreciation update is a no-op');
select is((select rate from public.exchange_rates where base = 'USD'), 83.12345678::numeric, 'members cannot change exchange rates');

-- Through the functions too: A's permissions never reach B
select tests.authenticate_as(:'owner_a'::uuid);
select throws_like(format($$select public.acct_post_journal(%L, '{}'::jsonb)$$, :'org_b'), 'FORBIDDEN%', 'A cannot post journals into B');
select throws_like(format($$select public.acct_trial_balance(%L, null, '2026-12-31')$$, :'org_b'), 'FORBIDDEN%', 'A cannot read B trial balance');
select throws_like(format($$select public.acct_reverse_journal(%L, '2026-04-30', 'x')$$, :'journal_b'), 'FORBIDDEN%', 'A cannot reverse B journals');
select throws_like(format($$select public.acct_lock_period(%L)$$, :'period_b'), 'FORBIDDEN%', 'A cannot lock B periods');
select throws_like(format($$select public.acct_match_statement_line(%L, 'exclude')$$, :'line_b'), 'FORBIDDEN%', 'A cannot match B statement lines');
select throws_like(format($$select public.acct_close_fiscal_year(%L)$$, :'fy_b'), 'FORBIDDEN%', 'A cannot close B fiscal years');
select tests.clear_auth();

-- Anonymous callers never reach the books
select tests.authenticate_as_anon();
select throws_ok('select count(*) from public.journals', '42501', null, 'anon cannot read journals');
select throws_ok(format('select public.acct_trial_balance(%L, null, %L)', :'org_a', '2026-12-31'), '42501', null, 'anon cannot run report functions');
select tests.clear_auth();

-- Platform admins read every tenant's books (support, accountant workspace)
select tests.create_user('acct-platform-admin@example.com') as padmin \gset
insert into public.platform_admins (user_id) values (:'padmin'::uuid);
select tests.authenticate_as(:'padmin'::uuid);
select is((select count(*) from public.journals where organization_id = :'org_b'::uuid), 3::bigint, 'platform admin reads B journals');
select is(jsonb_array_length(public.acct_trial_balance(:'org_b'::uuid, null, '2026-12-31')), 4, 'platform admin runs B reports');
select throws_like(format($$select public.acct_post_journal(%L, '{}'::jsonb)$$, :'org_b'), 'FORBIDDEN%', 'platform admins do not post');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Chart of accounts and the accounts guard
-- -----------------------------------------------------------------------------
select is(:created_a, 12, 'acct_initialize_chart seeds the chart');
select tests.authenticate_as(:'owner_a'::uuid);
select is((public.acct_initialize_chart(:'org_a'::uuid, :'chart'::jsonb) ->> 'created')::int, 0, 'acct_initialize_chart is idempotent');
select is((public.acct_initialize_chart(:'org_a'::uuid,
  '[{"code":"1105","name":"Another bank","type":"asset","group_key":"bank","system_key":"bank","normal_balance":"debit","is_bank":true}]'::jsonb) ->> 'created')::int,
  0, 'a role already mapped is never seeded twice');
insert into public.accounts (organization_id, code, name, type, group_key, normal_balance, system_key)
values (:'org_a'::uuid, '5199', 'Courier', 'expense', 'operating_expenses', 'debit', 'expense_courier');
select is((select system_key from public.accounts where organization_id = :'org_a'::uuid and code = '5199'), 'expense_courier', 'members add custom accounts with an expense role');
select throws_like(format($$insert into public.accounts (organization_id, code, name, type, group_key, normal_balance, is_system, system_key) values (%L, '5198', 'Fake AR', 'asset', 'receivables', 'debit', true, 'ar')$$, :'org_a'),
  'FORBIDDEN%', 'members cannot create system accounts');
select throws_like(format($$update public.accounts set type = 'liability', normal_balance = 'credit' where id = %L$$, :'rent_a'),
  'FORBIDDEN%', 'an account never changes type');
select throws_like(format($$update public.accounts set is_active = false where id = %L$$, :'rent_a'),
  'ACCT_SYSTEM_ACCOUNT_PROTECTED%', 'system accounts cannot be deactivated');
update public.accounts set name = 'Shop Rent' where id = :'rent_a'::uuid;
select is((select name from public.accounts where id = :'rent_a'::uuid), 'Shop Rent', 'system accounts can be renamed');
select throws_like(format($$insert into public.accounts (organization_id, code, name, type, group_key, normal_balance, parent_id) values (%L, '5197', 'Child', 'expense', 'ops', 'debit', %L)$$, :'org_a', :'sales_a'),
  'ACCT_INVALID_ACCOUNT%', 'a parent must share the type');
select tests.clear_auth();
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like(format($$select public.acct_initialize_chart(%L, '[]'::jsonb)$$, :'org_a'), 'FORBIDDEN%', 'viewers cannot initialise the chart');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Posting: numbering, events, balances, validation and idempotency
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'accountant_a'::uuid);
select public.acct_post_journal(:'org_a'::uuid, jsonb_build_object(
  'journalDate', '2026-04-10', 'narration', 'April rent', 'sourceType', 'manual', 'correlationId', 'corr-rent',
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'rent_a', 'debitMinor', '1000000'),
                             jsonb_build_object('accountId', :'bank_a', 'creditMinor', '1000000')))) as rent_doc \gset
select (:'rent_doc'::jsonb ->> 'id') as rent_journal \gset
select is(:'rent_doc'::jsonb ->> 'status', 'posted', 'acct_post_journal posts');
select is(:'rent_doc'::jsonb ->> 'number', 'JV/2026-27/0001', 'the first journal of the year is JV/2026-27/0001');
select is(jsonb_array_length(:'rent_doc'::jsonb -> 'journal_lines'), 2, 'the journal comes back with its lines');
select is((:'rent_doc'::jsonb ->> 'posted_by')::uuid, :'accountant_a'::uuid, 'the poster is stamped');
select public.acct_post_journal(:'org_a'::uuid, jsonb_build_object(
  'journalDate', '2026-04-11', 'narration', 'Cash sale', 'sourceType', 'manual', 'branchId', :'branch_a',
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'cash_a', 'debitMinor', '250000'),
                             jsonb_build_object('accountId', :'sales_a', 'creditMinor', '250000')))) ->> 'number' as second_number \gset
select is(:'second_number'::text, 'JV/2026-27/0002', 'numbers are gapless and sequential');
select throws_like(format($$select public.acct_post_journal(%L, %L::jsonb)$$, :'org_a', jsonb_build_object(
  'journalDate', '2026-04-12', 'narration', 'Unbalanced', 'sourceType', 'manual',
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'rent_a', 'debitMinor', '100'),
                             jsonb_build_object('accountId', :'bank_a', 'creditMinor', '99')))),
  'ACCT_JOURNAL_UNBALANCED%', 'an unbalanced journal is refused');
select throws_like(format($$select public.acct_post_journal(%L, %L::jsonb)$$, :'org_a', jsonb_build_object(
  'journalDate', '2026-04-12', 'narration', 'One line', 'sourceType', 'manual',
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'rent_a', 'debitMinor', '100')))),
  'ACCT_JOURNAL_TOO_FEW_LINES%', 'a one-line journal is refused');
select throws_like(format($$select public.acct_post_journal(%L, %L::jsonb)$$, :'org_a', jsonb_build_object(
  'journalDate', '2026-04-12', 'narration', 'Both sides', 'sourceType', 'manual',
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'rent_a', 'debitMinor', '100', 'creditMinor', '100'),
                             jsonb_build_object('accountId', :'bank_a', 'creditMinor', '100')))),
  'ACCT_JOURNAL_LINE_INVALID%', 'a line with both sides is refused');
select throws_like(format($$select public.acct_post_journal(%L, %L::jsonb)$$, :'org_a', jsonb_build_object(
  'journalDate', '2026-04-12', 'narration', 'Foreign account', 'sourceType', 'manual',
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'rent_b', 'debitMinor', '100'),
                             jsonb_build_object('accountId', :'bank_a', 'creditMinor', '100')))),
  'ACCT_ACCOUNT_NOT_FOUND%', 'another organization''s account is refused');
select throws_like(format($$select public.acct_post_journal(%L, %L::jsonb)$$, :'org_a', jsonb_build_object(
  'journalDate', '2026-04-12', 'narration', 'Pre-empting an invoice', 'sourceType', 'invoice', 'sourceId', 'inv-1',
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'ar_a', 'debitMinor', '100'),
                             jsonb_build_object('accountId', :'sales_a', 'creditMinor', '100')))),
  'VALIDATION_FAILED%', 'members cannot post event-sourced journals');
select throws_like(format($$select public.acct_post_journal(%L, %L::jsonb)$$, :'org_a', jsonb_build_object(
  'journalDate', '2026-04-12', 'narration', 'Fake closing', 'sourceType', 'fiscal_year_close', 'sourceId', 'x',
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'sales_a', 'debitMinor', '100'),
                             jsonb_build_object('accountId', :'retained_a', 'creditMinor', '100')))),
  'VALIDATION_FAILED%', 'nobody posts system journal types through acct_post_journal');
select throws_ok(format($$insert into public.journals (organization_id, journal_date, narration) values (%L, '2026-04-12', 'Direct')$$, :'org_a'),
  '42501', null, 'members never insert journals directly');
select tests.clear_auth();

select is((select count(*) from public.outbox_events where name = 'JournalPosted' and organization_id = :'org_a'::uuid), 2::bigint, 'JournalPosted is appended once per posting');
select is((select correlation_id from public.outbox_events where name = 'JournalPosted' and payload ->> 'journalId' = :'rent_journal'), 'corr-rent', 'the event carries the request correlation id');
select is((select payload -> 'totalDebit' ->> 'amount' from public.outbox_events where name = 'JournalPosted' and payload ->> 'journalId' = :'rent_journal'), '1000000', 'the event carries the journal total');
select is((select debit_minor from public.account_balances where organization_id = :'org_a'::uuid and account_id = :'rent_a'::uuid), 1000000::bigint, 'account_balances follows the posting');
select is((select branch_id from public.account_balances where organization_id = :'org_a'::uuid and account_id = :'sales_a'::uuid), :'branch_a'::uuid, 'balances keep the branch of the line or journal');

-- The worker (service context) posts event journals idempotently per source document
select public.acct_post_journal(:'org_a'::uuid, jsonb_build_object(
  'journalDate', '2026-04-15', 'narration', 'Invoice INV/1', 'sourceType', 'invoice', 'sourceId', 'inv-1',
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'ar_a', 'debitMinor', '118000', 'partyType', 'customer', 'partyId', 'cust-1'),
                             jsonb_build_object('accountId', :'sales_a', 'creditMinor', '118000')))) ->> 'id' as invoice_journal \gset
select is(public.acct_post_journal(:'org_a'::uuid, jsonb_build_object(
  'journalDate', '2026-04-16', 'narration', 'Invoice INV/1 again', 'sourceType', 'invoice', 'sourceId', 'inv-1',
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'ar_a', 'debitMinor', '999'),
                             jsonb_build_object('accountId', :'sales_a', 'creditMinor', '999')))) ->> 'id', :'invoice_journal', 'a redelivered source returns the first journal');
select is((select count(*) from public.journals where organization_id = :'org_a'::uuid and source_type = 'invoice'), 1::bigint, 'the redelivery stores nothing');
select is((select max(number) from public.journals where organization_id = :'org_a'::uuid), 'JV/2026-27/0003', 'the redelivery consumes no number');
select lives_ok('set constraints all immediate', 'every journal posted so far passes the deferred balance check');

-- -----------------------------------------------------------------------------
-- Database-level invariants: the deferred balance trigger and immutability
-- -----------------------------------------------------------------------------
select throws_like(format($sql$do $do$
  declare v_id uuid := gen_random_uuid(); v_period uuid := (select id from public.accounting_periods where organization_id = %1$L and start_date = '2026-04-01');
  begin
    insert into public.journals (id, organization_id, journal_date, narration, period_id) values (v_id, %1$L, '2026-04-20', 'Bypass', v_period);
    insert into public.journal_lines (journal_id, organization_id, line_no, account_id, debit_minor) values (v_id, %1$L, 1, %2$L, 500);
    insert into public.journal_lines (journal_id, organization_id, line_no, account_id, credit_minor) values (v_id, %1$L, 2, %3$L, 400);
    update public.journals set status = 'posted', number = 'JV/X/1', posted_at = now() where id = v_id;
    set constraints all immediate;
  end $do$$sql$, :'org_a', :'rent_a', :'bank_a'),
  'ACCT_JOURNAL_UNBALANCED%', 'the deferred trigger refuses an unbalanced posted journal written around the functions');
select throws_like(format($$update public.journals set narration = 'Edited' where id = %L$$, :'rent_journal'),
  'ACCT_JOURNAL_IMMUTABLE%', 'a posted journal cannot be edited');
select throws_like(format($$delete from public.journals where id = %L$$, :'rent_journal'),
  'ACCT_JOURNAL_IMMUTABLE%', 'a posted journal cannot be deleted');
select throws_like(format($$update public.journal_lines set debit_minor = 1 where journal_id = %L and line_no = 1$$, :'rent_journal'),
  'ACCT_JOURNAL_IMMUTABLE%', 'lines of a posted journal cannot be edited');
select throws_like(format($$insert into public.journal_lines (journal_id, organization_id, line_no, account_id, debit_minor) values (%L, %L, 3, %L, 1)$$, :'rent_journal', :'org_a', :'rent_a'),
  'ACCT_JOURNAL_IMMUTABLE%', 'no line is ever added to a posted journal');
select throws_like(format($$delete from public.journal_lines where journal_id = %L$$, :'rent_journal'),
  'ACCT_JOURNAL_IMMUTABLE%', 'lines of a posted journal cannot be deleted');

-- -----------------------------------------------------------------------------
-- Periods: ensure, lock, unlock; a locked period refuses postings
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'viewer_a'::uuid);
select public.acct_ensure_period(:'org_a'::uuid, '2026-06-15') as ensured \gset
select is(:'ensured'::jsonb -> 'period' ->> 'start_date', '2026-06-01', 'acct_ensure_period returns the month of the date');
select is(:'ensured'::jsonb -> 'fiscal_year' ->> 'label', '2026-27', 'and its fiscal year');
select throws_like(format($$select public.acct_lock_period(%L)$$, :'ensured'::jsonb -> 'period' ->> 'id'), 'FORBIDDEN%', 'viewers cannot lock periods');
select tests.clear_auth();
select is((select count(*) from public.accounting_periods p join public.fiscal_years f on f.id = p.fiscal_year_id
           where f.organization_id = :'org_a'::uuid and f.label = '2026-27'), 12::bigint, 'a fiscal year has twelve calendar-month periods');
select tests.authenticate_as(:'cashier_a'::uuid);
select throws_like(format($$select public.acct_ensure_period(%L, '2026-06-15')$$, :'org_a'), 'FORBIDDEN%', 'members without an accounting permission cannot create years');
select tests.clear_auth();

select id as june_a, version as june_version from public.accounting_periods where organization_id = :'org_a'::uuid and start_date = '2026-06-01' \gset
select tests.authenticate_as(:'accountant_a'::uuid);
select public.acct_lock_period(:'june_a'::uuid, :june_version, 'corr-lock') as locked_june \gset
select is(:'locked_june'::jsonb ->> 'status', 'locked', 'acct_lock_period locks');
select is((:'locked_june'::jsonb ->> 'locked_by')::uuid, :'accountant_a'::uuid, 'the locker is stamped');
select throws_like(format($$select public.acct_lock_period(%L, %s)$$, :'june_a', :june_version), 'CONFLICT%', 'a stale version is a CONFLICT');
select throws_like(format($$select public.acct_lock_period(%L)$$, :'june_a'), 'INVALID_STATE_TRANSITION%', 'a locked period cannot be locked again');
select throws_like(format($$select public.acct_post_journal(%L, %L::jsonb)$$, :'org_a', jsonb_build_object(
  'journalDate', '2026-06-10', 'narration', 'Into June', 'sourceType', 'manual',
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'rent_a', 'debitMinor', '100'),
                             jsonb_build_object('accountId', :'bank_a', 'creditMinor', '100')))),
  'ACCT_PERIOD_LOCKED%', 'a locked period refuses postings');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'PeriodLocked' and payload ->> 'periodId' = :'june_a'), 1::bigint, 'PeriodLocked is appended');
select is((select correlation_id from public.outbox_events where name = 'PeriodLocked' and payload ->> 'periodId' = :'june_a'), 'corr-lock', 'PeriodLocked carries the correlation id');
select throws_like(format($sql$do $do$
  declare v_id uuid := gen_random_uuid();
  begin
    insert into public.journals (id, organization_id, journal_date, narration, period_id) values (v_id, %1$L, '2026-06-20', 'Around the lock', %2$L);
    insert into public.journal_lines (journal_id, organization_id, line_no, account_id, debit_minor) values (v_id, %1$L, 1, %3$L, 5);
    insert into public.journal_lines (journal_id, organization_id, line_no, account_id, credit_minor) values (v_id, %1$L, 2, %4$L, 5);
    update public.journals set status = 'posted', number = 'JV/X/2', posted_at = now() where id = v_id;
  end $do$$sql$, :'org_a', :'june_a', :'rent_a', :'bank_a'),
  'ACCT_PERIOD_LOCKED%', 'the trigger refuses a posting into a locked period written around the functions');
select tests.authenticate_as(:'accountant_a'::uuid);
select is(public.acct_unlock_period(:'june_a'::uuid, null, null) ->> 'status', 'open', 'acct_unlock_period reopens');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'PeriodUnlocked' and payload ->> 'periodId' = :'june_a'), 1::bigint, 'PeriodUnlocked is appended');

-- -----------------------------------------------------------------------------
-- Reversal: the mirror posts once and the balances read model nets to zero
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'accountant_a'::uuid);
select public.acct_reverse_journal(:'rent_journal'::uuid, '2026-04-30', 'wrong amount', null, 'corr-rev', null) as reversed \gset
select is(:'reversed'::jsonb -> 'original' ->> 'status', 'reversed', 'acct_reverse_journal marks the original reversed');
select is(:'reversed'::jsonb -> 'reversal' ->> 'narration', 'Reversal of JV/2026-27/0001: wrong amount', 'the mirror names the original');
select is(:'reversed'::jsonb -> 'reversal' ->> 'reverses_journal_id', :'rent_journal'::text, 'the mirror points at the original');
select is((:'reversed'::jsonb -> 'reversal' -> 'journal_lines' -> 0 ->> 'credit_minor')::bigint, 1000000::bigint, 'the mirror swaps debit and credit');
select throws_like(format($$select public.acct_reverse_journal(%L, '2026-04-30', 'again')$$, :'rent_journal'), 'ACCT_JOURNAL_ALREADY_REVERSED%', 'a journal reverses only once');
select throws_like(format($$select public.acct_reverse_journal(%L, '2026-04-30', '  ')$$, :'invoice_journal'), 'VALIDATION_FAILED%', 'a reversal needs a reason');
select tests.clear_auth();
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like(format($$select public.acct_reverse_journal(%L, '2026-04-30', 'x')$$, :'invoice_journal'), 'FORBIDDEN%', 'viewers cannot reverse');
select tests.clear_auth();
select is((select sum(debit_minor) - sum(credit_minor) from public.account_balances where organization_id = :'org_a'::uuid and account_id = :'rent_a'::uuid),
  0::numeric, 'after the reversal the rent balance nets to zero');
select is(
  (select count(*) from (
     select l.account_id, sum(l.debit_minor) as d, sum(l.credit_minor) as c
     from public.journal_lines l join public.journals j on j.id = l.journal_id
     where j.organization_id = :'org_a'::uuid and j.status in ('posted', 'reversed')
     group by l.account_id
     except
     select account_id, sum(debit_minor), sum(credit_minor) from public.account_balances
     where organization_id = :'org_a'::uuid group by account_id) diff),
  0::bigint, 'account_balances matches the posted lines account by account');
select is((select reversed_by_journal_id from public.journals where id = :'rent_journal'::uuid)::text,
  :'reversed'::jsonb -> 'reversal' ->> 'id', 'the original records its reversal');

-- -----------------------------------------------------------------------------
-- Drafts and maker-checker
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'accountant_a'::uuid);
select throws_like(format($$select public.acct_save_settings(%L, true, 0, 0)$$, :'org_a'), 'FORBIDDEN%', 'accountants do not change the policy (organization.manage)');
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select is((public.acct_save_settings(:'org_a'::uuid, true, 50, 0) ->> 'version')::int, 1, 'acct_save_settings stores the first policy');
select throws_like(format($$select public.acct_save_settings(%L, true, 50, 0)$$, :'org_a'), 'CONFLICT%', 'a stale policy version is a CONFLICT');
select throws_like(format($$select public.acct_save_settings(%L, true, -1, 1)$$, :'org_a'), 'ACCT_SETTINGS_INVALID%', 'a negative point value is refused');
select tests.clear_auth();

select tests.authenticate_as(:'accountant_a'::uuid);
select throws_like(format($$select public.acct_post_journal(%L, %L::jsonb)$$, :'org_a', jsonb_build_object(
  'journalDate', '2026-05-05', 'narration', 'Needs a checker', 'sourceType', 'manual',
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'rent_a', 'debitMinor', '300'),
                             jsonb_build_object('accountId', :'bank_a', 'creditMinor', '300')))),
  'ACCT_APPROVAL_REQUIRED%', 'with approval required a manual journal cannot post directly');
select public.acct_save_draft_journal(:'org_a'::uuid, jsonb_build_object(
  'journalDate', '2026-05-05', 'narration', 'Needs a checker', 'sourceType', 'manual', 'status', 'pending_approval', 'version', 2,
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'rent_a', 'debitMinor', '300'),
                             jsonb_build_object('accountId', :'bank_a', 'creditMinor', '300')))) as pending \gset
select (:'pending'::jsonb ->> 'id') as pending_id \gset
select is(:'pending'::jsonb ->> 'status', 'pending_approval', 'acct_save_draft_journal stores a pending journal');
select is(:'pending'::jsonb ->> 'number', null, 'a pending journal has no number yet');
select throws_like(format($$select public.acct_save_draft_journal(%L, %L::jsonb)$$, :'org_a', jsonb_build_object(
  'id', :'pending_id', 'journalDate', '2026-05-05', 'narration', 'Stale', 'sourceType', 'manual', 'status', 'draft', 'version', 2,
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'rent_a', 'debitMinor', '300'),
                             jsonb_build_object('accountId', :'bank_a', 'creditMinor', '300')))),
  'CONFLICT%', 'saving over a newer version is a CONFLICT');
select throws_like(format($$select public.acct_post_journal(%L, %L::jsonb)$$, :'org_a', jsonb_build_object('id', :'pending_id')),
  'FORBIDDEN%', 'the author cannot approve their own journal');
select tests.clear_auth();
select tests.authenticate_as(:'accountant_a2'::uuid);
select public.acct_post_journal(:'org_a'::uuid, jsonb_build_object('id', :'pending_id')) as approved \gset
select is(:'approved'::jsonb ->> 'status', 'posted', 'a second accountant approves the pending journal');
select is((:'approved'::jsonb ->> 'version')::int, 3, 'approval bumps the version like the domain does');
select throws_like(format($$select public.acct_save_draft_journal(%L, %L::jsonb)$$, :'org_a', jsonb_build_object(
  'id', :'pending_id', 'journalDate', '2026-05-05', 'narration', 'Too late', 'sourceType', 'manual', 'status', 'draft', 'version', 4,
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'rent_a', 'debitMinor', '300'),
                             jsonb_build_object('accountId', :'bank_a', 'creditMinor', '300')))),
  'ACCT_JOURNAL_IMMUTABLE%', 'a posted journal is never saved as a draft again');
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select public.acct_save_settings(:'org_a'::uuid, false, 50, 1);
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Banking: accounts, statement import, matching, reconciliation
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'accountant_a'::uuid);
select gen_random_uuid() as sbi_ledger, gen_random_uuid() as sbi_bank, gen_random_uuid() as sbi_opening \gset
select public.acct_create_bank_account(:'org_a'::uuid,
  jsonb_build_object('id', :'sbi_bank', 'name', 'SBI Savings', 'accountId', :'sbi_ledger', 'accountNumberMasked', 'XXXX6789',
                     'ifsc', 'SBIN0001234', 'openingBalanceMinor', '500000', 'currency', 'INR'),
  jsonb_build_object('id', :'sbi_ledger', 'code', '1120', 'name', 'SBI Savings', 'type', 'asset', 'group_key', 'bank', 'is_bank', true),
  jsonb_build_object('id', :'sbi_opening', 'journalDate', '2026-04-01', 'narration', 'Opening balance of SBI')) as sbi \gset
select is(:'sbi'::jsonb ->> 'account_id', :'sbi_ledger'::text, 'acct_create_bank_account creates and links its ledger account');
select is((select status || ' ' || source_id from public.journals where id = :'sbi_opening'::uuid), 'posted bank:' || :'sbi_bank', 'the opening balance posts against Opening Balance Equity');
select is((select debit_minor from public.journal_lines where journal_id = :'sbi_opening'::uuid and account_id = :'sbi_ledger'::uuid), 500000::bigint, 'the opening journal debits the bank account');
select throws_like(format($$select public.acct_create_bank_account(%L, %L::jsonb)$$, :'org_a', jsonb_build_object('name', 'Again', 'accountId', :'sbi_ledger')),
  'ACCT_INVALID_ACCOUNT%', 'one bank account per ledger account');
select throws_like(format($$select public.acct_create_bank_account(%L, %L::jsonb)$$, :'org_a', jsonb_build_object('name', 'Rent?', 'accountId', :'rent_a')),
  'ACCT_INVALID_ACCOUNT%', 'only bank or cash ledger accounts are linked');
select tests.clear_auth();
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like(format($$select public.acct_create_bank_account(%L, %L::jsonb)$$, :'org_a', jsonb_build_object('name', 'X', 'accountId', :'bank_a')),
  'FORBIDDEN%', 'viewers cannot create bank accounts (bank.reconcile)');
select tests.clear_auth();
select tests.authenticate_as(:'cashier_a'::uuid);
select is((select count(*) from public.bank_accounts where organization_id = :'org_a'::uuid), 1::bigint, 'cashiers read bank accounts to record payments into them');
select is((select count(*) from public.journals where organization_id = :'org_a'::uuid), 0::bigint, 'but they never read the journals');
select tests.clear_auth();

select tests.authenticate_as(:'accountant_a'::uuid);
select public.acct_import_statement(:'org_a'::uuid, :'sbi_bank'::uuid, $j$[
  {"txnDate":"2026-04-03","narration":"Electricity  BESCOM","debitMinor":"120000","creditMinor":"0","balanceMinor":"380000"},
  {"txnDate":"2026-04-04","narration":"NEFT customer","debitMinor":"0","creditMinor":"50000","balanceMinor":"430000"},
  {"txnDate":"2026-04-05","narration":"Charges","debitMinor":"1500","creditMinor":"0","balanceMinor":"428500"}]$j$::jsonb) as imported \gset
select is((:'imported'::jsonb -> 'import' ->> 'imported_rows')::int, 3, 'acct_import_statement stores the rows');
select is(:'imported'::jsonb -> 'lines' -> 0 ->> 'fingerprint', '2026-04-03|electricity bescom|120000|0|380000', 'the fingerprint is recomputed in SQL like the TypeScript one');
select (:'imported'::jsonb -> 'lines' -> 0 ->> 'id') as electricity_line, (:'imported'::jsonb -> 'lines' -> 1 ->> 'id') as neft_line,
       (:'imported'::jsonb -> 'lines' -> 2 ->> 'id') as charges_line \gset
select public.acct_import_statement(:'org_a'::uuid, :'sbi_bank'::uuid, $j$[
  {"txnDate":"2026-04-03","narration":"ELECTRICITY bescom ","debitMinor":"120000","creditMinor":"0","balanceMinor":"380000"},
  {"txnDate":"2026-04-04","narration":"NEFT customer","debitMinor":"0","creditMinor":"50000","balanceMinor":"430000"},
  {"txnDate":"2026-04-05","narration":"Charges","debitMinor":"1500","creditMinor":"0","balanceMinor":"428500"},
  {"txnDate":"2026-04-06","narration":"New","debitMinor":"100","creditMinor":"0","balanceMinor":"428400"}]$j$::jsonb) -> 'import' as reimport \gset
select is(:'reimport'::jsonb ->> 'imported_rows' || '/' || (:'reimport'::jsonb ->> 'duplicate_rows'), '1/3', 're-importing skips every known fingerprint');
select throws_like(format($$select public.acct_import_statement(%L, %L, %L::jsonb)$$, :'org_a', :'sbi_bank',
  '[{"txnDate":"2026-04-07","narration":"Both","debitMinor":"5","creditMinor":"5"}]'),
  'ACCT_STATEMENT_PARSE_FAILED%', 'a row with both a withdrawal and a deposit is refused');
select throws_like(format($$update public.bank_statement_lines set status = 'excluded' where id = %L$$, :'charges_line'),
  'FORBIDDEN%', 'members never change a line''s status directly');
update public.bank_statement_lines set category_account_id = :'rent_a'::uuid where id = :'electricity_line'::uuid;
select is((select category_account_id from public.bank_statement_lines where id = :'electricity_line'::uuid), :'rent_a'::uuid, 'members store category suggestions directly');

select gen_random_uuid() as cat_journal \gset
select public.acct_match_statement_line(:'electricity_line'::uuid, 'categorize', null, null,
  jsonb_build_object('accountId', :'rent_a'), jsonb_build_object('id', :'cat_journal', 'narration', 'BESCOM April')) as categorised \gset
select is(:'categorised'::jsonb -> 'line' ->> 'status', 'matched', 'categorising matches the line');
select is(:'categorised'::jsonb -> 'journal' ->> 'source_id', :'electricity_line' || ':' || :'cat_journal', 'the categorisation journal is owned by the line');
select is((select string_agg(account_id::text || ':' || debit_minor || ':' || credit_minor, ',' order by line_no) from public.journal_lines where journal_id = :'cat_journal'::uuid),
  :'rent_a' || ':120000:0,' || :'sbi_ledger' || ':0:120000', 'money out: Dr category / Cr bank, built in SQL');
select throws_like(format($$select public.acct_match_statement_line(%L, 'exclude')$$, :'electricity_line'),
  'ACCT_STATEMENT_LINE_ALREADY_MATCHED%', 'a matched line cannot be matched again');
select public.acct_match_statement_line(:'electricity_line'::uuid, 'unmatch', null, null, null, '{"journalDate":"2026-04-30"}'::jsonb) as unmatched \gset
select is(:'unmatched'::jsonb -> 'line' ->> 'status', 'unmatched', 'unmatching frees the line');
select is((select status from public.journals where id = :'cat_journal'::uuid), 'reversed', 'and reverses its categorisation journal');
select public.acct_post_journal(:'org_a'::uuid, jsonb_build_object(
  'journalDate', '2026-04-04', 'narration', 'Customer receipt', 'sourceType', 'transfer', 'sourceId', 'neft-1',
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'sbi_ledger', 'debitMinor', '50000'),
                             jsonb_build_object('accountId', :'ar_a', 'creditMinor', '50000', 'partyType', 'customer', 'partyId', 'cust-1')))) ->> 'id' as receipt_journal \gset
select throws_like(format($$select public.acct_match_statement_line(%L, 'match_journal', %L)$$, :'neft_line', :'invoice_journal'),
  'ACCT_STATEMENT_MATCH_INVALID%', 'a journal that does not move the bank account is not a match');
select is(public.acct_match_statement_line(:'neft_line'::uuid, 'match_journal', :'receipt_journal'::uuid) -> 'line' ->> 'matched_journal_id',
  :'receipt_journal'::text, 'a receipt journal matches the deposit');
select is(public.acct_match_statement_line(:'charges_line'::uuid, 'exclude') -> 'line' ->> 'status', 'excluded', 'bank noise is excluded');
select public.acct_reconcile(:'org_a'::uuid, :'sbi_bank'::uuid, '2026-04-30', 428500) as recon1 \gset
select is(:'recon1'::jsonb ->> 'status', 'unbalanced', 'acct_reconcile reports unmatched lines as unbalanced');
select is((:'recon1'::jsonb ->> 'ledger_balance_minor')::bigint, 550000::bigint, 'the ledger balance is recomputed from the postings');
select is((:'recon1'::jsonb ->> 'unmatched_lines')::int, 2, 'unmatched lines up to the statement date are counted');
select public.acct_match_statement_line(:'electricity_line'::uuid, 'categorize', null, null, jsonb_build_object('accountId', :'rent_a'), null);
select public.acct_match_statement_line(
  (select id from public.bank_statement_lines where bank_account_id = :'sbi_bank'::uuid and narration = 'New'), 'exclude');
select public.acct_reconcile(:'org_a'::uuid, :'sbi_bank'::uuid, '2026-04-30', 430000) as recon2 \gset
select is(:'recon2'::jsonb ->> 'status' || ' ' || (:'recon2'::jsonb ->> 'difference_minor'), 'balanced 0', 'statement and ledger agree once every line is settled');
select isnt(:'recon2'::jsonb ->> 'completed_at', null, 'a balanced reconciliation is completed');
select tests.clear_auth();
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like(format($$select public.acct_reconcile(%L, %L, '2026-04-30', 0)$$, :'org_a', :'sbi_bank'), 'FORBIDDEN%', 'viewers cannot reconcile');
select throws_like(format($$select public.acct_import_statement(%L, %L, '[]'::jsonb)$$, :'org_a', :'sbi_bank'), 'FORBIDDEN%', 'viewers cannot import statements');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Fixed assets: register, depreciation once per month and capped, disposal
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'accountant_a'::uuid);
select gen_random_uuid() as laptop, gen_random_uuid() as laptop_buy \gset
select public.acct_add_fixed_asset(:'org_a'::uuid,
  jsonb_build_object('id', :'laptop', 'name', 'Laptop', 'assetAccountId', :'fixed_a', 'depreciationAccountId', :'dep_a',
                     'accumulatedAccountId', :'accum_a', 'costMinor', '1200000', 'salvageMinor', '0', 'currency', 'INR',
                     'purchaseDate', '2026-04-01', 'method', 'slm', 'lifeYears', 1),
  jsonb_build_object('id', :'laptop_buy', 'journalDate', '2026-04-01', 'narration', 'Purchase of Laptop',
    'lines', jsonb_build_array(jsonb_build_object('accountId', :'fixed_a', 'debitMinor', '1200000'),
                               jsonb_build_object('accountId', :'sbi_ledger', 'creditMinor', '1200000')))) as laptop_row \gset
select is(:'laptop_row'::jsonb ->> 'status', 'active', 'acct_add_fixed_asset registers the asset');
select is((select source_type || ':' || source_id from public.journals where id = :'laptop_buy'::uuid), 'fixed_asset_purchase:' || :'laptop', 'the acquisition journal posts with the asset');
select throws_like(format($$select public.acct_add_fixed_asset(%L, %L::jsonb)$$, :'org_a', jsonb_build_object(
  'name', 'Odd', 'assetAccountId', :'rent_a', 'depreciationAccountId', :'dep_a', 'accumulatedAccountId', :'accum_a',
  'costMinor', '100', 'purchaseDate', '2026-04-01', 'method', 'slm', 'lifeYears', 1)),
  'ACCT_FIXED_ASSET_INVALID%', 'account roles are checked');
select id as april_a from public.accounting_periods where organization_id = :'org_a'::uuid and start_date = '2026-04-01' \gset
select id as may_a from public.accounting_periods where organization_id = :'org_a'::uuid and start_date = '2026-05-01' \gset
select public.acct_record_depreciation(:'org_a'::uuid, :'laptop'::uuid, :'april_a'::uuid, 100000, '{"journalDate":"2026-04-30"}'::jsonb) as dep_april \gset
select is((:'dep_april'::jsonb -> 'entry' ->> 'amount_minor')::bigint, 100000::bigint, 'acct_record_depreciation records the month');
select is(:'dep_april'::jsonb -> 'journal' ->> 'source_id', :'laptop' || ':2026-04-01', 'one depreciation journal per asset and month');
select is((select string_agg(account_id::text, ',' order by line_no) from public.journal_lines where journal_id = (:'dep_april'::jsonb -> 'journal' ->> 'id')::uuid),
  :'dep_a' || ',' || :'accum_a', 'Dr depreciation / Cr accumulated depreciation');
select throws_like(format($$select public.acct_record_depreciation(%L, %L, %L, 1, '{}'::jsonb)$$, :'org_a', :'laptop', :'april_a'),
  'ACCT_DEPRECIATION_ALREADY_RUN%', 'a month is depreciated once');
select throws_like(format($$select public.acct_record_depreciation(%L, %L, %L, 1100001, '{}'::jsonb)$$, :'org_a', :'laptop', :'may_a'),
  'ACCT_FIXED_ASSET_INVALID%', 'depreciation never exceeds cost less salvage');
select throws_like(format($$select public.acct_dispose_fixed_asset(%L, %L, 99, '2026-09-30', 0, '{}'::jsonb)$$, :'org_a', :'laptop'),
  'CONFLICT%', 'disposal is optimistic on the asset version');
select public.acct_dispose_fixed_asset(:'org_a'::uuid, :'laptop'::uuid, 1, '2026-09-30', 0, jsonb_build_object(
  'narration', 'Disposal of Laptop',
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'accum_a', 'debitMinor', '100000'),
                             jsonb_build_object('accountId', :'gain_a', 'debitMinor', '1100000'),
                             jsonb_build_object('accountId', :'fixed_a', 'creditMinor', '1200000')))) as disposal \gset
select is(:'disposal'::jsonb -> 'asset' ->> 'status', 'disposed', 'acct_dispose_fixed_asset disposes');
select is(:'disposal'::jsonb -> 'journal' ->> 'source_type', 'fixed_asset_disposal', 'and posts the derecognition journal');
select throws_like(format($$select public.acct_dispose_fixed_asset(%L, %L, 2, '2026-10-31', 0, '{}'::jsonb)$$, :'org_a', :'laptop'),
  'ACCT_FIXED_ASSET_DISPOSED%', 'an asset is disposed once');
select throws_like(format($$select public.acct_record_depreciation(%L, %L, %L, 1, '{}'::jsonb)$$, :'org_a', :'laptop', :'may_a'),
  'ACCT_FIXED_ASSET_DISPOSED%', 'a disposed asset is not depreciated');
select tests.clear_auth();
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like(format($$select public.acct_add_fixed_asset(%L, '{}'::jsonb)$$, :'org_a'), 'FORBIDDEN%', 'viewers cannot register assets');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Reports
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'viewer_a'::uuid);
select public.acct_trial_balance(:'org_a'::uuid, null, '2027-03-31') as tb \gset
select is((select sum((r ->> 'debit_minor')::bigint) from jsonb_array_elements(:'tb'::jsonb) r),
          (select sum((r ->> 'credit_minor')::bigint) from jsonb_array_elements(:'tb'::jsonb) r), 'the trial balance balances');
select is((select (r ->> 'opening_debit_minor')::bigint from jsonb_array_elements(public.acct_trial_balance(:'org_a'::uuid, '2026-05-01', '2027-03-31')) r
           where r ->> 'account_id' = :'cash_a'), 250000::bigint, 'April postings are the opening balance of a May report');
select is((select (r ->> 'debit_minor')::bigint from jsonb_array_elements(public.acct_trial_balance(:'org_a'::uuid, '2026-04-11', '2026-04-11')) r
           where r ->> 'account_id' = :'cash_a'), 250000::bigint, 'a one-day range reads the lines of a partial period');
select is((select count(*) from jsonb_array_elements(public.acct_trial_balance(:'org_a'::uuid, null, '2027-03-31', :'branch_a'::uuid)) r), 2::bigint,
  'the branch filter keeps only that branch''s lines');
select public.acct_pl(:'org_a'::uuid, '2026-04-01', '2027-03-31') as pl \gset
select is((:'pl'::jsonb ->> 'net_profit_minor')::bigint,
  (select sum(l.credit_minor - l.debit_minor)::bigint from public.journal_lines l join public.journals j on j.id = l.journal_id
   join public.accounts a on a.id = l.account_id
   where j.organization_id = :'org_a'::uuid and j.status in ('posted', 'reversed') and a.type in ('income', 'expense')
     and j.journal_date between '2026-04-01' and '2027-03-31'),
  'acct_pl nets income against expenses');
select is((:'pl'::jsonb ->> 'total_income_minor')::bigint - (:'pl'::jsonb ->> 'total_expenses_minor')::bigint,
  (:'pl'::jsonb ->> 'net_profit_minor')::bigint, 'the P&L totals add up');
select is((public.acct_balance_sheet(:'org_a'::uuid, '2027-03-31') ->> 'is_balanced')::boolean, true, 'the balance sheet balances');
select is(jsonb_array_length(public.acct_ledger_entries(:'org_a'::uuid, '2026-04-01', '2027-03-31', array[:'sbi_ledger'::uuid])), 6,
  'acct_ledger_entries drills into one account');
select is((select string_agg(distinct e ->> 'source_type', ',') from jsonb_array_elements(
  public.acct_ledger_entries(:'org_a'::uuid, '2026-04-01', '2027-03-31', null, null, null, null, array['invoice'])) e), 'invoice',
  'acct_ledger_entries filters by source type');
select is(jsonb_array_length(public.acct_party_entries(:'org_a'::uuid, 'customer', '2027-03-31')), 2, 'acct_party_entries returns the customer''s AR lines');
select is((select count(*) from jsonb_array_elements(public.acct_monthly_movements(:'org_a'::uuid, '2026-04-01', '2026-04-30')) m
           where m ->> 'month' <> '2026-04'), 0::bigint, 'acct_monthly_movements groups by calendar month');
select tests.clear_auth();
select tests.authenticate_as(:'cashier_a'::uuid);
select throws_like(format($$select public.acct_pl(%L, '2026-04-01', '2027-03-31')$$, :'org_a'), 'FORBIDDEN%', 'reports need ledger.view');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Year-end close
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'accountant_a'::uuid);
select public.acct_ensure_period(:'org_a'::uuid, '2027-05-01') -> 'fiscal_year' ->> 'id' as fy_next \gset
select id as fy_a from public.fiscal_years where organization_id = :'org_a'::uuid and label = '2026-27' \gset
select throws_like(format($$select public.acct_close_fiscal_year(%L)$$, :'fy_next'), 'ACCT_PREVIOUS_YEAR_OPEN%', 'years close in order');
select public.acct_lock_period(id) from public.accounting_periods where organization_id = :'org_a'::uuid and start_date = '2027-03-01';
select public.acct_close_fiscal_year(:'fy_a'::uuid, '{"narration":"Closing entries for 2026-27"}'::jsonb, 'corr-close') as closed \gset
select is(:'closed'::jsonb -> 'fiscal_year' ->> 'status', 'closed', 'acct_close_fiscal_year closes the year');
select is(:'closed'::jsonb -> 'closing_journal' ->> 'journal_date', '2027-03-31', 'the closing journal is dated on the last day, even in a locked month');
select is(:'closed'::jsonb -> 'next_fiscal_year' ->> 'id', :'fy_next'::text, 'the next year is reused when it already exists');
select is((select count(*) from public.accounting_periods where fiscal_year_id = :'fy_a'::uuid and status = 'open'), 0::bigint, 'every period of the year is locked');
select is(jsonb_array_length(:'closed'::jsonb -> 'locked_period_ids'), 11, 'the periods still open are locked by the close');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'PeriodLocked' and correlation_id = 'corr-close'), 11::bigint, 'one PeriodLocked per period the close locked');
select is((select coalesce(sum(ab.debit_minor - ab.credit_minor), 0) from public.account_balances ab
           join public.accounts a on a.id = ab.account_id and a.type in ('income', 'expense')
           where ab.organization_id = :'org_a'::uuid),
  0::numeric, 'income and expense accounts net to zero after the close');
select is((select credit_minor - debit_minor from public.journal_lines where journal_id = (:'closed'::jsonb -> 'closing_journal' ->> 'id')::uuid and account_id = :'retained_a'::uuid),
  (:'pl'::jsonb ->> 'net_profit_minor')::bigint, 'the year''s result moves to retained earnings');
select tests.authenticate_as(:'accountant_a'::uuid);
select is((public.acct_balance_sheet(:'org_a'::uuid, '2027-03-31') ->> 'current_earnings_minor')::bigint, 0::bigint, 'after the close there are no unclosed earnings');
select is((public.acct_balance_sheet(:'org_a'::uuid, '2027-03-31') ->> 'is_balanced')::boolean, true, 'and the balance sheet still balances');
select is((public.acct_pl(:'org_a'::uuid, '2026-04-01', '2027-03-31') ->> 'net_profit_minor')::bigint, (:'pl'::jsonb ->> 'net_profit_minor')::bigint,
  'the P&L of a closed year hides the closing entries');
select throws_like(format($$select public.acct_post_journal(%L, %L::jsonb)$$, :'org_a', jsonb_build_object(
  'journalDate', '2027-02-10', 'narration', 'Late', 'sourceType', 'transfer',
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'cash_a', 'debitMinor', '100'),
                             jsonb_build_object('accountId', :'bank_a', 'creditMinor', '100')))),
  'ACCT_PERIOD_LOCKED%', 'a closed year refuses postings');
select throws_like(format($$select public.acct_unlock_period(%L)$$, :'april_a'), 'ACCT_FISCAL_YEAR_CLOSED%', 'periods of a closed year stay locked');
select throws_like(format($$select public.acct_close_fiscal_year(%L)$$, :'fy_a'), 'ACCT_FISCAL_YEAR_CLOSED%', 'a year closes once');
select is(public.acct_post_journal(:'org_a'::uuid, jsonb_build_object(
  'journalDate', '2027-05-10', 'narration', 'New year', 'sourceType', 'transfer',
  'lines', jsonb_build_array(jsonb_build_object('accountId', :'cash_a', 'debitMinor', '100'),
                             jsonb_build_object('accountId', :'bank_a', 'creditMinor', '100')))) ->> 'number',
  'JV/2027-28/0001', 'numbering restarts with the new fiscal year');
select tests.clear_auth();
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like(format($$select public.acct_close_fiscal_year(%L)$$, :'fy_next'), 'FORBIDDEN%', 'viewers cannot close a year');
select throws_like(format($$select public.acct_save_draft_journal(%L, '{}'::jsonb)$$, :'org_a'), 'FORBIDDEN%', 'viewers cannot save drafts');
select tests.clear_auth();
select lives_ok('set constraints all immediate', 'every journal of the run passes the deferred balance check');

select * from finish();
rollback;
