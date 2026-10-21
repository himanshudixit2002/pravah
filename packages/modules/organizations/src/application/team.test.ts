import { asId, type BranchId } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_ROLE_IDS } from '../infrastructure/in-memory/seed-data';
import { createOrganizationsTestKit, type OrganizationsTestKit } from '../infrastructure/test-kit';

const CASHIER = SYSTEM_ROLE_IDS.cashier ?? '';
const OWNER = SYSTEM_ROLE_IDS.owner ?? '';
const ADMIN = SYSTEM_ROLE_IDS.admin ?? '';

describe('invitations', () => {
  let kit: OrganizationsTestKit;
  beforeEach(() => {
    kit = createOrganizationsTestKit();
  });

  it('invites by email, publishes MemberInvited and the invitee accepts', async () => {
    const org = await kit.seedOrganization();
    kit.bus.clear();
    const invited = await kit.module.useCases.inviteMember.execute(
      { email: 'New.Hire@example.com', roleId: CASHIER, branchIds: [org.defaultBranchId] },
      org.ownerCtx,
    );
    expect(invited.ok).toBe(true);
    if (!invited.ok) return;
    expect(invited.value).toMatchObject({
      email: 'new.hire@example.com',
      status: 'pending',
      roleId: CASHIER,
    });
    expect('token' in invited.value).toBe(false);
    const event = kit.bus.ofName('MemberInvited')[0];
    expect(event?.payload).toMatchObject({
      inviteId: invited.value.id,
      roleKey: 'cashier',
      invitedBy: org.ownerUserId,
    });
    expect(event?.payload.token).toHaveLength(48);
    const pending = await kit.module.queries.listInvites.execute(org.ownerCtx);
    expect(pending.ok && pending.value.map((i) => i.id)).toEqual([invited.value.id]);

    const joiner = kit.newUser({ email: 'new.hire@example.com' });
    const accepted = await kit.module.useCases.acceptInvite.execute(
      { token: event?.payload.token ?? '' },
      kit.userContext(joiner),
    );
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.value.organizationId).toBe(org.organizationId);
    expect(accepted.value.member).toMatchObject({
      userId: joiner,
      roleKey: 'cashier',
      branchIds: [org.defaultBranchId],
      status: 'active',
    });
    expect(kit.bus.ofName('MemberJoined')[0]?.payload).toEqual({
      organizationId: org.organizationId,
      userId: joiner,
      roleKey: 'cashier',
      branchIds: [org.defaultBranchId],
    });
    const resolved = await kit.module.resolveMembership(joiner, org.organizationId);
    expect(resolved.ok && resolved.value).toMatchObject({
      roleKey: 'cashier',
      branchIds: [org.defaultBranchId],
      status: 'active',
    });
    expect(resolved.ok && resolved.value?.permissions).toContain('pos.use');
    const twice = await kit.module.useCases.acceptInvite.execute(
      { token: event?.payload.token ?? '' },
      kit.userContext(joiner),
    );
    expect(!twice.ok && twice.error.code).toBe('INVITE_INVALID');
    const stranger = await kit.module.useCases.acceptInvite.execute(
      { token: 'x'.repeat(48) },
      kit.userContext(kit.newUser()),
    );
    expect(!stranger.ok && stranger.error.code).toBe('INVITE_INVALID');
  });

  it('enforces the staff limit, role rules, branch existence and duplicates', async () => {
    const org = await kit.seedOrganization();
    const invite = kit.module.useCases.inviteMember;
    kit.entitlements.setLimit('staff', 3, 3);
    const limited = await invite.execute({ email: 'a@example.com', roleId: CASHIER }, org.ownerCtx);
    expect(!limited.ok && limited.error.code).toBe('LIMIT_EXCEEDED');
    kit.entitlements.setLimit('staff', null);
    const unknownRole = await invite.execute(
      { email: 'a@example.com', roleId: '99999999-9999-4999-8999-999999999999' },
      org.ownerCtx,
    );
    expect(!unknownRole.ok && unknownRole.error.code).toBe('ORG_ROLE_NOT_FOUND');
    const admin = kit.memberContext(org.organizationId, kit.newUser(), ['team.manage']);
    const escalate = await invite.execute({ email: 'a@example.com', roleId: OWNER }, admin);
    expect(!escalate.ok && escalate.error.code).toBe('FORBIDDEN');
    const ownerInvite = await invite.execute({ phone: '9876543210', roleId: OWNER }, org.ownerCtx);
    expect(ownerInvite.ok && ownerInvite.value.phone).toBe('+919876543210');
    const ghostBranch = asId<'BranchId'>('99999999-9999-4999-8999-999999999999') as BranchId;
    const badBranch = await invite.execute(
      { email: 'b@example.com', roleId: CASHIER, branchIds: [ghostBranch] },
      org.ownerCtx,
    );
    expect(!badBranch.ok && badBranch.error.code).toBe('ORG_BRANCH_NOT_FOUND');
    const first = await invite.execute({ email: 'c@example.com', roleId: CASHIER }, org.ownerCtx);
    expect(first.ok).toBe(true);
    const duplicate = await invite.execute(
      { email: 'C@example.com', roleId: CASHIER },
      org.ownerCtx,
    );
    expect(!duplicate.ok && duplicate.error.code).toBe('ORG_INVITE_ALREADY_PENDING');
    const noContact = await invite.execute({ roleId: CASHIER }, org.ownerCtx);
    expect(!noContact.ok && noContact.error.code).toBe('VALIDATION_FAILED');
    const viewer = kit.memberContext(org.organizationId, kit.newUser(), ['team.view']);
    const forbidden = await invite.execute({ email: 'd@example.com', roleId: CASHIER }, viewer);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
  });

  it('revokes pending invites', async () => {
    const org = await kit.seedOrganization();
    const invited = await kit.module.useCases.inviteMember.execute(
      { email: 'r@example.com', roleId: CASHIER },
      org.ownerCtx,
    );
    if (!invited.ok) throw new Error('setup');
    const revoked = await kit.module.useCases.revokeInvite.execute(
      { inviteId: invited.value.id },
      org.ownerCtx,
    );
    expect(revoked.ok && revoked.value.status).toBe('revoked');
    const again = await kit.module.useCases.revokeInvite.execute(
      { inviteId: invited.value.id },
      org.ownerCtx,
    );
    expect(!again.ok && again.error.code).toBe('INVALID_STATE_TRANSITION');
    const missing = await kit.module.useCases.revokeInvite.execute(
      { inviteId: '99999999-9999-4999-8999-999999999999' },
      org.ownerCtx,
    );
    expect(!missing.ok && missing.error.code).toBe('ORG_INVITE_NOT_FOUND');
    const joiner = kit.newUser({ email: 'r@example.com' });
    const token = kit.bus.ofName('MemberInvited')[0]?.payload.token ?? '';
    const accept = await kit.module.useCases.acceptInvite.execute(
      { token },
      kit.userContext(joiner),
    );
    expect(!accept.ok && accept.error.code).toBe('INVITE_INVALID');
  });
});

describe('members', () => {
  let kit: OrganizationsTestKit;
  beforeEach(() => {
    kit = createOrganizationsTestKit();
  });

  it('changes roles with the last-owner and owner-assignment rules', async () => {
    const org = await kit.seedOrganization();
    const change = kit.module.useCases.changeMemberRole;
    const cashier = kit.addMember(org.organizationId, 'cashier');
    const promoted = await change.execute({ memberId: cashier.id, roleId: ADMIN }, org.ownerCtx);
    expect(promoted.ok && promoted.value.roleKey).toBe('admin');
    const stale = await change.execute(
      { memberId: cashier.id, roleId: CASHIER, expectedVersion: 1 },
      org.ownerCtx,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const same = await change.execute(
      { memberId: cashier.id, roleId: ADMIN, expectedVersion: 2 },
      org.ownerCtx,
    );
    expect(same.ok && same.value.roleKey).toBe('admin');
    const lastOwner = await change.execute(
      { memberId: org.ownerMembershipId, roleId: ADMIN },
      org.ownerCtx,
    );
    expect(!lastOwner.ok && lastOwner.error.code).toBe('ORG_LAST_OWNER_REQUIRED');
    const adminCtx = kit.memberContext(org.organizationId, cashier.userId, ['team.manage']);
    const escalate = await change.execute({ memberId: cashier.id, roleId: OWNER }, adminCtx);
    expect(!escalate.ok && escalate.error.code).toBe('FORBIDDEN');
    const coOwner = await change.execute({ memberId: cashier.id, roleId: OWNER }, org.ownerCtx);
    expect(coOwner.ok && coOwner.value.roleKey).toBe('owner');
    const demoted = await change.execute(
      { memberId: org.ownerMembershipId, roleId: ADMIN },
      org.ownerCtx,
    );
    expect(demoted.ok && demoted.value.roleKey).toBe('admin');
    const missing = await change.execute(
      { memberId: '99999999-9999-4999-8999-999999999999', roleId: ADMIN },
      org.ownerCtx,
    );
    expect(!missing.ok && missing.error.code).toBe('ORG_MEMBER_NOT_FOUND');
    const unknownRole = await change.execute(
      { memberId: cashier.id, roleId: '99999999-9999-4999-8999-999999999999' },
      org.ownerCtx,
    );
    expect(!unknownRole.ok && unknownRole.error.code).toBe('ORG_ROLE_NOT_FOUND');
  });

  it('scopes members to branches, suspends and reactivates them', async () => {
    const org = await kit.seedOrganization();
    const cashier = kit.addMember(org.organizationId, 'cashier');
    const scoped = await kit.module.useCases.setMemberBranches.execute(
      { memberId: cashier.id, branchIds: [org.defaultBranchId], expectedVersion: 1 },
      org.ownerCtx,
    );
    expect(scoped.ok && scoped.value.branchIds).toEqual([org.defaultBranchId]);
    expect(scoped.ok && scoped.value.version).toBe(2);
    const ghost = asId<'BranchId'>('99999999-9999-4999-8999-999999999999') as BranchId;
    const badBranch = await kit.module.useCases.setMemberBranches.execute(
      { memberId: cashier.id, branchIds: [ghost], expectedVersion: 2 },
      org.ownerCtx,
    );
    expect(!badBranch.ok && badBranch.error.code).toBe('ORG_BRANCH_NOT_FOUND');
    const stale = await kit.module.useCases.setMemberBranches.execute(
      { memberId: cashier.id, branchIds: null, expectedVersion: 1 },
      org.ownerCtx,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const suspended = await kit.module.useCases.suspendMember.execute(
      { memberId: cashier.id, expectedVersion: 2 },
      org.ownerCtx,
    );
    expect(suspended.ok && suspended.value.status).toBe('suspended');
    const resolved = await kit.module.resolveMembership(cashier.userId, org.organizationId);
    expect(resolved.ok && resolved.value?.status).toBe('suspended');
    const twice = await kit.module.useCases.suspendMember.execute(
      { memberId: cashier.id, expectedVersion: 3 },
      org.ownerCtx,
    );
    expect(!twice.ok && twice.error.code).toBe('INVALID_STATE_TRANSITION');
    const reactivated = await kit.module.useCases.reactivateMember.execute(
      { memberId: cashier.id, expectedVersion: 3 },
      org.ownerCtx,
    );
    expect(reactivated.ok && reactivated.value.status).toBe('active');
    const ownerSuspend = await kit.module.useCases.suspendMember.execute(
      { memberId: org.ownerMembershipId, expectedVersion: 1 },
      org.ownerCtx,
    );
    expect(!ownerSuspend.ok && ownerSuspend.error.code).toBe('ORG_OWNER_CANNOT_BE_REMOVED');
    const members = await kit.module.queries.listMembers.execute(org.ownerCtx);
    expect(members.ok && members.value.map((m) => m.roleKey)).toEqual(['owner', 'cashier']);
    const viewer = kit.memberContext(org.organizationId, kit.newUser(), []);
    const forbidden = await kit.module.queries.listMembers.execute(viewer);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
  });

  it('removes members, never the owner of record or the last owner, and publishes MemberRemoved', async () => {
    const org = await kit.seedOrganization();
    kit.bus.clear();
    const remove = kit.module.useCases.removeMember;
    const cashier = kit.addMember(org.organizationId, 'cashier');
    const ownerOfRecord = await remove.execute({ memberId: org.ownerMembershipId }, org.ownerCtx);
    expect(!ownerOfRecord.ok && ownerOfRecord.error.code).toBe('ORG_OWNER_CANNOT_BE_REMOVED');
    const stale = await remove.execute({ memberId: cashier.id, expectedVersion: 7 }, org.ownerCtx);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const removed = await remove.execute({ memberId: cashier.id }, org.ownerCtx);
    expect(removed.ok).toBe(true);
    expect(kit.bus.ofName('MemberRemoved')[0]?.payload).toEqual({
      organizationId: org.organizationId,
      userId: cashier.userId,
    });
    expect(await kit.module.resolveMembership(cashier.userId, org.organizationId)).toEqual({
      ok: true,
      value: null,
    });
    const coOwner = kit.addMember(org.organizationId, 'owner');
    const demoted = await kit.module.useCases.changeMemberRole.execute(
      { memberId: org.ownerMembershipId, roleId: ADMIN },
      org.ownerCtx,
    );
    expect(demoted.ok).toBe(true);
    const adminCtx = kit.memberContext(org.organizationId, org.ownerUserId, ['team.manage']);
    const lastOwner = await remove.execute({ memberId: coOwner.id }, adminCtx);
    expect(!lastOwner.ok && lastOwner.error.code).toBe('ORG_LAST_OWNER_REQUIRED');
    const missing = await remove.execute(
      { memberId: '99999999-9999-4999-8999-999999999999' },
      adminCtx,
    );
    expect(!missing.ok && missing.error.code).toBe('ORG_MEMBER_NOT_FOUND');
    const viewer = kit.memberContext(org.organizationId, kit.newUser(), ['team.view']);
    const forbidden = await remove.execute({ memberId: coOwner.id }, viewer);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
  });
});
