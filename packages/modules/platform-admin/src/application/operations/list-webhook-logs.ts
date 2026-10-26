import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListWebhookLogsInputSchema,
  type ListWebhookLogsInput,
  type WebhookLogPageDto,
} from '../../contracts/operations';
import { requireAdmin } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { mapPage, toWebhookLogDto } from '../dto';
import { pageRequestOf, parseInput } from '../validate';

/**
 * Payment webhook logs with their payloads, newest first. Reads the payments module's
 * `payment_events` through a guarded function, so it is empty until payments is installed.
 * Replaying a webhook belongs to the payments module.
 */
export class ListWebhookLogsQuery {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'webhooks'>) {}

  async execute(input: ListWebhookLogsInput, ctx: ActorContext): AsyncResult<WebhookLogPageDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(ListWebhookLogsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.webhooks.list(
      {
        provider: parsed.value.provider,
        eventType: parsed.value.eventType,
        state: parsed.value.state,
      },
      pageRequestOf(parsed.value),
    );
    if (!page.ok) return page;
    return ok(mapPage(page.value, toWebhookLogDto));
  }
}
