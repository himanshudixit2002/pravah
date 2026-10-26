import { type ContractSuite } from '@pravah/testing';
import { type ActorContext, type OrganizationId, type UserId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type ImpersonationTokens } from '../../domain/ports';

export interface ImpersonationTokensFixture {
  readonly tokens: ImpersonationTokens;
  readonly adminCtx: ActorContext;
  readonly otherAdminCtx: ActorContext;
  readonly serviceCtx: ActorContext;
  readonly organizationId: OrganizationId;
  /** An active member of the organization. */
  readonly targetUserId: UserId;
  /** Moves the adapter's clock past the 30-minute box. */
  expire(): void | Promise<void>;
}

/** Behaviour every `ImpersonationTokens` adapter shares (start, validate, end, expiry, audit). */
export const impersonationTokensContract: ContractSuite<ImpersonationTokensFixture> = (factory) => {
  const start = (f: ImpersonationTokensFixture) =>
    f.tokens.start(
      {
        organizationId: f.organizationId,
        targetUserId: f.targetUserId,
        consentReference: 'TICKET-1',
        reason: 'Support request',
        ip: null,
        device: null,
      },
      f.adminCtx,
    );

  it('issues a 64-hex token that validates for its admin and the service role only', async () => {
    const f = await factory();
    const issued = await start(f);
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    expect(issued.value.token).toMatch(/^[0-9a-f]{64}$/);
    expect(issued.value.grant).toMatchObject({
      targetUserId: f.targetUserId,
      organizationId: f.organizationId,
      endedAt: null,
    });
    const byAdmin = await f.tokens.validate(issued.value.token, f.adminCtx);
    expect(byAdmin.ok && byAdmin.value.sessionId).toBe(issued.value.grant.sessionId);
    expect((await f.tokens.validate(issued.value.token, f.serviceCtx)).ok).toBe(true);
    const byOther = await f.tokens.validate(issued.value.token, f.otherAdminCtx);
    expect(byOther.ok || byOther.error.code).toBe('FORBIDDEN');
  });

  it('refuses unknown tokens and stops validating once ended', async () => {
    const f = await factory();
    const unknown = await f.tokens.validate('c'.repeat(64), f.serviceCtx);
    expect(unknown.ok || unknown.error.code).toBe('ADMIN_IMPERSONATION_TOKEN_INVALID');
    const issued = await start(f);
    if (!issued.ok) return;
    const ended = await f.tokens.end({ token: issued.value.token }, f.adminCtx);
    expect(ended.ok && ended.value.endedAt).not.toBeNull();
    const after = await f.tokens.validate(issued.value.token, f.serviceCtx);
    expect(after.ok || after.error.code).toBe('ADMIN_IMPERSONATION_ENDED');
  });

  it('expires after the time box', async () => {
    const f = await factory();
    const issued = await start(f);
    if (!issued.ok) return;
    await f.expire();
    const late = await f.tokens.validate(issued.value.token, f.serviceCtx);
    expect(late.ok || late.error.code).toBe('ADMIN_IMPERSONATION_EXPIRED');
  });

  it('records actions taken while viewing as audit entries', async () => {
    const f = await factory();
    const issued = await start(f);
    if (!issued.ok) return;
    const recorded = await f.tokens.recordAction(
      issued.value.token,
      { action: 'invoice.viewed', subjectType: 'invoice', subjectId: 'inv-1', details: {} },
      f.serviceCtx,
    );
    expect(recorded.ok && typeof recorded.value.auditEntryId).toBe('string');
  });
};
