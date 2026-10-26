import { asId, createActorContext, err, ok, type AsyncResult, type UserId } from '@pravah/kernel';
import { ADMIN_ACTIONS, type PlatformAdminMember } from '../../domain/admin-action';
import { PlatformAdminErrors } from '../../domain/errors';
import { type AdminWriteMeta, type PlatformAdminRepository } from '../../domain/ports';
import { type InMemoryPlatformAdminDatabase } from './database';

/** `platform_admins` with the grant/revoke rules of `admin_grant_platform_admin` / `admin_revoke_platform_admin`. */
export class InMemoryPlatformAdminRepository implements PlatformAdminRepository {
  constructor(private readonly db: InMemoryPlatformAdminDatabase) {}

  private member(userId: string): PlatformAdminMember | null {
    const row = this.db.admins.get(userId);
    if (row === undefined) return null;
    const user = this.db.users.get(userId);
    return {
      userId: asId<'UserId'>(userId),
      grantedBy: row.grantedBy,
      grantedAt: row.grantedAt,
      displayName: user?.displayName ?? null,
      email: user?.email ?? null,
    };
  }

  list(): AsyncResult<readonly PlatformAdminMember[]> {
    const members = [...this.db.admins.keys()]
      .map((id) => this.member(id))
      .filter((m): m is PlatformAdminMember => m !== null)
      .sort(
        (a, b) => a.grantedAt.getTime() - b.grantedAt.getTime() || a.userId.localeCompare(b.userId),
      );
    return Promise.resolve(ok(members));
  }

  async grant(
    userId: UserId,
    reason: string,
    meta: AdminWriteMeta,
  ): AsyncResult<PlatformAdminMember> {
    if (!this.db.users.has(userId)) return err(PlatformAdminErrors.UserNotFound({ userId }));
    if (this.db.admins.has(userId))
      return err(PlatformAdminErrors.AlreadyPlatformAdmin({ userId }));
    const recorded = await this.db.recordAudited({
      meta,
      action: ADMIN_ACTIONS.platformAdminGranted,
      targetType: 'user',
      targetId: userId,
      organizationId: null,
      before: null,
      after: { userId, reason },
    });
    if (!recorded.ok) return recorded;
    this.db.admins.set(userId, { grantedBy: meta.adminUserId, grantedAt: meta.at });
    const member = this.member(userId);
    return member === null ? err(PlatformAdminErrors.NotPlatformAdmin({ userId })) : ok(member);
  }

  async revoke(userId: UserId, reason: string, meta: AdminWriteMeta): AsyncResult<void> {
    if (userId === meta.adminUserId) return err(PlatformAdminErrors.CannotRevokeSelf());
    if (!this.db.admins.has(userId)) return err(PlatformAdminErrors.NotPlatformAdmin({ userId }));
    if (this.db.admins.size <= 1) return err(PlatformAdminErrors.LastPlatformAdmin());
    const recorded = await this.db.recordAudited({
      meta,
      action: ADMIN_ACTIONS.platformAdminRevoked,
      targetType: 'user',
      targetId: userId,
      organizationId: null,
      before: { userId },
      after: { userId, reason },
    });
    if (!recorded.ok) return recorded;
    this.db.admins.delete(userId);
    // A revoked admin's open "view as" sessions end with the access (as admin_revoke_platform_admin does).
    const ctx = createActorContext({
      actorId: meta.adminUserId,
      isPlatformAdmin: true,
      correlationId: meta.correlationId,
      clock: this.db.deps.clock,
      logger: this.db.deps.logger,
    });
    for (const [id, token] of this.db.tokens) {
      if (token.adminUserId !== userId || token.endedAt !== null) continue;
      this.db.tokens.set(id, { ...token, endedAt: meta.at, endedBy: meta.adminUserId });
      if (token.expiresAt.getTime() > meta.at.getTime()) {
        const ended = await this.db.deps.sessions.end(
          asId<'ImpersonationSessionId'>(token.sessionId),
          ctx,
        );
        if (!ended.ok) return ended;
      }
    }
    return ok();
  }
}
