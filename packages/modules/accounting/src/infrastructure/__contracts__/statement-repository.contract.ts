import { type ContractSuite } from '@pravah/testing';
import { Money, type OrganizationId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type BankAccount, type ReconciliationRule, statementFingerprint } from '../../domain/bank';
import { type IsoDate } from '../../domain/dates';
import { type StatementImportId } from '../../domain/ids';
import { type StatementRepository } from '../../domain/ports';

export interface StatementRepositoryFixture {
  readonly statements: StatementRepository;
  readonly organizationId: OrganizationId;
  readonly bankAccount: BankAccount;
  nextId<B extends string>(): string & { readonly __brand?: B };
  newRule(patch?: Partial<ReconciliationRule>): ReconciliationRule;
}

export const statementRepositoryContract: ContractSuite<StatementRepositoryFixture> = (factory) => {
  it('imports with fingerprint dedupe, lists, categorises, matches and unmatches', async () => {
    const f = await factory();
    const row = (date: string, narration: string, debit: number, credit: number) => {
      const parsed = {
        txnDate: date as IsoDate,
        narration,
        debit: Money.fromMajor(debit, 'INR'),
        credit: Money.fromMajor(credit, 'INR'),
        balance: null,
      };
      return { ...parsed, fingerprint: statementFingerprint(parsed) };
    };
    const rows = [row('2026-04-02', 'UPI Swiggy', 250, 0), row('2026-04-03', 'Salary', 0, 50_000)];
    const imported = await f.statements.import({
      importId: f.nextId<'StatementImportId'>() as StatementImportId,
      organizationId: f.organizationId,
      bankAccountId: f.bankAccount.id,
      fileId: null,
      rows,
      at: new Date(),
    });
    expect(imported.ok && imported.value.import).toMatchObject({
      importedRows: 2,
      duplicateRows: 0,
      status: 'completed',
    });
    expect(imported.ok && imported.value.lines.map((l) => l.status)).toEqual([
      'unmatched',
      'unmatched',
    ]);
    const again = await f.statements.import({
      importId: f.nextId<'StatementImportId'>() as StatementImportId,
      organizationId: f.organizationId,
      bankAccountId: f.bankAccount.id,
      fileId: null,
      rows: [...rows, row('2026-04-04', 'New', 1, 0)],
      at: new Date(),
    });
    expect(again.ok && again.value.import).toMatchObject({ importedRows: 1, duplicateRows: 2 });
    const lines = await f.statements.listLines(f.organizationId, f.bankAccount.id, {});
    expect(lines.ok && lines.value).toHaveLength(3);
    const filtered = await f.statements.listLines(f.organizationId, f.bankAccount.id, {
      from: '2026-04-03' as IsoDate,
      to: '2026-04-03' as IsoDate,
      status: 'unmatched',
    });
    expect(filtered.ok && filtered.value.map((l) => l.narration)).toEqual(['Salary']);
    const first = lines.ok ? lines.value[0] : undefined;
    if (!first) throw new Error('line');
    const found = await f.statements.findLine(f.organizationId, first.id);
    expect(found.ok && found.value?.fingerprint).toBe(first.fingerprint);
    const categorised = await f.statements.setCategory(first, f.bankAccount.accountId);
    expect(categorised.ok && categorised.value.categoryAccountId).toBe(f.bankAccount.accountId);
    const excluded = await f.statements.match({
      line: first,
      action: 'exclude',
      journalId: null,
      paymentId: null,
      categoryAccountId: null,
      journal: null,
      posting: null,
    });
    expect(excluded.ok && excluded.value.line.status).toBe('excluded');
    const twice = await f.statements.match({
      line: first,
      action: 'exclude',
      journalId: null,
      paymentId: null,
      categoryAccountId: null,
      journal: null,
      posting: null,
    });
    expect(!twice.ok && twice.error.code).toBe('ACCT_STATEMENT_LINE_ALREADY_MATCHED');
    const unmatched = await f.statements.match({
      line: first,
      action: 'unmatch',
      journalId: null,
      paymentId: null,
      categoryAccountId: null,
      journal: null,
      posting: null,
    });
    expect(unmatched.ok && unmatched.value.line.status).toBe('unmatched');
  });

  it('stores rules and reconciliations per organisation', async () => {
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
      id: f.nextId<'ReconciliationId'>() as never,
      organizationId: f.organizationId,
      bankAccountId: f.bankAccount.id,
      statementDate: '2026-04-30' as IsoDate,
      statementBalance: Money.fromMajor(100, 'INR'),
      ledgerBalance: Money.fromMajor(90, 'INR'),
      difference: Money.fromMajor(10, 'INR'),
      status: 'unbalanced',
      completedAt: null,
      createdAt: new Date(),
    });
    expect(reconciliation.ok && reconciliation.value.status).toBe('unbalanced');
    const list = await f.statements.listReconciliations(f.organizationId, f.bankAccount.id);
    expect(list.ok && list.value).toHaveLength(1);
  });
};
