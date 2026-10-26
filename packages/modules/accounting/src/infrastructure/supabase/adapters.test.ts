import { createClient } from '@supabase/supabase-js';
import { Money, asId, encodeCursor, unlimitedEntitlements, unwrapOrThrow } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { isoDate } from '../../domain/dates';
import { Journal } from '../../domain/journal';
import { credit, debit } from '../../domain/journal-line';
import { createSupabaseAccounting } from '../factories';
import { SupabaseAccountRepository } from './account-repository';
import { asClientLike, mapSupabaseError } from './client';
import { FakeSupabaseClient, type FakeCall, type FakeResponse } from './fake-client';
import { SupabaseJournalRepository } from './journal-repository';
import { outboxAppendedBySql } from './publisher';

const ORG = asId<'OrganizationId'>('11111111-1111-4111-8111-111111111111');
const USER = asId<'UserId'>('22222222-2222-4222-8222-222222222222');
const ACCOUNT_A = asId<'AccountId'>('33333333-3333-4333-8333-333333333331');
const ACCOUNT_B = asId<'AccountId'>('33333333-3333-4333-8333-333333333332');
const JOURNAL = asId<'JournalId'>('44444444-4444-4444-8444-444444444441');
const PERIOD = asId<'PeriodId'>('55555555-5555-4555-8555-555555555551');
const STAMP = '2026-04-10T09:00:00+00:00';

const accountRow = (id: string, code: string, patch: Record<string, unknown> = {}) => ({
  id,
  organization_id: ORG,
  code,
  name: `Account ${code}`,
  type: 'asset',
  group_key: 'bank',
  parent_id: null,
  is_system: true,
  system_key: null,
  normal_balance: 'debit',
  is_bank: false,
  is_cash: false,
  currency: 'INR',
  is_active: true,
  version: 1,
  created_at: STAMP,
  updated_at: STAMP,
  ...patch,
});

const journalRow = (patch: Record<string, unknown> = {}) => ({
  id: JOURNAL,
  organization_id: ORG,
  number: 'JV/2026-27/0001',
  journal_date: '2026-04-10',
  period_id: PERIOD,
  status: 'posted',
  source_type: 'manual',
  source_id: null,
  narration: 'Rent',
  branch_id: null,
  currency: 'INR',
  posted_at: STAMP,
  posted_by: USER,
  reversed_by_journal_id: null,
  reverses_journal_id: null,
  attachment_file_ids: [],
  created_by: USER,
  version: 2,
  created_at: STAMP,
  updated_at: STAMP,
  journal_lines: [
    {
      line_no: 2,
      account_id: ACCOUNT_B,
      debit_minor: 0,
      credit_minor: 50000,
      currency: 'INR',
      branch_id: null,
      party_type: null,
      party_id: null,
      tax_type: null,
      tax_rate_bp: null,
      narration: null,
    },
    {
      line_no: 1,
      account_id: ACCOUNT_A,
      debit_minor: '50000',
      credit_minor: 0,
      currency: 'INR',
      branch_id: null,
      party_type: null,
      party_id: null,
      tax_type: 'CGST',
      tax_rate_bp: 900,
      narration: null,
    },
  ],
  ...patch,
});

function draft(): Journal {
  return unwrapOrThrow(
    Journal.create({
      id: JOURNAL,
      organizationId: ORG,
      journalDate: isoDate('2026-04-10'),
      narration: 'Rent',
      lines: [
        debit(ACCOUNT_A, Money.of(50_000, 'INR')),
        credit(ACCOUNT_B, Money.of(50_000, 'INR')),
      ],
      createdAt: new Date(STAMP),
    }),
  );
}

const options = {
  periodId: PERIOD,
  fiscalYearLabel: '2026-27',
  by: USER,
  at: new Date(STAMP),
  correlationId: 'corr-1',
  causationId: 'evt-1',
};

function script(responses: Record<string, FakeResponse>): FakeSupabaseClient {
  return new FakeSupabaseClient((call: FakeCall) => responses[call.target] ?? { data: null });
}

describe('real supabase-js client', () => {
  it('exposes the query chain the repositories rely on (no network until awaited)', () => {
    const real = createClient('http://127.0.0.1:54321', 'anon-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const like = asClientLike(real);
    const table = like.from('journals');
    for (const op of ['select', 'insert', 'update', 'upsert'] as const)
      expect(typeof table[op]).toBe('function');
    const chain = table
      .select('*')
      .eq('organization_id', ORG)
      .in('status', ['posted'])
      .is('deleted_at', null)
      .or('journal_date.lt.2026-04-10')
      .gte('journal_date', '2026-04-01')
      .lte('journal_date', '2026-04-30')
      .order('journal_date', { ascending: false })
      .limit(1);
    expect(typeof chain.then).toBe('function');
    expect(typeof chain.maybeSingle).toBe('function');
    expect(typeof chain.single).toBe('function');
    expect(typeof like.rpc('acct_post_journal', {}).then).toBe('function');
    const { deps, module } = createSupabaseAccounting({
      supabase: real,
      entitlements: unlimitedEntitlements,
    });
    expect(deps.publisher).toBe(outboxAppendedBySql);
    expect(module.handlers.length).toBeGreaterThan(10);
  });
});

describe('SupabaseJournalRepository', () => {
  it('reads by id through RLS and maps lines in line order with bigint amounts', async () => {
    const fake = script({ journals: { data: journalRow() } });
    const found = unwrapOrThrow(await new SupabaseJournalRepository(fake).findById(ORG, JOURNAL));
    expect(fake.calls[0]?.ops.map((o) => o.op)).toEqual(['select', 'eq', 'eq', 'maybeSingle']);
    expect(fake.calls[0]?.ops[0]?.args).toEqual(['*, journal_lines(*)']);
    expect(found?.lines.map((l) => [l.lineNo, l.debit.amount, l.credit.amount])).toEqual([
      [1, 50_000n, 0n],
      [2, 0n, 50_000n],
    ]);
    expect(found?.lines[0]?.taxRateBasisPoints).toBe(900n);
    expect(found?.number).toBe('JV/2026-27/0001');
  });

  it('pages with a validated keyset cursor (journal_date desc, id desc) and ignores a forged one', async () => {
    const fake = script({
      journals: {
        data: [journalRow(), journalRow({ id: '44444444-4444-4444-8444-444444444442' })],
      },
    });
    const repo = new SupabaseJournalRepository(fake);
    const cursor = encodeCursor({ date: '2026-04-10', id: JOURNAL });
    const page = unwrapOrThrow(await repo.list(ORG, { status: 'posted' }, { limit: 1, cursor }));
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).not.toBeNull();
    const ops = fake.calls[0]?.ops ?? [];
    expect(ops.find((o) => o.op === 'or')?.args).toEqual([
      `journal_date.lt.2026-04-10,and(journal_date.eq.2026-04-10,id.lt.${JOURNAL})`,
    ]);
    expect(ops.filter((o) => o.op === 'order').map((o) => o.args[0])).toEqual([
      'journal_date',
      'id',
    ]);
    expect(ops.find((o) => o.op === 'limit')?.args).toEqual([2]);
    await repo.list(
      ORG,
      {},
      { limit: 5, cursor: encodeCursor({ date: '2026-04-10),id.gt.0', id: 'x' }) },
    );
    expect(fake.calls[1]?.ops.some((o) => o.op === 'or')).toBe(false);
  });

  it('posts, saves drafts and reverses through the SQL functions with the request trace', async () => {
    const fake = script({
      acct_post_journal: { data: journalRow() },
      acct_save_draft_journal: {
        data: journalRow({
          status: 'draft',
          number: null,
          period_id: null,
          posted_at: null,
          posted_by: null,
          version: 1,
        }),
      },
      acct_reverse_journal: {
        data: {
          original: journalRow({ status: 'reversed', reversed_by_journal_id: JOURNAL, version: 3 }),
          reversal: journalRow(),
        },
      },
    });
    const repo = new SupabaseJournalRepository(fake);
    const posted = unwrapOrThrow(await repo.post(draft(), options));
    expect(posted.status).toBe('posted');
    expect(fake.last('acct_post_journal')?.args).toMatchObject({
      p_org: ORG,
      p_journal: {
        id: JOURNAL,
        periodId: PERIOD,
        correlationId: 'corr-1',
        causationId: 'evt-1',
        lines: [
          { accountId: ACCOUNT_A, debitMinor: '50000', creditMinor: '0' },
          { accountId: ACCOUNT_B, debitMinor: '0', creditMinor: '50000' },
        ],
      },
    });
    const saved = unwrapOrThrow(await repo.saveDraft(draft()));
    expect(saved.status).toBe('draft');
    expect(fake.last('acct_save_draft_journal')?.args).toMatchObject({
      p_journal: { status: 'draft', version: 1 },
    });
    const mirror = unwrapOrThrow(
      posted.reverse({
        id: JOURNAL,
        journalDate: isoDate('2026-04-30'),
        reason: 'oops',
        createdBy: USER,
        createdAt: new Date(),
      }),
    );
    const reversed = unwrapOrThrow(
      await repo.reverse({ original: posted, reversal: mirror, reason: 'oops', posting: options }),
    );
    expect(reversed.original.status).toBe('reversed');
    expect(fake.last('acct_reverse_journal')?.args).toEqual({
      p_journal_id: JOURNAL,
      p_date: '2026-04-30',
      p_reason: 'oops',
      p_reversal_id: JOURNAL,
      p_correlation_id: 'corr-1',
      p_causation_id: 'evt-1',
    });
  });
});

describe('SupabaseAccountRepository and the other adapters', () => {
  it('lists, creates, initialises and saves accounts with optimistic versions', async () => {
    const fake = new FakeSupabaseClient((call) => {
      if (call.target === 'acct_initialize_chart')
        return { data: { created: 1, accounts: [accountRow(ACCOUNT_A, '1100')] } };
      if (call.ops.some((o) => o.op === 'update')) return { data: null };
      if (call.ops.some((o) => o.op === 'insert')) return { data: accountRow(ACCOUNT_B, '9000') };
      return { data: [accountRow(ACCOUNT_A, '1100')] };
    });
    const repo = new SupabaseAccountRepository(fake);
    const list = unwrapOrThrow(await repo.list(ORG));
    expect(list.map((a) => a.code)).toEqual(['1100']);
    expect(fake.calls[0]?.ops.map((o) => `${o.op}(${o.args.map(String).join(',')})`)).toEqual([
      'select(*)',
      `eq(organization_id,${ORG})`,
      'is(deleted_at,null)',
      'eq(is_active,true)',
      'order(code)',
    ]);
    const record = {
      id: ACCOUNT_B,
      organizationId: ORG,
      code: '9000',
      name: 'Custom',
      type: 'expense' as const,
      groupKey: 'ops',
      parentId: null,
      isSystem: false,
      systemKey: null,
      normalBalance: 'debit' as const,
      isBank: false,
      isCash: false,
      currency: 'INR',
    };
    expect(unwrapOrThrow(await repo.create(record)).code).toBe('9000');
    const initialized = unwrapOrThrow(await repo.initialize(ORG, [record]));
    expect(initialized.created).toBe(1);
    expect(fake.last('acct_initialize_chart')?.args).toMatchObject({
      p_org: ORG,
      p_accounts: [{ code: '9000', group_key: 'ops' }],
    });
    const account = list[0];
    if (!account) throw new Error('account');
    const stale = await repo.save(account);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
  });

  it('builds every RPC of periods, banking, assets, reports and settings with the documented arguments', async () => {
    const period = {
      id: PERIOD,
      organization_id: ORG,
      fiscal_year_id: PERIOD,
      start_date: '2026-04-01',
      end_date: '2026-04-30',
      status: 'locked',
      locked_by: USER,
      locked_at: STAMP,
      version: 2,
    };
    const year = {
      id: PERIOD,
      organization_id: ORG,
      label: '2026-27',
      start_date: '2026-04-01',
      end_date: '2027-03-31',
      status: 'closed',
      closed_at: STAMP,
      closing_journal_id: null,
      version: 2,
    };
    const fake = new FakeSupabaseClient((call) => {
      switch (call.target) {
        case 'acct_lock_period':
          return { data: period };
        case 'acct_close_fiscal_year':
          return {
            data: {
              fiscal_year: year,
              closing_journal: journalRow({ source_type: 'fiscal_year_close' }),
              next_fiscal_year: { ...year, label: '2027-28', status: 'open', closed_at: null },
            },
          };
        case 'acct_trial_balance':
          return {
            data: [
              {
                account_id: ACCOUNT_A,
                opening_debit_minor: 0,
                opening_credit_minor: '0',
                debit_minor: 50000,
                credit_minor: 0,
              },
            ],
          };
        case 'acct_ledger_entries':
          return { data: [] };
        case 'organizations':
          return {
            data: {
              display_name: 'Chai Point',
              fiscal_year_start_month: 4,
              currency: 'INR',
              timezone: 'Asia/Kolkata',
              business_type: 'food',
            },
          };
        case 'accounting_settings':
          return {
            data: {
              organization_id: ORG,
              require_journal_approval: true,
              loyalty_point_value_minor: 25,
              version: 3,
            },
          };
        default:
          return { data: null };
      }
    });
    const { deps } = createSupabaseAccounting({
      supabase: fake,
      entitlements: unlimitedEntitlements,
    });
    const lockedPeriod = unwrapOrThrow(
      await deps.periods.lock(
        {
          id: PERIOD,
          organizationId: ORG,
          fiscalYearId: asId('x'),
          startDate: isoDate('2026-04-01'),
          endDate: isoDate('2026-04-30'),
          status: 'open',
          lockedBy: null,
          lockedAt: null,
          version: 1,
        },
        { by: USER, at: new Date(), correlationId: 'corr-lock' },
      ),
    );
    expect(lockedPeriod.status).toBe('locked');
    expect(fake.last('acct_lock_period')?.args).toEqual({
      p_period_id: PERIOD,
      p_expected_version: 1,
      p_correlation_id: 'corr-lock',
    });
    const closed = unwrapOrThrow(
      await deps.periods.closeFiscalYear({
        fiscalYear: {
          id: asId('fy'),
          organizationId: ORG,
          label: '2026-27',
          startDate: isoDate('2026-04-01'),
          endDate: isoDate('2027-03-31'),
          status: 'open',
          closedAt: null,
          closingJournalId: null,
          version: 1,
        },
        closingJournal: draft(),
        closingPeriodId: PERIOD,
        nextYear: {
          label: '2027-28',
          startDate: isoDate('2027-04-01'),
          endDate: isoDate('2028-03-31'),
        },
        by: USER,
        at: new Date(),
        correlationId: 'corr-close',
      }),
    );
    expect(closed.nextFiscalYear.label).toBe('2027-28');
    expect(fake.last('acct_close_fiscal_year')?.args).toEqual({
      p_fy_id: 'fy',
      p_journal: { id: JOURNAL, narration: 'Rent' },
      p_correlation_id: 'corr-close',
    });
    const settings = unwrapOrThrow(await deps.settings.get(ORG));
    expect(settings).toMatchObject({
      organizationName: 'Chai Point',
      businessType: 'food',
      requireJournalApproval: true,
      policyVersion: 3,
    });
    expect(settings.loyaltyPointValue.amount).toBe(25n);
    const balances = unwrapOrThrow(
      await deps.reports.accountBalances(ORG, {
        from: null,
        to: isoDate('2027-03-31'),
        branchId: null,
        includeClosing: false,
      }),
    );
    expect(balances[0]?.debit.amount).toBe(50_000n);
    expect(fake.last('acct_trial_balance')?.args).toEqual({
      p_org: ORG,
      p_from: null,
      p_to: '2027-03-31',
      p_branch: null,
      p_include_closing: false,
    });
    await deps.reports.ledgerEntries(ORG, {
      accountIds: [ACCOUNT_A, ACCOUNT_B],
      from: isoDate('2026-04-01'),
      to: isoDate('2026-04-30'),
    });
    expect(fake.last('acct_ledger_entries')?.args).toMatchObject({
      p_accounts: [ACCOUNT_A, ACCOUNT_B],
      p_source_types: null,
    });
    await deps.statements.createReconciliation({
      id: asId('rec'),
      organizationId: ORG,
      bankAccountId: asId('bank'),
      statementDate: isoDate('2026-04-30'),
      statementBalance: Money.of(1234, 'INR'),
      ledgerBalance: Money.zero('INR'),
      difference: Money.of(1234, 'INR'),
      status: 'unbalanced',
      completedAt: null,
      createdAt: new Date(),
    });
    expect(fake.last('acct_reconcile')?.args).toEqual({
      p_org: ORG,
      p_bank_account: 'bank',
      p_statement_date: '2026-04-30',
      p_statement_balance_minor: '1234',
      p_id: 'rec',
    });
  });
});

describe('mapSupabaseError', () => {
  it('maps SQL codes, constraint names and SQLSTATEs onto domain errors', () => {
    expect(mapSupabaseError({ message: 'ACCT_PERIOD_LOCKED: April is locked' }).code).toBe(
      'ACCT_PERIOD_LOCKED',
    );
    expect(mapSupabaseError({ message: 'ACCT_PREVIOUS_YEAR_OPEN: close 2025-26 first' }).code).toBe(
      'ACCT_PREVIOUS_YEAR_OPEN',
    );
    expect(
      mapSupabaseError({ message: 'FORBIDDEN: ledger.post required', code: '42501' }).code,
    ).toBe('FORBIDDEN');
    expect(
      mapSupabaseError({
        message: 'duplicate key',
        code: '23505',
        details: 'Key violates "accounts_organization_id_code_key"',
      }).code,
    ).toBe('ACCT_ACCOUNT_CODE_EXISTS');
    expect(
      mapSupabaseError({
        message: 'duplicate key value violates unique constraint "journals_source_unique_idx"',
        code: '23505',
      }).code,
    ).toBe('DUPLICATE_REQUEST');
    expect(mapSupabaseError({ message: 'other duplicate', code: '23505' }).code).toBe('CONFLICT');
    expect(
      mapSupabaseError({
        message: 'conflicting key value violates exclusion constraint',
        code: '23P01',
      }).code,
    ).toBe('ACCT_FISCAL_YEAR_OVERLAP');
    expect(
      mapSupabaseError({ message: 'permission denied for table journals', code: '42501' }).code,
    ).toBe('FORBIDDEN');
    expect(mapSupabaseError({ message: 'JWT expired', code: '28000' }).code).toBe(
      'UNAUTHENTICATED',
    );
    expect(mapSupabaseError({ message: 'boom' }).code).toBe('UNEXPECTED');
  });

  it('reports a row that does not match its schema instead of trusting it', async () => {
    const fake = script({ journals: { data: { id: 'not-a-uuid' } } });
    const found = await new SupabaseJournalRepository(fake).findById(ORG, JOURNAL);
    expect(!found.ok && found.error.code).toBe('ROW_SHAPE_INVALID');
    const failing = script({ journals: { error: { message: 'ACCT_JOURNAL_NOT_FOUND: x' } } });
    const failed = await new SupabaseJournalRepository(failing).findById(ORG, JOURNAL);
    expect(!failed.ok && failed.error.code).toBe('ACCT_JOURNAL_NOT_FOUND');
  });
});
