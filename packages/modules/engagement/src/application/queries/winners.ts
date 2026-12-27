import {
  asId,
  normalizePageRequest,
  ok,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type PageDto } from '../../contracts/common';
import {
  GetWinnersWallInputSchema,
  ListWinnersInputSchema,
  type GetWinnersWallInput,
  type ListWinnersInput,
  type WallEntryDto,
  type WinnerDto,
} from '../../contracts/winners';
import { type EngagementDeps } from '../deps';
import { pageDto, toWallEntryDto, toWinnerDto } from '../dto';
import { parseInput } from '../validate';

/**
 * The public winners wall: per campaign, per business, or the global feed for the home page ticker.
 * Reads the `public_winners` view, which exposes masked names and phones only.
 */
export class GetWinnersWallQuery {
  constructor(private readonly deps: Pick<EngagementDeps, 'readModel'>) {}

  async execute(input: GetWinnersWallInput): AsyncResult<PageDto<WallEntryDto>> {
    const parsed = parseInput(GetWinnersWallInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = normalizePageRequest(parsed.value);
    const wall = await this.deps.readModel.winnersWall({
      campaignId: parsed.value.campaignId ? asId(parsed.value.campaignId) : null,
      organizationId: parsed.value.organizationId ? asId(parsed.value.organizationId) : null,
      limit: page.limit,
      cursor: page.cursor,
    });
    if (!wall.ok) return wall;
    return ok(pageDto(wall.value, toWallEntryDto));
  }
}

/** The organization's winners with their fulfilment state (any member). */
export class ListWinnersQuery {
  constructor(private readonly deps: Pick<EngagementDeps, 'winners'>) {}

  async execute(input: ListWinnersInput, ctx: ActorContext): AsyncResult<PageDto<WinnerDto>> {
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListWinnersInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.winners.list({
      organizationId: orgId.value,
      drawId: parsed.value.drawId === undefined ? undefined : asId(parsed.value.drawId),
      status: parsed.value.status,
      page: normalizePageRequest(parsed.value),
    });
    if (!page.ok) return page;
    return ok(pageDto(page.value, toWinnerDto));
  }
}
