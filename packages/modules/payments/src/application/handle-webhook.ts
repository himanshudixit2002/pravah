import {
  asId,
  CommonErrors,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type Result,
  type DomainError,
} from '@pravah/kernel';
import { type WebhookResultDto } from '../contracts/dtos';
import { WebhookInputSchema } from '../contracts/inputs';
import { type ParsedWebhook } from '../domain/gateway';
import { httpStatusFor, type WebhookOutcome } from '../domain/webhook-event';
import { requireService } from './access';
import { parseInput, type PaymentsDeps } from './deps';

/** At most this much of an unreadable, unverified body is kept for the audit trail. */
const MAX_STORED_RAW = 10_000;

export function toWebhookResult(outcome: WebhookOutcome): WebhookResultDto {
  return {
    status: outcome.status,
    httpStatus: httpStatusFor(outcome.status),
    eventId: outcome.eventId,
    paymentId: outcome.paymentId,
    errorCode: outcome.errorCode,
  };
}

function readJson(rawBody: string): unknown {
  try {
    return JSON.parse(rawBody) as unknown;
  } catch {
    return { raw: rawBody.slice(0, MAX_STORED_RAW) };
  }
}

/**
 * The webhook endpoint's use case; webhooks are the only source of payment status (ADR-0009).
 * Verify the HMAC signature, store the body in `payment_events`, then apply the normalized event in
 * the same transaction. A provider event id already processed is a no-op (`duplicate`); an event that
 * arrives too early (a refund before its capture) is `parked` and retried by `RetryParkedWebhooks`.
 * Bodies with a bad signature are stored as `rejected` and never interpreted.
 */
export class HandleWebhookUseCase {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<WebhookResultDto> {
    const allowed = requireService(ctx);
    if (!allowed.ok) return allowed;
    const input = parseInput(WebhookInputSchema, raw);
    if (!input.ok) return input;
    const { provider, rawBody, signature } = input.value;
    if (provider !== this.deps.gateways.provider) {
      return err(
        CommonErrors.ValidationFailed({ field: 'provider', expected: this.deps.gateways.provider }),
      );
    }
    const organizationId = input.value.organizationId
      ? asId<'OrganizationId'>(input.value.organizationId)
      : null;
    const secret = await this.deps.gateways.webhookSecret(organizationId);
    if (!secret.ok) return secret;
    const valid =
      signature !== null &&
      signature !== '' &&
      (await this.deps.verifier.verify(rawBody, signature, secret.value));
    const hints = { eventId: input.value.eventId ?? null };
    const parsed = this.deps.gateways.parser().parse(rawBody, hints);
    const receivedAt = ctx.clock.now();
    const outcome = valid
      ? await this.applyVerified(parsed, rawBody, hints.eventId, receivedAt, ctx)
      : await this.deps.events.apply({
          provider,
          // A rejected body never claims an event id, so a synthetic one is enough.
          providerEventId: `unverified:${this.deps.ids.next()}`,
          eventType: parsed.ok ? parsed.value.eventType : 'unknown',
          payload: parsed.ok ? parsed.value.payload : readJson(rawBody),
          event: null,
          signatureValid: false,
          receivedAt,
          correlationId: ctx.correlationId,
        });
    if (!outcome.ok) return outcome;
    if (outcome.value.status !== 'processed' && outcome.value.status !== 'duplicate') {
      ctx.logger.warn('payment webhook not processed', {
        status: outcome.value.status,
        eventId: outcome.value.eventId,
        errorCode: outcome.value.errorCode,
      });
    }
    return ok(toWebhookResult(outcome.value));
  }

  /** A verified body we cannot read is kept parked (a new provider format), never dropped. */
  private applyVerified(
    parsed: Result<ParsedWebhook, DomainError>,
    rawBody: string,
    eventId: string | null,
    receivedAt: Date,
    ctx: ActorContext,
  ): AsyncResult<WebhookOutcome> {
    const provider = this.deps.gateways.provider;
    if (parsed.ok) {
      return this.deps.events.apply({
        provider,
        providerEventId: parsed.value.providerEventId,
        eventType: parsed.value.eventType,
        payload: parsed.value.payload,
        event: parsed.value.event,
        signatureValid: true,
        receivedAt,
        correlationId: ctx.correlationId,
      });
    }
    return this.deps.events.apply({
      provider,
      providerEventId: eventId ?? `unreadable:${this.deps.ids.next()}`,
      eventType: 'unreadable',
      payload: readJson(rawBody),
      event: null,
      signatureValid: true,
      receivedAt,
      correlationId: ctx.correlationId,
    });
  }
}
