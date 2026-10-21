import { type ContractSuite } from '@pravah/testing';
import { type FixedClock, type OrganizationId, type UserId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { Invite, type UserContact } from '../../domain/invite';
import { type InviteRepository, type MembershipRepository } from '../../domain/ports';

export interface InviteRepositoryFixture {
  readonly invites: InviteRepository;
  readonly memberships: MembershipRepository;
  readonly organizationId: OrganizationId;
  readonly invitedBy: UserId;
  readonly cashierRoleId: string;
  readonly clock: FixedClock;
  nextId(): string;
  /** Creates a user the adapter can match invites against and returns its id. */
  createUser(contact: UserContact): Promise<UserId>;
}

function anInvite(f: InviteRepositoryFixture, email: string, token: string): Invite {
  const invite = Invite.create({
    id: f.nextId(),
    organizationId: f.organizationId,
    email,
    roleId: f.cashierRoleId,
    roleKey: 'cashier',
    branchIds: null,
    token,
    invitedBy: f.invitedBy,
    now: f.clock.now(),
  });
  if (!invite.ok) throw new Error('setup');
  return invite.value;
}

export const inviteRepositoryContract: ContractSuite<InviteRepositoryFixture> = (factory) => {
  it('creates, lists and detects pending invites', async () => {
    const f = await factory();
    const invite = anInvite(f, 'new.hire@example.com', 'a'.repeat(48));
    const created = await f.invites.create(invite);
    expect(created.ok && created.value.status).toBe('pending');
    const byId = await f.invites.findById(f.organizationId, invite.id);
    expect(byId.ok && byId.value?.props.email).toBe('new.hire@example.com');
    const pending = await f.invites.listPending(f.organizationId);
    expect(pending.ok && pending.value.map((i) => i.id)).toContain(invite.id);
    expect(
      await f.invites.hasPendingFor(f.organizationId, {
        email: 'new.hire@example.com',
        phone: null,
      }),
    ).toEqual({ ok: true, value: true });
    expect(
      await f.invites.hasPendingFor(f.organizationId, { email: 'other@example.com', phone: null }),
    ).toEqual({ ok: true, value: false });
  });

  it('accepts only for the addressed user, once, before expiry', async () => {
    const f = await factory();
    const invite = anInvite(f, 'joiner@example.com', 'b'.repeat(48));
    await f.invites.create(invite);
    const stranger = await f.createUser({ email: 'stranger@example.com', phone: null });
    const wrong = await f.invites.accept(invite.props.token, stranger);
    expect(!wrong.ok && wrong.error.code).toBe('INVITE_NOT_FOR_USER');
    const joiner = await f.createUser({ email: 'joiner@example.com', phone: null });
    const accepted = await f.invites.accept(invite.props.token, joiner);
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.value.organizationId).toBe(f.organizationId);
    expect(accepted.value.roleKey).toBe('cashier');
    expect(accepted.value.membership.userId).toBe(joiner);
    expect(accepted.value.membership.isActive).toBe(true);
    const member = await f.memberships.findByUser(f.organizationId, joiner);
    expect(member.ok && member.value?.roleId).toBe(f.cashierRoleId);
    const again = await f.invites.accept(invite.props.token, joiner);
    expect(!again.ok && again.error.code).toBe('INVITE_INVALID');
    expect(await f.invites.accept('no-such-token', joiner)).toMatchObject({ ok: false });
  });

  it('refuses expired and revoked invites', async () => {
    const f = await factory();
    const expired = anInvite(f, 'late@example.com', 'c'.repeat(48));
    await f.invites.create(expired);
    const late = await f.createUser({ email: 'late@example.com', phone: null });
    f.clock.advanceDays(8);
    const tooLate = await f.invites.accept(expired.props.token, late);
    expect(!tooLate.ok && tooLate.error.code).toBe('INVITE_INVALID');
    const pending = await f.invites.listPending(f.organizationId);
    expect(pending.ok && pending.value.map((i) => i.id)).not.toContain(expired.id);

    const revoked = anInvite(f, 'revoked@example.com', 'd'.repeat(48));
    await f.invites.create(revoked);
    expect(revoked.revoke().ok).toBe(true);
    const saved = await f.invites.save(revoked);
    expect(saved.ok && saved.value.status).toBe('revoked');
    const user = await f.createUser({ email: 'revoked@example.com', phone: null });
    const refused = await f.invites.accept(revoked.props.token, user);
    expect(!refused.ok && refused.error.code).toBe('INVITE_INVALID');
  });
};
