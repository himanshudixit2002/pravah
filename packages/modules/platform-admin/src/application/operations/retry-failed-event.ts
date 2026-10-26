import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  RetryFailedEventInputSchema,
  type RetriedEventDto,
  type RetryFailedEventInput,
} from '../../contracts/operations';
import { requireAdmin, writeMeta } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { parseInput } from '../validate';

/**
 * Gives a failed outbox event another round: attempts reset, error cleared and, where pgmq exists,
 * the envelope is queued again. Handlers deduplicate by event id, so a retry never runs a handler
 * that already succeeded. Audited (`outbox_event.retried`).
 */
export class RetryFailedEventUseCase {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'outbox'>) {}

  async execute(input: RetryFailedEventInput, ctx: ActorContext): AsyncResult<RetriedEventDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(RetryFailedEventInputSchema, input);
    if (!parsed.ok) return parsed;
    const retried = await this.deps.outbox.retry(parsed.value.eventId, writeMeta(ctx, admin.value));
    if (!retried.ok) return retried;
    return ok({ eventId: retried.value.eventId, requeued: retried.value.requeued });
  }
}
