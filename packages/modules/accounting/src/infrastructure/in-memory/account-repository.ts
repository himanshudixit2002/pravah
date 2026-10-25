import { CommonErrors, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type Account } from '../../domain/account';
import { AccountingErrors } from '../../domain/errors';
import { type AccountId } from '../../domain/ids';
import { type AccountRepository, type NewAccountRecord } from '../../domain/ports';
import { type InMemoryAccountingDatabase } from './database';

export class InMemoryAccountRepository implements AccountRepository {
  constructor(private readonly db: InMemoryAccountingDatabase) {}

  findById(organizationId: OrganizationId, id: AccountId): AsyncResult<Account | null> {
    const account = this.db.accounts.get(id);
    return Promise.resolve(ok(account?.organizationId === organizationId ? account : null));
  }

  findByCode(organizationId: OrganizationId, code: string): AsyncResult<Account | null> {
    const account = [...this.db.accounts.values()].find(
      (a) => a.organizationId === organizationId && a.code === code,
    );
    return Promise.resolve(ok(account ?? null));
  }

  list(
    organizationId: OrganizationId,
    options: { readonly includeInactive?: boolean } = {},
  ): AsyncResult<readonly Account[]> {
    const accounts = [...this.db.accounts.values()]
      .filter(
        (a) =>
          a.organizationId === organizationId && ((options.includeInactive ?? false) || a.isActive),
      )
      .sort((a, b) => a.code.localeCompare(b.code));
    return Promise.resolve(ok(accounts));
  }

  create(record: NewAccountRecord): AsyncResult<Account> {
    const duplicate = [...this.db.accounts.values()].some(
      (a) => a.organizationId === record.organizationId && a.code === record.code,
    );
    if (duplicate)
      return Promise.resolve(err(AccountingErrors.AccountCodeExists({ code: record.code })));
    const now = this.db.clock.now();
    const account: Account = {
      ...record,
      isActive: true,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.db.accounts.set(account.id, account);
    return Promise.resolve(ok(account));
  }

  async initialize(
    organizationId: OrganizationId,
    records: readonly NewAccountRecord[],
  ): AsyncResult<{ created: number; accounts: readonly Account[] }> {
    const existing = new Set(
      [...this.db.accounts.values()]
        .filter((a) => a.organizationId === organizationId)
        .map((a) => a.code),
    );
    let created = 0;
    for (const record of records) {
      if (existing.has(record.code)) continue;
      await this.create(record);
      created += 1;
    }
    const accounts = await this.list(organizationId, { includeInactive: true });
    if (!accounts.ok) return accounts;
    return ok({ created, accounts: accounts.value });
  }

  save(account: Account): AsyncResult<Account> {
    const stored = this.db.accounts.get(account.id);
    if (!stored)
      return Promise.resolve(err(AccountingErrors.AccountNotFound({ accountId: account.id })));
    if (stored.version !== account.version)
      return Promise.resolve(
        err(
          CommonErrors.Conflict({
            record: 'account',
            actual: stored.version,
            expected: account.version,
          }),
        ),
      );
    const saved: Account = {
      ...account,
      version: account.version + 1,
      updatedAt: this.db.clock.now(),
    };
    this.db.accounts.set(saved.id, saved);
    return Promise.resolve(ok(saved));
  }
}
