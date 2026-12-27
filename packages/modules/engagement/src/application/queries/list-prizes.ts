import {
  normalizePageRequest,
  ok,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type PageDto } from '../../contracts/common';
import { ListPrizesInputSchema, type ListPrizesInput, type PrizeDto } from '../../contracts/prizes';
import { type EngagementDeps } from '../deps';
import { pageDto, toPrizeDto } from '../dto';
import { parseInput } from '../validate';

/** The prize catalog of the current organization (any member; RLS limits to the tenant). */
export class ListPrizesQuery {
  constructor(private readonly deps: Pick<EngagementDeps, 'prizes'>) {}

  async execute(input: ListPrizesInput, ctx: ActorContext): AsyncResult<PageDto<PrizeDto>> {
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListPrizesInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.prizes.list({
      organizationId: orgId.value,
      includeInactive: parsed.value.includeInactive ?? false,
      page: normalizePageRequest(parsed.value),
    });
    if (!page.ok) return page;
    return ok(pageDto(page.value, toPrizeDto));
  }
}
