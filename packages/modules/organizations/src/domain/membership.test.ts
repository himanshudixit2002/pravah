import { asId, type BranchId, type OrganizationId, type UserId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { Membership, guardOwnerChange } from './membership';

const ORG = asId<'OrganizationId'>('11111111-1111-4111-8111-111111111111') as OrganizationId;
const USER = asId<'UserId'>('22222222-2222-4222-8222-222222222222') as UserId;
const OWNER = asId<'UserId'>('33333333-3333-4333-8333-333333333333') as UserId;
const BRANCH = asId<'BranchId'>('44444444-4444-4444-8444-444444444444') as BranchId;
const NOW = new Date('2026-04-01T09:00:00.000Z');

function join(): Membership {
  return Membership.join({
    id: 'm1',
    organizationId: ORG,
    userId: USER,
    roleId: 'cashier-role',
    roleKey: 'cashier',
    branchIds: [BRANCH],
    now: NOW,
  });
}

describe('Membership', () => {
  it('joins active and records MemberJoined', () => {
    const m = join();
    expect(m.isActive).toBe(true);
    expect(m.props.joinedAt).toEqual(NOW);
    expect(m.pullEvents()).toEqual([
      {
        name: 'MemberJoined',
        payload: { organizationId: ORG, userId: USER, roleKey: 'cashier', branchIds: [BRANCH] },
      },
    ]);
  });

  it('changes role, scope, title and status', () => {
    const m = join();
    m.changeRole('manager-role');
    m.setBranches([BRANCH, BRANCH]);
    m.setTitle('Counter');
    expect(m.roleId).toBe('manager-role');
    expect(m.props.branchIds).toEqual([BRANCH]);
    expect(m.props.title).toBe('Counter');
    m.setBranches(null);
    expect(m.props.branchIds).toBeNull();
    expect(m.suspend().ok).toBe(true);
    expect(m.suspend().ok).toBe(false);
    expect(m.status).toBe('suspended');
    expect(m.reactivate().ok).toBe(true);
    expect(m.activate().ok).toBe(false);
    const invited = Membership.rehydrate({ ...m.props, status: 'invited' });
    expect(invited.activate().ok).toBe(true);
  });

  it('rejoin and remove record their events', () => {
    const m = join();
    m.pullEvents();
    expect(m.suspend().ok).toBe(true);
    m.rejoin({ roleId: 'viewer-role', roleKey: 'viewer', branchIds: null });
    expect(m.isActive).toBe(true);
    expect(m.roleId).toBe('viewer-role');
    m.remove();
    expect(m.pullEvents()).toEqual([
      {
        name: 'MemberJoined',
        payload: { organizationId: ORG, userId: USER, roleKey: 'viewer', branchIds: [] },
      },
      { name: 'MemberRemoved', payload: { organizationId: ORG, userId: USER } },
    ]);
  });
});

describe('guardOwnerChange', () => {
  const base = { membership: join(), organizationOwnerUserId: OWNER };

  it('protects the owner of record and the last owner', () => {
    const ownerOfRecord = Membership.rehydrate({ ...join().props, userId: OWNER });
    const removeOwner = guardOwnerChange({
      ...base,
      membership: ownerOfRecord,
      holdsOwnerRole: true,
      activeOwnerCount: 3,
      action: 'remove',
    });
    expect(!removeOwner.ok && removeOwner.error.code).toBe('ORG_OWNER_CANNOT_BE_REMOVED');
    const suspendOwner = guardOwnerChange({
      ...base,
      membership: ownerOfRecord,
      holdsOwnerRole: true,
      activeOwnerCount: 3,
      action: 'suspend',
    });
    expect(suspendOwner.ok).toBe(false);
    const demoteOwnerOfRecord = guardOwnerChange({
      ...base,
      membership: ownerOfRecord,
      holdsOwnerRole: true,
      activeOwnerCount: 2,
      action: 'demote',
    });
    expect(demoteOwnerOfRecord.ok).toBe(true);
    const lastOwner = guardOwnerChange({
      ...base,
      holdsOwnerRole: true,
      activeOwnerCount: 1,
      action: 'demote',
    });
    expect(!lastOwner.ok && lastOwner.error.code).toBe('ORG_LAST_OWNER_REQUIRED');
    expect(
      guardOwnerChange({ ...base, holdsOwnerRole: true, activeOwnerCount: 2, action: 'remove' }).ok,
    ).toBe(true);
    expect(
      guardOwnerChange({ ...base, holdsOwnerRole: false, activeOwnerCount: 1, action: 'remove' })
        .ok,
    ).toBe(true);
    const suspended = Membership.rehydrate({ ...join().props, status: 'suspended' });
    expect(
      guardOwnerChange({
        ...base,
        membership: suspended,
        holdsOwnerRole: true,
        activeOwnerCount: 1,
        action: 'remove',
      }).ok,
    ).toBe(true);
  });
});
