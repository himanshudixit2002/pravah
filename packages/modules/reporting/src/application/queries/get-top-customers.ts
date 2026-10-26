import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type GetRankingInput, type TopCustomersDto } from '../../contracts/dashboard';
import { shareBasisPoints } from '../../domain/comparison';
import { basisPoints, moneyDto } from '../dto';
import { prepareRanking, type RankingDeps } from './ranking-request';

/** Customers by invoiced value; names are resolved by the UI through the customers module. */
export class GetTopCustomersQuery {
  constructor(private readonly deps: RankingDeps) {}

  async execute(input: GetRankingInput, ctx: ActorContext): AsyncResult<TopCustomersDto> {
    const request = prepareRanking(this.deps, input, ctx);
    if (!request.ok) return request;
    const { organizationId, scope, range, limit } = request.value;
    const ranking = await this.deps.dashboard.topCustomers(organizationId, scope, range, limit);
    if (!ranking.ok) return ranking;
    const currency = this.deps.calendar.currency;
    return ok({
      range,
      currency,
      total: moneyDto(ranking.value.total, currency),
      items: ranking.value.items.map((item) => ({
        customerId: item.customerId,
        invoiceCount: item.invoiceCount,
        revenue: moneyDto(item.revenue, item.currency),
        shareBasisPoints: basisPoints(shareBasisPoints(item.revenue, ranking.value.total)),
      })),
    });
  }
}
