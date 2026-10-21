import { asId, type BranchId } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import { createOrganizationsTestKit, type OrganizationsTestKit } from '../infrastructure/test-kit';

describe('branch use cases', () => {
  let kit: OrganizationsTestKit;
  beforeEach(() => {
    kit = createOrganizationsTestKit();
  });

  it('creates branches within the plan limit and publishes BranchCreated', async () => {
    const org = await kit.seedOrganization();
    kit.bus.clear();
    kit.entitlements.setLimit('locations', 2, 1);
    const create = kit.module.useCases.createBranch;
    const created = await create.execute(
      { name: 'Andheri', code: 'and', phone: '+912212345678', latitude: 19.1, longitude: 72.8 },
      org.ownerCtx,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value).toMatchObject({
      code: 'AND',
      isDefault: false,
      isActive: true,
      organizationId: org.organizationId,
    });
    expect(kit.bus.ofName('BranchCreated')[0]?.payload).toEqual({
      organizationId: org.organizationId,
      branchId: created.value.id,
      name: 'Andheri',
      isDefault: false,
    });
    const dup = await create.execute({ name: 'Dup', code: 'AND' }, org.ownerCtx);
    expect(!dup.ok && dup.error.code).toBe('ORG_BRANCH_CODE_TAKEN');
    kit.entitlements.setLimit('locations', 2, 2);
    const limited = await create.execute({ name: 'Bandra', code: 'BAN' }, org.ownerCtx);
    expect(!limited.ok && limited.error.code).toBe('LIMIT_EXCEEDED');
    const invalid = await create.execute({ name: 'Bad', code: 'no spaces!' }, org.ownerCtx);
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
    const viewer = kit.memberContext(org.organizationId, kit.newUser(), ['team.view']);
    const forbidden = await create.execute({ name: 'Nope', code: 'NOPE' }, viewer);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
  });

  it('updates, deactivates and reactivates branches; the default branch stays active', async () => {
    const org = await kit.seedOrganization();
    const created = await kit.module.useCases.createBranch.execute(
      { name: 'Andheri', code: 'AND' },
      org.ownerCtx,
    );
    if (!created.ok) throw new Error('setup');
    const id = created.value.id;
    const updated = await kit.module.useCases.updateBranch.execute(
      {
        branchId: id,
        expectedVersion: 1,
        name: 'Andheri West',
        openingHours: { weekly: { mon: [{ open: '09:00', close: '18:00' }] } },
      },
      org.ownerCtx,
    );
    expect(updated.ok && updated.value.name).toBe('Andheri West');
    expect(updated.ok && updated.value.version).toBe(2);
    expect(updated.ok && updated.value.openingHours.weekly.mon).toEqual([
      { open: '09:00', close: '18:00' },
    ]);
    const stale = await kit.module.useCases.updateBranch.execute(
      { branchId: id, expectedVersion: 1, name: 'Stale' },
      org.ownerCtx,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const missing = await kit.module.useCases.updateBranch.execute(
      { branchId: '99999999-9999-4999-8999-999999999999', expectedVersion: 1, name: 'Ghost' },
      org.ownerCtx,
    );
    expect(!missing.ok && missing.error.code).toBe('ORG_BRANCH_NOT_FOUND');
    const deactivated = await kit.module.useCases.deactivateBranch.execute(
      { branchId: id, expectedVersion: 2 },
      org.ownerCtx,
    );
    expect(deactivated.ok && deactivated.value.isActive).toBe(false);
    const listed = await kit.module.queries.listBranches.execute(org.ownerCtx);
    expect(listed.ok && listed.value.map((b) => b.code)).toEqual(['MAIN']);
    const all = await kit.module.queries.listBranches.execute(org.ownerCtx, {
      includeInactive: true,
    });
    expect(all.ok && all.value.map((b) => b.code)).toEqual(['MAIN', 'AND']);
    kit.entitlements.setLimit('locations', 1, 1);
    const overLimit = await kit.module.useCases.reactivateBranch.execute(
      { branchId: id, expectedVersion: 3 },
      org.ownerCtx,
    );
    expect(!overLimit.ok && overLimit.error.code).toBe('LIMIT_EXCEEDED');
    kit.entitlements.setLimit('locations', null);
    const reactivated = await kit.module.useCases.reactivateBranch.execute(
      { branchId: id, expectedVersion: 3 },
      org.ownerCtx,
    );
    expect(reactivated.ok && reactivated.value.isActive).toBe(true);
    const main = await kit.module.useCases.deactivateBranch.execute(
      { branchId: org.defaultBranchId, expectedVersion: 1 },
      org.ownerCtx,
    );
    expect(!main.ok && main.error.code).toBe('ORG_DEFAULT_BRANCH_REQUIRED');
  });

  it('branch-scoped members only see their branches', async () => {
    const org = await kit.seedOrganization();
    const created = await kit.module.useCases.createBranch.execute(
      { name: 'Andheri', code: 'AND' },
      org.ownerCtx,
    );
    if (!created.ok) throw new Error('setup');
    const branchId = asId<'BranchId'>(created.value.id) as BranchId;
    const cashier = kit.memberContext(org.organizationId, kit.newUser(), ['pos.use'], [branchId]);
    const listed = await kit.module.queries.listBranches.execute(cashier);
    expect(listed.ok && listed.value.map((b) => b.id)).toEqual([branchId]);
    const noOrg = await kit.module.queries.listBranches.execute(kit.userContext(org.ownerUserId));
    expect(noOrg.ok).toBe(false);
  });
});
