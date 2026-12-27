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
  DrawIdInputSchema,
  ListDrawsInputSchema,
  type DrawDto,
  type DrawIdInput,
  type ListDrawsInput,
} from '../../contracts/draws';
import { loadDraw } from '../access';
import { type EngagementDeps } from '../deps';
import { pageDto, toDrawDto } from '../dto';
import { parseInput } from '../validate';

/** One draw of the current organization (any member). */
export class GetDrawQuery {
  constructor(private readonly deps: Pick<EngagementDeps, 'draws'>) {}

  async execute(input: DrawIdInput, ctx: ActorContext): AsyncResult<DrawDto> {
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(DrawIdInputSchema, input);
    if (!parsed.ok) return parsed;
    const draw = await loadDraw(this.deps, orgId.value, asId(parsed.value.drawId));
    if (!draw.ok) return draw;
    return ok(toDrawDto(draw.value));
  }
}

/** The organization's draws, newest first, filtered by status or campaign. */
export class ListDrawsQuery {
  constructor(private readonly deps: Pick<EngagementDeps, 'draws'>) {}

  async execute(input: ListDrawsInput, ctx: ActorContext): AsyncResult<PageDto<DrawDto>> {
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListDrawsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.draws.list({
      organizationId: orgId.value,
      status: parsed.value.status,
      campaignId: parsed.value.campaignId === undefined ? undefined : asId(parsed.value.campaignId),
      page: normalizePageRequest(parsed.value),
    });
    if (!page.ok) return page;
    return ok(pageDto(page.value, toDrawDto));
  }
}
