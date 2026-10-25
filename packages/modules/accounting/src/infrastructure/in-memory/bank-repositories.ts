import { CommonErrors, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type Account } from '../../domain/account';
import {
  type BankAccount,
  type BankStatementLine,
  type Reconciliation,
  type ReconciliationRule,
  type StatementImport,
} from '../../domain/bank';
import { AccountingErrors } from '../../domain/errors';
import { type AccountId, type BankAccountId, type StatementLineId } from '../../domain/ids';
import { type Journal } from '../../domain/journal';
import {
  type BankAccountRepository,
  type MatchStatementLineCommand,
  type StatementImportInput,
  type StatementLineFilter,
  type StatementRepository,
} from '../../domain/ports';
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

  create(input: Parameters<BankAccountRepository['create']>[0]): AsyncResult<BankAccount> {
    const { bankAccount, ledgerAccount, openingJournal, posting } = input;
    if (ledgerAccount !== null) {
      const taken = [...this.db.accounts.values()].some(
        (a) => a.organizationId === ledgerAccount.organizationId && a.code === ledgerAccount.code,
      );
      if (taken)
        return Promise.resolve(
          err(AccountingErrors.AccountCodeExists({ code: ledgerAccount.code })),
        );
      const now = this.db.clock.now();
      const account: Account = {
        ...ledgerAccount,
        isActive: true,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.db.accounts.set(account.id, account);
    }
    const linked = [...this.db.bankAccounts.values()].some(
      (b) => b.accountId === bankAccount.accountId,
    );
    if (linked)
      return Promise.resolve(
        err(AccountingErrors.InvalidAccount({ field: 'accountId', reason: 'already linked' })),
      );
    const now = this.db.clock.now();
    const created: BankAccount = { ...bankAccount, version: 1, createdAt: now, updatedAt: now };
    this.db.bankAccounts.set(created.id, created);
    if (openingJournal !== null && posting !== null) {
      const posted = this.db.postJournal(openingJournal, posting);
      if (!posted.ok) {
        this.db.bankAccounts.delete(created.id);
        return Promise.resolve(posted);
      }
    }
    return Promise.resolve(ok(created));
  }
}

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
    categoryAccountId: AccountId | null,
  ): AsyncResult<BankStatementLine> {
    const stored = this.db.statementLines.get(line.id);
    if (!stored)
      return Promise.resolve(err(AccountingErrors.StatementLineNotFound({ lineId: line.id })));
    const saved = { ...stored, categoryAccountId };
    this.db.statementLines.set(saved.id, saved);
    return Promise.resolve(ok(saved));
  }

  match(
    input: MatchStatementLineCommand,
  ): AsyncResult<{ line: BankStatementLine; journal: Journal | null }> {
    const stored = this.db.statementLines.get(input.line.id);
    if (!stored)
      return Promise.resolve(
        err(AccountingErrors.StatementLineNotFound({ lineId: input.line.id })),
      );
    if (input.action !== 'unmatch' && stored.status !== 'unmatched')
      return Promise.resolve(
        err(AccountingErrors.StatementLineAlreadyMatched({ lineId: stored.id })),
      );
    let journal: Journal | null = null;
    let next: BankStatementLine;
    switch (input.action) {
      case 'match_journal':
        if (input.journalId === null || !this.db.journals.has(input.journalId))
          return Promise.resolve(
            err(AccountingErrors.JournalNotFound({ journalId: input.journalId })),
          );
        next = {
          ...stored,
          status: 'matched',
          matchedJournalId: input.journalId,
          matchedPaymentId: null,
        };
        break;
      case 'match_payment':
        next = {
          ...stored,
          status: 'matched',
          matchedJournalId: null,
          matchedPaymentId: input.paymentId,
        };
        break;
      case 'categorize': {
        if (input.journal === null || input.posting === null)
          return Promise.resolve(err(CommonErrors.ValidationFailed({ field: 'journal' })));
        const posted = this.db.postJournal(input.journal, input.posting);
        if (!posted.ok) return Promise.resolve(posted);
        journal = posted.value;
        next = {
          ...stored,
          status: 'matched',
          matchedJournalId: journal.id,
          matchedPaymentId: null,
          categoryAccountId: input.categoryAccountId,
        };
        break;
      }
      case 'exclude':
        next = { ...stored, status: 'excluded' };
        break;
      case 'unmatch':
        next = { ...stored, status: 'unmatched', matchedJournalId: null, matchedPaymentId: null };
        break;
    }
    this.db.statementLines.set(next.id, next);
    return Promise.resolve(ok({ line: next, journal }));
  }

  listRules(organizationId: OrganizationId): AsyncResult<readonly ReconciliationRule[]> {
    return Promise.resolve(
      ok([...this.db.rules.values()].filter((r) => r.organizationId === organizationId)),
    );
  }

  saveRule(rule: ReconciliationRule): AsyncResult<ReconciliationRule> {
    const stored = this.db.rules.get(rule.id);
    if (stored && stored.version !== rule.version)
      return Promise.resolve(err(CommonErrors.Conflict({ record: 'rule' })));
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
          .sort((a, b) => b.statementDate.localeCompare(a.statementDate)),
      ),
    );
  }
}
