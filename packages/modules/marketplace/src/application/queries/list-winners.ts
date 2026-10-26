import { ok, type ActorContext, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type WinnerDto } from '../../contracts/catalog';
import { ListWinnersInputSchema, type ListWinnersInput } from '../../contracts/pages';
import { type MarketplaceDeps } from '../deps';
import { toWinnerDto } from '../dto';
import { parseInput } from '../validate';
import { businessesById, listedBusiness } from './business-lookup';

export const DEFAULT_WINNERS = 20;

/** The recent-winners ticker (global, or one business's winners wall): masked names only. */
export class ListWinnersQuery {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'directoryRead' | 'winners'>) {}

  async execute(input: ListWinnersInput, _ctx: ActorContext): AsyncResult<WinnerDto[]> {
    const parsed = parseInput(ListWinnersInputSchema, input);
    if (!parsed.ok) return parsed;
    let organizationId: OrganizationId | undefined;
    if (parsed.value.slug !== undefined) {
      const business = await listedBusiness(this.deps.directoryRead, parsed.value.slug);
      if (!business.ok) return business;
      organizationId = business.value.organizationId;
    }
    const winners = await this.deps.winners.recent({
      organizationId,
      limit: parsed.value.limit ?? DEFAULT_WINNERS,
    });
    if (!winners.ok) return winners;
    const owners = await businessesById(
      this.deps.directoryRead,
      winners.value.map((w) => w.organizationId),
    );
    if (!owners.ok) return owners;
    return ok(winners.value.map((w) => toWinnerDto(w, owners.value.get(w.organizationId) ?? null)));
  }
}
