import { type ContractSuite } from '@pravah/testing';
import { type OrganizationId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type AccountRepository, type NewAccountRecord } from '../../domain/ports';

export interface AccountRepositoryFixture {
  readonly accounts: AccountRepository;
  readonly organizationId: OrganizationId;
  readonly otherOrganizationId: OrganizationId;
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
    });
    const created = await f.accounts.create(record);
    expect(created.ok && created.value).toMatchObject({ code: '9100', isActive: true, version: 1 });
    const byId = await f.accounts.findById(f.organizationId, record.id);
    expect(byId.ok && byId.value?.name).toBe('Custom Income');
    const byCode = await f.accounts.findByCode(f.organizationId, '9100');
    expect(byCode.ok && byCode.value?.id).toBe(record.id);
    const foreign = await f.accounts.findById(f.otherOrganizationId, record.id);
    expect(foreign).toEqual({ ok: true, value: null });
    const duplicate = await f.accounts.create(f.newRecord({ code: '9100', name: 'Again' }));
    expect(!duplicate.ok && duplicate.error.code).toBe('ACCT_ACCOUNT_CODE_EXISTS');
    const list = await f.accounts.list(f.organizationId);
    expect(list.ok && list.value.some((a) => a.id === record.id)).toBe(true);
  });

  it('initializes idempotently and saves with optimistic concurrency', async () => {
    const f = await factory();
    const records = [
      f.newRecord({ code: '9200', name: 'A', type: 'expense', groupKey: 'ops' }),
      f.newRecord({ code: '9201', name: 'B', type: 'expense', groupKey: 'ops' }),
    ];
    const first = await f.accounts.initialize(f.organizationId, records);
    expect(first.ok && first.value.created).toBe(2);
    const again = await f.accounts.initialize(f.organizationId, records);
    expect(again.ok && again.value.created).toBe(0);
    const stored = await f.accounts.findById(f.organizationId, records[0]?.id ?? ('' as never));
    if (!stored.ok || stored.value === null) throw new Error('setup');
    const account = stored.value;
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
