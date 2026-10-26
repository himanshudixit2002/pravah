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
    const peers = [...this.db.accounts.values()].filter(
      (a) => a.organizationId === record.organizationId,
    );
    if (peers.some((a) => a.code === record.code))
      return Promise.resolve(err(AccountingErrors.AccountCodeExists({ code: record.code })));
    if (
      record.systemKey !== null &&
      peers.some((a) => a.isActive && a.systemKey === record.systemKey)
    )
      return Promise.resolve(
        err(AccountingErrors.InvalidAccount({ field: 'systemKey', reason: 'role already mapped' })),
      );
    if (record.parentId !== null && !peers.some((a) => a.id === record.parentId))
      return Promise.resolve(err(AccountingErrors.AccountNotFound({ accountId: record.parentId })));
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
    const peers = [...this.db.accounts.values()].filter((a) => a.organizationId === organizationId);
    const codes = new Set(peers.map((a) => a.code));
    const roles = new Set(peers.filter((a) => a.isActive).map((a) => a.systemKey));
    let created = 0;
    for (const record of records) {
      // Same rule as `acct_initialize_chart`: an existing code or an already mapped role is kept.
      if (codes.has(record.code) || (record.systemKey !== null && roles.has(record.systemKey)))
        continue;
      const parentKnown =
        record.parentId === null ||
        this.db.accounts.get(record.parentId)?.organizationId === organizationId;
      const inserted = await this.create(parentKnown ? record : { ...record, parentId: null });
      if (!inserted.ok) return inserted;
      codes.add(record.code);
      roles.add(record.systemKey);
      created += 1;
    }
    const accounts = await this.list(organizationId, { includeInactive: true });
    if (!accounts.ok) return accounts;
    return ok({ created, accounts: accounts.value });
  }

  save(account: Account): AsyncResult<Account> {
    const stored = this.db.accounts.get(account.id);
    if (stored?.organizationId !== account.organizationId)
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
