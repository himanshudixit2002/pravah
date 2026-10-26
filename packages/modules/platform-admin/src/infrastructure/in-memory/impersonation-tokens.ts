import { prepareImpersonationSession } from '@pravah/audit';
import {
  CommonErrors,
  asId,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type RandomnessSource,
  type Result,
} from '@pravah/kernel';
import { ADMIN_ACTIONS } from '../../domain/admin-action';
import { PlatformAdminErrors } from '../../domain/errors';
import {
  IMPERSONATION_MINUTES,
  checkTokenUsable,
  grantOf,
  isWellFormedToken,
  toHex,
  type ImpersonatedAction,
  type ImpersonationGrant,
  type ImpersonationTokenRecord,
  type IssuedImpersonation,
  type StartImpersonationCommand,
} from '../../domain/impersonation';
import {
  type ImpersonationRef,
  type ImpersonationTokens,
  type TokenHasher,
} from '../../domain/ports';
import { type InMemoryPlatformAdminDatabase } from './database';

function isService(ctx: ActorContext): boolean {
  return ctx.actorId === null && ctx.permissions === '*';
}

function requirePlatformAdminActor(ctx: ActorContext): Result<void> {
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  return ctx.isPlatformAdmin
    ? ok()
    : err(CommonErrors.Forbidden({ reason: 'platform admin only' }));
}

/**
 * "View as" tokens over the audit module's in-memory sessions, with the rules of
 * `admin_start_impersonation` / `admin_validate_impersonation` / `admin_end_impersonation` /
 * `admin_record_impersonated_action`. Only the SHA-256 of a token is kept.
 */
export class InMemoryImpersonationTokens implements ImpersonationTokens {
  constructor(
    private readonly db: InMemoryPlatformAdminDatabase,
    private readonly hasher: TokenHasher,
    private readonly random: RandomnessSource,
  ) {}

  async start(
    command: StartImpersonationCommand,
    ctx: ActorContext,
  ): AsyncResult<IssuedImpersonation> {
    const allowed = requirePlatformAdminActor(ctx);
    if (!allowed.ok) return allowed;
    const admin = asId<'UserId'>(ctx.actorId ?? '');
    if (command.targetUserId === admin) return err(PlatformAdminErrors.SelfImpersonation());
    if (!this.db.isActiveMember(command.organizationId, command.targetUserId)) {
      return err(
        PlatformAdminErrors.ImpersonationTargetInvalid({ targetUserId: command.targetUserId }),
      );
    }
    const now = this.db.now;
    const prepared = prepareImpersonationSession(
      {
        adminUserId: admin,
        organizationId: command.organizationId,
        targetUserId: command.targetUserId,
        consentReference: command.consentReference,
        reason: command.reason,
        maxMinutes: IMPERSONATION_MINUTES,
        ip: command.ip,
        device: command.device,
      },
      now,
    );
    if (!prepared.ok) return prepared;
    const session = await this.db.deps.sessions.start(prepared.value, ctx);
    if (!session.ok) return session;
    const token = toHex(this.random.bytes(32));
    const record: ImpersonationTokenRecord = {
      id: this.db.deps.ids.next(),
      sessionId: session.value.id,
      adminUserId: admin,
      targetUserId: command.targetUserId,
      organizationId: command.organizationId,
      consentReference: session.value.consentReference,
      tokenHash: await this.hasher.sha256Hex(token),
      expiresAt: session.value.expiresAt,
      endedAt: null,
      endedBy: null,
      createdAt: now,
    };
    this.db.tokens.set(record.id, record);
    this.db.appendAction(
      {
        meta: { adminUserId: admin, correlationId: ctx.correlationId, at: now, auditEventId: null },
        action: ADMIN_ACTIONS.impersonationStarted,
        targetType: 'user',
        targetId: command.targetUserId,
        organizationId: command.organizationId,
        after: {
          sessionId: record.sessionId,
          tokenId: record.id,
          consentReference: record.consentReference,
        },
      },
      null,
    );
    return ok({ token, grant: grantOf(record) });
  }

  private async byToken(token: string): Promise<ImpersonationTokenRecord | null> {
    if (!isWellFormedToken(token)) return null;
    const hash = await this.hasher.sha256Hex(token);
    return [...this.db.tokens.values()].find((t) => t.tokenHash === hash) ?? null;
  }

  /** The service role, or the platform admin who started the session. */
  private checkCaller(record: ImpersonationTokenRecord, ctx: ActorContext): Result<void> {
    if (isService(ctx)) return ok();
    const allowed = requirePlatformAdminActor(ctx);
    if (!allowed.ok) return allowed;
    return ctx.actorId === record.adminUserId
      ? ok()
      : err(CommonErrors.Forbidden({ reason: 'only the admin who started the session' }));
  }

  private async usable(token: string, ctx: ActorContext): AsyncResult<ImpersonationTokenRecord> {
    const record = await this.byToken(token);
    if (record === null) return err(PlatformAdminErrors.ImpersonationTokenInvalid());
    const caller = this.checkCaller(record, ctx);
    if (!caller.ok) return caller;
    const live = checkTokenUsable(record, this.db.now);
    if (!live.ok) return live;
    if (!this.db.isPlatformAdmin(record.adminUserId))
      return err(PlatformAdminErrors.ImpersonationTokenInvalid());
    if (!this.db.isActiveMember(record.organizationId, record.targetUserId)) {
      return err(
        PlatformAdminErrors.ImpersonationTargetInvalid({ targetUserId: record.targetUserId }),
      );
    }
    return ok(record);
  }

  async validate(token: string, ctx: ActorContext): AsyncResult<ImpersonationGrant> {
    const record = await this.usable(token, ctx);
    return record.ok ? ok(grantOf(record.value)) : record;
  }

  async end(ref: ImpersonationRef, ctx: ActorContext): AsyncResult<ImpersonationGrant> {
    const allowed = requirePlatformAdminActor(ctx);
    if (!allowed.ok) return allowed;
    const record =
      'token' in ref
        ? await this.byToken(ref.token)
        : ([...this.db.tokens.values()].find((t) => t.sessionId === ref.sessionId) ?? null);
    if (record === null) return err(PlatformAdminErrors.ImpersonationTokenInvalid());
    const now = this.db.now;
    const live = checkTokenUsable(record, now);
    if (!live.ok) return live;
    const ended = await this.db.deps.sessions.end(
      asId<'ImpersonationSessionId'>(record.sessionId),
      ctx,
    );
    if (!ended.ok) return ended;
    const admin = asId<'UserId'>(ctx.actorId ?? '');
    const updated: ImpersonationTokenRecord = { ...record, endedAt: now, endedBy: admin };
    this.db.tokens.set(updated.id, updated);
    this.db.appendAction(
      {
        meta: { adminUserId: admin, correlationId: ctx.correlationId, at: now, auditEventId: null },
        action: ADMIN_ACTIONS.impersonationEnded,
        targetType: 'user',
        targetId: record.targetUserId,
        organizationId: record.organizationId,
        after: { sessionId: record.sessionId, tokenId: record.id },
      },
      null,
    );
    return ok(grantOf(updated));
  }

  async recordAction(
    token: string,
    action: ImpersonatedAction,
    ctx: ActorContext,
  ): AsyncResult<{ readonly auditEntryId: string }> {
    const record = await this.usable(token, ctx);
    if (!record.ok) return record;
    const r = record.value;
    const recorded = await this.db.recordAudited({
      meta: {
        adminUserId: r.adminUserId,
        correlationId: ctx.correlationId,
        at: this.db.now,
        auditEventId: null,
      },
      action: ADMIN_ACTIONS.impersonationAction,
      targetType: action.subjectType ?? 'user',
      targetId: action.subjectId ?? r.targetUserId,
      organizationId: r.organizationId,
      before: null,
      after: {
        sessionId: r.sessionId,
        targetUserId: r.targetUserId,
        action: action.action,
        details: action.details,
      },
    });
    if (!recorded.ok) return recorded;
    return ok({ auditEntryId: recorded.value.auditEntryId ?? recorded.value.id });
  }
}
