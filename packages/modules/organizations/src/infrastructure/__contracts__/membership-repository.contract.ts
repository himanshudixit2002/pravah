import { type ContractSuite } from '@pravah/testing';
import { type OrganizationId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type Membership } from '../../domain/membership';
import { type MembershipRepository, type RoleRepository } from '../../domain/ports';

export interface MembershipRepositoryFixture {
  readonly memberships: MembershipRepository;
  readonly roles: RoleRepository;
  readonly organizationId: OrganizationId;
  /** The owner-of-record's membership. */
  readonly ownerMembership: Membership;
  /** Adds an active member holding the given system role. */
  addMember(roleKey: string): Promise<Membership>;
}

export const membershipRepositoryContract: ContractSuite<MembershipRepositoryFixture> = (
  factory,
) => {
  it('finds members by id and user and counts them', async () => {
    const f = await factory();
    const cashier = await f.addMember('cashier');
    const byId = await f.memberships.findById(f.organizationId, cashier.id);
    expect(byId.ok && byId.value?.userId).toBe(cashier.userId);
    const byUser = await f.memberships.findByUser(f.organizationId, cashier.userId);
    expect(byUser.ok && byUser.value?.id).toBe(cashier.id);
    expect(await f.memberships.countActive(f.organizationId)).toEqual({ ok: true, value: 2 });
    expect(await f.memberships.countActiveOwners(f.organizationId)).toEqual({ ok: true, value: 1 });
    const list = await f.memberships.list(f.organizationId);
    expect(list.ok && list.value.map((m) => m.id).sort()).toEqual(
      [f.ownerMembership.id, cashier.id].sort(),
    );
  });

  it('refuses to demote or remove the last owner, and to remove the owner of record', async () => {
    const f = await factory();
    const cashierRole = await f.roles.findByKey(f.organizationId, 'cashier');
    if (!cashierRole.ok || cashierRole.value === null) throw new Error('setup');
    f.ownerMembership.changeRole(cashierRole.value.id);
    const demoted = await f.memberships.changeRole(f.ownerMembership);
    expect(!demoted.ok && demoted.error.code).toBe('ORG_LAST_OWNER_REQUIRED');
    const removed = await f.memberships.remove(f.ownerMembership);
    expect(!removed.ok && removed.error.code).toBe('ORG_OWNER_CANNOT_BE_REMOVED');
  });

  it('changes roles and removes members once another owner exists', async () => {
    const f = await factory();
    const second = await f.addMember('owner');
    expect(await f.memberships.countActiveOwners(f.organizationId)).toEqual({ ok: true, value: 2 });
    const viewer = await f.roles.findByKey(f.organizationId, 'viewer');
    if (!viewer.ok || viewer.value === null) throw new Error('setup');
    second.changeRole(viewer.value.id);
    const changed = await f.memberships.changeRole(second);
    expect(changed.ok && changed.value.roleId).toBe(viewer.value.id);
    const removed = await f.memberships.remove(second);
    expect(removed.ok).toBe(true);
    expect(await f.memberships.findById(f.organizationId, second.id)).toEqual({
      ok: true,
      value: null,
    });
  });

  it('saves scope and status under optimistic concurrency', async () => {
    const f = await factory();
    const cashier = await f.addMember('cashier');
    const stale = cashier;
    cashier.setTitle('Counter 1');
    const saved = await f.memberships.save(cashier);
    expect(saved.ok && saved.value.props.title).toBe('Counter 1');
    expect(saved.ok && saved.value.props.version).toBe(cashier.props.version + 1);
    const conflict = await f.memberships.save(stale);
    expect(!conflict.ok && conflict.error.code).toBe('CONFLICT');
  });
};
