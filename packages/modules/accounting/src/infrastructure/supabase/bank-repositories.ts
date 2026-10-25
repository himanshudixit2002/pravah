import { type SupabaseClient } from '@supabase/supabase-js';
import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import {
  type BankAccount,
  type BankStatementLine,
  type Reconciliation,
  type ReconciliationRule,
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
import { exactlyOne, many, one, required } from './client';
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
  toJournalJson,
  toJournalProps,
  toReconciliation,
  toReconciliationInsert,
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

export class SupabaseBankAccountRepository implements BankAccountRepository {
  constructor(private readonly supabase: SupabaseClient) {}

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

  async create(input: Parameters<BankAccountRepository['create']>[0]): AsyncResult<BankAccount> {
    const row = await required(
      this.supabase.rpc('acct_create_bank_account', {
        p_org: input.bankAccount.organizationId,
        p_bank: toBankAccountJson(input.bankAccount),
        p_ledger_account:
          input.ledgerAccount === null ? null : toAccountInsert(input.ledgerAccount),
        p_journal:
          input.openingJournal === null || input.posting === null
            ? null
            : toJournalJson(input.openingJournal, input.posting.periodId),
      }),
      BankAccountRowSchema,
      'acct_create_bank_account',
    );
    if (!row.ok) return row;
    return ok(toBankAccount(row.value));
  }
}

export class SupabaseStatementRepository implements StatementRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async import(
    input: StatementImportInput,
  ): AsyncResult<{ import: StatementImport; lines: readonly BankStatementLine[] }> {
    const result = await required(
      this.supabase.rpc('acct_import_statement', {
        p_org: input.organizationId,
        p_bank_account: input.bankAccountId,
        p_import_id: input.importId,
        p_file_id: input.fileId,
        p_rows: toStatementRowsJson(input.rows),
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

  async setCategory(
    line: BankStatementLine,
    categoryAccountId: AccountId | null,
  ): AsyncResult<BankStatementLine> {
    const row = await exactlyOne(
      this.supabase
        .from('bank_statement_lines')
        .update({ category_account_id: categoryAccountId })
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

  async match(
    input: MatchStatementLineCommand,
  ): AsyncResult<{ line: BankStatementLine; journal: Journal | null }> {
    const result = await required(
      this.supabase.rpc('acct_match_statement_line', {
        p_line_id: input.line.id,
        p_action: input.action,
        p_journal_id: input.journalId,
        p_payment_id: input.paymentId,
        p_category_account_id: input.categoryAccountId,
        p_journal:
          input.journal === null || input.posting === null
            ? null
            : toJournalJson(input.journal, input.posting.periodId),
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
        .order('created_at'),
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
    const insert = toRuleInsert(rule);
    const row =
      existing.value === null
        ? await required(
            this.supabase.from('reconciliation_rules').insert(insert).select('*').single(),
            RuleRowSchema,
            'reconciliation_rules insert',
          )
        : await exactlyOne(
            this.supabase
              .from('reconciliation_rules')
              .update(insert)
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

  async createReconciliation(reconciliation: Reconciliation): AsyncResult<Reconciliation> {
    const row = await required(
      this.supabase
        .from('reconciliations')
        .insert(toReconciliationInsert(reconciliation))
        .select('*')
        .single(),
      ReconciliationRowSchema,
      'reconciliations insert',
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
        .order('statement_date', { ascending: false }),
      ReconciliationRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map(toReconciliation));
  }
}
