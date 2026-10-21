import { beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_ROLE_IDS } from '../infrastructure/in-memory/seed-data';
import { createOrganizationsTestKit, type OrganizationsTestKit } from '../infrastructure/test-kit';

describe('custom roles', () => {
  let kit: OrganizationsTestKit;
  beforeEach(() => {
    kit = createOrganizationsTestKit();
  });

  it('creates, updates and deletes custom roles', async () => {
    const org = await kit.seedOrganization();
    const created = await kit.module.useCases.createCustomRole.execute(
      {
        key: 'Floor_Lead',
        name: 'Floor lead',
        permissions: ['pos.use', 'invoice.view', 'pos.use'],
      },
      org.ownerCtx,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value).toMatchObject({
      key: 'floor_lead',
      isSystem: false,
      permissions: ['invoice.view', 'pos.use'],
      organizationId: org.organizationId,
    });
    const roles = await kit.module.queries.listRoles.execute(org.ownerCtx);
    expect(roles.ok && roles.value.map((r) => r.key)).toContain('floor_lead');
    expect(roles.ok && roles.value.filter((r) => r.isSystem)).toHaveLength(8);
    const duplicate = await kit.module.useCases.createCustomRole.execute(
      { key: 'floor_lead', name: 'Again', permissions: ['pos.use'] },
      org.ownerCtx,
    );
    expect(!duplicate.ok && duplicate.error.code).toBe('ORG_ROLE_KEY_TAKEN');
    const systemKey = await kit.module.useCases.createCustomRole.execute(
      { key: 'admin', name: 'Admin again', permissions: ['pos.use'] },
      org.ownerCtx,
    );
    expect(!systemKey.ok && systemKey.error.code).toBe('ORG_ROLE_KEY_TAKEN');
    const unknown = await kit.module.useCases.createCustomRole.execute(
      { key: 'ghost', name: 'Ghost role', permissions: ['ghost.key'] },
      org.ownerCtx,
    );
    expect(!unknown.ok && unknown.error.code).toBe('ORG_UNKNOWN_PERMISSION');
    const wildcard = await kit.module.useCases.createCustomRole.execute(
      { key: 'boss', name: 'Boss role', permissions: ['*'] },
      org.ownerCtx,
    );
    expect(!wildcard.ok && wildcard.error.code).toBe('VALIDATION_FAILED');

    const updated = await kit.module.useCases.updateCustomRole.execute(
      {
        roleId: created.value.id,
        expectedVersion: 1,
        name: 'Shift lead',
        permissions: ['pos.use'],
      },
      org.ownerCtx,
    );
    expect(updated.ok && updated.value).toMatchObject({
      name: 'Shift lead',
      permissions: ['pos.use'],
      version: 2,
    });
    const stale = await kit.module.useCases.updateCustomRole.execute(
      { roleId: created.value.id, expectedVersion: 1, name: 'Stale' },
      org.ownerCtx,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const system = await kit.module.useCases.updateCustomRole.execute(
      { roleId: SYSTEM_ROLE_IDS.viewer ?? '', expectedVersion: 1, name: 'Nope' },
      org.ownerCtx,
    );
    expect(!system.ok && system.error.code).toBe('ORG_SYSTEM_ROLE_IMMUTABLE');

    const member = kit.addMember(org.organizationId, 'cashier');
    const assigned = await kit.module.useCases.changeMemberRole.execute(
      { memberId: member.id, roleId: created.value.id },
      org.ownerCtx,
    );
    expect(assigned.ok && assigned.value.roleKey).toBe('floor_lead');
    const resolved = await kit.module.resolveMembership(member.userId, org.organizationId);
    expect(resolved.ok && resolved.value?.permissions).toEqual(['pos.use']);
    const inUse = await kit.module.useCases.deleteCustomRole.execute(
      { roleId: created.value.id },
      org.ownerCtx,
    );
    expect(!inUse.ok && inUse.error.code).toBe('ORG_ROLE_IN_USE');
    await kit.module.useCases.changeMemberRole.execute(
      { memberId: member.id, roleId: SYSTEM_ROLE_IDS.cashier ?? '' },
      org.ownerCtx,
    );
    const deleted = await kit.module.useCases.deleteCustomRole.execute(
      { roleId: created.value.id },
      org.ownerCtx,
    );
    expect(deleted.ok).toBe(true);
    const deleteSystem = await kit.module.useCases.deleteCustomRole.execute(
      { roleId: SYSTEM_ROLE_IDS.viewer ?? '' },
      org.ownerCtx,
    );
    expect(!deleteSystem.ok && deleteSystem.error.code).toBe('ORG_ROLE_NOT_FOUND');
    const gone = await kit.module.useCases.deleteCustomRole.execute(
      { roleId: created.value.id },
      org.ownerCtx,
    );
    expect(!gone.ok && gone.error.code).toBe('ORG_ROLE_NOT_FOUND');
  });

  it('never lets an author grant permissions they do not hold', async () => {
    const org = await kit.seedOrganization();
    const admin = kit.memberContext(org.organizationId, kit.newUser(), ['team.manage', 'pos.use']);
    const escalate = await kit.module.useCases.createCustomRole.execute(
      { key: 'sneaky', name: 'Sneaky role', permissions: ['billing.manage'] },
      admin,
    );
    expect(!escalate.ok && escalate.error.code).toBe('FORBIDDEN');
    const fine = await kit.module.useCases.createCustomRole.execute(
      { key: 'counter', name: 'Counter role', permissions: ['pos.use'] },
      admin,
    );
    expect(fine.ok).toBe(true);
    if (!fine.ok) return;
    const escalateUpdate = await kit.module.useCases.updateCustomRole.execute(
      { roleId: fine.value.id, expectedVersion: 1, permissions: ['ledger.post'] },
      admin,
    );
    expect(!escalateUpdate.ok && escalateUpdate.error.code).toBe('FORBIDDEN');
    const viewer = kit.memberContext(org.organizationId, kit.newUser(), ['team.view']);
    const forbidden = await kit.module.useCases.createCustomRole.execute(
      { key: 'x_role', name: 'X role', permissions: ['pos.use'] },
      viewer,
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const permissions = await kit.module.queries.listPermissions.execute(viewer);
    expect(permissions.ok && permissions.value.some((p) => p.key === 'pos.use')).toBe(true);
    const otherOrg = await kit.seedOrganization('other-shop');
    const foreign = await kit.module.useCases.updateCustomRole.execute(
      { roleId: fine.value.id, expectedVersion: 1, name: 'Hijack' },
      otherOrg.ownerCtx,
    );
    expect(!foreign.ok && foreign.error.code).toBe('ORG_ROLE_NOT_FOUND');
  });
});
