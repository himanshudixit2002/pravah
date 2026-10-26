import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  UpdateAnnouncementInputSchema,
  type AnnouncementDto,
  type UpdateAnnouncementInput,
} from '../contracts/announcements';
import { PERMISSIONS, requireMemberPermission, requireSegmentAccess } from './access';
import { type MarketplaceDeps } from './deps';
import { toAnnouncementDto } from './dto';
import { loadAnnouncement } from './load-announcement';
import { parseInput } from './validate';

/** Edits a draft (title, body, media, audience) under optimistic concurrency. */
export class UpdateAnnouncementUseCase {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'announcements'>) {}

  async execute(input: UpdateAnnouncementInput, ctx: ActorContext): AsyncResult<AnnouncementDto> {
    const org = requireMemberPermission(ctx, PERMISSIONS.announcementPublish);
    if (!org.ok) return org;
    const parsed = parseInput(UpdateAnnouncementInputSchema, input);
    if (!parsed.ok) return parsed;
    const { announcementId, expectedVersion, ...patch } = parsed.value;
    const announcement = await loadAnnouncement(
      this.deps.announcements,
      org.value,
      announcementId,
      expectedVersion,
    );
    if (!announcement.ok) return announcement;
    const edited = announcement.value.edit(patch, ctx.clock.now());
    if (!edited.ok) return edited;
    const segment = requireSegmentAccess(ctx, announcement.value.props.audience);
    if (!segment.ok) return segment;
    const saved = await this.deps.announcements.save(announcement.value);
    if (!saved.ok) return saved;
    return ok(toAnnouncementDto(saved.value));
  }
}
