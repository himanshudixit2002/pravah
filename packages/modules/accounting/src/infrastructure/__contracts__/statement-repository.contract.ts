import { type ContractSuite } from '@pravah/testing';
import { Money, type Id, type OrganizationId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { statementFingerprint, type BankAccount, type BankStatementLine } from '../../domain/bank';
import { isoDate } from '../../domain/dates';
import { type AccountId } from '../../domain/ids';
import { type Journal } from '../../domain/journal';
import { type MatchStatementLineCommand, type StatementRepository } from '../../domain/ports';
import { type ReconciliationRule } from '../../domain/reconciliation-rule';

export interface StatementRepositoryFixture {
  readonly statements: StatementRepository;
  readonly organizationId: OrganizationId;
  readonly bankAccount: BankAccount;
  /** An expense account statement lines can be categorised against. */
  readonly categoryAccountId: AccountId;
  nextId<B extends string>(): Id<B>;
  newRule(patch?: Partial<ReconciliationRule>): ReconciliationRule;
  /** A posted journal that moves the bank account, and one that does not. */
  postJournal(date: string, major: number, touchesBank: boolean): Promise<Journal>;
  /** The command `MatchStatementLine` prepares to categorise a line against `categoryAccountId`. */
  categorizeCommand(line: BankStatementLine): Promise<MatchStatementLineCommand>;
  /** The command `MatchStatementLine` prepares to unmatch a categorised line (with its reversal). */
  unmatchCommand(line: BankStatementLine): Promise<MatchStatementLineCommand>;
}

const bare = (line: BankStatementLine, action: MatchStatementLineCommand['action']) => ({
  line,
  action,
  journalId: null,
  paymentId: null,
  category: null,
  journal: null,
  posting: null,
});

function row(date: string, narration: string, debit: number, credit: number) {
  const parsed = {
    txnDate: isoDate(date),
    narration,
    debit: Money.fromMajor(debit, 'INR'),
    credit: Money.fromMajor(credit, 'INR'),
    balance: null,
  };
  return { ...parsed, fingerprint: statementFingerprint(parsed) };
}

async function importRows(f: StatementRepositoryFixture, rows: ReturnType<typeof row>[]) {
  const imported = await f.statements.import({
    importId: f.nextId<'StatementImportId'>(),
    organizationId: f.organizationId,
    bankAccountId: f.bankAccount.id,
    fileId: null,
    rows,
    at: new Date('2026-04-30T00:00:00Z'),
  });
  if (!imported.ok) throw new Error(imported.error.toString());
  return imported.value;
}

export const statementRepositoryContract: ContractSuite<StatementRepositoryFixture> = (factory) => {
  it('imports with fingerprint dedupe and lists with filters', async () => {
    const f = await factory();
    const rows = [row('2026-04-02', 'UPI Swiggy', 250, 0), row('2026-04-03', 'Salary', 0, 50_000)];
    const first = await importRows(f, rows);
    expect(first.import).toMatchObject({ importedRows: 2, duplicateRows: 0, status: 'completed' });
    expect(first.lines.map((l) => [l.status, l.partyType, l.categoryAccountId])).toEqual([
      ['unmatched', null, null],
      ['unmatched', null, null],
    ]);
    const again = await importRows(f, [...rows, row('2026-04-04', 'New', 1, 0)]);
    expect(again.import).toMatchObject({ importedRows: 1, duplicateRows: 2 });
    const lines = await f.statements.listLines(f.organizationId, f.bankAccount.id, {});
    expect(lines.ok && lines.value.map((l) => l.txnDate)).toEqual([
      '2026-04-02',
      '2026-04-03',
      '2026-04-04',
    ]);
    const filtered = await f.statements.listLines(f.organizationId, f.bankAccount.id, {
      from: isoDate('2026-04-03'),
      to: isoDate('2026-04-03'),
      status: 'unmatched',
    });
    expect(filtered.ok && filtered.value.map((l) => l.narration)).toEqual(['Salary']);
    const line = first.lines[0];
    if (!line) throw new Error('line');
    const found = await f.statements.findLine(f.organizationId, line.id);
    expect(found.ok && found.value?.fingerprint).toBe(line.fingerprint);
  });

  it('stores a suggested category and counterparty without changing the status', async () => {
    const f = await factory();
    const [line] = (await importRows(f, [row('2026-04-05', 'Rent April', 15_000, 0)])).lines;
    if (!line) throw new Error('line');
    const suggested = await f.statements.setCategory(line, {
      accountId: f.categoryAccountId,
      partyType: 'vendor',
      partyId: '00000000-0000-4000-8000-0000000000aa',
    });
    expect(suggested.ok && suggested.value).toMatchObject({
      status: 'unmatched',
      categoryAccountId: f.categoryAccountId,
      partyType: 'vendor',
    });
  });

  it('excludes once, unmatches back, and matches payments and bank journals', async () => {
    const f = await factory();
    const [line, other] = (
      await importRows(f, [
        row('2026-04-06', 'Charges', 10, 0),
        row('2026-04-07', 'NEFT in', 0, 500),
      ])
    ).lines;
    if (!line || !other) throw new Error('lines');
    const excluded = await f.statements.match(bare(line, 'exclude'));
    expect(excluded.ok && excluded.value.line.status).toBe('excluded');
    const twice = await f.statements.match(bare(line, 'exclude'));
    expect(!twice.ok && twice.error.code).toBe('ACCT_STATEMENT_LINE_ALREADY_MATCHED');
    const unmatched = await f.statements.match(bare(line, 'unmatch'));
    expect(unmatched.ok && unmatched.value).toMatchObject({
      line: { status: 'unmatched' },
      journal: null,
    });
    const paid = await f.statements.match({
      ...bare(line, 'match_payment'),
      paymentId: f.nextId<'PaymentId'>(),
    });
    expect(paid.ok && paid.value.line.status).toBe('matched');
    const foreign = await f.postJournal('2026-04-07', 500, false);
    const notBank = await f.statements.match({
      ...bare(other, 'match_journal'),
      journalId: foreign.id,
    });
    expect(!notBank.ok && notBank.error.code).toBe('ACCT_STATEMENT_MATCH_INVALID');
    const journal = await f.postJournal('2026-04-07', 500, true);
    const matched = await f.statements.match({
      ...bare(other, 'match_journal'),
      journalId: journal.id,
    });
    expect(matched.ok && matched.value.line).toMatchObject({
      status: 'matched',
      matchedJournalId: journal.id,
    });
  });

  it('categorises by posting a journal and reverses it on unmatch', async () => {
    const f = await factory();
    const [line] = (await importRows(f, [row('2026-04-08', 'Electricity', 1_200, 0)])).lines;
    if (!line) throw new Error('line');
    const categorised = await f.statements.match(await f.categorizeCommand(line));
    if (!categorised.ok) throw new Error(categorised.error.toString());
    expect(categorised.value.line).toMatchObject({
      status: 'matched',
      categoryAccountId: f.categoryAccountId,
    });
    const journal = categorised.value.journal;
    expect(journal?.status).toBe('posted');
    expect(journal?.lines.map((l) => [l.accountId, l.debit.amount, l.credit.amount])).toEqual([
      [f.categoryAccountId, 120_000n, 0n],
      [f.bankAccount.accountId, 0n, 120_000n],
    ]);
    expect(categorised.value.line.matchedJournalId).toBe(journal?.id);
    const undone = await f.statements.match(await f.unmatchCommand(categorised.value.line));
    if (!undone.ok) throw new Error(undone.error.toString());
    expect(undone.value.line).toMatchObject({ status: 'unmatched', matchedJournalId: null });
    expect(undone.value.journal?.snapshot().reversesJournalId).toBe(journal?.id);
  });

  it('stores rules with versions and reconciliations per bank account', async () => {
    const f = await factory();
    const rule = f.newRule({ pattern: 'swiggy' });
    const saved = await f.statements.saveRule(rule);
    expect(saved.ok && saved.value.version).toBe(1);
    const updated = await f.statements.saveRule({ ...rule, pattern: 'zomato', version: 1 });
    expect(updated.ok && updated.value).toMatchObject({ pattern: 'zomato', version: 2 });
    const stale = await f.statements.saveRule({ ...rule, pattern: 'old', version: 1 });
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const rules = await f.statements.listRules(f.organizationId);
    expect(rules.ok && rules.value.map((r) => r.pattern)).toEqual(['zomato']);
    const reconciliation = await f.statements.createReconciliation({
      id: f.nextId<'ReconciliationId'>(),
      organizationId: f.organizationId,
      bankAccountId: f.bankAccount.id,
      statementDate: isoDate('2026-04-30'),
      statementBalance: Money.fromMajor(100, 'INR'),
      ledgerBalance: Money.zero('INR'),
      difference: Money.fromMajor(100, 'INR'),
      status: 'unbalanced',
      completedAt: null,
      createdAt: new Date('2026-04-30T00:00:00Z'),
    });
    expect(reconciliation.ok && reconciliation.value).toMatchObject({
      status: 'unbalanced',
      completedAt: null,
    });
    const list = await f.statements.listReconciliations(f.organizationId, f.bankAccount.id);
    expect(list.ok && list.value).toHaveLength(1);
  });
};
