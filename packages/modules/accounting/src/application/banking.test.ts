import { asId, unwrapOrThrow } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import { credit, debit } from '../domain/journal-line';
import {
  createAccountingTestKit,
  TEST_ACCOUNTANT,
  type AccountingTestKit,
} from '../infrastructure/test-kit';

const inr = (major: number) => ({ amount: String(Math.round(major * 100)), currency: 'INR' });
const CSV = [
  'Date,Narration,Withdrawal Amt,Deposit Amt,Closing Balance',
  '02/04/2026,UPI/Swiggy/ORDER1,"250.00",,"49,750.00"',
  '03/04/2026,NEFT Rent Apr,"10,000.00",,"39,750.00"',
  '05/04/2026,IMPS from Customer,,"5,000.00","44,750.00"',
  '06/04/2026,Bank charges,"59.00",,"44,691.00"',
].join('\n');

describe('bank accounts', () => {
  let kit: AccountingTestKit;
  beforeEach(async () => {
    kit = createAccountingTestKit();
    await kit.seedChart();
  });

  it('creates a bank account with its own ledger account and an opening balance journal', async () => {
    const created = await kit.module.useCases.createBankAccount.execute(
      {
        name: 'HDFC Current',
        bankName: 'HDFC',
        accountNumber: '50100123456789',
        ifsc: 'HDFC0001234',
        openingBalance: inr(50_000),
        openingBalanceDate: '2026-04-01',
      },
      kit.ownerContext(),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value).toMatchObject({
      accountNumberMasked: 'XXXXXXXXXX6789',
      openingBalance: inr(50_000),
      isPettyCash: false,
    });
    const ledger = kit.accounts().find((a) => a.id === created.value.accountId);
    expect(ledger).toMatchObject({
      code: '1101',
      isBank: true,
      groupKey: 'bank',
      name: 'HDFC Current',
    });
    const journal = kit.db.findBySource(
      kit.organizationId,
      'opening_balance',
      `bank:${created.value.id}`,
    );
    expect(journal?.status).toBe('posted');
    const bs = unwrapOrThrow(
      await kit.module.queries.getBalanceSheet.execute({ asOf: '2026-04-01' }, kit.ownerContext()),
    );
    expect(bs.totalAssets).toEqual(inr(50_000));
    const petty = await kit.module.useCases.createBankAccount.execute(
      { name: 'Counter cash', isPettyCash: true },
      kit.ownerContext(),
    );
    expect(petty.ok && kit.accounts().find((a) => a.id === petty.value.accountId)).toMatchObject({
      code: '1011',
      isCash: true,
    });
    const linked = await kit.module.useCases.createBankAccount.execute(
      { name: 'Main cash', accountId: kit.account('cash').id },
      kit.ownerContext(),
    );
    expect(linked.ok && linked.value.accountId).toBe(kit.account('cash').id);
    const linkedTwice = await kit.module.useCases.createBankAccount.execute(
      { name: 'Main cash 2', accountId: kit.account('cash').id },
      kit.ownerContext(),
    );
    expect(!linkedTwice.ok && linkedTwice.error.code).toBe('ACCT_INVALID_ACCOUNT');
    const notBank = await kit.module.useCases.createBankAccount.execute(
      { name: 'Nope', accountId: kit.account('sales').id },
      kit.ownerContext(),
    );
    expect(!notBank.ok && notBank.error.code).toBe('ACCT_INVALID_ACCOUNT');
    const missing = await kit.module.useCases.createBankAccount.execute(
      { name: 'Nope', accountId: '00000000-0000-4000-8000-00000000dead' },
      kit.ownerContext(),
    );
    expect(!missing.ok && missing.error.code).toBe('ACCT_ACCOUNT_NOT_FOUND');
    const codeTaken = await kit.module.useCases.createBankAccount.execute(
      { name: 'Dup', accountCode: '1101' },
      kit.ownerContext(),
    );
    expect(!codeTaken.ok && codeTaken.error.code).toBe('ACCT_ACCOUNT_CODE_EXISTS');
    const overdrawn = await kit.module.useCases.createBankAccount.execute(
      { name: 'OD', openingBalance: inr(-500) },
      kit.ownerContext(),
    );
    expect(overdrawn.ok).toBe(true);
    const list = unwrapOrThrow(
      await kit.module.queries.listBankAccounts.execute({}, kit.ownerContext()),
    );
    expect(list).toHaveLength(4);
    const forbidden = await kit.module.useCases.createBankAccount.execute(
      { name: 'x' },
      kit.memberContext(TEST_ACCOUNTANT, ['ledger.post']),
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
  });
});

describe('statements, matching and reconciliation', () => {
  let kit: AccountingTestKit;
  let bankId: string;
  beforeEach(async () => {
    kit = createAccountingTestKit();
    await kit.seedChart();
    bankId = (await kit.createBankAccount('HDFC Current', 50_000)).id;
  });

  it('previews, commits and deduplicates statement imports', async () => {
    const preview = unwrapOrThrow(
      await kit.module.useCases.importBankStatement.execute(
        { bankAccountId: bankId, content: CSV, mode: 'preview' },
        kit.ownerContext(),
      ),
    );
    expect(preview).toMatchObject({ mode: 'preview', newRows: 4, duplicateRows: 0, import: null });
    expect(preview.rows[0]).toMatchObject({
      txnDate: '2026-04-02',
      debit: inr(250),
      isDuplicate: false,
    });
    const commit = unwrapOrThrow(
      await kit.module.useCases.importBankStatement.execute(
        { bankAccountId: bankId, content: CSV, mode: 'commit' },
        kit.ownerContext(),
      ),
    );
    expect(commit.import).toMatchObject({ importedRows: 4, duplicateRows: 0, status: 'completed' });
    expect(commit.lines).toHaveLength(4);
    const again = unwrapOrThrow(
      await kit.module.useCases.importBankStatement.execute(
        {
          bankAccountId: bankId,
          content: `${CSV}\n07/04/2026,New row,"1.00",,"44,690.00"`,
          mode: 'commit',
        },
        kit.ownerContext(),
      ),
    );
    expect(again).toMatchObject({ newRows: 1, duplicateRows: 4 });
    expect(again.import?.importedRows).toBe(1);
    const lines = unwrapOrThrow(
      await kit.module.queries.listStatementLines.execute(
        { bankAccountId: bankId, status: 'unmatched' },
        kit.ownerContext(),
      ),
    );
    expect(lines).toHaveLength(5);
    const bad = await kit.module.useCases.importBankStatement.execute(
      { bankAccountId: bankId, content: 'nonsense' },
      kit.ownerContext(),
    );
    expect(!bad.ok && bad.error.code).toBe('ACCT_STATEMENT_PARSE_FAILED');
    const excel = await kit.module.useCases.importBankStatement.execute(
      { bankAccountId: bankId, content: 'x', format: 'xlsx' },
      kit.ownerContext(),
    );
    expect(!excel.ok && excel.error.code).toBe('ACCT_STATEMENT_FORMAT_UNSUPPORTED');
    const missing = await kit.module.useCases.importBankStatement.execute(
      { bankAccountId: '00000000-0000-4000-8000-00000000dead', content: CSV },
      kit.ownerContext(),
    );
    expect(!missing.ok && missing.error.code).toBe('ACCT_BANK_ACCOUNT_NOT_FOUND');
  });

  it('auto-categorises with rules, then matches, categorises, excludes and reconciles', async () => {
    unwrapOrThrow(
      await kit.module.useCases.importBankStatement.execute(
        { bankAccountId: bankId, content: CSV, mode: 'commit' },
        kit.ownerContext(),
      ),
    );
    const rentRule = unwrapOrThrow(
      await kit.module.useCases.saveReconciliationRule.execute(
        { pattern: 'rent', accountId: kit.account('expense_rent').id, priority: 10 },
        kit.ownerContext(),
      ),
    );
    unwrapOrThrow(
      await kit.module.useCases.saveReconciliationRule.execute(
        { pattern: '^bank charges', matchType: 'regex', accountId: kit.account('bank_charges').id },
        kit.ownerContext(),
      ),
    );
    unwrapOrThrow(
      await kit.module.useCases.saveReconciliationRule.execute(
        {
          pattern: 'swiggy',
          accountId: kit.account('expense_marketing').id,
          bankAccountId: bankId,
        },
        kit.ownerContext(),
      ),
    );
    const renamed = await kit.module.useCases.saveReconciliationRule.execute(
      { id: rentRule.id, pattern: 'rent apr', accountId: kit.account('expense_rent').id },
      kit.ownerContext(),
    );
    expect(renamed.ok && renamed.value.version).toBe(2);
    const badRule = await kit.module.useCases.saveReconciliationRule.execute(
      { pattern: '(', matchType: 'regex', accountId: kit.account('expense_rent').id },
      kit.ownerContext(),
    );
    expect(!badRule.ok && badRule.error.code).toBe('ACCT_RULE_INVALID');
    const unknownRule = await kit.module.useCases.saveReconciliationRule.execute(
      {
        id: '00000000-0000-4000-8000-00000000dead',
        pattern: 'x',
        accountId: kit.account('expense_rent').id,
      },
      kit.ownerContext(),
    );
    expect(!unknownRule.ok && unknownRule.error.code).toBe('ACCT_RULE_INVALID');
    const rules = unwrapOrThrow(
      await kit.module.queries.listReconciliationRules.execute({}, kit.ownerContext()),
    );
    expect(rules).toHaveLength(3);

    const categorised = unwrapOrThrow(
      await kit.module.useCases.autoCategorize.execute(
        { bankAccountId: bankId },
        kit.ownerContext(),
      ),
    );
    expect(categorised.categorized).toBe(3);
    const rerun = unwrapOrThrow(
      await kit.module.useCases.autoCategorize.execute(
        { bankAccountId: bankId },
        kit.ownerContext(),
      ),
    );
    expect(rerun.categorized).toBe(0);
    const lines = unwrapOrThrow(
      await kit.module.queries.listStatementLines.execute(
        { bankAccountId: bankId },
        kit.ownerContext(),
      ),
    );
    const swiggy = lines.find((l) => l.narration.includes('Swiggy'));
    const rent = lines.find((l) => l.narration.includes('Rent'));
    const receipt = lines.find((l) => l.narration.includes('Customer'));
    const charges = lines.find((l) => l.narration.includes('charges'));
    if (!swiggy || !rent || !receipt || !charges) throw new Error('lines');
    expect(swiggy.categoryAccountId).toBe(kit.account('expense_marketing').id);
    expect(rent.categoryAccountId).toBe(kit.account('expense_rent').id);
    expect(receipt.categoryAccountId).toBeNull();

    // Categorise rent: Dr Rent / Cr Bank, dated on the statement line.
    const rentMatch = unwrapOrThrow(
      await kit.module.useCases.matchStatementLine.execute(
        {
          action: 'categorize',
          lineId: rent.id,
          categoryAccountId: kit.account('expense_rent').id,
        },
        kit.ownerContext(),
      ),
    );
    expect(rentMatch.line.status).toBe('matched');
    expect(rentMatch.journal).toMatchObject({
      journalDate: '2026-04-03',
      sourceType: 'bank_statement',
      sourceId: `${rent.id}:${rentMatch.journal?.id ?? ''}`,
      status: 'posted',
    });
    expect(
      rentMatch.journal?.lines.map((l) => [l.accountId, l.debit.amount, l.credit.amount]),
    ).toEqual([
      [kit.account('expense_rent').id, '1000000', '0'],
      [kit.db.bankAccounts.get(asId<'BankAccountId'>(bankId))?.accountId, '0', '1000000'],
    ]);
    // Receipt categorised to sales flips the sides.
    const receiptMatch = unwrapOrThrow(
      await kit.module.useCases.matchStatementLine.execute(
        {
          action: 'categorize',
          lineId: receipt.id,
          categoryAccountId: kit.account('sales').id,
          narration: 'Counter sale',
        },
        kit.ownerContext(),
      ),
    );
    expect(receiptMatch.journal?.lines[0]).toMatchObject({ debit: inr(5_000) });
    expect(receiptMatch.journal?.narration).toBe('Counter sale');
    // Match the swiggy line to an existing journal, exclude the charges, then unmatch one.
    const hdfcLedger = kit.db.bankAccounts.get(asId<'BankAccountId'>(bankId))?.accountId;
    if (!hdfcLedger) throw new Error('ledger');
    const posted = await kit.post({
      date: '2026-04-02',
      narration: 'Swiggy ads',
      lines: [
        debit(kit.account('expense_marketing').id, kit.inr(250)),
        credit(hdfcLedger, kit.inr(250)),
      ],
    });
    const journalMatch = unwrapOrThrow(
      await kit.module.useCases.matchStatementLine.execute(
        { action: 'match_journal', lineId: swiggy.id, journalId: posted.id },
        kit.ownerContext(),
      ),
    );
    expect(journalMatch.line).toMatchObject({ status: 'matched', matchedJournalId: posted.id });
    expect(journalMatch.journal).toBeNull();
    const alreadyMatched = await kit.module.useCases.matchStatementLine.execute(
      { action: 'exclude', lineId: swiggy.id },
      kit.ownerContext(),
    );
    expect(!alreadyMatched.ok && alreadyMatched.error.code).toBe(
      'ACCT_STATEMENT_LINE_ALREADY_MATCHED',
    );
    const excluded = unwrapOrThrow(
      await kit.module.useCases.matchStatementLine.execute(
        { action: 'exclude', lineId: charges.id },
        kit.ownerContext(),
      ),
    );
    expect(excluded.line.status).toBe('excluded');
    const unmatched = unwrapOrThrow(
      await kit.module.useCases.matchStatementLine.execute(
        { action: 'unmatch', lineId: charges.id },
        kit.ownerContext(),
      ),
    );
    expect(unmatched.line.status).toBe('unmatched');
    const payment = unwrapOrThrow(
      await kit.module.useCases.matchStatementLine.execute(
        {
          action: 'match_payment',
          lineId: charges.id,
          paymentId: '00000000-0000-4000-8000-0000000000aa',
        },
        kit.ownerContext(),
      ),
    );
    expect(payment.line.matchedPaymentId).toBe('00000000-0000-4000-8000-0000000000aa');
    const badJournal = await kit.module.useCases.matchStatementLine.execute(
      {
        action: 'match_journal',
        lineId: charges.id,
        journalId: '00000000-0000-4000-8000-00000000dead',
      },
      kit.ownerContext(),
    );
    expect(!badJournal.ok && badJournal.error.code).toBe('ACCT_STATEMENT_LINE_ALREADY_MATCHED');
    unwrapOrThrow(
      await kit.module.useCases.matchStatementLine.execute(
        { action: 'unmatch', lineId: charges.id },
        kit.ownerContext(),
      ),
    );
    const noJournal = await kit.module.useCases.matchStatementLine.execute(
      {
        action: 'match_journal',
        lineId: charges.id,
        journalId: '00000000-0000-4000-8000-00000000dead',
      },
      kit.ownerContext(),
    );
    expect(!noJournal.ok && noJournal.error.code).toBe('ACCT_JOURNAL_NOT_FOUND');
    const badCategory = await kit.module.useCases.matchStatementLine.execute(
      {
        action: 'categorize',
        lineId: charges.id,
        categoryAccountId: '00000000-0000-4000-8000-00000000dead',
      },
      kit.ownerContext(),
    );
    expect(!badCategory.ok && badCategory.error.code).toBe('ACCT_ACCOUNT_NOT_FOUND');
    const missingLine = await kit.module.useCases.matchStatementLine.execute(
      { action: 'exclude', lineId: '00000000-0000-4000-8000-00000000dead' },
      kit.ownerContext(),
    );
    expect(!missingLine.ok && missingLine.error.code).toBe('ACCT_STATEMENT_LINE_NOT_FOUND');

    // Ledger bank balance: 50,000 - 10,000 + 5,000 - 250 = 44,750 vs statement 44,691 with one unmatched line.
    const unbalanced = unwrapOrThrow(
      await kit.module.useCases.reconcile.execute(
        { bankAccountId: bankId, statementDate: '2026-04-06', statementBalance: inr(44_691) },
        kit.ownerContext(),
      ),
    );
    expect(unbalanced).toMatchObject({
      status: 'unbalanced',
      ledgerBalance: inr(44_750),
      difference: inr(-59),
      unmatchedCount: 1,
    });
    unwrapOrThrow(
      await kit.module.useCases.matchStatementLine.execute(
        {
          action: 'categorize',
          lineId: charges.id,
          categoryAccountId: kit.account('bank_charges').id,
        },
        kit.ownerContext(),
      ),
    );
    const balanced = unwrapOrThrow(
      await kit.module.useCases.reconcile.execute(
        { bankAccountId: bankId, statementDate: '2026-04-06', statementBalance: inr(44_691) },
        kit.ownerContext(),
      ),
    );
    expect(balanced).toMatchObject({ status: 'balanced', difference: inr(0), unmatchedCount: 0 });
    expect(balanced.completedAt).not.toBeNull();
    const history = unwrapOrThrow(
      await kit.module.queries.listReconciliations.execute(
        { bankAccountId: bankId },
        kit.ownerContext(),
      ),
    );
    expect(history).toHaveLength(2);
    const noBank = await kit.module.useCases.reconcile.execute(
      {
        bankAccountId: '00000000-0000-4000-8000-00000000dead',
        statementDate: '2026-04-06',
        statementBalance: inr(1),
      },
      kit.ownerContext(),
    );
    expect(!noBank.ok && noBank.error.code).toBe('ACCT_BANK_ACCOUNT_NOT_FOUND');
    const noBankList = await kit.module.queries.listReconciliations.execute(
      { bankAccountId: '00000000-0000-4000-8000-00000000dead' },
      kit.ownerContext(),
    );
    expect(!noBankList.ok && noBankList.error.code).toBe('ACCT_BANK_ACCOUNT_NOT_FOUND');
    const noBankCategorize = await kit.module.useCases.autoCategorize.execute(
      { bankAccountId: '00000000-0000-4000-8000-00000000dead' },
      kit.ownerContext(),
    );
    expect(!noBankCategorize.ok && noBankCategorize.error.code).toBe('ACCT_BANK_ACCOUNT_NOT_FOUND');
  });

  it('records transfers between bank and cash accounts idempotently', async () => {
    const petty = unwrapOrThrow(
      await kit.module.useCases.createBankAccount.execute(
        { name: 'Petty cash', isPettyCash: true },
        kit.ownerContext(),
      ),
    );
    const transfer = await kit.module.useCases.recordTransfer.execute(
      {
        fromBankAccountId: bankId,
        toBankAccountId: petty.id,
        amount: inr(2_000),
        journalDate: '2026-04-07',
        narration: 'Petty cash top-up',
        idempotencyKey: 'tr-1',
      },
      kit.ownerContext(),
    );
    expect(transfer.ok).toBe(true);
    if (!transfer.ok) return;
    expect(transfer.value).toMatchObject({
      sourceType: 'transfer',
      sourceId: 'tr-1',
      status: 'posted',
    });
    expect(transfer.value.lines.map((l) => [l.accountId, l.debit.amount, l.credit.amount])).toEqual(
      [
        [petty.accountId, '200000', '0'],
        [kit.db.bankAccounts.get(asId<'BankAccountId'>(bankId))?.accountId, '0', '200000'],
      ],
    );
    const again = await kit.module.useCases.recordTransfer.execute(
      {
        fromBankAccountId: bankId,
        toBankAccountId: petty.id,
        amount: inr(2_000),
        journalDate: '2026-04-07',
        narration: 'again',
        idempotencyKey: 'tr-1',
      },
      kit.ownerContext(),
    );
    expect(again.ok && again.value.id).toBe(transfer.value.id);
    const same = await kit.module.useCases.recordTransfer.execute(
      {
        fromBankAccountId: bankId,
        toBankAccountId: bankId,
        amount: inr(1),
        journalDate: '2026-04-07',
        narration: 'x',
      },
      kit.ownerContext(),
    );
    expect(!same.ok && same.error.code).toBe('ACCT_TRANSFER_INVALID');
    const zero = await kit.module.useCases.recordTransfer.execute(
      {
        fromBankAccountId: bankId,
        toBankAccountId: petty.id,
        amount: inr(0),
        journalDate: '2026-04-07',
        narration: 'x',
      },
      kit.ownerContext(),
    );
    expect(!zero.ok && zero.error.code).toBe('ACCT_TRANSFER_INVALID');
    const missing = await kit.module.useCases.recordTransfer.execute(
      {
        fromBankAccountId: bankId,
        toBankAccountId: '00000000-0000-4000-8000-00000000dead',
        amount: inr(1),
        journalDate: '2026-04-07',
        narration: 'x',
      },
      kit.ownerContext(),
    );
    expect(!missing.ok && missing.error.code).toBe('ACCT_BANK_ACCOUNT_NOT_FOUND');
    const usd = await kit.module.useCases.recordTransfer.execute(
      {
        fromBankAccountId: bankId,
        toBankAccountId: petty.id,
        amount: { amount: '100', currency: 'USD' },
        journalDate: '2026-04-07',
        narration: 'x',
      },
      kit.ownerContext(),
    );
    expect(!usd.ok && usd.error.code).toBe('ACCT_CURRENCY_MISMATCH');
  });
});
