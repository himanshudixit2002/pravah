import { err, ok, type AsyncResult, type OrganizationId, type UserId } from '@pravah/kernel';
import { OrganizationErrors } from '../../domain/errors';
import { Invite, type UserContact } from '../../domain/invite';
import { Membership } from '../../domain/membership';
import { type AcceptedInvite, type InviteRepository } from '../../domain/ports';
import { type InMemoryOrganizationsDatabase } from './database';

/** Mirrors the foundation's `accept_invite` function, including the contact check against `auth.users`. */
export class InMemoryInviteRepository implements InviteRepository {
  constructor(private readonly db: InMemoryOrganizationsDatabase) {}

  create(invite: Invite): AsyncResult<Invite> {
    this.db.invites.set(invite.id, invite.props);
    return Promise.resolve(ok(Invite.rehydrate(invite.props)));
  }

  findById(organizationId: OrganizationId, id: string): AsyncResult<Invite | null> {
    const row = this.db.invites.get(id);
    return Promise.resolve(
      ok(row?.organizationId === organizationId ? Invite.rehydrate(row) : null),
    );
  }

  findByToken(token: string): AsyncResult<Invite | null> {
    const row = [...this.db.invites.values()].find((i) => i.token === token);
    return Promise.resolve(ok(row ? Invite.rehydrate(row) : null));
  }

  listPending(organizationId: OrganizationId): AsyncResult<readonly Invite[]> {
    const now = this.db.clock.now();
    const rows = [...this.db.invites.values()]
      .filter(
        (i) => i.organizationId === organizationId && i.status === 'pending' && i.expiresAt >= now,
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return Promise.resolve(ok(rows.map((r) => Invite.rehydrate(r))));
  }

  hasPendingFor(organizationId: OrganizationId, contact: UserContact): AsyncResult<boolean> {
    const now = this.db.clock.now();
    const found = [...this.db.invites.values()].some(
      (i) =>
        i.organizationId === organizationId &&
        i.status === 'pending' &&
        i.expiresAt >= now &&
        ((contact.email !== null && i.email === contact.email) ||
          (contact.phone !== null && i.phone === contact.phone)),
    );
    return Promise.resolve(ok(found));
  }

  accept(token: string, userId: UserId): AsyncResult<AcceptedInvite> {
    const row = [...this.db.invites.values()].find((i) => i.token === token);
    if (!row) return Promise.resolve(err(OrganizationErrors.InviteInvalid()));
    const contact = this.db.users.get(userId);
    if (!contact) return Promise.resolve(err(OrganizationErrors.InviteNotForUser()));
    const invite = Invite.rehydrate(row);
    const now = this.db.clock.now();
    const accepted = invite.accept(userId, contact, now);
    if (!accepted.ok) return Promise.resolve(accepted);
    const role = this.db.roles.get(row.roleId);
    if (!role) return Promise.resolve(err(OrganizationErrors.RoleNotFound({ roleId: row.roleId })));
    const existing = [...this.db.memberships.values()].find(
      (m) => m.organizationId === row.organizationId && m.userId === userId,
    );
    let membership: Membership;
    if (existing) {
      membership = Membership.rehydrate(existing);
      membership.rejoin({ roleId: role.id, roleKey: role.key, branchIds: row.branchIds });
      this.db.memberships.set(membership.id, {
        ...membership.props,
        version: existing.version + 1,
        updatedAt: now,
      });
    } else {
      membership = Membership.join({
        id: this.db.ids.next(),
        organizationId: row.organizationId,
        userId,
        roleId: role.id,
        roleKey: role.key,
        branchIds: row.branchIds,
        now,
      });
      this.db.memberships.set(membership.id, membership.props);
    }
    this.db.invites.set(invite.id, invite.props);
    return Promise.resolve(
      ok({ organizationId: row.organizationId, membership, roleKey: role.key }),
    );
  }

  save(invite: Invite): AsyncResult<Invite> {
    if (!this.db.invites.has(invite.id)) {
      return Promise.resolve(err(OrganizationErrors.InviteNotFound({ inviteId: invite.id })));
    }
    this.db.invites.set(invite.id, invite.props);
    return Promise.resolve(ok(Invite.rehydrate(invite.props)));
  }
}
