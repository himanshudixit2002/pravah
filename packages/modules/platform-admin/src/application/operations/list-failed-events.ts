import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListFailedEventsInputSchema,
  type FailedEventPageDto,
  type ListFailedEventsInput,
} from '../../contracts/operations';
import { requireAdmin } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { mapPage, toFailedEventDto } from '../dto';
import { pageRequestOf, parseInput } from '../validate';

/** Outbox events whose delivery failed and that are not dispatched yet, newest first. */
export class ListFailedEventsQuery {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'outbox'>) {}

  async execute(input: ListFailedEventsInput, ctx: ActorContext): AsyncResult<FailedEventPageDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(ListFailedEventsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.outbox.listFailed(pageRequestOf(parsed.value));
    if (!page.ok) return page;
    return ok(mapPage(page.value, toFailedEventDto));
  }
}
