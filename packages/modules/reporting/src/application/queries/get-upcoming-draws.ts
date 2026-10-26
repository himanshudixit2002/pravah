import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListLimitInputSchema,
  type ListLimitInput,
  type UpcomingDrawsDto,
} from '../../contracts/dashboard';
import { drawEntries } from '../../domain/draws';
import { requireReportAccess } from '../access';
import { type ReportingDeps } from '../deps';
import { parseInput } from '../validate';

/** Scheduled draws from now on, soonest first, with live entries and participants. */
export class GetUpcomingDrawsQuery {
  constructor(private readonly deps: Pick<ReportingDeps, 'dashboard'>) {}

  async execute(input: ListLimitInput, ctx: ActorContext): AsyncResult<UpcomingDrawsDto> {
    const org = requireReportAccess(ctx);
    if (!org.ok) return org;
    const parsed = parseInput(ListLimitInputSchema, input);
    if (!parsed.ok) return parsed;
    const draws = await this.deps.dashboard.upcomingDraws(
      org.value,
      ctx.clock.now(),
      parsed.value.limit,
    );
    if (!draws.ok) return draws;
    return ok({
      items: draws.value.flatMap((draw) =>
        draw.scheduledAt === null
          ? []
          : [
              {
                drawId: draw.drawId,
                campaignId: draw.campaignId,
                scheduledAt: draw.scheduledAt.toISOString(),
                entries: drawEntries(draw),
                participants: draw.participants,
              },
            ],
      ),
    });
  }
}
