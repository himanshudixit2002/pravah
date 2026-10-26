import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  CreateAnnouncementInputSchema,
  type AnnouncementDto,
  type CreateAnnouncementInput,
} from '../contracts/announcements';
import { Announcement } from '../domain/announcement';
import { PERMISSIONS, requireMemberPermission, requireSegmentAccess } from './access';
import { type MarketplaceDeps } from './deps';
import { toAnnouncementDto } from './dto';
import { parseInput } from './validate';

/** Drafts an announcement for followers or a targeted message for a CRM segment. */
export class CreateAnnouncementUseCase {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'announcements' | 'ids'>) {}

  async execute(input: CreateAnnouncementInput, ctx: ActorContext): AsyncResult<AnnouncementDto> {
    const org = requireMemberPermission(ctx, PERMISSIONS.announcementPublish);
    if (!org.ok) return org;
    const parsed = parseInput(CreateAnnouncementInputSchema, input);
    if (!parsed.ok) return parsed;
    const segment = requireSegmentAccess(ctx, parsed.value.audience);
    if (!segment.ok) return segment;
    const created = Announcement.create({
      id: this.deps.ids.next<'AnnouncementId'>(),
      organizationId: org.value,
      title: parsed.value.title,
      body: parsed.value.body,
      mediaFileIds: parsed.value.mediaFileIds,
      audience: parsed.value.audience,
      segmentId: parsed.value.segmentId,
      createdBy: ctx.actorId,
      now: ctx.clock.now(),
    });
    if (!created.ok) return created;
    const saved = await this.deps.announcements.insert(created.value);
    if (!saved.ok) return saved;
    return ok(toAnnouncementDto(saved.value));
  }
}
