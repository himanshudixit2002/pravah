import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  SendTargetedMessageInputSchema,
  type AnnouncementDto,
  type SendTargetedMessageInput,
} from '../contracts/announcements';
import { Announcement } from '../domain/announcement';
import { PERMISSIONS, requireMemberPermission, requireSegmentAccess } from './access';
import { type MarketplaceDeps } from './deps';
import { toAnnouncementDto } from './dto';
import { publishAnnouncement } from './publish-announcement';
import { parseInput } from './validate';

/**
 * A targeted message to one CRM segment, sent at once (`announcement.publish`). Recipients are the
 * segment members with marketing consent and a linked account who got fewer than two targeted
 * messages from this business in the last seven days; notifications delivers to exactly them
 * (`AnnouncementPublished` carries the segment id). When publishing is refused (segment cooldown),
 * the message stays as a draft the business can send later.
 */
export class SendTargetedMessageUseCase {
  constructor(
    private readonly deps: Pick<MarketplaceDeps, 'announcements' | 'publisher' | 'ids'>,
  ) {}

  async execute(input: SendTargetedMessageInput, ctx: ActorContext): AsyncResult<AnnouncementDto> {
    const org = requireMemberPermission(ctx, PERMISSIONS.announcementPublish);
    if (!org.ok) return org;
    const parsed = parseInput(SendTargetedMessageInputSchema, input);
    if (!parsed.ok) return parsed;
    const segment = requireSegmentAccess(ctx, 'segment');
    if (!segment.ok) return segment;
    const created = Announcement.create({
      id: this.deps.ids.next<'AnnouncementId'>(),
      organizationId: org.value,
      title: parsed.value.title,
      body: parsed.value.body,
      mediaFileIds: parsed.value.mediaFileIds,
      audience: 'segment',
      segmentId: parsed.value.segmentId,
      createdBy: ctx.actorId,
      now: ctx.clock.now(),
    });
    if (!created.ok) return created;
    const draft = await this.deps.announcements.insert(created.value);
    if (!draft.ok) return draft;
    const sent = await publishAnnouncement(this.deps, draft.value, ctx);
    if (!sent.ok) return sent;
    return ok(toAnnouncementDto(sent.value));
  }
}
