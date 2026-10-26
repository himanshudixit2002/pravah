import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type GetRankingInput, type TopProductsDto } from '../../contracts/dashboard';
import { shareBasisPoints } from '../../domain/comparison';
import { basisPoints, moneyDto, quantityDto } from '../dto';
import { prepareRanking, type RankingDeps } from './ranking-request';

/** Products by revenue (line totals including tax) with quantity and share of product sales. */
export class GetTopProductsQuery {
  constructor(private readonly deps: RankingDeps) {}

  async execute(input: GetRankingInput, ctx: ActorContext): AsyncResult<TopProductsDto> {
    const request = prepareRanking(this.deps, input, ctx);
    if (!request.ok) return request;
    const { organizationId, scope, range, limit } = request.value;
    const ranking = await this.deps.dashboard.topProducts(organizationId, scope, range, limit);
    if (!ranking.ok) return ranking;
    const currency = this.deps.calendar.currency;
    return ok({
      range,
      currency,
      total: moneyDto(ranking.value.total, currency),
      items: ranking.value.items.map((item) => ({
        productId: item.productId,
        variantId: item.variantId,
        label: item.label,
        quantity: quantityDto(item.quantityScaled, item.unit),
        revenue: moneyDto(item.revenue, item.currency),
        shareBasisPoints: basisPoints(shareBasisPoints(item.revenue, ranking.value.total)),
      })),
    });
  }
}
