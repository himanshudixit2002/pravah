import { normalizePageRequest, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type WebhookEventPageDto } from '../../contracts/dtos';
import { ListWebhookEventsInputSchema } from '../../contracts/inputs';
import { requireOperator } from '../access';
import { parseInput, type PaymentsDeps } from '../deps';
import { toPageDto, toWebhookEventDto } from '../dto';

/** The admin console's webhook log (`payment_events`), newest first, with payloads. */
export class ListWebhookEventsQuery {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<WebhookEventPageDto> {
    const allowed = requireOperator(ctx);
    if (!allowed.ok) return allowed;
    const input = parseInput(ListWebhookEventsInputSchema, raw ?? {});
    if (!input.ok) return input;
    const page = await this.deps.events.list({
      provider: input.value.provider,
      status: input.value.status,
      eventType: input.value.eventType,
      page: normalizePageRequest(input.value),
    });
    return page.ok ? ok(toPageDto(page.value, toWebhookEventDto)) : page;
  }
}
