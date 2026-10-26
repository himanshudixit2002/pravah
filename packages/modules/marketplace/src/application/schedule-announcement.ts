import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ScheduleAnnouncementInputSchema,
  type AnnouncementDto,
  type ScheduleAnnouncementInput,
} from '../contracts/announcements';
import { PERMISSIONS, requireMemberPermission } from './access';
import { type MarketplaceDeps } from './deps';
import { toAnnouncementDto } from './dto';
import { loadAnnouncement } from './load-announcement';
import { parseInput } from './validate';

/** Schedules a draft; the publishing job sends it when due (`PublishDueAnnouncements`). */
export class ScheduleAnnouncementUseCase {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'announcements'>) {}

  async execute(input: ScheduleAnnouncementInput, ctx: ActorContext): AsyncResult<AnnouncementDto> {
    const org = requireMemberPermission(ctx, PERMISSIONS.announcementPublish);
    if (!org.ok) return org;
    const parsed = parseInput(ScheduleAnnouncementInputSchema, input);
    if (!parsed.ok) return parsed;
    const announcement = await loadAnnouncement(
      this.deps.announcements,
      org.value,
      parsed.value.announcementId,
      parsed.value.expectedVersion,
    );
    if (!announcement.ok) return announcement;
    const scheduled = announcement.value.schedule(
      new Date(parsed.value.scheduledFor),
      ctx.clock.now(),
    );
    if (!scheduled.ok) return scheduled;
    const saved = await this.deps.announcements.save(announcement.value);
    if (!saved.ok) return saved;
    return ok(toAnnouncementDto(saved.value));
  }
}
