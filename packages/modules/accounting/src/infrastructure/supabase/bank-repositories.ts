import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import {
  type BankAccount,
  type BankStatementLine,
  type Reconciliation,
  type StatementCategory,
  type StatementImport,
} from '../../domain/bank';
import { type AccountId, type BankAccountId, type StatementLineId } from '../../domain/ids';
import { Journal } from '../../domain/journal';
import {
  type BankAccountRepository,
  type MatchStatementLineCommand,
  type StatementImportInput,
  type StatementLineFilter,
  type StatementRepository,
} from '../../domain/ports';
import { type ReconciliationRule } from '../../domain/reconciliation-rule';
import {
  asClientLike,
  exactlyOne,
  many,
  one,
  required,
  type AccountingClient,
  type SupabaseClientLike,
} from './client';
import {
  BankAccountRowSchema,
  JournalRowSchema,
  ReconciliationRowSchema,
  RuleRowSchema,
  StatementImportRowSchema,
  StatementLineRowSchema,
  toAccountInsert,
  toBankAccount,
  toBankAccountJson,
  toJournalProps,
  toReconciliation,
  toRule,
  toRuleInsert,
  toStatementImport,
  toStatementLine,
  toStatementRowsJson,
} from './rows';

const ImportResultSchema = z.object({
  import: StatementImportRowSchema,
  lines: z.array(StatementLineRowSchema),
});
const MatchResultSchema = z.object({
  line: StatementLineRowSchema,
  journal: JournalRowSchema.nullable(),
});

/** Bank accounts are created by `acct_create_bank_account` (ledger account + opening balance). */
export class SupabaseBankAccountRepository implements BankAccountRepository {
  private readonly supabase: SupabaseClientLike;

  constructor(client: AccountingClient) {
    this.supabase = asClientLike(client);
  }

  async findById(
    organizationId: OrganizationId,
    id: BankAccountId,
  ): AsyncResult<BankAccount | null> {
    const row = await one(
      this.supabase
        .from('bank_accounts')
        .select('*')
        .eq('id', id)
        .eq('organization_id', organizationId)
        .is('deleted_at', null)
        .maybeSingle(),
      BankAccountRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toBankAccount(row.value));
  }

  async findByLedgerAccount(
    organizationId: OrganizationId,
    accountId: AccountId,
  ): AsyncResult<BankAccount | null> {
    const row = await one(
      this.supabase
        .from('bank_accounts')
        .select('*')
        .eq('account_id', accountId)
        .eq('organization_id', organizationId)
        .is('deleted_at', null)
        .maybeSingle(),
      BankAccountRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toBankAccount(row.value));
  }

  async list(organizationId: OrganizationId): AsyncResult<readonly BankAccount[]> {
    const rows = await many(
      this.supabase
        .from('bank_accounts')
        .select('*')
        .eq('organization_id', organizationId)
        .is('deleted_at', null)
        .order('name'),
      BankAccountRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map(toBankAccount));
  }

  /** The function builds the opening-balance journal itself; the draft contributes id and date. */
  async create(input: Parameters<BankAccountRepository['create']>[0]): AsyncResult<BankAccount> {
    const opening = input.openingJournal?.snapshot() ?? null;
    const row = await required(
      this.supabase.rpc('acct_create_bank_account', {
        p_org: input.bankAccount.organizationId,
        p_bank: toBankAccountJson(input.bankAccount),
        p_ledger_account:
          input.ledgerAccount === null ? null : toAccountInsert(input.ledgerAccount),
        p_journal:
          opening === null
            ? null
            : {
                id: opening.id,
                journalDate: opening.journalDate,
                narration: opening.narration,
                correlationId: input.posting?.correlationId ?? null,
              },
      }),
      BankAccountRowSchema,
      'acct_create_bank_account',
    );
    if (!row.ok) return row;
    return ok(toBankAccount(row.value));
  }
}

/** Statement lines, rules and reconciliations; every multi-row or ledger write is a SQL function. */
export class SupabaseStatementRepository implements StatementRepository {
  private readonly supabase: SupabaseClientLike;

  constructor(client: AccountingClient) {
    this.supabase = asClientLike(client);
  }

  /** The function recomputes every fingerprint and skips rows already imported. */
  async import(
    input: StatementImportInput,
  ): AsyncResult<{ import: StatementImport; lines: readonly BankStatementLine[] }> {
    const result = await required(
      this.supabase.rpc('acct_import_statement', {
        p_org: input.organizationId,
        p_bank_account: input.bankAccountId,
        p_rows: toStatementRowsJson(input.rows),
        p_import_id: input.importId,
        p_file_id: input.fileId,
      }),
      ImportResultSchema,
      'acct_import_statement',
    );
    if (!result.ok) return result;
    return ok({
      import: toStatementImport(result.value.import),
      lines: result.value.lines.map(toStatementLine),
    });
  }

  async findLine(
    organizationId: OrganizationId,
    id: StatementLineId,
  ): AsyncResult<BankStatementLine | null> {
    const row = await one(
      this.supabase
        .from('bank_statement_lines')
        .select('*')
        .eq('id', id)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      StatementLineRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toStatementLine(row.value));
  }

  async listLines(
    organizationId: OrganizationId,
    bankAccountId: BankAccountId,
    filter: StatementLineFilter,
  ): AsyncResult<readonly BankStatementLine[]> {
    let query = this.supabase
      .from('bank_statement_lines')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('bank_account_id', bankAccountId);
    if (filter.status !== undefined) query = query.eq('status', filter.status);
    if (filter.from !== undefined) query = query.gte('txn_date', filter.from);
    if (filter.to !== undefined) query = query.lte('txn_date', filter.to);
    const rows = await many(query.order('txn_date').order('id'), StatementLineRowSchema);
    if (!rows.ok) return rows;
    return ok(rows.value.map(toStatementLine));
  }

  /** A suggestion only: the `bank_statement_lines_guard` trigger lets members change nothing else. */
  async setCategory(
    line: BankStatementLine,
    category: StatementCategory,
  ): AsyncResult<BankStatementLine> {
    const row = await exactlyOne(
      this.supabase
        .from('bank_statement_lines')
        .update({
          category_account_id: category.accountId,
          party_type: category.partyType,
          party_id: category.partyId,
        })
        .eq('id', line.id)
        .eq('organization_id', line.organizationId)
        .select('*')
        .maybeSingle(),
      StatementLineRowSchema,
      { record: 'statement_line', id: line.id },
    );
    if (!row.ok) return row;
    return ok(toStatementLine(row.value));
  }

  /**
   * One transaction in `acct_match_statement_line`. For `categorize` and `unmatch` the database
   * builds the journal lines itself (category against the bank account, or the mirror of the
   * categorisation); the prepared journal contributes its id, date and narration.
   */
  async match(
    input: MatchStatementLineCommand,
  ): AsyncResult<{ line: BankStatementLine; journal: Journal | null }> {
    const journal = input.journal?.snapshot() ?? null;
    const result = await required(
      this.supabase.rpc('acct_match_statement_line', {
        p_line_id: input.line.id,
        p_action: input.action,
        p_journal_id: input.journalId,
        p_payment_id: input.paymentId,
        p_category:
          input.category === null
            ? null
            : {
                accountId: input.category.accountId,
                partyType: input.category.partyType,
                partyId: input.category.partyId,
              },
        p_journal:
          journal === null
            ? null
            : {
                id: journal.id,
                journalDate: journal.journalDate,
                narration: journal.narration,
                correlationId: input.posting?.correlationId ?? null,
              },
      }),
      MatchResultSchema,
      'acct_match_statement_line',
    );
    if (!result.ok) return result;
    return ok({
      line: toStatementLine(result.value.line),
      journal:
        result.value.journal === null
          ? null
          : Journal.rehydrate(toJournalProps(result.value.journal)),
    });
  }

  async listRules(organizationId: OrganizationId): AsyncResult<readonly ReconciliationRule[]> {
    const rows = await many(
      this.supabase
        .from('reconciliation_rules')
        .select('*')
        .eq('organization_id', organizationId)
        .order('priority')
        .order('created_at')
        .order('id'),
      RuleRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map(toRule));
  }

  async saveRule(rule: ReconciliationRule): AsyncResult<ReconciliationRule> {
    const existing = await one(
      this.supabase
        .from('reconciliation_rules')
        .select('*')
        .eq('id', rule.id)
        .eq('organization_id', rule.organizationId)
        .maybeSingle(),
      RuleRowSchema,
    );
    if (!existing.ok) return existing;
    const values = toRuleInsert(rule);
    const row =
      existing.value === null
        ? await required(
            this.supabase.from('reconciliation_rules').insert(values).select('*').single(),
            RuleRowSchema,
            'reconciliation_rules insert',
          )
        : await exactlyOne(
            this.supabase
              .from('reconciliation_rules')
              .update(values)
              .eq('id', rule.id)
              .eq('organization_id', rule.organizationId)
              .eq('version', rule.version)
              .select('*')
              .maybeSingle(),
            RuleRowSchema,
            { record: 'reconciliation_rule', expected: rule.version },
          );
    if (!row.ok) return row;
    return ok(toRule(row.value));
  }

  /**
   * `acct_reconcile` recomputes the ledger balance and the unmatched lines itself, so a client can
   * never store a "balanced" reconciliation the books do not support.
   */
  async createReconciliation(reconciliation: Reconciliation): AsyncResult<Reconciliation> {
    const row = await required(
      this.supabase.rpc('acct_reconcile', {
        p_org: reconciliation.organizationId,
        p_bank_account: reconciliation.bankAccountId,
        p_statement_date: reconciliation.statementDate,
        p_statement_balance_minor: reconciliation.statementBalance.amount.toString(),
        p_id: reconciliation.id,
      }),
      ReconciliationRowSchema,
      'acct_reconcile',
    );
    if (!row.ok) return row;
    return ok(toReconciliation(row.value));
  }

  async listReconciliations(
    organizationId: OrganizationId,
    bankAccountId: BankAccountId,
  ): AsyncResult<readonly Reconciliation[]> {
    const rows = await many(
      this.supabase
        .from('reconciliations')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('bank_account_id', bankAccountId)
        .order('statement_date', { ascending: false })
        .order('created_at', { ascending: false }),
      ReconciliationRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map(toReconciliation));
  }
}
