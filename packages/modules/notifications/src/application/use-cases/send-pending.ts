import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type DeliveryLog, type NotificationRepository } from '../../domain/ports';
import { type TemplateRegistry } from '../../domain/templates';
import { requireDispatchAccess } from '../access';
import { type DeliveryDispatcher, type DispatchSummary } from '../delivery-dispatcher';

export interface SendPendingDeps {
  readonly templates: TemplateRegistry;
  readonly notifications: NotificationRepository;
  readonly deliveries: DeliveryLog;
  readonly dispatcher: DeliveryDispatcher;
}

export interface JobInput {
  readonly limit?: number;
}

export interface JobReport extends DispatchSummary {
  readonly processed: number;
}

export const DEFAULT_JOB_LIMIT = 200;

/**
 * Job: delivers notifications whose `scheduledFor` has arrived (quiet hours over, reminder due) and
 * retries transient failures. Digest templates are left to `SendDigests`.
 */
export class SendPendingUseCase {
  constructor(private readonly deps: SendPendingDeps) {}

  async execute(input: JobInput, ctx: ActorContext): AsyncResult<JobReport> {
    const access = requireDispatchAccess(ctx);
    if (!access.ok) return access;
    const due = await this.deps.notifications.findDue(
      ctx.clock.now(),
      input.limit ?? DEFAULT_JOB_LIMIT,
    );
    if (!due.ok) return due;
    const singles = due.value.filter(
      (n) => this.deps.templates.get(n.templateKey)?.digest === null,
    );
    if (singles.length === 0) {
      return ok({ processed: 0, sent: 0, failed: 0, requeued: 0, invalidTokens: 0 });
    }
    const queued = await this.deps.deliveries.findQueued(singles.map((n) => n.id));
    if (!queued.ok) return queued;
    const items = singles.map((notification) => ({
      notification,
      deliveries: queued.value.filter((d) => d.notificationId === notification.id),
    }));
    const summary = await this.deps.dispatcher.dispatch(items);
    if (!summary.ok) return summary;
    return ok({ processed: singles.length, ...summary.value });
  }
}
