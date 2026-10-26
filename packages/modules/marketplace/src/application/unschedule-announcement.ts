import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  AnnouncementActionInputSchema,
  type AnnouncementActionInput,
  type AnnouncementDto,
} from '../contracts/announcements';
import { PERMISSIONS, requireMemberPermission } from './access';
import { type MarketplaceDeps } from './deps';
import { toAnnouncementDto } from './dto';
import { loadAnnouncement } from './load-announcement';
import { parseInput } from './validate';

/** Takes a scheduled announcement back to draft so it can be edited. */
export class UnscheduleAnnouncementUseCase {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'announcements'>) {}

  async execute(input: AnnouncementActionInput, ctx: ActorContext): AsyncResult<AnnouncementDto> {
    const org = requireMemberPermission(ctx, PERMISSIONS.announcementPublish);
    if (!org.ok) return org;
    const parsed = parseInput(AnnouncementActionInputSchema, input);
    if (!parsed.ok) return parsed;
    const announcement = await loadAnnouncement(
      this.deps.announcements,
      org.value,
      parsed.value.announcementId,
      parsed.value.expectedVersion,
    );
    if (!announcement.ok) return announcement;
    const unscheduled = announcement.value.unschedule(ctx.clock.now());
    if (!unscheduled.ok) return unscheduled;
    const saved = await this.deps.announcements.save(announcement.value);
    if (!saved.ok) return saved;
    return ok(toAnnouncementDto(saved.value));
  }
}
