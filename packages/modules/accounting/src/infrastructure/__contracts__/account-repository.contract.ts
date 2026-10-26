import { type ContractSuite } from '@pravah/testing';
import { type OrganizationId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type AccountRepository, type NewAccountRecord } from '../../domain/ports';

export interface AccountRepositoryFixture {
  readonly accounts: AccountRepository;
  readonly organizationId: OrganizationId;
  readonly otherOrganizationId: OrganizationId;
  /** A valid custom expense account record with a fresh id (code 9000 unless patched). */
  newRecord(patch?: Partial<NewAccountRecord>): NewAccountRecord;
}

export const accountRepositoryContract: ContractSuite<AccountRepositoryFixture> = (factory) => {
  it('creates, finds by id and code, lists active accounts and refuses duplicate codes', async () => {
    const f = await factory();
    const record = f.newRecord({
      code: '9100',
      name: 'Custom Income',
      type: 'income',
      groupKey: 'other_income',
      normalBalance: 'credit',
    });
    const created = await f.accounts.create(record);
    expect(created.ok && created.value).toMatchObject({ code: '9100', isActive: true, version: 1 });
    const byId = await f.accounts.findById(f.organizationId, record.id);
    expect(byId.ok && byId.value?.name).toBe('Custom Income');
    const byCode = await f.accounts.findByCode(f.organizationId, '9100');
    expect(byCode.ok && byCode.value?.id).toBe(record.id);
    const foreign = await f.accounts.findById(f.otherOrganizationId, record.id);
    expect(foreign).toEqual({ ok: true, value: null });
    const foreignCode = await f.accounts.findByCode(f.otherOrganizationId, '9100');
    expect(foreignCode).toEqual({ ok: true, value: null });
    const duplicate = await f.accounts.create(f.newRecord({ code: '9100', name: 'Again' }));
    expect(!duplicate.ok && duplicate.error.code).toBe('ACCT_ACCOUNT_CODE_EXISTS');
    const list = await f.accounts.list(f.organizationId);
    expect(list.ok && list.value.some((a) => a.id === record.id)).toBe(true);
    expect(list.ok && list.value.map((a) => a.code)).toEqual(
      list.ok ? [...list.value.map((a) => a.code)].sort() : [],
    );
  });

  it('keeps one account per role', async () => {
    const f = await factory();
    const first = await f.accounts.create(
      f.newRecord({ code: '9300', name: 'Courier', systemKey: 'expense_courier' }),
    );
    expect(first.ok && first.value.systemKey).toBe('expense_courier');
    const second = await f.accounts.create(
      f.newRecord({ code: '9301', name: 'Courier again', systemKey: 'expense_courier' }),
    );
    expect(!second.ok && second.error.code).toBe('ACCT_INVALID_ACCOUNT');
  });

  it('initializes idempotently, keeping existing codes and mapped roles', async () => {
    const f = await factory();
    const records = [
      f.newRecord({ code: '9200', name: 'A', groupKey: 'ops' }),
      f.newRecord({ code: '9201', name: 'B', groupKey: 'ops', systemKey: 'expense_packing' }),
    ];
    const first = await f.accounts.initialize(f.organizationId, records);
    expect(first.ok && first.value.created).toBe(2);
    const again = await f.accounts.initialize(f.organizationId, records);
    expect(again.ok && again.value.created).toBe(0);
    const sameRole = await f.accounts.initialize(f.organizationId, [
      f.newRecord({ code: '9202', name: 'C', groupKey: 'ops', systemKey: 'expense_packing' }),
    ]);
    expect(sameRole.ok && sameRole.value.created).toBe(0);
    expect(sameRole.ok && sameRole.value.accounts.some((a) => a.code === '9202')).toBe(false);
  });

  it('saves with optimistic concurrency and hides inactive accounts by default', async () => {
    const f = await factory();
    const record = f.newRecord({ code: '9400', name: 'Old head', groupKey: 'ops' });
    const created = await f.accounts.create(record);
    if (!created.ok) throw new Error(created.error.toString());
    const account = created.value;
    const saved = await f.accounts.save({ ...account, name: 'Renamed', isActive: false });
    expect(saved.ok && saved.value).toMatchObject({ name: 'Renamed', isActive: false, version: 2 });
    const stale = await f.accounts.save({ ...account, name: 'Stale' });
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const active = await f.accounts.list(f.organizationId);
    expect(active.ok && active.value.some((a) => a.id === account.id)).toBe(false);
    const all = await f.accounts.list(f.organizationId, { includeInactive: true });
    expect(all.ok && all.value.some((a) => a.id === account.id)).toBe(true);
  });
};
