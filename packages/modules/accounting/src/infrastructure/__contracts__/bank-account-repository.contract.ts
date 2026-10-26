import { type ContractSuite } from '@pravah/testing';
import { Money, type OrganizationId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type AccountId } from '../../domain/ids';
import {
  type BankAccountRepository,
  type NewAccountRecord,
  type NewBankAccountRecord,
} from '../../domain/ports';
import { type PreparedPosting } from './fixed-asset-repository.contract';

export interface BankAccountRepositoryFixture {
  readonly banks: BankAccountRepository;
  readonly organizationId: OrganizationId;
  /** The seeded default bank ledger account (code 1100). */
  readonly defaultBankLedger: AccountId;
  /** A non-bank ledger account (rent). */
  readonly expenseLedger: AccountId;
  newBank(accountId: AccountId, patch?: Partial<NewBankAccountRecord>): NewBankAccountRecord;
  /** A new bank ledger account record (asset, bank group). */
  newLedger(code: string): NewAccountRecord;
  /** Dr bank ledger / Cr Opening Balance Equity on 2026-04-01. */
  openingJournal(ledgerAccountId: AccountId, major: number): Promise<PreparedPosting>;
}

export const bankAccountRepositoryContract: ContractSuite<BankAccountRepositoryFixture> = (
  factory,
) => {
  it('links an existing bank ledger account once and finds it', async () => {
    const f = await factory();
    const record = f.newBank(f.defaultBankLedger, { name: 'HDFC Current' });
    const created = await f.banks.create({
      bankAccount: record,
      ledgerAccount: null,
      openingJournal: null,
      posting: null,
    });
    expect(created.ok && created.value).toMatchObject({
      name: 'HDFC Current',
      accountId: f.defaultBankLedger,
      version: 1,
    });
    const byId = await f.banks.findById(f.organizationId, record.id);
    expect(byId.ok && byId.value?.accountNumberMasked).toBe(record.accountNumberMasked);
    const byLedger = await f.banks.findByLedgerAccount(f.organizationId, f.defaultBankLedger);
    expect(byLedger.ok && byLedger.value?.id).toBe(record.id);
    const twice = await f.banks.create({
      bankAccount: f.newBank(f.defaultBankLedger, { name: 'Again' }),
      ledgerAccount: null,
      openingJournal: null,
      posting: null,
    });
    expect(!twice.ok && twice.error.code).toBe('ACCT_INVALID_ACCOUNT');
    const notBank = await f.banks.create({
      bankAccount: f.newBank(f.expenseLedger, { name: 'Rent' }),
      ledgerAccount: null,
      openingJournal: null,
      posting: null,
    });
    expect(!notBank.ok && notBank.error.code).toBe('ACCT_INVALID_ACCOUNT');
  });

  it('creates its own ledger account and posts the opening balance in one step', async () => {
    const f = await factory();
    const ledger = f.newLedger('1150');
    const record = f.newBank(ledger.id, {
      name: 'SBI Savings',
      openingBalance: Money.fromMajor(2_500, 'INR'),
    });
    const { journal, posting } = await f.openingJournal(ledger.id, 2_500);
    const created = await f.banks.create({
      bankAccount: record,
      ledgerAccount: ledger,
      openingJournal: journal,
      posting,
    });
    expect(created.ok && created.value.openingBalance.amount).toBe(250_000n);
    const list = await f.banks.list(f.organizationId);
    expect(list.ok && list.value.map((b) => b.name)).toEqual(['SBI Savings']);
    const clash = f.newLedger('1150');
    const duplicateCode = await f.banks.create({
      bankAccount: f.newBank(clash.id, { name: 'Clash' }),
      ledgerAccount: clash,
      openingJournal: null,
      posting: null,
    });
    expect(!duplicateCode.ok && duplicateCode.error.code).toBe('ACCT_ACCOUNT_CODE_EXISTS');
  });
};
