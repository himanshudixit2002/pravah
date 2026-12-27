import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type RetryParkedResultDto, type WebhookResultDto } from '../contracts/dtos';
import { ReplayWebhookEventInputSchema, RetryParkedWebhooksInputSchema } from '../contracts/inputs';
import { MAX_WEBHOOK_ATTEMPTS } from '../domain/constants';
import { PaymentErrors } from '../domain/errors';
import { type WebhookEventRecord, type WebhookOutcome } from '../domain/webhook-event';
import { requireOperator } from './access';
import { parseInput, type PaymentsDeps } from './deps';
import { toWebhookResult } from './handle-webhook';

const DEFAULT_BATCH = 100;

/** Applies a stored, verified event again (its signature was checked when it arrived). */
async function reapply(
  deps: PaymentsDeps,
  record: WebhookEventRecord,
  ctx: ActorContext,
): AsyncResult<WebhookOutcome> {
  const parsed = deps.gateways
    .parser()
    .normalize(record.payload, { eventId: record.providerEventId });
  return deps.events.apply({
    provider: record.provider,
    providerEventId: record.providerEventId,
    eventType: record.eventType,
    payload: record.payload,
    event: parsed.ok ? parsed.value.event : null,
    signatureValid: true,
    receivedAt: record.receivedAt,
    correlationId: ctx.correlationId,
  });
}

/**
 * Job: parked events (for example a refund that arrived before its capture) are applied again,
 * oldest first, until they succeed or reach `MAX_WEBHOOK_ATTEMPTS`; then they wait for an admin.
 */
export class RetryParkedWebhooksUseCase {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<RetryParkedResultDto> {
    const allowed = requireOperator(ctx);
    if (!allowed.ok) return allowed;
    const input = parseInput(RetryParkedWebhooksInputSchema, raw);
    if (!input.ok) return input;
    const parked = await this.deps.events.listParked(
      input.value.limit ?? DEFAULT_BATCH,
      MAX_WEBHOOK_ATTEMPTS,
    );
    if (!parked.ok) return parked;
    let processed = 0;
    let stillParked = 0;
    for (const record of parked.value) {
      if (record.provider !== this.deps.gateways.provider) continue;
      const outcome = await reapply(this.deps, record, ctx);
      if (!outcome.ok) return outcome;
      if (outcome.value.status === 'parked') stillParked += 1;
      else processed += 1;
    }
    return ok({ attempted: parked.value.length, processed, stillParked });
  }
}

/** Admin console "replay": applies one stored event now, whatever its attempt count. */
export class ReplayWebhookEventUseCase {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<WebhookResultDto> {
    const allowed = requireOperator(ctx);
    if (!allowed.ok) return allowed;
    const input = parseInput(ReplayWebhookEventInputSchema, raw);
    if (!input.ok) return input;
    const record = await this.deps.events.findById(asId(input.value.eventId));
    if (!record.ok) return record;
    if (record.value === null) {
      return err(PaymentErrors.WebhookEventNotFound({ eventId: input.value.eventId }));
    }
    if (!record.value.signatureValid) {
      return err(PaymentErrors.WebhookSignatureInvalid({ eventId: record.value.id }));
    }
    const outcome = await reapply(this.deps, record.value, ctx);
    return outcome.ok ? ok(toWebhookResult(outcome.value)) : outcome;
  }
}
