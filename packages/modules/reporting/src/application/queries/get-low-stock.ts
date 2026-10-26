import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  GetLowStockInputSchema,
  type GetLowStockInput,
  type LowStockDto,
} from '../../contracts/dashboard';
import { estimatedOnHand, isStockOut } from '../../domain/stock';
import { requireReportAccess, resolveScope } from '../access';
import { type ReportingDeps } from '../deps';
import { quantityDto } from '../dto';
import { parseInput } from '../validate';

/** Items inventory flagged as low that are still at or under their reorder level. */
export class GetLowStockQuery {
  constructor(private readonly deps: Pick<ReportingDeps, 'dashboard'>) {}

  async execute(input: GetLowStockInput, ctx: ActorContext): AsyncResult<LowStockDto> {
    const org = requireReportAccess(ctx);
    if (!org.ok) return org;
    const parsed = parseInput(GetLowStockInputSchema, input);
    if (!parsed.ok) return parsed;
    const scope = resolveScope(ctx, parsed.value.branchId);
    if (!scope.ok) return scope;
    const items = await this.deps.dashboard.lowStock(org.value, scope.value, parsed.value.limit);
    if (!items.ok) return items;
    return ok({
      items: items.value.map((item) => ({
        locationId: item.item.locationId,
        productId: item.item.productId,
        variantId: item.item.variantId,
        onHand: quantityDto(item.onHandScaled, item.unit),
        estimatedOnHand: quantityDto(estimatedOnHand(item), item.unit),
        reorderLevel: quantityDto(item.reorderScaled, item.unit),
        stockOut: isStockOut(item),
        alertedAt: item.alertedAt.toISOString(),
      })),
    });
  }
}
