import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type LowStockAlertDto } from '../../contracts/dtos';
import { ListLowStockInputSchema, type ListLowStockInput } from '../../contracts/queries';
import { PERMISSIONS, requireAny, requireAt } from '../access';
import { type InventoryDeps } from '../deps';
import { toLowStockAlertDto } from '../dto';
import { parseInput } from '../validate';

/** Open low-stock alerts with current quantities: the dashboard's low-stock list. */
export class ListLowStockQuery {
  constructor(private readonly deps: Pick<InventoryDeps, 'stock'>) {}

  async execute(input: ListLowStockInput, ctx: ActorContext): AsyncResult<LowStockAlertDto[]> {
    const parsed = parseInput(ListLowStockInputSchema, input);
    if (!parsed.ok) return parsed;
    const { locationId } = parsed.value;
    const orgId =
      locationId === undefined
        ? requireAny(ctx, [PERMISSIONS.view])
        : requireAt(ctx, [PERMISSIONS.view], locationId);
    if (!orgId.ok) return orgId;
    const alerts = await this.deps.stock.listLowStock(
      orgId.value,
      locationId === undefined ? null : asId<'BranchId'>(locationId),
      ctx.permissions === '*' ? null : ctx.branchIds,
    );
    return alerts.ok ? ok(alerts.value.map(toLowStockAlertDto)) : alerts;
  }
}
