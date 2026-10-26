import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListFollowingInputSchema,
  type FollowingPageDto,
  type ListFollowingInput,
} from '../../contracts/follows';
import { type MarketplaceDeps } from '../deps';
import { toBusinessCardDto } from '../dto';
import { pageFromInput } from '../mappers';
import { parseInput } from '../validate';
import { businessesById } from './business-lookup';

/** Businesses the signed-in customer follows, newest follow first (unlisted ones are left out). */
export class ListFollowingQuery {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'follows' | 'directoryRead'>) {}

  async execute(input: ListFollowingInput, ctx: ActorContext): AsyncResult<FollowingPageDto> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(ListFollowingInputSchema, input);
    if (!parsed.ok) return parsed;
    const follows = await this.deps.follows.listForUser(user.value, pageFromInput(parsed.value));
    if (!follows.ok) return follows;
    const businesses = await businessesById(
      this.deps.directoryRead,
      follows.value.items.map((f) => f.organizationId),
    );
    if (!businesses.ok) return businesses;
    const now = ctx.clock.now();
    return ok({
      items: follows.value.items.flatMap((f) => {
        const entry = businesses.value.get(f.organizationId);
        return entry === undefined
          ? []
          : [{ ...toBusinessCardDto(entry, now), followedAt: f.followedAt.toISOString() }];
      }),
      nextCursor: follows.value.nextCursor,
    });
  }
}
