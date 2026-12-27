import { type BranchDto } from '@pravah/organizations';
import { InMemoryKeyValueStorage } from '@/lib/key-value-storage';
import { chooseBranch, readPreferredBranch, writePreferredBranch } from './branch-preference';
import { membershipAllows } from './permissions';

function branch(id: string, overrides: Partial<BranchDto> = {}): BranchDto {
  return {
    id,
    organizationId: 'org-1',
    name: `Branch ${id}`,
    code: id.toUpperCase(),
    isDefault: false,
    isActive: true,
    address: {
      line1: 'MG Road',
      line2: null,
      city: 'Bengaluru',
      state: 'Karnataka',
      stateCode: '29',
      postalCode: '560001',
      country: 'IN',
    },
    latitude: null,
    longitude: null,
    phone: null,
    email: null,
    openingHours: { weekly: {}, holidays: [] },
    gstin: null,
    version: 1,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('chooseBranch', () => {
  const branches = [
    branch('a'),
    branch('b', { isDefault: true }),
    branch('c', { isActive: false }),
  ];

  it('keeps the remembered branch while it is open', () => {
    expect(chooseBranch(branches, 'a')?.id).toBe('a');
  });

  it('falls back to the default branch when the remembered one closed or is unknown', () => {
    expect(chooseBranch(branches, 'c')?.id).toBe('b');
    expect(chooseBranch(branches, null)?.id).toBe('b');
  });

  it('takes the first open branch when none is the default, and nothing when all are closed', () => {
    expect(chooseBranch([branch('x'), branch('y')], null)?.id).toBe('x');
    expect(chooseBranch([branch('z', { isActive: false })], null)).toBeNull();
  });
});

describe('branch preference storage', () => {
  it('remembers one branch per user and organization', async () => {
    const storage = new InMemoryKeyValueStorage();
    await writePreferredBranch(storage, 'user-1', 'org-1', 'b');
    await writePreferredBranch(storage, 'user-1', 'org-2', 'z');
    await writePreferredBranch(storage, 'user-2', 'org-1', 'a');

    expect(await readPreferredBranch(storage, 'user-1', 'org-1')).toBe('b');
    expect(await readPreferredBranch(storage, 'user-1', 'org-2')).toBe('z');
    expect(await readPreferredBranch(storage, 'user-2', 'org-1')).toBe('a');
    expect(await readPreferredBranch(storage, 'user-3', 'org-1')).toBeNull();
  });
});

describe('membershipAllows', () => {
  it('lets owners do everything and others only what their role lists', () => {
    expect(membershipAllows({ permissions: '*', status: 'active' }, 'claim.review')).toBe(true);
    expect(
      membershipAllows({ permissions: ['pos.use', 'invoice.issue'], status: 'active' }, 'pos.use'),
    ).toBe(true);
    expect(
      membershipAllows({ permissions: ['pos.use'], status: 'active' }, 'inventory.adjust'),
    ).toBe(false);
  });

  it('allows nothing for a suspended or missing membership', () => {
    expect(membershipAllows({ permissions: '*', status: 'suspended' }, 'pos.use')).toBe(false);
    expect(membershipAllows(null, 'pos.use')).toBe(false);
  });
});
