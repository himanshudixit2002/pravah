import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  PublicAnnouncementsInputSchema,
  type PublicAnnouncementPageDto,
  type PublicAnnouncementsInput,
} from '../../contracts/announcements';
import { type MarketplaceDeps } from '../deps';
import { toPublicAnnouncementDto } from '../dto';
import { pageFromInput } from '../mappers';
import { parseInput } from '../validate';
import { listedBusiness } from './business-lookup';

/** A storefront's announcements feed: published follower announcements only, never targeted ones. */
export class ListPublicAnnouncementsQuery {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'directoryRead' | 'announcements'>) {}

  async execute(
    input: PublicAnnouncementsInput,
    _ctx: ActorContext,
  ): AsyncResult<PublicAnnouncementPageDto> {
    const parsed = parseInput(PublicAnnouncementsInputSchema, input);
    if (!parsed.ok) return parsed;
    const business = await listedBusiness(this.deps.directoryRead, parsed.value.slug);
    if (!business.ok) return business;
    const page = await this.deps.announcements.listPublic(
      business.value.organizationId,
      pageFromInput(parsed.value),
    );
    if (!page.ok) return page;
    return ok({
      items: page.value.items.map(toPublicAnnouncementDto),
      nextCursor: page.value.nextCursor,
    });
  }
}
