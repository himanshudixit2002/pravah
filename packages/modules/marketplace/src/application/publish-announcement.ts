import {
  ok,
  type ActorContext,
  type AsyncResult,
  type DomainError,
  type Result,
} from '@pravah/kernel';
import {
  AnnouncementActionInputSchema,
  type AnnouncementActionInput,
  type AnnouncementDto,
} from '../contracts/announcements';
import { type Announcement } from '../domain/announcement';
import { PERMISSIONS, requireMemberPermission, requireSegmentAccess } from './access';
import { type MarketplaceDeps } from './deps';
import { toAnnouncementDto } from './dto';
import { publishFrom } from './events';
import { loadAnnouncement } from './load-announcement';
import { parseInput } from './validate';

type Deps = Pick<MarketplaceDeps, 'announcements' | 'publisher' | 'ids'>;

/**
 * Shared by publishing now, the scheduled job and targeted messages: the aggregate moves to
 * `published`, the repository's unit of work applies the segment cooldown, consent and the weekly
 * cap and stores who was reached, then `AnnouncementPublished` goes out (appended by the SQL
 * function in production, so the Supabase publisher is a no-op).
 */
export async function publishAnnouncement(
  deps: Deps,
  announcement: Announcement,
  ctx: ActorContext,
): Promise<Result<Announcement, DomainError>> {
  const segment = requireSegmentAccess(ctx, announcement.props.audience);
  if (!segment.ok) return segment;
  const published = announcement.publish(ctx.clock.now());
  if (!published.ok) return published;
  const saved = await deps.announcements.publish(announcement);
  if (!saved.ok) return saved;
  await publishFrom(
    deps.publisher,
    deps.ids,
    ctx,
    [announcement],
    announcement.props.organizationId,
  );
  return ok(saved.value);
}

/** Publishes a draft or a scheduled announcement now (`announcement.publish`). */
export class PublishAnnouncementUseCase {
  constructor(private readonly deps: Deps) {}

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
    const saved = await publishAnnouncement(this.deps, announcement.value, ctx);
    if (!saved.ok) return saved;
    return ok(toAnnouncementDto(saved.value));
  }
}
