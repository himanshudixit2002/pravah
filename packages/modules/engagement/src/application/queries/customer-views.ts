import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { PageInputSchema, type PageDto, type PageInput } from '../../contracts/common';
import { type MyEntryDto } from '../../contracts/draws';
import { type MyPlayDto } from '../../contracts/instant-win';
import { type MyWinningDto } from '../../contracts/winners';
import { type EngagementDeps } from '../deps';
import { pageDto, toMyEntryDto, toMyPlayDto, toMyWinningDto } from '../dto';
import { parseInput } from '../validate';

function pageOf(input: PageInput) {
  return { limit: input.limit ?? 25, cursor: input.cursor };
}

/** The signed-in customer's draw entries across every business they are linked to. */
export class ListMyEntriesQuery {
  constructor(private readonly deps: Pick<EngagementDeps, 'readModel'>) {}

  async execute(input: PageInput, ctx: ActorContext): AsyncResult<PageDto<MyEntryDto>> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(PageInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.readModel.myEntries(user.value, pageOf(parsed.value));
    if (!page.ok) return page;
    return ok(pageDto(page.value, toMyEntryDto));
  }
}

/** The customer's instant-win plays (the wallet of plays), pending and played. */
export class ListMyPlaysQuery {
  constructor(private readonly deps: Pick<EngagementDeps, 'readModel'>) {}

  async execute(input: PageInput, ctx: ActorContext): AsyncResult<PageDto<MyPlayDto>> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(PageInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.readModel.myPlays(user.value, pageOf(parsed.value));
    if (!page.ok) return page;
    return ok(pageDto(page.value, toMyPlayDto));
  }
}

/** Prizes the customer won, with what to do next (claim before the deadline). */
export class ListMyWinningsQuery {
  constructor(private readonly deps: Pick<EngagementDeps, 'readModel'>) {}

  async execute(input: PageInput, ctx: ActorContext): AsyncResult<PageDto<MyWinningDto>> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(PageInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.readModel.myWinnings(user.value, pageOf(parsed.value));
    if (!page.ok) return page;
    return ok(pageDto(page.value, toMyWinningDto));
  }
}
