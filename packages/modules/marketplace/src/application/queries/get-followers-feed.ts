import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type PublicAnnouncementPageDto } from '../../contracts/announcements';
import { FollowersFeedInputSchema, type FollowersFeedInput } from '../../contracts/follows';
import { type MarketplaceDeps } from '../deps';
import { toPublicAnnouncementDto } from '../dto';
import { pageFromInput } from '../mappers';
import { parseInput } from '../validate';

/** The announcements feed of the businesses the signed-in customer follows, newest first. */
export class GetFollowersFeedQuery {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'announcements'>) {}

  async execute(
    input: FollowersFeedInput,
    ctx: ActorContext,
  ): AsyncResult<PublicAnnouncementPageDto> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(FollowersFeedInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.announcements.feedForUser(user.value, pageFromInput(parsed.value));
    if (!page.ok) return page;
    return ok({
      items: page.value.items.map(toPublicAnnouncementDto),
      nextCursor: page.value.nextCursor,
    });
  }
}
