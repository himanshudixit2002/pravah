import { MemoryLogger, hasPermission } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { WebCryptoTokenHasher } from '../infrastructure/gateways/token-hasher';
import { createPlatformAdminTestBed } from '../infrastructure/test-bed';
import {
  buildImpersonatedActorContext,
  isImpersonatedContext,
} from './impersonation/impersonated-context';

function setup() {
  const bed = createPlatformAdminTestBed();
  const shop = bed.kit.business({ slug: 'chai-point' });
  const target = shop.ownerUserId;
  const start = () =>
    bed.module.useCases.startImpersonation.execute(
      {
        organizationId: shop.id,
        targetUserId: target,
        consentReference: 'TICKET-4411',
        reason: 'Invoice totals look wrong',
      },
      bed.adminCtx(),
    );
  return { bed, shop, target, start };
}

describe('StartImpersonation', () => {
  it('opens a 30-minute audit session and returns the token once', async () => {
    const { bed, shop, target, start } = setup();
    const started = await start();
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.value.token).toMatch(/^[0-9a-f]{64}$/);
    expect(started.value.grant).toMatchObject({
      adminUserId: bed.adminId,
      targetUserId: target,
      organizationId: shop.id,
      consentReference: 'TICKET-4411',
      expiresAt: '2026-06-01T09:30:00.000Z',
      endedAt: null,
    });
    const stored = [...bed.db.tokens.values()][0];
    expect(stored?.tokenHash).toBe(await new WebCryptoTokenHasher().sha256Hex(started.value.token));
    expect(JSON.stringify([...bed.db.tokens.values()])).not.toContain(started.value.token);
    expect(bed.audit.trail.entries.at(-1)).toMatchObject({
      action: 'platform.impersonation.started',
      organizationId: shop.id,
      subjectId: target,
    });
    expect(bed.audit.sessions.sessions).toHaveLength(1);
  });

  it('needs consent, a reason, another person and an active member of an active business', async () => {
    const { bed, shop, target } = setup();
    const base = {
      organizationId: shop.id,
      targetUserId: target,
      consentReference: 'T-1',
      reason: 'Support',
    };
    const stranger = bed.kit.user();
    const suspendedShop = bed.kit.business({ slug: 'frozen', status: 'suspended' });
    const results = await Promise.all([
      bed.module.useCases.startImpersonation.execute(
        { ...base, consentReference: '   ' },
        bed.adminCtx(),
      ),
      bed.module.useCases.startImpersonation.execute(
        { ...base, targetUserId: bed.adminId },
        bed.adminCtx(),
      ),
      bed.module.useCases.startImpersonation.execute(
        { ...base, targetUserId: stranger.id },
        bed.adminCtx(),
      ),
      bed.module.useCases.startImpersonation.execute(
        { ...base, organizationId: suspendedShop.id, targetUserId: suspendedShop.ownerUserId },
        bed.adminCtx(),
      ),
      bed.module.useCases.startImpersonation.execute(base, bed.userCtx(stranger.id)),
    ]);
    expect(results.map((r) => (r.ok ? 'ok' : r.error.code))).toEqual([
      'VALIDATION_FAILED',
      'ADMIN_SELF_IMPERSONATION',
      'ADMIN_IMPERSONATION_TARGET_INVALID',
      'ADMIN_IMPERSONATION_TARGET_INVALID',
      'FORBIDDEN',
    ]);
    expect(bed.audit.sessions.sessions).toHaveLength(0);
  });
});

describe('ValidateImpersonationToken', () => {
  it('validates for the service role and for the admin who started it only', async () => {
    const { bed, start } = setup();
    const started = await start();
    const token = started.ok ? started.value.token : '';
    const service = await bed.module.useCases.validateImpersonationToken.execute(
      { token },
      bed.serviceCtx(),
    );
    expect(service.ok && service.value.sessionId).toBe(
      started.ok ? started.value.grant.sessionId : '',
    );
    expect(
      (await bed.module.useCases.validateImpersonationToken.execute({ token }, bed.adminCtx())).ok,
    ).toBe(true);
    const otherAdmin = bed.kit.admin();
    const other = await bed.module.useCases.validateImpersonationToken.execute(
      { token },
      bed.adminCtx({ actorId: otherAdmin }),
    );
    expect(other.ok || other.error.code).toBe('FORBIDDEN');
    const member = await bed.module.useCases.validateImpersonationToken.execute(
      { token },
      bed.userCtx(otherAdmin, { isPlatformAdmin: false }),
    );
    expect(member.ok || member.error.code).toBe('FORBIDDEN');
    const forged = await bed.module.useCases.validateImpersonationToken.execute(
      { token: 'a'.repeat(64) },
      bed.serviceCtx(),
    );
    expect(forged.ok || forged.error.code).toBe('ADMIN_IMPERSONATION_TOKEN_INVALID');
    const malformed = await bed.module.useCases.validateImpersonationToken.execute(
      { token: 'nope' },
      bed.serviceCtx(),
    );
    expect(malformed.ok || malformed.error.code).toBe('VALIDATION_FAILED');
  });

  it('stops validating after 30 minutes, after suspension of the business and after revocation of the admin', async () => {
    const { bed, shop, start } = setup();
    const token = (r: Awaited<ReturnType<typeof start>>) => (r.ok ? r.value.token : '');
    const t1 = token(await start());
    bed.clock.advance(30 * 60_000);
    const expired = await bed.module.useCases.validateImpersonationToken.execute(
      { token: t1 },
      bed.serviceCtx(),
    );
    expect(expired.ok || expired.error.code).toBe('ADMIN_IMPERSONATION_EXPIRED');
    const t2 = token(await start());
    await bed.module.useCases.suspendBusiness.execute(
      { organizationId: shop.id, reason: 'Fraud review' },
      bed.adminCtx(),
    );
    const suspended = await bed.module.useCases.validateImpersonationToken.execute(
      { token: t2 },
      bed.serviceCtx(),
    );
    expect(suspended.ok || suspended.error.code).toBe('ADMIN_IMPERSONATION_TARGET_INVALID');
    await bed.module.useCases.reactivateBusiness.execute(
      { organizationId: shop.id, reason: 'Cleared' },
      bed.adminCtx(),
    );
    const other = bed.kit.admin();
    const t3 = token(
      await bed.module.useCases.startImpersonation.execute(
        {
          organizationId: shop.id,
          targetUserId: shop.ownerUserId,
          consentReference: 'T-2',
          reason: 'Support',
        },
        bed.adminCtx({ actorId: other }),
      ),
    );
    await bed.module.useCases.revokePlatformAdmin.execute(
      { userId: other, reason: 'Left the team' },
      bed.adminCtx(),
    );
    const revoked = await bed.module.useCases.validateImpersonationToken.execute(
      { token: t3 },
      bed.serviceCtx(),
    );
    expect(revoked.ok || revoked.error.code).toBe('ADMIN_IMPERSONATION_ENDED');
    expect(bed.audit.sessions.sessions.filter((s) => s.status === 'ended')).toHaveLength(1);
  });
});

describe('EndImpersonation and RecordImpersonatedAction', () => {
  it('ends by token or by session id, audited, and refuses a second end', async () => {
    const { bed, start } = setup();
    const first = await start();
    const ended = await bed.module.useCases.endImpersonation.execute(
      { token: first.ok ? first.value.token : '' },
      bed.adminCtx(),
    );
    expect(ended.ok && ended.value.endedAt).toBe('2026-06-01T09:00:00.000Z');
    expect(bed.audit.trail.entries.at(-1)?.action).toBe('platform.impersonation.ended');
    const again = await bed.module.useCases.endImpersonation.execute(
      { token: first.ok ? first.value.token : '' },
      bed.adminCtx(),
    );
    expect(again.ok || again.error.code).toBe('ADMIN_IMPERSONATION_ENDED');
    const second = await start();
    const bySession = await bed.module.useCases.endImpersonation.execute(
      { sessionId: second.ok ? second.value.grant.sessionId : '' },
      bed.adminCtx(),
    );
    expect(bySession.ok).toBe(true);
    const validated = await bed.module.useCases.validateImpersonationToken.execute(
      { token: second.ok ? second.value.token : '' },
      bed.serviceCtx(),
    );
    expect(validated.ok || validated.error.code).toBe('ADMIN_IMPERSONATION_ENDED');
  });

  it('audits each action in the target organization with the admin as actor', async () => {
    const { bed, shop, target, start } = setup();
    const started = await start();
    const token = started.ok ? started.value.token : '';
    const recorded = await bed.module.useCases.recordImpersonatedAction.execute(
      {
        token,
        action: 'invoice.viewed',
        subjectType: 'invoice',
        subjectId: 'inv-42',
        details: { path: '/app/chai-point/invoices/inv-42' },
      },
      bed.adminCtx(),
    );
    expect(recorded.ok).toBe(true);
    const entry = bed.audit.trail.entries.at(-1);
    expect(entry).toMatchObject({
      id: recorded.ok ? recorded.value.auditEntryId : '',
      action: 'platform.impersonation.action',
      organizationId: shop.id,
      actorId: bed.adminId,
      subjectType: 'invoice',
      subjectId: 'inv-42',
    });
    expect(entry?.after).toMatchObject({ targetUserId: target, action: 'invoice.viewed' });
    bed.clock.advance(31 * 60_000);
    const late = await bed.module.useCases.recordImpersonatedAction.execute(
      { token, action: 'invoice.viewed' },
      bed.adminCtx(),
    );
    expect(late.ok || late.error.code).toBe('ADMIN_IMPERSONATION_EXPIRED');
  });
});

describe('buildImpersonatedActorContext', () => {
  it('acts as the target with the target permissions and remembers the impersonator', async () => {
    const { bed, shop, target, start } = setup();
    const started = await start();
    if (!started.ok) return;
    const logger = new MemoryLogger();
    const ctx = buildImpersonatedActorContext(
      started.value.grant,
      { permissions: ['invoice.view', 'product.view'], branchIds: null },
      { clock: bed.clock, logger, correlationId: 'req-1' },
    );
    expect(ctx).toMatchObject({
      actorId: target,
      organizationId: shop.id,
      isPlatformAdmin: false,
      impersonatorId: bed.adminId,
      impersonationSessionId: started.value.grant.sessionId,
      correlationId: 'req-1',
    });
    expect(ctx.impersonationExpiresAt.toISOString()).toBe('2026-06-01T09:30:00.000Z');
    expect(hasPermission(ctx, 'invoice.view')).toBe(true);
    expect(hasPermission(ctx, 'invoice.void')).toBe(false);
    ctx.logger.info('hello');
    expect(logger.records[0]?.fields).toMatchObject({
      impersonatorId: bed.adminId,
      actorId: target,
    });
    expect(isImpersonatedContext(ctx)).toBe(true);
    expect(isImpersonatedContext(bed.adminCtx())).toBe(false);
    const owner = buildImpersonatedActorContext(
      started.value.grant,
      { permissions: ['*'], branchIds: null },
      { clock: bed.clock, logger },
    );
    expect(owner.permissions).toBe('*');
  });
});
