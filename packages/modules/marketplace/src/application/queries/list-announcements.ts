import { ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListAnnouncementsInputSchema,
  type AnnouncementPageDto,
  type ListAnnouncementsInput,
} from '../../contracts/announcements';
import { type MarketplaceDeps } from '../deps';
import { toAnnouncementDto } from '../dto';
import { pageFromInput } from '../mappers';
import { parseInput } from '../validate';

/** The business's announcements and targeted messages, newest first (members read). */
export class ListAnnouncementsQuery {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'announcements'>) {}

  async execute(
    input: ListAnnouncementsInput,
    ctx: ActorContext,
  ): AsyncResult<AnnouncementPageDto> {
    const org = requireOrganization(ctx);
    if (!org.ok) return org;
    const parsed = parseInput(ListAnnouncementsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.announcements.list(org.value, {
      status: parsed.value.status,
      page: pageFromInput(parsed.value),
    });
    if (!page.ok) return page;
    return ok({
      items: page.value.items.map(toAnnouncementDto),
      nextCursor: page.value.nextCursor,
    });
  }
}
