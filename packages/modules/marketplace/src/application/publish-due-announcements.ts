import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type PublishDueReportDto } from '../contracts/announcements';
import { JobInputSchema, type JobInput } from '../contracts/directory';
import { requireServiceRole } from './access';
import { type MarketplaceDeps } from './deps';
import { publishAnnouncement } from './publish-announcement';
import { parseInput } from './validate';

export const DEFAULT_PUBLISH_BATCH = 100;

/**
 * The scheduled-publishing job (pg_cron → worker, service role). Each due announcement is its own
 * unit of work: one refused by the segment cooldown stays scheduled and is retried on the next run,
 * without holding back the others.
 */
export class PublishDueAnnouncementsUseCase {
  constructor(
    private readonly deps: Pick<MarketplaceDeps, 'announcements' | 'publisher' | 'ids'>,
  ) {}

  async execute(input: JobInput, ctx: ActorContext): AsyncResult<PublishDueReportDto> {
    const allowed = requireServiceRole(ctx);
    if (!allowed.ok) return allowed;
    const parsed = parseInput(JobInputSchema, input);
    if (!parsed.ok) return parsed;
    const due = await this.deps.announcements.listDue(
      ctx.clock.now(),
      parsed.value.limit ?? DEFAULT_PUBLISH_BATCH,
    );
    if (!due.ok) return due;
    const report: { published: string[]; failed: { announcementId: string; code: string }[] } = {
      published: [],
      failed: [],
    };
    for (const announcement of due.value) {
      const result = await publishAnnouncement(this.deps, announcement, ctx);
      if (result.ok) report.published.push(announcement.id);
      else {
        ctx.logger.warn('scheduled announcement not published', {
          announcementId: announcement.id,
          code: result.error.code,
        });
        report.failed.push({ announcementId: announcement.id, code: result.error.code });
      }
    }
    return ok(report);
  }
}
