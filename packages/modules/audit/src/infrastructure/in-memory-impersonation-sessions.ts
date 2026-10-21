import {
  CommonErrors,
  err,
  ok,
  pageFromRows,
  requireActor,
  type ActorContext,
  type AsyncResult,
  type Clock,
  type IdGenerator,
  type Page,
  type PageRequest,
} from '@pravah/kernel';
import { AUDIT_ACTIONS, AUDIT_SUBJECT_TYPES } from '../domain/actions';
import { AuditErrors } from '../domain/errors';
import {
  endImpersonationSession,
  isImpersonationActive,
  type ImpersonationSession,
  type ImpersonationSessionId,
  type NewImpersonationSession,
} from '../domain/impersonation';
import {
  type AuditTrail,
  type ImpersonationFilter,
  type ImpersonationSessions,
} from '../domain/ports';
import {
  compareKeysetDesc,
  decodeKeysetCursor,
  encodeKeysetCursor,
  isAfterPosition,
} from './keyset-cursor';

export interface InMemoryImpersonationSessionsDeps {
  readonly clock: Clock;
  readonly ids: IdGenerator;
  /** Sessions and their audit entries are written together, as the SQL function does. */
  readonly trail: AuditTrail;
}

function matches(session: ImpersonationSession, filter: ImpersonationFilter, now: Date): boolean {
  if (filter.organizationId !== undefined && session.organizationId !== filter.organizationId)
    return false;
  if (filter.adminUserId !== undefined && session.adminUserId !== filter.adminUserId) return false;
  if (filter.targetUserId !== undefined && session.targetUserId !== filter.targetUserId)
    return false;
  if (filter.activeOnly && !isImpersonationActive(session, now)) return false;
  return true;
}

export class InMemoryImpersonationSessions implements ImpersonationSessions {
  private readonly store = new Map<ImpersonationSessionId, ImpersonationSession>();

  constructor(private readonly deps: InMemoryImpersonationSessionsDeps) {}

  get sessions(): readonly ImpersonationSession[] {
    return [...this.store.values()];
  }

  async start(
    session: NewImpersonationSession,
    ctx: ActorContext,
  ): AsyncResult<ImpersonationSession> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    if (!ctx.isPlatformAdmin) return err(CommonErrors.Forbidden({ reason: 'platform admin only' }));
    const stored: ImpersonationSession = {
      ...session,
      id: this.deps.ids.next<'ImpersonationSessionId'>(),
      version: 1,
    };
    this.store.set(stored.id, stored);
    const recorded = await this.deps.trail.record(
      {
        action: AUDIT_ACTIONS.impersonationStarted,
        subjectType: AUDIT_SUBJECT_TYPES.user,
        subjectId: stored.targetUserId,
        after: {
          sessionId: stored.id,
          organizationId: stored.organizationId,
          consentReference: stored.consentReference,
          reason: stored.reason,
          expiresAt: stored.expiresAt.toISOString(),
        },
        ip: stored.ip,
        device: stored.device,
      },
      { ...ctx, organizationId: stored.organizationId },
    );
    if (!recorded.ok) {
      this.store.delete(stored.id);
      return recorded;
    }
    return ok(stored);
  }

  async end(id: ImpersonationSessionId, ctx: ActorContext): AsyncResult<ImpersonationSession> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    if (!ctx.isPlatformAdmin) return err(CommonErrors.Forbidden({ reason: 'platform admin only' }));
    const session = this.store.get(id);
    if (!session) return err(AuditErrors.ImpersonationNotFound({ sessionId: id }));
    const now = this.deps.clock.now();
    const ended = endImpersonationSession(session, now, actor.value);
    if (!ended.ok) return err(AuditErrors.ImpersonationNotActive({ sessionId: id }));
    this.store.set(id, ended.value);
    const recorded = await this.deps.trail.record(
      {
        action: AUDIT_ACTIONS.impersonationEnded,
        subjectType: AUDIT_SUBJECT_TYPES.user,
        subjectId: session.targetUserId,
        before: { sessionId: id, status: 'active' },
        after: {
          sessionId: id,
          status: 'ended',
          durationSeconds: Math.round((now.getTime() - session.startedAt.getTime()) / 1000),
        },
      },
      { ...ctx, organizationId: session.organizationId },
    );
    if (!recorded.ok) {
      this.store.set(id, session);
      return recorded;
    }
    return ok(ended.value);
  }

  findById(
    id: ImpersonationSessionId,
    filter: ImpersonationFilter,
  ): AsyncResult<ImpersonationSession | null> {
    const session = this.store.get(id);
    const now = this.deps.clock.now();
    return Promise.resolve(ok(session && matches(session, filter, now) ? session : null));
  }

  list(filter: ImpersonationFilter, page: PageRequest): AsyncResult<Page<ImpersonationSession>> {
    const cursor = decodeKeysetCursor(page.cursor);
    if (!cursor.ok) return Promise.resolve(cursor);
    const position = cursor.value;
    const now = this.deps.clock.now();
    const rows = [...this.store.values()]
      .filter((session) => matches(session, filter, now))
      .map((session) => ({ session, key: { at: session.startedAt, id: session.id } }))
      .filter(({ key }) => position === null || isAfterPosition(key, position))
      .sort((a, b) => compareKeysetDesc(a.key, b.key))
      .slice(0, page.limit + 1)
      .map(({ session }) => session);
    return Promise.resolve(
      ok(
        pageFromRows(rows, page.limit, (row) =>
          encodeKeysetCursor({ at: row.startedAt, id: row.id }),
        ),
      ),
    );
  }
}
