import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { OrganizationErrors } from '../../domain/errors';
import { Membership } from '../../domain/membership';
import { type MembershipRepository } from '../../domain/ports';
import { type InMemoryOrganizationsDatabase } from './database';

/**
 * Mirrors `org_change_member_role` / `org_remove_member`: the owner rules are enforced here as
 * well as in the use case, exactly like the SQL functions do, so both adapters pass one contract.
 */
export class InMemoryMembershipRepository implements MembershipRepository {
  constructor(private readonly db: InMemoryOrganizationsDatabase) {}

  findById(organizationId: OrganizationId, id: string): AsyncResult<Membership | null> {
    const row = this.db.memberships.get(id);
    return Promise.resolve(
      ok(row?.organizationId === organizationId ? Membership.rehydrate(row) : null),
    );
  }

  findByUser(organizationId: OrganizationId, userId: UserId): AsyncResult<Membership | null> {
    const row = [...this.db.memberships.values()].find(
      (m) => m.organizationId === organizationId && m.userId === userId,
    );
    return Promise.resolve(ok(row ? Membership.rehydrate(row) : null));
  }

  list(organizationId: OrganizationId): AsyncResult<readonly Membership[]> {
    const rows = [...this.db.memberships.values()]
      .filter((m) => m.organizationId === organizationId)
      .sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime());
    return Promise.resolve(ok(rows.map((r) => Membership.rehydrate(r))));
  }

  countActive(organizationId: OrganizationId): AsyncResult<number> {
    const n = [...this.db.memberships.values()].filter(
      (m) => m.organizationId === organizationId && m.status === 'active',
    ).length;
    return Promise.resolve(ok(n));
  }

  countActiveOwners(organizationId: OrganizationId): AsyncResult<number> {
    return Promise.resolve(ok(this.db.activeOwnerCount(organizationId)));
  }

  changeRole(membership: Membership): AsyncResult<Membership> {
    const current = this.db.memberships.get(membership.id);
    if (!current)
      return Promise.resolve(err(OrganizationErrors.MemberNotFound({ memberId: membership.id })));
    const newRole = this.db.roles.get(membership.roleId);
    if (
      !newRole ||
      (newRole.organizationId !== null && newRole.organizationId !== current.organizationId)
    ) {
      return Promise.resolve(err(OrganizationErrors.RoleNotFound({ roleId: membership.roleId })));
    }
    const ownerRoleId = this.db.systemRole('owner').id;
    const demotingOwner = current.roleId === ownerRoleId && newRole.id !== ownerRoleId;
    if (
      demotingOwner &&
      current.status === 'active' &&
      this.db.activeOwnerCount(current.organizationId) <= 1
    ) {
      return Promise.resolve(err(OrganizationErrors.LastOwnerRequired({ action: 'demote' })));
    }
    const next = {
      ...current,
      roleId: newRole.id,
      version: current.version + 1,
      updatedAt: this.db.clock.now(),
    };
    this.db.memberships.set(membership.id, next);
    return Promise.resolve(ok(Membership.rehydrate(next)));
  }

  save(membership: Membership): AsyncResult<Membership> {
    const current = this.db.memberships.get(membership.id);
    if (!current)
      return Promise.resolve(err(OrganizationErrors.MemberNotFound({ memberId: membership.id })));
    if (current.version !== membership.props.version) {
      return Promise.resolve(
        err(CommonErrors.Conflict({ record: 'member', actual: current.version })),
      );
    }
    const next = {
      ...membership.props,
      version: current.version + 1,
      updatedAt: this.db.clock.now(),
    };
    this.db.memberships.set(membership.id, next);
    return Promise.resolve(ok(Membership.rehydrate(next)));
  }

  remove(membership: Membership): AsyncResult<void> {
    const current = this.db.memberships.get(membership.id);
    if (!current)
      return Promise.resolve(err(OrganizationErrors.MemberNotFound({ memberId: membership.id })));
    const org = this.db.organizations.get(current.organizationId);
    if (org?.ownerUserId === current.userId)
      return Promise.resolve(err(OrganizationErrors.OwnerCannotBeRemoved()));
    const ownerRoleId = this.db.systemRole('owner').id;
    if (
      current.roleId === ownerRoleId &&
      current.status === 'active' &&
      this.db.activeOwnerCount(current.organizationId) <= 1
    ) {
      return Promise.resolve(err(OrganizationErrors.LastOwnerRequired({ action: 'remove' })));
    }
    this.db.memberships.delete(membership.id);
    return Promise.resolve(ok());
  }
}
