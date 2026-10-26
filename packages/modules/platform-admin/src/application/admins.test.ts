import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { createPlatformAdminTestBed } from '../infrastructure/test-bed';

describe('platform admin management', () => {
  it('grants an existing user with a platform-level audit entry and lists admins', async () => {
    const bed = createPlatformAdminTestBed();
    const user = bed.kit.user({ displayName: 'Asha', email: 'asha@pravah.app' });
    const granted = await bed.module.useCases.grantPlatformAdmin.execute(
      { userId: user.id, reason: 'Joined the support team' },
      bed.adminCtx(),
    );
    expect(granted.ok && granted.value).toMatchObject({
      userId: user.id,
      grantedBy: bed.adminId,
      displayName: 'Asha',
      email: 'asha@pravah.app',
    });
    expect(bed.audit.trail.entries.at(-1)).toMatchObject({
      action: 'platform_admin.granted',
      organizationId: null,
      subjectId: user.id,
      actorId: bed.adminId,
    });
    const list = await bed.module.queries.listPlatformAdmins.execute({}, bed.adminCtx());
    expect(list.ok && list.value.map((a) => a.userId)).toEqual([bed.adminId, user.id]);
  });

  it('refuses unknown users and existing admins', async () => {
    const bed = createPlatformAdminTestBed();
    const ghost = await bed.module.useCases.grantPlatformAdmin.execute(
      { userId: '00000000-0000-4000-8000-0000000000ff', reason: 'Who is this' },
      bed.adminCtx(),
    );
    expect(ghost.ok || ghost.error.code).toBe('ADMIN_USER_NOT_FOUND');
    const again = await bed.module.useCases.grantPlatformAdmin.execute(
      { userId: bed.adminId, reason: 'Twice' },
      bed.adminCtx(),
    );
    expect(again.ok || again.error.code).toBe('ADMIN_ALREADY_PLATFORM_ADMIN');
  });

  it('revokes another admin, never oneself and never the last admin', async () => {
    const bed = createPlatformAdminTestBed();
    const self = await bed.module.useCases.revokePlatformAdmin.execute(
      { userId: bed.adminId, reason: 'Leaving' },
      bed.adminCtx(),
    );
    expect(self.ok || self.error.code).toBe('ADMIN_CANNOT_REVOKE_SELF');
    const second = bed.kit.admin();
    const revoked = await bed.module.useCases.revokePlatformAdmin.execute(
      { userId: second, reason: 'Left the company' },
      bed.adminCtx(),
    );
    expect(revoked).toEqual({ ok: true, value: { userId: second } });
    expect(bed.db.isPlatformAdmin(second)).toBe(false);
    expect(bed.audit.trail.entries.at(-1)?.action).toBe('platform_admin.revoked');
    const notAdmin = await bed.module.useCases.revokePlatformAdmin.execute(
      { userId: second, reason: 'Again' },
      bed.adminCtx(),
    );
    expect(notAdmin.ok || notAdmin.error.code).toBe('ADMIN_NOT_PLATFORM_ADMIN');
    // only the seeded admin is left; the repository refuses to remove the last one
    const third = bed.kit.user();
    const last = await bed.deps.admins.revoke(bed.adminId, 'Last one', {
      adminUserId: third.id,
      correlationId: 'c',
      at: bed.clock.now(),
      auditEventId: null,
    });
    expect(last.ok || last.error.code).toBe('ADMIN_LAST_PLATFORM_ADMIN');
  });

  it('is closed to non-admins', async () => {
    const bed = createPlatformAdminTestBed();
    const user = bed.kit.user();
    const results = await Promise.all([
      bed.module.useCases.grantPlatformAdmin.execute(
        { userId: user.id, reason: 'Myself please' },
        bed.userCtx(user.id),
      ),
      bed.module.queries.listPlatformAdmins.execute({}, bed.userCtx(asId<'UserId'>(user.id))),
    ]);
    expect(results.map((r) => (r.ok ? 'ok' : r.error.code))).toEqual(['FORBIDDEN', 'FORBIDDEN']);
  });
});
