import {
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { PlatformAdminErrors } from './errors';
import {
  type ModerationAction,
  type ModerationOutcome,
  type ModerationSubjectType,
} from './moderation';

/** What a moderation decision asks the owning module to do with its content. */
export interface ModerationActionRequest {
  readonly caseId: string;
  readonly subjectType: ModerationSubjectType;
  readonly subjectId: string;
  readonly organizationId: OrganizationId;
  readonly outcome: ModerationOutcome;
  /** `hide` or `remove` when actioned; `null` for a dismissal (restore anything hidden pending review). */
  readonly action: ModerationAction | null;
  readonly note: string | null;
  readonly decidedBy: UserId;
  readonly decidedAt: Date;
}

/**
 * Registered by the module that owns a subject type (marketplace for listings, rewards for
 * campaigns, ...) through its public API. Handlers must be idempotent: a decision whose recording
 * failed is retried and applies the same flags again.
 */
export interface ModerationActionHandler {
  readonly subjectType: ModerationSubjectType;
  apply(request: ModerationActionRequest, ctx: ActorContext): AsyncResult<void>;
}

export interface ModerationDispatch {
  /** False when no module registered a handler for the subject type (the decision is still recorded). */
  readonly handled: boolean;
}

/** The registry port: modules register handlers, `DecideModeration` dispatches through it. */
export interface ModerationActionPort {
  register(handler: ModerationActionHandler): void;
  has(subjectType: ModerationSubjectType): boolean;
  dispatch(request: ModerationActionRequest, ctx: ActorContext): AsyncResult<ModerationDispatch>;
}

/**
 * Open/closed: a new reportable subject is a new registered handler, never a new branch here.
 * Registering two handlers for one subject type is a wiring bug and throws at composition time.
 */
export class ModerationActionRegistry implements ModerationActionPort {
  private readonly handlers = new Map<ModerationSubjectType, ModerationActionHandler>();

  constructor(handlers: readonly ModerationActionHandler[] = []) {
    for (const handler of handlers) this.register(handler);
  }

  register(handler: ModerationActionHandler): void {
    if (this.handlers.has(handler.subjectType)) {
      throw new Error(`a moderation handler for "${handler.subjectType}" is already registered`);
    }
    this.handlers.set(handler.subjectType, handler);
  }

  has(subjectType: ModerationSubjectType): boolean {
    return this.handlers.has(subjectType);
  }

  get subjectTypes(): readonly ModerationSubjectType[] {
    return [...this.handlers.keys()].sort();
  }

  async dispatch(
    request: ModerationActionRequest,
    ctx: ActorContext,
  ): AsyncResult<ModerationDispatch> {
    const handler = this.handlers.get(request.subjectType);
    if (handler === undefined) return ok({ handled: false });
    const applied = await handler.apply(request, ctx);
    if (!applied.ok) {
      return err(
        PlatformAdminErrors.ModerationActionFailed({
          subjectType: request.subjectType,
          subjectId: request.subjectId,
          cause: applied.error.code,
        }),
      );
    }
    return ok({ handled: true });
  }
}
