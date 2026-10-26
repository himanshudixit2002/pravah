import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type Account } from '../../domain/account';
import {
  type BankAccount,
  type BankStatementLine,
  type Reconciliation,
  type StatementCategory,
  type StatementImport,
} from '../../domain/bank';
import { AccountingErrors } from '../../domain/errors';
import { type AccountId, type BankAccountId, type StatementLineId } from '../../domain/ids';
import { JOURNAL_SOURCE_TYPES, Journal } from '../../domain/journal';
import {
  type BankAccountRepository,
  type MatchStatementLineCommand,
  type StatementImportInput,
  type StatementLineFilter,
  type StatementRepository,
} from '../../domain/ports';
import { type ReconciliationRule } from '../../domain/reconciliation-rule';
import { type InMemoryAccountingDatabase } from './database';

export class InMemoryBankAccountRepository implements BankAccountRepository {
  constructor(private readonly db: InMemoryAccountingDatabase) {}

  findById(organizationId: OrganizationId, id: BankAccountId): AsyncResult<BankAccount | null> {
    const b = this.db.bankAccounts.get(id);
    return Promise.resolve(ok(b?.organizationId === organizationId ? b : null));
  }

  findByLedgerAccount(
    organizationId: OrganizationId,
    accountId: AccountId,
  ): AsyncResult<BankAccount | null> {
    const b = [...this.db.bankAccounts.values()].find(
      (x) => x.organizationId === organizationId && x.accountId === accountId,
    );
    return Promise.resolve(ok(b ?? null));
  }

  list(organizationId: OrganizationId): AsyncResult<readonly BankAccount[]> {
    return Promise.resolve(
      ok(
        [...this.db.bankAccounts.values()]
          .filter((b) => b.organizationId === organizationId)
          .sort((a, b) => a.name.localeCompare(b.name)),
      ),
    );
  }

  /** Same order as `acct_create_bank_account`: ledger account, bank account, opening journal. */
  create(input: Parameters<BankAccountRepository['create']>[0]): AsyncResult<BankAccount> {
    const { bankAccount, ledgerAccount, openingJournal, posting } = input;
    const now = this.db.clock.now();
    let created: Account | null = null;
    if (ledgerAccount !== null) {
      const taken = [...this.db.accounts.values()].some(
        (a) => a.organizationId === ledgerAccount.organizationId && a.code === ledgerAccount.code,
      );
      if (taken)
        return Promise.resolve(
          err(AccountingErrors.AccountCodeExists({ code: ledgerAccount.code })),
        );
      created = { ...ledgerAccount, isActive: true, version: 1, createdAt: now, updatedAt: now };
    }
    const ledger = created ?? this.db.accounts.get(bankAccount.accountId);
    if (ledger?.organizationId !== bankAccount.organizationId || !(ledger.isBank || ledger.isCash))
      return Promise.resolve(
        err(AccountingErrors.InvalidAccount({ field: 'accountId', reason: 'not a bank account' })),
      );
    const linked = [...this.db.bankAccounts.values()].some(
      (b) => b.accountId === bankAccount.accountId,
    );
    if (linked)
      return Promise.resolve(
        err(AccountingErrors.InvalidAccount({ field: 'accountId', reason: 'already linked' })),
      );
    if (created !== null) this.db.accounts.set(created.id, created);
    const bank: BankAccount = { ...bankAccount, version: 1, createdAt: now, updatedAt: now };
    this.db.bankAccounts.set(bank.id, bank);
    if (openingJournal !== null && posting !== null) {
      const posted = this.db.postJournal(openingJournal, posting);
      if (!posted.ok) {
        this.db.bankAccounts.delete(bank.id);
        if (created !== null) this.db.accounts.delete(created.id);
        return Promise.resolve(posted);
      }
    }
    return Promise.resolve(ok(bank));
  }
}

type MatchOutcome = Result<{ line: BankStatementLine; journal: Journal | null }>;

export class InMemoryStatementRepository implements StatementRepository {
  constructor(private readonly db: InMemoryAccountingDatabase) {}

  import(
    input: StatementImportInput,
  ): AsyncResult<{ import: StatementImport; lines: readonly BankStatementLine[] }> {
    const known = new Set(
      [...this.db.statementLines.values()]
        .filter((l) => l.bankAccountId === input.bankAccountId)
        .map((l) => l.fingerprint),
    );
    const lines: BankStatementLine[] = [];
    for (const row of input.rows) {
      if (known.has(row.fingerprint)) continue;
      known.add(row.fingerprint);
      const line: BankStatementLine = {
        id: this.db.ids.next<'StatementLineId'>(),
        importId: input.importId,
        bankAccountId: input.bankAccountId,
        organizationId: input.organizationId,
        txnDate: row.txnDate,
        narration: row.narration,
        debit: row.debit,
        credit: row.credit,
        balance: row.balance,
        status: 'unmatched',
        matchedJournalId: null,
        matchedPaymentId: null,
        categoryAccountId: null,
        partyType: null,
        partyId: null,
        fingerprint: row.fingerprint,
        createdAt: input.at,
      };
      this.db.statementLines.set(line.id, line);
      lines.push(line);
    }
    const record: StatementImport = {
      id: input.importId,
      organizationId: input.organizationId,
      bankAccountId: input.bankAccountId,
      fileId: input.fileId,
      importedRows: lines.length,
      duplicateRows: input.rows.length - lines.length,
      status: 'completed',
      createdAt: input.at,
    };
    this.db.statementImports.set(record.id, record);
    return Promise.resolve(ok({ import: record, lines }));
  }

  findLine(
    organizationId: OrganizationId,
    id: StatementLineId,
  ): AsyncResult<BankStatementLine | null> {
    const l = this.db.statementLines.get(id);
    return Promise.resolve(ok(l?.organizationId === organizationId ? l : null));
  }

  listLines(
    organizationId: OrganizationId,
    bankAccountId: BankAccountId,
    filter: StatementLineFilter,
  ): AsyncResult<readonly BankStatementLine[]> {
    const lines = [...this.db.statementLines.values()]
      .filter((l) => l.organizationId === organizationId && l.bankAccountId === bankAccountId)
      .filter((l) => filter.status === undefined || l.status === filter.status)
      .filter((l) => filter.from === undefined || l.txnDate >= filter.from)
      .filter((l) => filter.to === undefined || l.txnDate <= filter.to)
      .sort((a, b) => a.txnDate.localeCompare(b.txnDate) || a.id.localeCompare(b.id));
    return Promise.resolve(ok(lines));
  }

  setCategory(
    line: BankStatementLine,
    category: StatementCategory,
  ): AsyncResult<BankStatementLine> {
    const stored = this.db.statementLines.get(line.id);
    if (stored?.organizationId !== line.organizationId)
      return Promise.resolve(err(AccountingErrors.StatementLineNotFound({ lineId: line.id })));
    const saved: BankStatementLine = {
      ...stored,
      categoryAccountId: category.accountId,
      partyType: category.partyType,
      partyId: category.partyId,
    };
    this.db.statementLines.set(saved.id, saved);
    return Promise.resolve(ok(saved));
  }

  match(
    input: MatchStatementLineCommand,
  ): AsyncResult<{ line: BankStatementLine; journal: Journal | null }> {
    return Promise.resolve(this.applyMatch(input));
  }

  private applyMatch(input: MatchStatementLineCommand): MatchOutcome {
    const stored = this.db.statementLines.get(input.line.id);
    if (stored?.organizationId !== input.line.organizationId)
      return err(AccountingErrors.StatementLineNotFound({ lineId: input.line.id }));
    if (input.action !== 'unmatch' && stored.status !== 'unmatched')
      return err(AccountingErrors.StatementLineAlreadyMatched({ lineId: stored.id }));
    switch (input.action) {
      case 'match_journal':
        return this.matchJournal(stored, input);
      case 'match_payment':
        if (input.paymentId === null)
          return err(CommonErrors.ValidationFailed({ field: 'paymentId' }));
        return this.save({ ...stored, status: 'matched', matchedPaymentId: input.paymentId }, null);
      case 'categorize': {
        if (input.journal === null || input.posting === null || input.category === null)
          return err(CommonErrors.ValidationFailed({ field: 'journal' }));
        const posted = this.db.postJournal(input.journal, input.posting);
        if (!posted.ok) return posted;
        return this.save(
          {
            ...stored,
            status: 'matched',
            matchedJournalId: posted.value.id,
            categoryAccountId: input.category.accountId,
            partyType: input.category.partyType,
            partyId: input.category.partyId,
          },
          posted.value,
        );
      }
      case 'exclude':
        return this.save({ ...stored, status: 'excluded' }, null);
      case 'unmatch':
        return this.unmatch(stored, input);
    }
  }

  private matchJournal(stored: BankStatementLine, input: MatchStatementLineCommand): MatchOutcome {
    const journal = input.journalId === null ? undefined : this.db.journals.get(input.journalId);
    if (journal?.organizationId !== stored.organizationId || journal.status !== 'posted')
      return err(AccountingErrors.JournalNotFound({ journalId: input.journalId }));
    const bank = this.db.bankAccounts.get(stored.bankAccountId);
    if (!journal.lines.some((l) => l.accountId === bank?.accountId))
      return err(AccountingErrors.StatementMatchInvalid({ journalId: journal.id }));
    const taken = [...this.db.statementLines.values()].some(
      (l) => l.bankAccountId === stored.bankAccountId && l.matchedJournalId === journal.id,
    );
    if (taken) return err(AccountingErrors.StatementMatchInvalid({ journalId: journal.id }));
    return this.save({ ...stored, status: 'matched', matchedJournalId: journal.id }, null);
  }

  /** Clears the match; a categorisation journal the line owns is reversed in the same step. */
  private unmatch(stored: BankStatementLine, input: MatchStatementLineCommand): MatchOutcome {
    const cleared: BankStatementLine = {
      ...stored,
      status: 'unmatched',
      matchedJournalId: null,
      matchedPaymentId: null,
    };
    const owned =
      stored.matchedJournalId === null ? undefined : this.db.journals.get(stored.matchedJournalId);
    const ownedByLine =
      owned?.sourceType === JOURNAL_SOURCE_TYPES.statement &&
      (owned.sourceId ?? '').startsWith(`${stored.id}:`) &&
      owned.status === 'posted';
    if (!ownedByLine || input.journal === null || input.posting === null)
      return this.save(cleared, null);
    const reversed = this.db.reverse(Journal.rehydrate(owned), input.journal, input.posting);
    if (!reversed.ok) return reversed;
    return this.save(cleared, reversed.value.reversal);
  }

  private save(line: BankStatementLine, journal: Journal | null): MatchOutcome {
    this.db.statementLines.set(line.id, line);
    return ok({ line, journal });
  }

  listRules(organizationId: OrganizationId): AsyncResult<readonly ReconciliationRule[]> {
    return Promise.resolve(
      ok([...this.db.rules.values()].filter((r) => r.organizationId === organizationId)),
    );
  }

  saveRule(rule: ReconciliationRule): AsyncResult<ReconciliationRule> {
    const stored = this.db.rules.get(rule.id);
    if (
      stored &&
      (stored.organizationId !== rule.organizationId || stored.version !== rule.version)
    )
      return Promise.resolve(
        err(CommonErrors.Conflict({ record: 'rule', expected: rule.version })),
      );
    const saved = { ...rule, version: stored ? stored.version + 1 : 1 };
    this.db.rules.set(saved.id, saved);
    return Promise.resolve(ok(saved));
  }

  createReconciliation(reconciliation: Reconciliation): AsyncResult<Reconciliation> {
    this.db.reconciliations.set(reconciliation.id, reconciliation);
    return Promise.resolve(ok(reconciliation));
  }

  listReconciliations(
    organizationId: OrganizationId,
    bankAccountId: BankAccountId,
  ): AsyncResult<readonly Reconciliation[]> {
    return Promise.resolve(
      ok(
        [...this.db.reconciliations.values()]
          .filter((r) => r.organizationId === organizationId && r.bankAccountId === bankAccountId)
          .sort(
            (a, b) =>
              b.statementDate.localeCompare(a.statementDate) ||
              b.createdAt.getTime() - a.createdAt.getTime(),
          ),
      ),
    );
  }
}
